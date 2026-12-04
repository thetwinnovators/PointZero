import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { callModel, sizeContext, ModelOutputError, type ModelChat } from '../callModel.js'
import { validateSchema, parseModelJson } from '../schema.js'
import { OllamaClient, OllamaHttpError, type ChatMessage, type ChatOptions } from '../ollama.js'
import { ModelSetting } from '../modelSetting.js'
import { CLAIMS_SCHEMA } from '../../research/grounding.js'

/** A client that answers from a script and records what it was asked. */
function scripted(answers: Array<string | Error>) {
  const calls: Array<{ messages: ChatMessage[]; opts: ChatOptions }> = []
  const client: ModelChat = {
    async chat(messages, opts = {}) {
      calls.push({ messages, opts })
      const a = answers.shift()
      if (a === undefined) throw new Error('no more scripted answers')
      if (a instanceof Error) throw a
      return { text: a, model: 'test-model', promptTokens: 10, outputTokens: 5 }
    },
  }
  return { client, calls }
}

// Answers the 7B model has given for the research summary (recorded shapes).
const GOOD = '{"claims":[{"text":"Freelancers lose 5 hours a week to invoicing.","sources":["S1"]}]}'
const FENCED_WITH_CHATTER = 'Here is the JSON:\n```json\n{"claims":[{"text":"A fact.","sources":["S2"]}]}\n```\nLet me know!'
const TRUNCATED = '{"claims":[{"text":"Freelancers lose 5 hours a week to invoic'
const WRONG_SHAPE = '{"claims":[{"claim":"A fact.","source":"S1"}]}'

describe('schema checks', () => {
  it('accepts a matching answer and names what is wrong otherwise', () => {
    expect(validateSchema(JSON.parse(GOOD), CLAIMS_SCHEMA)).toEqual([])
    const errs = validateSchema(JSON.parse(WRONG_SHAPE), CLAIMS_SCHEMA)
    expect(errs).toContain('$.claims[0].text: missing')
    expect(errs).toContain('$.claims[0].sources: missing')
    expect(validateSchema({ claims: 'x' }, CLAIMS_SCHEMA)).toEqual(['$.claims: expected array, got string'])
  })

  it('checks enum, integer, minItems and maxItems', () => {
    const s = { type: 'object', properties: { n: { type: 'integer' }, v: { enum: ['BUILD', 'PARK'] }, xs: { type: 'array', minItems: 1, maxItems: 2 } } }
    expect(validateSchema({ n: 2, v: 'BUILD', xs: [1] }, s)).toEqual([])
    expect(validateSchema({ n: 2.5, v: 'MAYBE', xs: [] }, s)).toHaveLength(3)
    expect(validateSchema({ xs: [1, 2, 3] }, s)).toEqual(['$.xs: more than 2 items'])
  })

  it('reads JSON from a fence or from among other words', () => {
    expect(parseModelJson(FENCED_WITH_CHATTER)).toEqual({ claims: [{ text: 'A fact.', sources: ['S2'] }] })
    expect(() => parseModelJson(TRUNCATED)).toThrow(SyntaxError)
    expect(() => parseModelJson('')).toThrow('empty')
  })
})

