import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { callModel, ModelOutputError } from '../callModel.js'
import { validateSchema, parseModelJson } from '../schema.js'
import { STAGE_SCHEMAS } from '../../../core/stages/schemas.js'
import { callStage } from '../../../core/stageCall.js'
import { extractStage1 } from '../../../core/stages/stage1ProblemDecon.js'
import { extractStage2 } from '../../../core/stages/stage2PainPoints.js'
import { extractStage6 } from '../../../core/stages/stage6Report.js'
import { buildStageMessages } from '../../../core/prompts.js'

const here = dirname(fileURLToPath(import.meta.url))
const raw = (n) => readFileSync(join(here, '../../../core/__tests__/fixtures/stage-raw', `stage${n}.txt`), 'utf8')

/** A transport that answers from a script and records what it was asked. */
function scripted(answers) {
  const calls = []
  const chat = vi.fn(async (messages, opts) => {
    calls.push({ messages, opts })
    const a = answers.shift()
    if (a && typeof a === 'object') { if (opts.meta) opts.meta.httpStatus = a.status; return '' }
    return a ?? ''
  })
  return { chat, calls }
}

const SCHEMA = { type: 'object', required: ['ok'], properties: { ok: { type: 'boolean' } } }

describe('schema checks (the same answers as the server checker)', () => {
  it('names what is missing or of the wrong type', () => {
    const claims = { type: 'object', required: ['claims'], properties: { claims: { type: 'array', items: { type: 'object', required: ['text', 'sources'], properties: { text: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } } } } } }
    expect(validateSchema({ claims: [{ text: 'a', sources: ['S1'] }] }, claims)).toEqual([])
    expect(validateSchema({ claims: [{ claim: 'a', source: 'S1' }] }, claims)).toEqual(['$.claims[0].text: missing', '$.claims[0].sources: missing'])
    expect(validateSchema({ claims: 'x' }, claims)).toEqual(['$.claims: expected array, got string'])
    const s = { type: 'object', properties: { n: { type: 'integer' }, v: { enum: ['BUILD', 'PARK'] }, xs: { type: 'array', minItems: 1, maxItems: 2 } } }
    expect(validateSchema({ n: 2.5, v: 'MAYBE', xs: [] }, s)).toHaveLength(3)
    expect(validateSchema({ xs: [1, 2, 3] }, s)).toEqual(['$.xs: more than 2 items'])
  })

  it('reads JSON from a fence or from among other words', () => {
    expect(parseModelJson('Here:\n```json\n{"ok":true}\n```\nDone.')).toEqual({ ok: true })
    expect(() => parseModelJson('{"ok":')).toThrow(SyntaxError)
  })

  it('the recorded stage 1 and stage 6 answers fit their schemas', () => {
    expect(validateSchema(extractStage1(raw(1)).data, STAGE_SCHEMAS.stage1)).toEqual([])
    expect(validateSchema(extractStage6(raw(6)).data, STAGE_SCHEMAS.stage6)).toEqual([])
  })
})

