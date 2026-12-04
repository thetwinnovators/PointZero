import { describe, it, expect } from 'vitest'
import { researchSources, sourceKey } from '../researchSources.js'
import { listSources, respond } from '../copilot/engine.js'

const ev = (o) => ({ id: Math.random().toString(36).slice(2), claim: 'c', source: 'llm', confirmedAt: null, ...o })
const item = {
  id: 's1',
  stage5: {
    pillars: {
      Desirability: { score: 6, evidence: [
        ev({ url: 'https://a.com/x', title: 'A report', domain: 'a.com', publishedDate: '2026-01-02' }),
        ev({ url: 'https://a.com/x#part', title: 'A report' }),
        ev({ url: 'javascript:alert(1)', title: 'bad' }),
        { id: 'mine', source: 'user_discovery', claim: 'interview', url: 'https://me.com' },
      ] },
      Viability: { score: 5, evidence: [
        ev({ url: 'https://a.com/x/', source: 'web', confirmedAt: '2026-02-01' }),
        ev({ url: 'https://b.org/y', title: 'B', rejectedAt: '2026-02-02' }),
      ] },
    },
  },
  researchRaw: {
    r1: { queries: [
      { pillar: 'Desirability', query: 'gym churn', response: { results: [{ url: 'https://a.com/x', title: 'dup' }, { url: 'https://c.net/z', title: 'C' }, { url: 'data:text/html,x' }] } },
      { pillar: 'Viability', query: 'gym price', response: { results: [{ url: 'https://c.net/z', title: 'C' }] } },
    ] },
  },
  researchRuns: [{ id: 'r1' }],
}

describe('researchSources', () => {
  it('lists each cited address once, with its pillars, claims and best status', () => {
    const { cited } = researchSources(item)
    expect(cited.map((s) => s.url)).toEqual(['https://a.com/x', 'https://b.org/y'])
    expect(cited[0]).toMatchObject({ pillars: ['Desirability', 'Viability'], claims: 3, status: 'confirmed', publishedDate: '2026-01-02' })
    expect(cited[1].status).toBe('rejected')
  })
  it('adds search results no claim cites, merged across queries; skips non-web addresses and own evidence', () => {
    const { searched, runs } = researchSources(item)
    expect(searched).toEqual([{ url: 'https://c.net/z', title: 'C', domain: 'c.net', pillars: ['Desirability', 'Viability'], queries: ['gym churn', 'gym price'] }])
    expect(runs).toBe(1)
  })
  it('sourceKey drops fragments and trailing slashes, refuses other schemes', () => {
    expect(sourceKey('https://a.com/x/#y')).toBe(sourceKey('https://a.com/x'))
    expect(sourceKey('javascript:alert(1)')).toBeNull()
  })
  it('is empty for a project with no research', () => {
    expect(researchSources({})).toEqual({ cited: [], searched: [], runs: 0 })
  })
})

describe('Agent .0 and sources', () => {
  const chat = async function* () { yield 'model answer' }
  it('answers a sources question from the project, with every address, never the model', async () => {
    const out = await respond({ text: 'Where can I see research sources?', item, chat })
    expect(out.source).toBe('project')
    expect(out.links.map((l) => l.url)).toEqual(['https://a.com/x', 'https://b.org/y', 'https://c.net/z'])
    expect(out.refs).toEqual(['decide.sources.list'])
  })
  it('/sources does the same', async () => {
    const out = await respond({ text: '/sources', item, chat })
    expect(out.links).toHaveLength(3)
  })
  it('leaves actions on sources to the model', async () => {
    const out = await respond({ text: 'How do I confirm a source?', item, chat })
    expect(out.links).toBeUndefined()
  })
  it('in a client project, lists public sources and the Links field', () => {
    const client = {
      id: 'c', projectMode: 'client_discovery',
      clientProfile: { clientName: 'X', links: 'site https://x.com and https://x.com/report.' },
      hypotheses: [
        { statement: 'Churn peaks in March', basis: { kind: 'public', source: { name: 'Gym survey https://stats.org/gyms', date: '2025-05-01' } } },
        { statement: 'Owners want data', basis: { kind: 'client', source: null } },
      ],
      businessModel: [{ text: 'Prices', basis: { kind: 'public', source: { name: 'Annual report 2025', date: null } } }],
    }
    const out = listSources(client)
    expect(out.links.map((l) => [l.url, l.title])).toEqual([
      ['https://x.com', 'x.com'], ['https://x.com/report', 'x.com'],
      ['https://stats.org/gyms', 'Gym survey'], ['', 'Annual report 2025'],
    ])
    expect(out.links[2].meta).toBe('Public source · 2025-05-01 · Churn peaks in March')
  })
  it('says how to get sources when no research has run', () => {
    const out = listSources({ id: 'x', stage5: { pillars: {} } })
    expect(out.text).toMatch(/No web research has run/)
    expect(out.links).toBeUndefined()
  })
})
