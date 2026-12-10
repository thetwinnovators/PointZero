// Where to look and searches to run yourself: fixed sources, code-built searches, no client name.
import { describe, it, expect } from 'vitest'
import { whereToLook, searchesToRun, regionOf, SOURCE_DIRECTORY, addPlace, addedPlaces, removePlace } from '../whereToLook.js'
import { hypothesisRefs } from '../hypotheses.js'

const gym = {
  id: 'p', projectMode: 'client_discovery',
  clientProfile: { clientName: 'Fakefit Leisure', industry: 'Gyms and fitness', geography: 'England', problemYours: 'Fakefit Leisure members cancel in the first months and the front desk is swamped by booking calls.' },
  hypotheses: [
    { id: 'h1', statement: 'We believe that members cancel in the first 60 days because no routine fits their week.', status: 'assumed', risk: 'high', createdAt: '2026-12-01' },
    { id: 'h2', statement: 'We believe Fakefit Leisure front desk staff spend mornings answering booking calls.', status: 'assumed', risk: 'medium', createdAt: '2026-12-02' },
    { id: 'h3', statement: 'We believe pending drafts are ignored.', status: 'assumed', review: 'pending' },
    { id: 'h4', statement: 'We believe off-peak passes sell.', status: 'validated' },
  ],
}

describe('where to look', () => {
  it('only lists addresses from the fixed list, all https', () => {
    const keys = new Set(SOURCE_DIRECTORY.map((s) => s.url))
    for (const s of whereToLook(gym)) {
      expect(keys.has(s.url)).toBe(true)
      expect(s.url.startsWith('https://')).toBe(true)
    }
  })
  it('matches the region and the industry', () => {
    expect(regionOf(gym)).toBe('uk')
    const names = whereToLook(gym).map((s) => s.name)
    expect(names).toContain('Office for National Statistics')
    expect(names).toContain('Sport England')
    expect(names).toContain('Google Scholar')
    expect(names).not.toContain('US Census Bureau')
    expect(names.length).toBeLessThanOrEqual(6)
  })
  it('ranks the industry above words in the problem', () => {
    const names = whereToLook({ projectMode: 'client_discovery', clientProfile: { industry: 'Reinsurance', geography: 'United States', problemYours: 'The broker portal app is slow and hard to use on a website.' } }).map((s) => s.name)
    expect(names).toContain('Swiss Re Institute')
    expect(names).toContain('Insurance Information Institute')
    expect(names).not.toContain('W3C Web Accessibility Initiative')
  })
  it('drops hedges and generic words from searches', () => {
    const [first] = searchesToRun({ clientProfile: { industry: 'Reinsurance' }, hypotheses: [{ id: 'x', statement: "We believe the client's primary UX challenge is performance-related because brokers wait for quotes.", status: 'assumed', risk: 'high' }] })
    expect(first.query).not.toMatch(/primary|challenge/)
    expect(first.query).toContain('performance')
  })
  it('gives at least three searches with no hypotheses yet', () => {
    const runs = searchesToRun({ title: 'Fake telehealth reminders', problemStatement: 'Clinics lose money to missed appointments.' })
    expect(runs.length).toBeGreaterThanOrEqual(3)
  })
  it('falls back to international statistics when the country is unknown', () => {
    const names = whereToLook({ title: 'Idea', problemStatement: 'Small shops lose online orders at checkout.' }).map((s) => s.name)
    expect(names).toContain('OECD')
    expect(names).toContain('Baymard Institute')
  })
})

describe('searches to run yourself', () => {
  const runs = searchesToRun(gym)
  it('gives three to five, one per open high-priority hypothesis first', () => {
    expect(runs.length).toBeGreaterThanOrEqual(3)
    expect(runs.length).toBeLessThanOrEqual(5)
    const refs = hypothesisRefs(gym)
    expect(runs[0].checks).toBe(refs.get('h1'))
    expect(runs.some((r) => r.checks === refs.get('h3') || r.checks === refs.get('h4'))).toBe(false)
  })
  it('never puts the client name in a search', () => {
    for (const r of runs) expect(r.query.toLowerCase()).not.toContain('fakefit')
  })
  it('masks the name in what it shows when Anonymize is on', () => {
    const masked = searchesToRun({ ...gym, anonymize: { enabled: true, alias: 'the gym' } })
    for (const r of masked) expect(`${r.query} ${r.about}`.toLowerCase()).not.toContain('fakefit')
  })
  it('uses the industry and Boolean operators', () => {
    expect(runs[0].query).toContain('"Gyms and fitness"')
    expect(runs[0].query).toMatch(/ AND /)
    expect(runs.some((r) => r.query.includes('site:gov.uk'))).toBe(true)
  })
})

describe('sources you add to Where to look (2026-12-10)', () => {
  const now = new Date('2026-12-10T10:00:00Z')
  const me = { id: 'owner', name: 'Test User' }
  it('adds one as written, with who and when, and leaves the fixed list alone', () => {
    const before = whereToLook({ id: 'p1' })
    const it1 = addPlace({ id: 'p1' }, { name: ' Made-up Trade Body ', url: 'https://example.org/stats', why: 'Member surveys', kind: 'Trade body' }, now, me)
    expect(addedPlaces(it1)).toEqual([expect.objectContaining({ name: 'Made-up Trade Body', url: 'https://example.org/stats', why: 'Member surveys', kind: 'Trade body', at: now.toISOString(), by: { id: 'owner', name: 'Test User' } })])
    expect(whereToLook(it1)).toEqual(before)
  })
  it('refuses a missing name, a non-web link and a duplicate', () => {
    expect(() => addPlace({}, { name: '', url: 'https://example.org' }, now)).toThrow(/name/)
    expect(() => addPlace({}, { name: 'X', url: 'javascript:alert(1)' }, now)).toThrow(/http/)
    const one = addPlace({}, { name: 'X', url: 'https://example.org/' }, now)
    expect(() => addPlace(one, { name: 'Y', url: 'https://example.org/' }, now)).toThrow(/already/)
  })
  it('removes only the one you choose', () => {
    let it2 = addPlace({}, { name: 'A', url: 'https://a.example/' }, now)
    it2 = addPlace(it2, { name: 'B', url: 'https://b.example/' }, now)
    const [a] = addedPlaces(it2)
    expect(addedPlaces(removePlace(it2, a.id)).map((p) => p.name)).toEqual(['B'])
  })
})
