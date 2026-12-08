import { describe, it, expect } from 'vitest'
import { pillarRows, overallFreshness, whyNotBuild } from '../decision.js'
import { computeVerdict } from '../shared.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']
const item = (scores, evidence = {}) => ({
  stage5: { pillars: Object.fromEntries(NAMES.map((n, i) => [n, { score: scores[i], ...(evidence[n] ? { evidence: evidence[n] } : {}) }])) },
})
const mine = { id: 'u', source: 'user_discovery', claim: 'x' }
const web = (date) => ({ id: `w${date}`, source: 'web', confirmedAt: '2026-11-01', url: 'https://e.org', publishedDate: date })

describe('whyNotBuild', () => {
  it('is empty when the verdict is BUILD', () => {
    const it8 = item([8, 8, 8, 8, 8], { Desirability: [mine], Feasibility: [mine], Viability: [mine] })
    expect(computeVerdict(it8, { now: NOW }).verdict).toBe('BUILD')
    expect(whyNotBuild(it8, NOW)).toEqual([])
  })

  it('names the score, weak pillars, missing evidence and how many more pillars are needed', () => {
    const r = whyNotBuild(item([8, 3, 7, 6, 6], { Desirability: [mine] }), NOW)
    expect(r.map((x) => x.kind)).toEqual(['score', 'pillar', 'evidence'])
    expect(r[1].text).toBe('Feasibility scores 3/10; BUILD needs every pillar at 4 or more.')
    expect(r[2].text).toBe('Outside evidence for 1 of 5 pillars. Build also needs outside evidence on at least 3 of the 5 pillars, so 2 more. Missing on: Feasibility, Viability, Defensibility, Responsibility.')
  })

  it('names confirmed sources excluded for their age, and an incomplete scorecard', () => {
    const it2 = item([8, 8, 8, 8, null], { Desirability: [web('2014-01-01')], Feasibility: [web(null)] })
    const kinds = whyNotBuild(it2, NOW).map((x) => x.kind)
    expect(kinds).toEqual(['evidence', 'age', 'coverage'])
    expect(whyNotBuild(it2, NOW)[1].text).toMatch(/1 stale, 1 undated/)
  })
})

describe('pillar rows and freshness', () => {
  it('counts evidence by source, leaves out rejected items, and lists unmapped pillars', () => {
    const it3 = item([8, 8, 8, 8, 8], { Desirability: [mine, web('2026-01-01'), { id: 'd', source: 'llm', url: 'https://x.org' }, { id: 'r', source: 'llm', rejectedAt: 'now' }] })
    it3.stage5.pillars.Virality = { score: 9 }
    const rows = pillarRows(it3, NOW)
    expect(rows[0]).toMatchObject({ name: 'Desirability', weight: 25, counts: { discovery: 1, web: 1, drafts: 1 }, qualifying: true })
    expect(rows.at(-1)).toMatchObject({ name: 'Virality', mapped: false, weight: null })
    expect(overallFreshness(it3, NOW)).toMatchObject({ fresh: 1, undated: 1, drafts: 1, oldest: '2026-01-01T00:00:00.000Z' })
  })
})
