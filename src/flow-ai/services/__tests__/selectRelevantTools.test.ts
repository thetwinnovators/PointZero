// The agent loop is allowed 15 steps and re-sends the system prompt on every
// one of them. The catalog used to list every connected tool with its full
// description, so the loop ran out of context long before it ran out of steps —
// and reported that as "the local model struggled, try a larger model".
//
// The ranking decides whether the agent can see the tool it needs, so it is
// tested directly rather than through the loop.

import { describe, it, expect } from 'vitest'
import { MAX_CATALOG_TOOLS, MAX_TOOL_DESC_CHARS, selectRelevantTools, shortDescription } from '../agentSystemPrompt.js'

const tool = (id: string, displayName: string, description = ''): any => ({
  id, displayName, description, toolName: id, riskLevel: 'read', integrationId: 'i1',
})

/** More tools than the cap, so filtering is actually exercised. */
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => tool(`t${i}`, `Tool ${i}`, `does thing ${i}`))

describe('selectRelevantTools', () => {
  it('leaves a small catalog completely alone', () => {
    const tools = many(5)
    const { listed, omitted } = selectRelevantTools(tools, 'anything')
    expect(listed).toEqual(tools)
    expect(omitted).toBe(0)
  })

  it('caps a large catalog', () => {
    const { listed, omitted } = selectRelevantTools(many(40), 'tool 3')
    expect(listed).toHaveLength(MAX_CATALOG_TOOLS)
    expect(omitted).toBe(40 - MAX_CATALOG_TOOLS)
  })

  it('surfaces the tool the request is about', () => {
    const tools = [...many(30), tool('buffer_post', 'Buffer Schedule Post', 'schedule a social post')]
    const { listed } = selectRelevantTools(tools, 'schedule a social post to buffer')
    expect(listed.map((t) => t.id)).toContain('buffer_post')
  })

  it('ranks a name match above a description match', () => {
    const tools = [
      ...many(30),
      tool('a', 'Unrelated', 'mentions telegram once in passing'),
      tool('b', 'Telegram Send', 'sends a message'),
    ]
    const ids = selectRelevantTools(tools, 'send a telegram message').listed.map((t) => t.id)
    expect(ids.indexOf('b')).toBeLessThan(ids.indexOf('a') === -1 ? Infinity : ids.indexOf('a'))
    expect(ids).toContain('b')
  })

  // The user picked these deliberately; a relevance score must not overrule that.
  it('always keeps pinned tools', () => {
    const tools = [...many(40), tool('pinned_one', 'Nothing Alike', 'totally unrelated')]
    const { listed } = selectRelevantTools(tools, 'schedule a social post', ['pinned_one'])
    expect(listed.map((t) => t.id)).toContain('pinned_one')
    expect(listed).toHaveLength(MAX_CATALOG_TOOLS)
  })

  // A near-empty catalog makes the agent claim it has no tools at all, which is
  // worse than listing some that turn out to be irrelevant.
  it('tops up rather than returning almost nothing when nothing matches', () => {
    const { listed } = selectRelevantTools(many(40), 'zzzzz qqqqq')
    expect(listed.length).toBeGreaterThanOrEqual(6)
  })

  it('handles an empty request without collapsing the catalog', () => {
    const { listed } = selectRelevantTools(many(40), '')
    expect(listed.length).toBeGreaterThanOrEqual(6)
  })

  // Re-ranking mid-run would reshuffle the prompt between steps for no reason.
  it('is stable across repeated calls with the same request', () => {
    const tools = many(40)
    const a = selectRelevantTools(tools, 'thing 7').listed.map((t) => t.id)
    const b = selectRelevantTools(tools, 'thing 7').listed.map((t) => t.id)
    expect(a).toEqual(b)
  })

  it('reports how many it left out, so the omission can be stated', () => {
    const { omitted } = selectRelevantTools(many(25), 'tool 1', ['t0'])
    expect(omitted).toBe(25 - MAX_CATALOG_TOOLS)
  })
})

// Capping the count was not enough on real data: 91 connected tools listed in
// full came to ~18,300 tokens (448% of the 4,096-token window), and 14 tools
// with full descriptions still came to ~5,800 (143%). Length has to be capped
// too, so the catalog is asserted in characters, not just entries.
describe('catalog size', () => {
  const verbose = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      tool(`t${i}`, `Tool ${i}`, 'A very long description. '.repeat(40)))

  it('keeps a full catalog small enough to leave room for steps', () => {
    const { listed } = selectRelevantTools(verbose(91), 'search my topics')
    const rendered = listed
      .map((t) => `- id: "${t.id}" | name: "${t.displayName}" | description: "${shortDescription(t.description)}" | risk: "read"`)
      .join('\n')
    // ~4 chars per token. Under a quarter of a 4,096-token window.
    expect(Math.round(rendered.length / 4)).toBeLessThan(1024)
  })

  it('truncates on a sentence where one is available', () => {
    // Must exceed the cap for truncation to engage at all — a short string is
    // returned untouched, which is what the previous version of this test
    // actually asserted by accident.
    const long = `Sends a message. ${'Then it does other things at some length. '.repeat(6)}`
    expect(long.length).toBeGreaterThan(MAX_TOOL_DESC_CHARS)
    expect(shortDescription(long)).toBe('Sends a message.')
  })

  it('leaves a short description untouched', () => {
    expect(shortDescription('Sends a message')).toBe('Sends a message')
  })

  it('cuts on a word boundary when there is no sentence end', () => {
    const out = shortDescription('word '.repeat(80))
    expect(out.length).toBeLessThanOrEqual(MAX_TOOL_DESC_CHARS + 1)
    expect(out.endsWith('…')).toBe(true)
    expect(out).not.toMatch(/wor…$/)   // not mid-word
  })
})
