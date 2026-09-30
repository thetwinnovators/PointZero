/**
 * Reading a model's answer, and knowing what a model can do.
 *
 * `extractJson` is the piece every phase depends on and the one most likely to
 * be quietly wrong, because a lenient version passes on the happy path and then
 * takes the closing brace out of a trailing sentence. So the tests are mostly
 * the shapes a model actually emits around the object it was asked for.
 *
 * The router tests check the *wording* of the capability warnings, not just
 * that some warning exists. Spec §3 requires the user be told that visual
 * critique is unavailable and quality will suffer; a warning that says
 * "capability mismatch" would satisfy a weaker test and help nobody.
 */
import { describe, it, expect } from 'vitest'
import { z } from 'zod'
import { extractJson, askForJson, ModelOutputError, type ModelProvider } from '../provider.js'
import { createModelRouter } from '../router.js'
import type { ProviderCapabilities } from '../provider.js'

function fakeProvider(replies: string[], caps: Partial<Record<string, ProviderCapabilities>> = {}): ModelProvider & { calls: number } {
  let i = 0
  return {
    id: 'fake',
    calls: 0,
    async chat() {
      const text = replies[Math.min(i, replies.length - 1)] ?? ''
      i++
      ;(this as any).calls = i
      return { text, model: 'fake-model', ms: 1 }
    },
    async chatWithTools() {
      return { text: '', model: 'fake-model', ms: 1, toolCalls: [] }
    },
    async capabilities(model) {
      return caps[model] ?? { tools: false, vision: false, source: 'unknown' }
    },
    async available() { return true },
  }
}

describe('extractJson', () => {
  it('reads a bare object', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
  })

  it('reads one inside a fenced block', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(extractJson('```\n{"a":1}\n```')).toEqual({ a: 1 })
  })

  it('reads one with prose either side', () => {
    expect(extractJson('Sure! Here is the object:\n{"a":1}\nLet me know if you need changes.')).toEqual({ a: 1 })
  })

  it('does not stop at a brace inside a string', () => {
    expect(extractJson('{"a":"} not the end","b":2}')).toEqual({ a: '} not the end', b: 2 })
  })

  it('does not stop at a brace inside an escaped quote', () => {
    expect(extractJson('{"a":"say \\"}\\" now","b":2}')).toEqual({ a: 'say "}" now', b: 2 })
  })

  it('handles nesting rather than taking the first closing brace', () => {
    expect(extractJson('{"a":{"b":{"c":1}},"d":2}')).toEqual({ a: { b: { c: 1 } }, d: 2 })
  })

  it('reads an array too', () => {
    expect(extractJson('[1,2,3]')).toEqual([1, 2, 3])
  })

  it('says what went wrong rather than returning an empty object', () => {
    expect(() => extractJson('')).toThrow(/returned nothing/)
    expect(() => extractJson('I cannot help with that.')).toThrow(/no JSON object/)
    expect(() => extractJson('{"a":1')).toThrow(/never closed/)
    expect(() => extractJson('{"a":}')).toThrow(/did not parse/)
  })
})

describe('askForJson', () => {
  const schema = z.object({ name: z.string(), n: z.number() })

  it('returns a valid answer first time', async () => {
    const p = fakeProvider(['{"name":"x","n":1}'])
    const { value, model } = await askForJson(p, [], schema)
    expect(value).toEqual({ name: 'x', n: 1 })
    expect(model).toBe('fake-model')
  })

  it('retries once, showing the model its own failure', async () => {
    const p = fakeProvider(['not json at all', '{"name":"x","n":2}'])
    const { value } = await askForJson(p, [{ role: 'user', content: 'go' }], schema)
    expect(value).toEqual({ name: 'x', n: 2 })
    expect(p.calls).toBe(2)
  })

  it('gives up after two attempts rather than looping', async () => {
    const p = fakeProvider(['nope', 'still nope'])
    await expect(askForJson(p, [], schema)).rejects.toThrow(ModelOutputError)
    expect(p.calls).toBe(2)
  })

  it('reports which field was wrong, not just that it failed', async () => {
    const p = fakeProvider(['{"name":"x"}', '{"name":"x"}'])
    await expect(askForJson(p, [], schema)).rejects.toThrow(/n:/)
  })
})

describe('capability checks', () => {
  const providers = (caps: Record<string, ProviderCapabilities>) => ({ ollama: fakeProvider([], caps) })
  const roles = {
    planner: { provider: 'ollama', model: 'planner-model' },
    designer: { provider: 'ollama', model: 'planner-model' },
    coder: { provider: 'ollama', model: 'coder-model' },
    critic: { provider: 'ollama', model: 'critic-model' },
  }

  it('passes when every role has what it needs', async () => {
    const router = createModelRouter({
      providers: providers({
        'planner-model': { tools: false, vision: false, source: 'reported' },
        'coder-model': { tools: true, vision: false, source: 'reported' },
        'critic-model': { tools: false, vision: true, source: 'reported' },
      }),
      defaults: roles,
    })
    const reports = await router.check()
    expect(reports.flatMap((r) => r.problems)).toEqual([])
    expect(router.warning(reports)).toBeNull()
  })

  it('says visual critique is unavailable, in the words the user needs', async () => {
    const router = createModelRouter({
      providers: providers({
        'planner-model': { tools: false, vision: false, source: 'reported' },
        'coder-model': { tools: true, vision: false, source: 'reported' },
        'critic-model': { tools: false, vision: false, source: 'reported' },
      }),
      defaults: roles,
    })
    const warning = router.warning(await router.check())
    expect(warning).toMatch(/Visual critique unavailable/)
    expect(warning).toMatch(/does not accept images/)
    expect(warning).toMatch(/quality will be significantly lower/i)
  })

  it('says the coder cannot touch the workspace without tool calling', async () => {
    const router = createModelRouter({
      providers: providers({
        'planner-model': { tools: false, vision: false, source: 'reported' },
        'coder-model': { tools: false, vision: false, source: 'reported' },
        'critic-model': { tools: false, vision: true, source: 'reported' },
      }),
      defaults: roles,
    })
    const warning = router.warning(await router.check())
    expect(warning).toMatch(/does not support tool calling/)
  })

  it('distinguishes "it said no" from "we could not ask"', async () => {
    const router = createModelRouter({ providers: providers({}), defaults: roles })
    const reports = await router.check()
    expect(reports.every((r) => r.capabilities.source === 'unknown')).toBe(true)
    expect(router.warning(reports)).toMatch(/Could not confirm/)
  })

  it('reports a provider that is not configured at all', async () => {
    const router = createModelRouter({
      providers: {},
      defaults: { ...roles, planner: { provider: 'anthropic', model: 'claude' } },
    })
    const reports = await router.check()
    expect(reports.find((r) => r.role === 'planner')?.problems[0]).toMatch(/'anthropic' is not configured/)
  })
})