describe('callModel', () => {
  it('sends the schema as Ollama format and returns the parsed answer in one call', async () => {
    const { client, calls } = scripted([GOOD])
    const r = await callModel(client, { prompt: 'Summarise', schema: CLAIMS_SCHEMA })
    expect(r.attempts).toBe(1)
    expect(r.repaired).toBe(false)
    expect(r.format).toBe('schema')
    expect(r.data).toEqual(JSON.parse(GOOD))
    expect(r.text).toBe(GOOD)
    expect(calls[0]!.opts.format).toEqual(CLAIMS_SCHEMA)
    expect(calls[0]!.opts.numCtx).toBe(4096)
  })

  it('repairs a truncated answer once, sending the answer and the problem back', async () => {
    const { client, calls } = scripted([TRUNCATED, GOOD])
    const r = await callModel(client, { prompt: 'Summarise', schema: CLAIMS_SCHEMA, label: 'Research summary' })
    expect(r.attempts).toBe(2)
    expect(r.repaired).toBe(true)
    expect(r.firstProblem).toMatch(/JSON/)
    expect(r.text).toBe(GOOD)
    const repair = calls[1]!.messages
    expect(repair[repair.length - 2]).toEqual({ role: 'assistant', content: TRUNCATED })
    expect(repair[repair.length - 1]!.content).toMatch(/could not be used/)
    expect(repair[repair.length - 1]!.content).toMatch(/"required":\["claims"\]/)
    expect(r.usage).toEqual({ promptTokens: 20, outputTokens: 10 })
  })

  it('repairs an answer of the wrong shape (validation failure)', async () => {
    const { client, calls } = scripted([WRONG_SHAPE, GOOD])
    const r = await callModel(client, { prompt: 'Summarise', schema: CLAIMS_SCHEMA })
    expect(r.repaired).toBe(true)
    expect(calls[1]!.messages.at(-1)!.content).toMatch(/\$\.claims\[0\]\.text: missing/)
  })

  it('applies the caller\'s own check as well', async () => {
    const atLeastOne = (d: any) => (d?.claims?.length ? null : 'no claims')
    const { client } = scripted(['{"claims":[]}', GOOD])
    const r = await callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA, validate: atLeastOne })
    expect(r.firstProblem).toBe('no claims')
    expect(r.repaired).toBe(true)
  })

  it('repairs at most once, then fails naming the step and the fix', async () => {
    const { client, calls } = scripted([TRUNCATED, TRUNCATED, GOOD])
    const err = await callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA, label: 'Research summary (market)' }).catch((e) => e)
    expect(err).toBeInstanceOf(ModelOutputError)
    expect(err.message).toMatch(/^Research summary \(market\): /)
    expect(err.message).toMatch(/A repair was tried/)
    expect(err.message).toMatch(/Settings/)
    expect(calls).toHaveLength(2)
  })

  it('makes no repair when told not to', async () => {
    const { client, calls } = scripted([TRUNCATED, GOOD])
    await expect(callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA, repairOnce: false })).rejects.toBeInstanceOf(ModelOutputError)
    expect(calls).toHaveLength(1)
  })

  it('falls back to JSON mode when Ollama refuses the schema, and still checks the shape', async () => {
    const { client, calls } = scripted([new OllamaHttpError(400, 'invalid format: schema not supported', 'old'), WRONG_SHAPE, GOOD])
    const r = await callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA })
    expect(calls.map((c) => c.opts.format === 'json' ? 'json' : typeof c.opts.format)).toEqual(['object', 'json', 'json'])
    expect(r.format).toBe('json')
    expect(r.repaired).toBe(true)
    expect(r.attempts).toBe(3)
  })

  it('does not retry other HTTP failures', async () => {
    const { client, calls } = scripted([new OllamaHttpError(404, 'model "x" not found', 'x'), GOOD])
    await expect(callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA })).rejects.toThrow(/404/)
    expect(calls).toHaveLength(1)
  })

  it('asks for plain JSON with json: true, and plain text with neither', async () => {
    const a = scripted(['{"ok":true}'])
    expect((await callModel(a.client, { prompt: 'p', json: true })).data).toEqual({ ok: true })
    expect(a.calls[0]!.opts.format).toBe('json')
    const b = scripted(['plain words'])
    const r = await callModel(b.client, { prompt: 'p' })
    expect(r).toMatchObject({ text: 'plain words', data: null, format: 'none' })
    expect(b.calls[0]!.opts.format).toBeUndefined()
  })

  it('uses a compact repair when resending the prompt would not fit the window', async () => {
    const long = 'x'.repeat(4096 * 4)
    const { client, calls } = scripted([TRUNCATED, GOOD])
    const r = await callModel(client, { prompt: long, schema: CLAIMS_SCHEMA })
    expect(r.contextTight).toBe(true)
    expect(calls[1]!.messages).toHaveLength(2)
    expect(calls[1]!.messages[1]!.content).not.toContain(long)
  })

  it('does not repair an empty answer', async () => {
    const { client, calls } = scripted(['', GOOD])
    await expect(callModel(client, { prompt: 'p', schema: CLAIMS_SCHEMA })).rejects.toThrow(/empty/)
    expect(calls).toHaveLength(1)
  })

  it('checks without JSON mode when only validate is given', async () => {
    const { client, calls } = scripted(['{"a":1}'])
    const r = await callModel(client, { prompt: 'p', validate: () => null })
    expect(calls[0]!.opts.format).toBeUndefined()
    expect(r.data).toEqual({ a: 1 })
  })

  it('refuses an empty prompt', async () => {
    const { client } = scripted([GOOD])
    await expect(callModel(client, { prompt: '  ', schema: CLAIMS_SCHEMA })).rejects.toThrow(/empty/)
  })
})