describe('callModel (browser)', () => {
  it('sends the schema as format and returns the parsed answer in one call', async () => {
    const { chat, calls } = scripted(['{"ok":true}'])
    const r = await callModel({ prompt: 'p', schema: SCHEMA, chat })
    expect(r).toMatchObject({ data: { ok: true }, attempts: 1, repaired: false, format: 'schema' })
    expect(calls[0].opts.format).toEqual(SCHEMA)
    expect(calls[0].opts.num_ctx).toBe(4096)
  })

  it('repairs once: the answer and the problem go back, the repaired answer is used', async () => {
    const { chat, calls } = scripted(['{"ok":', '{"ok":true}'])
    const r = await callModel({ messages: [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], schema: SCHEMA, chat })
    expect(r).toMatchObject({ data: { ok: true }, attempts: 2, repaired: true })
    expect(calls[1].messages.slice(0, 3)).toEqual([{ role: 'system', content: 's' }, { role: 'user', content: 'u' }, { role: 'assistant', content: '{"ok":' }])
    expect(calls[1].messages[3].content).toMatch(/could not be used/)
  })

  it('fails after one repair with both answers on the error', async () => {
    const { chat, calls } = scripted(['nope', '{"ok":"yes"}', '{"ok":true}'])
    const err = await callModel({ prompt: 'p', schema: SCHEMA, chat, label: 'Stage 1: Problem Deconstruction' }).catch((e) => e)
    expect(err).toBeInstanceOf(ModelOutputError)
    expect(err.message).toMatch(/^Stage 1: Problem Deconstruction: .*\$\.ok: expected boolean/)
    expect(err.firstText).toBe('nope')
    expect(err.text).toBe('{"ok":"yes"}')
    expect(calls).toHaveLength(2)
  })

  it('does not repair an empty answer (Ollama off or all thinking)', async () => {
    const { chat, calls } = scripted([''])
    await expect(callModel({ prompt: 'p', schema: SCHEMA, chat })).rejects.toBeInstanceOf(ModelOutputError)
    expect(calls).toHaveLength(1)
  })

  it('falls back to JSON mode when Ollama refuses the schema', async () => {
    const { chat, calls } = scripted([{ status: 400 }, '{"ok":true}'])
    const r = await callModel({ prompt: 'p', schema: SCHEMA, chat })
    expect(calls.map((c) => typeof c.opts.format)).toEqual(['object', 'string'])
    expect(calls[1].opts.format).toBe('json')
    expect(r.format).toBe('json')
  })

  it('a stopped Ollama (no status) is not retried with JSON mode', async () => {
    const { chat, calls } = scripted([''])
    await expect(callModel({ prompt: 'p', schema: SCHEMA, chat })).rejects.toThrow(/empty/)
    expect(calls).toHaveLength(1)
  })
})

describe('an analysis stage through the layer', () => {
  const item = { title: 'Garden plots', problemStatement: 'Residents wait years for a plot.' }

  it('stage 1 asks with its schema and keeps the parser\'s shape', async () => {
    const { chat, calls } = scripted([raw(1)])
    const r = await callStage({ n: 1, key: 'stage1', label: 'Problem Deconstruction', extract: extractStage1, messages: buildStageMessages(1, item, {}), chat })
    expect(calls[0].opts.format).toEqual(STAGE_SCHEMAS.stage1)
    expect(r).toEqual({ rawText: raw(1).trim(), attempts: 1, repaired: false })
    expect(extractStage1(r.rawText).status).toBe('success')
  })

  it('a stage 2 answer with too few items is repaired once; a good repair is kept', async () => {
    const good = JSON.stringify([...JSON.parse(raw(2)), { id: 'pp_6', title: 'No notice of free plots', description: 'd', severity: 'significant', category: 'time', affectedPersona: 'p' }])
    const { chat, calls } = scripted([raw(2), good])
    const r = await callStage({ n: 2, key: 'stage2', label: 'Pain Point Map', extract: extractStage2, messages: buildStageMessages(2, item, {}), chat })
    expect(calls[0].opts.format).toBeUndefined()          // an array stage: no format, as before
    expect(calls[1].messages.at(-1).content).toMatch(/number of items/)
    expect(r.repaired).toBe(true)
    expect(extractStage2(r.rawText).status).toBe('success')
  })

  it('when the repair is no better, the first answer is kept (the stage reports its status as before)', async () => {
    const { chat } = scripted([raw(2), 'not json at all'])
    const r = await callStage({ n: 2, key: 'stage2', label: 'Pain Point Map', extract: extractStage2, messages: buildStageMessages(2, item, {}), chat })
    expect(r).toMatchObject({ rawText: raw(2), repaired: false, attempts: 2 })
    expect(extractStage2(r.rawText).status).toBe('model-incomplete')
  })

  it('an empty answer comes back empty, for the runner to report', async () => {
    const { chat } = scripted([''])
    const r = await callStage({ n: 3, key: 'stage3', label: 'Solution Concepts', extract: () => ({ status: 'parse-failed' }), messages: [{ role: 'user', content: 'u' }], chat })
    expect(r.rawText).toBe('')
  })
})

describe('streamChat tells callModel a refused call\'s status', () => {
  beforeEach(() => vi.unstubAllGlobals())
  it('sets meta.httpStatus', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400 })))
    const { streamChat } = await import('../ollama.js')
    const meta = {}
    const chunks = []
    for await (const c of streamChat([{ role: 'user', content: 'u' }], { meta, format: SCHEMA })) chunks.push(c)
    expect(chunks).toEqual([])
    expect(meta.httpStatus).toBe(400)
  })
})
