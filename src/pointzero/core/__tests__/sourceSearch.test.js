import { describe, it, expect } from 'vitest'
import { namesClient, currentSearches, parseSearches, withSearches, withoutSearches, searchRecord, searchProblem, addResearch, removeResearch, researchAdded } from '../sourceSearch.js'
import { projectPages } from '../researchSources.js'

// Fake data only.
const client = {
  id: 'p1', kind: 'client', title: 'Fake gym retention',
  clientProfile: { clientName: 'Fakefit Gyms', industry: 'Fitness clubs', problemYours: 'Members leave in the first three months.' },
  hypotheses: [
    { id: 'h1', statement: 'We believe new members leave because classes are full at peak times.', status: 'assumed', risk: 'high' },
    { id: 'h2', statement: 'We believe members want a mobile booking app.', status: 'assumed', risk: 'low' },
  ],
}

describe('the searches on Research sources', () => {
  it("finds the client's name, whole words only, case ignored", () => {
    expect(namesClient(client, 'fakefit gyms churn study')).toBe(true)
    expect(namesClient(client, 'fitness club churn study')).toBe(false)
  })

  it("uses PointZero's built searches until .0 drafts some", () => {
    const built = currentSearches(client)
    expect(built.by).toBe('pointzero')
    expect(built.list.length).toBeGreaterThan(0)
    const mine = currentSearches(withSearches(client, [{ query: 'gym churn first 90 days study', checks: 'H-01', about: 'x' }]))
    expect(mine.by).toBe('model')
    expect(mine.list.map((x) => x.query)).toEqual(['gym churn first 90 days study'])
    expect(currentSearches(withoutSearches(withSearches(client, mine.list))).by).toBe('pointzero')
  })

  it("drops a .0 search that names the client, keeps known labels and caps at five", () => {
    const raw = JSON.stringify({ searches: [
      { query: '"Fakefit Gyms" reviews', checks: 'H-01', about: 'a' },
      { query: 'gym peak time class capacity survey', checks: 'H1', about: 'b' },
      { query: 'gym peak time class capacity survey', checks: null, about: 'dup' },
      { query: 'fitness app booking adoption report', checks: 'H-09', about: 'c' },
      'health club membership churn statistics', 'q four four', 'q five five', 'q six six',
    ] })
    const r = parseSearches(raw, client)
    expect(r.dropped).toBe(1)
    expect(r.list).toHaveLength(5)
    expect(r.list.some((x) => /fakefit/i.test(x.query))).toBe(false)
    expect(r.list[0].checks).toBe('H-01')
    expect(r.list[1].checks).toBeNull()
  })

  it('says why when nothing usable came back', () => {
    expect(parseSearches('not json', client).problem).toMatch(/did not answer/)
    expect(parseSearches(JSON.stringify({ searches: [{ query: 'Fakefit Gyms news' }] }), client).problem).toMatch(/named the client/)
  })
})

describe(".0's web search", () => {
  const rec = searchRecord([
    { query: 'a', results: [{ url: 'https://example.org/one', title: 'One' }, { url: 'javascript:alert(1)', title: 'Bad' }], error: null },
    { query: 'b', results: [{ url: 'https://example.org/one/', title: 'Dup' }, { url: 'https://example.net/two', title: 'Two' }], error: null },
    { query: 'c', results: [], error: 'timeout' },
  ], new Date('2026-12-10T10:00:00Z'))

  it('keeps web pages only, once each, with the query that found them', () => {
    expect(rec.results.map((r) => r.url)).toEqual(['https://example.org/one', 'https://example.net/two'])
    expect(rec.queries[2]).toEqual({ query: 'c', count: 0, error: 'timeout' })
  })

  it('lists the pages under everything else the searches returned', () => {
    const { other } = projectPages({ ...client, sourceSearch: rec })
    expect(other.map((p) => p.url)).toEqual(['https://example.org/one', 'https://example.net/two'])
  })

  it('reports a search that failed everywhere', () => {
    expect(searchProblem({ sourceSearch: searchRecord([{ query: 'a', results: [], error: 'Search service offline' }]) })).toBe('Search service offline')
    expect(searchProblem({ sourceSearch: rec })).toBeNull()
  })
})

describe('research you add yourself', () => {
  it('is kept as written, with the hypothesis it backs, and never changes the hypothesis', () => {
    const next = addResearch(client, { claim: ' 40% of new members leave by month three. ', backs: 'h1', direction: 'weakens', url: 'https://example.org/report', date: '2026-01-05' }, new Date('2026-12-10T10:00:00Z'), { name: 'Sam' })
    const [r] = researchAdded(next)
    expect(r).toMatchObject({ claim: '40% of new members leave by month three.', backs: 'h1', direction: 'weakens', url: 'https://example.org/report', date: '2026-01-05', by: { name: 'Sam' } })
    expect(next.hypotheses).toBe(client.hypotheses)
    expect(researchAdded(removeResearch(next, r.id))).toEqual([])
  })

  it('refuses an empty finding or a link that is not a web address', () => {
    expect(() => addResearch(client, { claim: '  ' })).toThrow(/Describe/)
    expect(() => addResearch(client, { claim: 'x', url: 'javascript:alert(1)' })).toThrow(/http/)
  })

  it('drops a direction when no hypothesis is named', () => {
    expect(researchAdded(addResearch(client, { claim: 'x', direction: 'weakens' }))[0]).toMatchObject({ backs: null, direction: null })
  })
})