describe('sizeContext', () => {
  it('keeps one window, never above 4096, and reports when the answer has no room', () => {
    const small = [{ role: 'user' as const, content: 'x'.repeat(400) }]
    expect(sizeContext(small)).toEqual({ numCtx: 4096, estimatedTokens: 100, tight: false })
    expect(sizeContext(small, { numCtx: 16384 }).numCtx).toBe(4096)
    expect(sizeContext(small, { numCtx: 2048 }).numCtx).toBe(2048)
    expect(sizeContext([{ role: 'user', content: 'x'.repeat(12000) }]).tight).toBe(true)
    expect(sizeContext([{ role: 'user', content: 'x'.repeat(12000) }], { maxTokens: 700 }).tight).toBe(false)
  })
})

describe('the one model setting', () => {
  let home = ''
  afterEach(() => { vi.unstubAllGlobals(); if (home) rmSync(home, { recursive: true, force: true }) })

  it('falls back to POINTZERO_MODEL, then qwen2.5:7b, and keeps a saved choice', () => {
    home = mkdtempSync(join(tmpdir(), 'pz-model-'))
    expect(new ModelSetting(home, {}).view()).toEqual({ model: 'qwen2.5:7b', saved: null, fallback: 'qwen2.5:7b' })
    expect(new ModelSetting(home, { POINTZERO_MODEL: 'llama3.1:8b' }).resolve()).toBe('llama3.1:8b')
    const s = new ModelSetting(home, { POINTZERO_MODEL: 'llama3.1:8b' })
    s.save('qwen3:8b')
    expect(new ModelSetting(home, {}).resolve()).toBe('qwen3:8b')
    s.save('')
    expect(new ModelSetting(home, {}).saved()).toBeUndefined()
  })

  it('refuses a name that is not a model tag, and ignores a damaged file', () => {
    home = mkdtempSync(join(tmpdir(), 'pz-model-'))
    const s = new ModelSetting(home, {})
    expect(() => s.save('qwen 7b')).toThrow(/model name/)
    expect(() => s.save('"><script>')).toThrow(/model name/)
    writeFileSync(join(home, 'model.json'), '{not json')
    expect(new ModelSetting(home, {}).resolve()).toBe('qwen2.5:7b')
    writeFileSync(join(home, 'model.json'), '{"model":"bad name"}')
    expect(new ModelSetting(home, {}).resolve()).toBe('qwen2.5:7b')
  })

  it('OllamaClient asks for the Settings model on every call, and the default without one', async () => {
    const bodies: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      bodies.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ response: 'ok' }), { status: 200 })
    }))
    let chosen: string | undefined
    const client = new OllamaClient({ baseUrl: 'http://127.0.0.1:11434', model: () => chosen })
    const prev = process.env['POINTZERO_MODEL']
    delete process.env['POINTZERO_MODEL']
    try {
      await client.generate('a')
      chosen = 'qwen3:8b'
      await client.generate('b')
      await client.generate('c', { model: 'explicit:1b' })
    } finally { if (prev !== undefined) process.env['POINTZERO_MODEL'] = prev }
    expect(bodies.map((b) => b.model)).toEqual(['qwen2.5:7b', 'qwen3:8b', 'explicit:1b'])
  })

  it('chat() streams, sends format and collects the text and token counts', async () => {
    let body: any
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      body = JSON.parse(init.body)
      const lines = [
        { message: { content: '{"claims":' } },
        { message: { content: '[]}' } },
        { done: true, prompt_eval_count: 30, eval_count: 4 },
      ].map((l) => JSON.stringify(l)).join('\n')
      return new Response(lines, { status: 200 })
    }))
    const client = new OllamaClient({ baseUrl: 'http://127.0.0.1:11434', model: () => 'qwen3:8b' })
    const r = await client.chat([{ role: 'user', content: 'p' }], { format: CLAIMS_SCHEMA, numCtx: 9999 })
    expect(r).toEqual({ text: '{"claims":[]}', model: 'qwen3:8b', promptTokens: 30, outputTokens: 4 })
    expect(body).toMatchObject({ model: 'qwen3:8b', stream: true, format: CLAIMS_SCHEMA, options: { num_ctx: 4096 } })
  })

  it('chat() reports Ollama\'s error text with the status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'model "nope" not found' }), { status: 404 })))
    const client = new OllamaClient({ baseUrl: 'http://127.0.0.1:11434', model: 'nope' })
    const err = await client.chat([{ role: 'user', content: 'p' }]).catch((e) => e)
    expect(err).toBeInstanceOf(OllamaHttpError)
    expect(err.status).toBe(404)
    expect(err.message).toMatch(/not found/)
  })
})
