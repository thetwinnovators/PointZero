// The ladder needs two INDEPENDENT source families to mature anything. These
// are the two: a repeated search (telemetry) and pain stated in an article
// (research). Their independence is the whole point — one source, however much
// data it carries, is what made the trading card permanently stuck.

import { describe, it, expect } from 'vitest'
import { MIN_SEARCH_REPEATS, MAX_PAIN_PER_ARTICLE, fromArticleComplaints, fromRepeatedSearches } from '../painSignals.js'
import { SOURCE_FAMILY } from '../../venture-intel/types.js'

describe('fromRepeatedSearches', () => {
  it('treats a repeated search as a need the answer did not meet', () => {
    const [s] = fromRepeatedSearches([{ query: 'claude code tutorial', count: 3 }])
    expect(s!.source).toBe('usage_pattern')
    expect(s!.raw).toMatch(/3 times/)
    expect(s!.types).toContain('workflow_friction')
  })

  it('ignores a search made only once', () => {
    expect(fromRepeatedSearches([{ query: 'claude code tutorial', count: MIN_SEARCH_REPEATS - 1 }])).toHaveLength(0)
  })

  // A repeated search for a restaurant is a real unmet need and none of
  // FlowAgent's business.
  it('ignores needs outside the priority areas', () => {
    expect(fromRepeatedSearches([{ query: 'best pizza near me', count: 9 }])).toHaveLength(0)
  })

  it('raises severity when a query keeps coming back', () => {
    expect(fromRepeatedSearches([{ query: 'claude code hooks', count: 2 }])[0]!.severity).toBe('low')
    expect(fromRepeatedSearches([{ query: 'claude code hooks', count: 6 }])[0]!.severity).toBe('medium')
  })

  it('keys on the query so the same need clusters over time', () => {
    const a = fromRepeatedSearches([{ query: 'Claude Code Hooks', count: 2 }])[0]!
    const b = fromRepeatedSearches([{ query: 'claude code hooks', count: 4 }])[0]!
    expect(a.sourceRef).toBe(b.sourceRef)
  })
})

describe('fromArticleComplaints', () => {
  const article = (text: string) => ({ url: 'https://e.com/a', title: 'Agentic AI in production', text })

  it('lifts a stated problem out of an article', () => {
    const [s] = fromArticleComplaints(article(
      'Teams struggle to see what an ai agent actually did after the fact, which makes debugging a large llm workflow slow and unpleasant work.',
    ))
    expect(s!.source).toBe('web_search')
    expect(s!.raw).toMatch(/struggle to see/)
    expect(s!.types).toContain('user_pain_point')
  })

  it('ignores a sentence with no difficulty in it', () => {
    expect(fromArticleComplaints(article(
      'An ai agent can call tools, read files and write code on your behalf across a long llm session.',
    ))).toHaveLength(0)
  })

  // A marker without a subject says nothing citable.
  it('ignores a complaint about something off-mission', () => {
    expect(fromArticleComplaints(article(
      'Travellers struggle with long airport queues during the summer holidays, which is frustrating for families.',
    ))).toHaveLength(0)
  })

  it('caps how much one opinionated article can contribute', () => {
    const gripe = 'Teams struggle to debug an ai agent because the llm output is hard to trace across a long prompt engineering session. '
    expect(fromArticleComplaints(article(gripe.repeat(6))).length).toBeLessThanOrEqual(MAX_PAIN_PER_ARTICLE)
  })

  it('cites the article, so a signal can be checked', () => {
    const [s] = fromArticleComplaints(article(
      'There is no easy way to audit what an ai agent did, and the lack of a trace makes an llm rollout risky.',
    ))
    expect(s!.sourceRef).toBe('https://e.com/a')
    expect((s!.metadata as any).title).toBe('Agentic AI in production')
  })
})

// The reason both exist.
describe('source independence', () => {
  it('the two sources belong to different families, so they can corroborate', () => {
    const search = fromRepeatedSearches([{ query: 'claude code tutorial', count: 3 }])[0]!
    const pain = fromArticleComplaints({
      url: 'https://e.com/a', title: 'Agentic AI',
      text: 'Teams struggle to debug an ai agent when the llm gives no trace of what it did during a long run.',
    })[0]!
    expect(SOURCE_FAMILY[search.source]).not.toBe(SOURCE_FAMILY[pain.source])
    expect(SOURCE_FAMILY[search.source]).toBe('telemetry')
    expect(SOURCE_FAMILY[pain.source]).toBe('research')
  })
})
