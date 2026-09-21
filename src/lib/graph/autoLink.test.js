// Relating documents to topics nobody filed them under.
//
// Every case here uses a title from the real knowledge base this was written
// against — 411 of 427 documents with no edge, beside topics like "Claude",
// "MCP — Model Context Protocol" and "AI Agents". The ones that must NOT link
// matter more than the ones that must: a wrong edge is worse than a missing
// one, because a missing edge looks like what it is and a wrong one looks like
// a fact somebody established.

import { describe, it, expect } from 'vitest'
import { suggestTopicLinks, topicTerms } from './autoLink.js'

const topic = (id, label) => ({ id, label, type: 'topic' })
const doc = (id, label, summary = '') => ({ id, label, summary, type: 'document' })

const TOPICS = [
  topic('t-claude', 'Claude'),
  topic('t-mcp', 'MCP — Model Context Protocol'),
  topic('t-agents', 'AI Agents'),
  topic('t-js', 'Javascript'),
  topic('t-ux', 'UX Design'),
]

const linksFor = (d, edges = []) =>
  suggestTopicLinks([...TOPICS, d], edges).map((e) => e.to)

describe('what a topic name means', () => {
  it('takes the whole label and each punctuated segment', () => {
    const t = topicTerms('MCP — Model Context Protocol')
    expect(t).toContain('mcp')
    expect(t).toContain('model context protocol')
  })

  it('keeps an acronym even though it is short', () => {
    expect(topicTerms('MCP — Model Context Protocol')).toContain('mcp')
  })

  // The rule the whole module rests on. Splitting "AI Agents" into "ai" is how
  // an insurance briefing gets filed under agentic AI.
  it('never reduces a multi-word topic to one of its words', () => {
    const t = topicTerms('AI Agents')
    expect(t).toContain('ai agents')
    expect(t).not.toContain('ai')
    expect(t).not.toContain('agents')
  })
})

describe('documents that should link', () => {
  it('links on a topic named in the title', () => {
    expect(linksFor(doc('d1', 'How to Make Money With Claude AI (Real Paths) | Designesh')))
      .toEqual(['t-claude'])
  })

  it('links on an acronym in the title', () => {
    expect(linksFor(doc('d2', 'Building an MCP server in an afternoon'))).toContain('t-mcp')
  })

  it('links on the long form of the same topic', () => {
    expect(linksFor(doc('d3', 'A tour of the Model Context Protocol'))).toContain('t-mcp')
  })

  it('links on a long phrase in the excerpt alone', () => {
    expect(linksFor(doc('d4', 'Notes from Tuesday', 'Most of the session was about Javascript tooling.')))
      .toContain('t-js')
  })
})

describe('documents that must not link', () => {
  // All four are real titles from the knowledge base. None of them is about
  // any topic in it, and all four stayed unconnected — correctly.
  it.each([
    'Boost Insurance Profitability with AI & Cloud Solutions',
    'Commercial Insurance Solutions for Pricing & Mitigating Risk',
    'Aon Names Amanda Lyons CEO of Reinsurance Solutions Limited in Bermuda',
    'Key forces shaping growth in the LATAM reinsurance market',
  ])('leaves %s alone', (title) => {
    expect(linksFor(doc('d', title))).toEqual([])
  })

  it('does not match a word that merely contains the topic name', () => {
    // `Claude` must not be found inside `Claudette`, the way a substring test
    // elsewhere found `Da` inside `Data`.
    expect(linksFor(doc('d5', 'An interview with Claudette Moreau'))).toEqual([])
  })

  it('does not link on a short word found only in the excerpt', () => {
    // Five characters is the floor for an excerpt match; a passing mention of
    // a short name is not what a document is about.
    expect(linksFor(doc('d6', 'Weekly roundup', 'brief note on MCP at the end'))).toEqual([])
  })

  it('leaves a document somebody already filed exactly as they filed it', () => {
    const d = doc('d7', 'Everything about Claude and Javascript')
    const existing = [{ from: 'd7', to: 't-ux', kind: 'covers', weight: 0.6 }]
    expect(suggestTopicLinks([...TOPICS, d], existing)).toEqual([])
  })

  it('says nothing when there are no topics to say it about', () => {
    expect(suggestTopicLinks([doc('d8', 'About Claude')], [])).toEqual([])
  })
})

describe('what a suggested edge claims', () => {
  const [edge] = suggestTopicLinks([...TOPICS, doc('d9', 'Claude for beginners')], [])

  it('is marked as inferred, not as something somebody decided', () => {
    expect(edge.kind).toBe('suggested')
    expect(edge.suggested).toBe(true)
  })

  it('weighs less than a curated relation', () => {
    // Explicit relations in buildGraph default to 0.5, and `covers` is 0.6.
    expect(edge.weight).toBeLessThan(0.5)
  })

  it('cites the document it came from', () => {
    expect(edge.evidence).toEqual(['d9'])
  })

  it('caps how many topics one document can claim', () => {
    const busy = doc('d10', 'Claude, MCP, Javascript, UX Design and AI Agents together')
    expect(suggestTopicLinks([...TOPICS, busy], []).length).toBeLessThanOrEqual(3)
  })
})
