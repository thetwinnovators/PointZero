// Freshness classification and BUILD gating by evidence age
// (PRD research update §3.4, tests §5.1 and §5.2).

import { describe, it, expect } from 'vitest'
import { classifyFreshness, evidenceQualifies, summariseEvidence, parseDate, monthsBefore } from '../freshness.js'
import { computeVerdict, computeCompositeScore } from '../shared.js'

const NOW = new Date('2026-12-01T12:00:00Z')
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString()

describe('classifyFreshness', () => {
  it('boundaries at 24 and 60 months', () => {
    expect(classifyFreshness(iso(2024, 12, 1), NOW)).toBe('fresh')       // exactly 24 months
    expect(classifyFreshness(iso(2024, 11, 30), NOW)).toBe('aging')      // a day past 24
    expect(classifyFreshness(iso(2021, 12, 2), NOW)).toBe('aging')       // inside 60
    expect(classifyFreshness(iso(2021, 11, 30), NOW)).toBe('stale')      // past 60
  })

  it('undated: missing, malformed, or impossibly in the future', () => {
    for (const v of [null, undefined, '', 'yesterday', 'not a date', iso(2027, 6, 1)]) {
      expect(classifyFreshness(v, NOW), String(v)).toBe('undated')
    }
  })

  it('reads SearXNG dates, which have no zone, as UTC', () => {
    expect(parseDate('2023-08-09T11:32:16').toISOString()).toBe('2023-08-09T11:32:16.000Z')
    expect(classifyFreshness('2023-08-09T11:32:16', NOW)).toBe('aging')
  })

  it('honours configured thresholds', () => {
    expect(classifyFreshness(iso(2025, 6, 1), NOW, { freshMonths: 12, agingMonths: 36 })).toBe('aging')
    expect(classifyFreshness(iso(2022, 6, 1), NOW, { freshMonths: 12, agingMonths: 36 })).toBe('stale')
  })

  it('month arithmetic clamps to the end of shorter months', () => {
    expect(monthsBefore(new Date('2026-03-31T00:00:00Z'), 1).toISOString()).toBe('2026-02-28T00:00:00.000Z')
  })
})

const web = (publishedDate, extra = {}) => ({ claim: 'c', source: 'web', url: 'https://example.org', publishedDate, confirmedAt: iso(2026, 11, 30), ...extra })

describe('evidenceQualifies', () => {
  it('confirmed fresh and aging web evidence counts; stale and undated do not', () => {
    expect(evidenceQualifies(web(iso(2026, 1, 1)), NOW)).toBe(true)
    expect(evidenceQualifies(web(iso(2023, 1, 1)), NOW)).toBe(true)
    expect(evidenceQualifies(web(iso(2019, 1, 1)), NOW)).toBe(false)
    expect(evidenceQualifies(web(null), NOW)).toBe(false)
  })

  it('an unconfirmed web item, or anything llm, never counts', () => {
    expect(evidenceQualifies(web(iso(2026, 1, 1), { confirmedAt: null }), NOW)).toBe(false)
    expect(evidenceQualifies({ claim: 'c', source: 'llm', publishedDate: iso(2026, 1, 1), confirmedAt: iso(2026, 11, 1) }, NOW)).toBe(false)
  })

  it('evergreen and override count only with a written reason', () => {
    expect(evidenceQualifies(web(iso(2015, 1, 1), { evergreen: { reason: 'The statute text has not changed since 2015.' } }), NOW)).toBe(true)
    expect(evidenceQualifies(web(null, { override: { reason: 'Primary source; date is on the printed copy.' } }), NOW)).toBe(true)
    expect(evidenceQualifies(web(iso(2015, 1, 1), { evergreen: { reason: '   ' } }), NOW)).toBe(false)
    expect(evidenceQualifies(web(iso(2015, 1, 1), { evergreen: true }), NOW)).toBe(false)
  })

  it('user discovery evidence counts as before', () => {
    expect(evidenceQualifies({ claim: 'ten interviews', source: 'user_discovery' }, NOW)).toBe(true)
  })
})

describe('summariseEvidence (RS-13)', () => {
  it('counts web items by freshness, finds the oldest, and counts drafts', () => {
    const s = summariseEvidence([
      web(iso(2026, 1, 1)), web(iso(2025, 6, 1)), web(iso(2022, 3, 1)), web(iso(2018, 5, 1)), web(null),
      { claim: 'draft', source: 'llm', url: 'https://x.org', publishedDate: null },
      { claim: 'interviews', source: 'user_discovery' },
    ], NOW)
    expect(s).toMatchObject({ fresh: 2, aging: 1, stale: 1, undated: 2, qualifying: 4, drafts: 1, oldest: iso(2018, 5, 1) })
  })
})

describe('BUILD gating by freshness (§5.2)', () => {
  const pillars = (evidence) => Object.fromEntries(
    ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility'].map((n, i) => [n, { score: 8, evidence: evidence[i] ?? [] }]))
  const verdict = (evidence) => {
    const p = pillars(evidence)
    return computeVerdict({ stage5: { pillars: p }, compositeScore: computeCompositeScore(p) }, { now: NOW })
  }

  it('stale-only evidence cannot unlock BUILD, and the rationale says why', () => {
    const v = verdict([[web(iso(2018, 1, 1))], [web(iso(2017, 1, 1))], [web(null)], [], []])
    expect(v.verdict).toBe('VALIDATE')
    expect(v.rationale).toContain('0% of pillars have qualifying')
    expect(v.rationale).toContain('2 stale, 1 undated')
  })

  it('confirmed fresh evidence on 60% of pillars unlocks BUILD', () => {
    const v = verdict([[web(iso(2026, 6, 1))], [web(iso(2025, 9, 1))], [web(iso(2023, 2, 1))], [], []])
    expect(v.verdict).toBe('BUILD')
    expect(v.rationale).toContain('60% of pillars backed by qualifying non-LLM evidence')
  })

  it('unconfirmed llm drafts on every pillar never count', () => {
    const draft = { claim: 'c', source: 'llm', url: 'https://x.org', publishedDate: iso(2026, 11, 1), confirmedAt: null }
    const v = verdict([[draft], [draft], [draft], [draft], [draft]])
    expect(v.verdict).toBe('VALIDATE')
    expect(v.rationale).toContain('0% of pillars')
  })

  it('a written override lets a stale source count', () => {
    const over = web(iso(2018, 1, 1), { override: { reason: 'Only published census of this population.' } })
    expect(verdict([[over], [web(iso(2026, 1, 1))], [web(iso(2026, 2, 1))], [], []]).verdict).toBe('BUILD')
  })

  it('thresholds on the project apply', () => {
    const p = pillars([[web(iso(2025, 1, 1))], [web(iso(2025, 1, 1))], [web(iso(2025, 1, 1))], [], []])
    const strict = computeVerdict({ stage5: { pillars: p }, compositeScore: 80, researchSettings: { freshMonths: 6, agingMonths: 12 } }, { now: NOW })
    expect(strict.verdict).toBe('VALIDATE')
  })
})
