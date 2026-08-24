// Every query has to trace back to a number that is short. The previous
// version read about "UX Design" because it was a followed topic — pleasant,
// and it moved neither money goal.

import { describe, it, expect } from 'vitest'
import {
  buildResearchPlan, knowledgeQueries, opportunityQueries, splitPillarName, strategyPhrase,
  isResearchableSubject, summariseCoverage, summarisePillars, tradingQueries, ventureQueries,
} from '../researchGoals.js'

const cell = (over: Record<string, unknown> = {}) => ({
  strategy: 'failed_breakout_fade', regime: 'range_mean_reversion',
  sample_size: 92, expectancy_r: -0.31, max_dd_r: 32.7, ...over,
}) as any

const idea = (score: number, pillars: Record<string, number>, title = 'An idea') => ({
  id: `v${score}`, title, compositeScore: score, verdict: 'build',
  stage5: JSON.stringify({ pillars: Object.fromEntries(Object.entries(pillars).map(([k, v]) => [k, { score: v }])) }),
}) as any

describe('tradingQueries', () => {
  // This used to assert the query contained "failed breakout fade" and "range
  // mean reversion" verbatim. Both are internal enum names, and asking the web
  // for them is what produced ten rejections at 0-7% relevance in a live run:
  // the query has to be the setup as a trader would name it. The gap it came
  // from is still stated exactly, in `why`.
  it('asks about the worst cell as a trader would name it, not by its enum', () => {
    const [q] = tradingQueries([cell()])
    expect(q!.query).toMatch(/breakout/)
    expect(q!.query).not.toMatch(/failed_breakout_fade|range_mean_reversion/)
    expect(q!.why).toMatch(/0\.31R/)
    expect(q!.why).toMatch(/92 trades/)
    expect(q!.why).toMatch(/Failed breakout fade/)
  })

  it('asks about the losing regime on its own, without the setup name attached', () => {
    const q = tradingQueries([cell()]).find((x) => /range mean reversion/.test(x.query))
    expect(q).toBeTruthy()
    expect(q!.query).not.toMatch(/breakout/)
  })

  it('ignores cells with too little evidence to be a real result', () => {
    expect(tradingQueries([cell({ sample_size: 5 })])).toHaveLength(0)
  })

  it('raises drawdown separately, because it is a hard ceiling', () => {
    const qs = tradingQueries([cell()])
    const dd = qs.find((q) => /drawdown/i.test(q.query))
    expect(dd).toBeTruthy()
    expect(dd!.why).toMatch(/ceiling of 5R/)
  })

  it('asks how to improve the setup with the deepest record', () => {
    const qs = tradingQueries([
      cell(),
      cell({ strategy: 'momentum_breakout', regime: 'trend_expansion', sample_size: 400, expectancy_r: 0.1, max_dd_r: 1 }),
    ])
    const deep = qs.find((q) => /momentum breakout/.test(q.query))
    expect(deep!.why).toMatch(/400 trades/)
  })

  it('says nothing when there is no scorecard to speak from', () => {
    expect(tradingQueries([])).toHaveLength(0)
  })
})

describe('summarisePillars', () => {
  it('reads pillars out of stage5, weakest first', () => {
    const s = summarisePillars([
      idea(76, { Feasibility: 6, Desirability: 9, Defensibility: 5 }),
      idea(70, { Feasibility: 7, Desirability: 8, Defensibility: 4 }),
    ])
    expect(s[0]!.name).toBe('Defensibility')
    expect(s[0]!.average).toBe(4.5)
    expect(s[0]!.best).toBe(5)
  })

  it('survives ideas with no pillars at all', () => {
    expect(summarisePillars([{ id: 'x', title: 'bare' } as any])).toHaveLength(0)
  })
})

describe('ventureQueries', () => {
  const ideas = [
    idea(76, { Feasibility: 6, Desirability: 9, Defensibility: 5 }, 'Reinsurance Solution'),
    idea(70, { Feasibility: 7, Desirability: 8, Defensibility: 4 }),
  ]

  it('reads about the pillars that are holding the score down', () => {
    const qs = ventureQueries(ideas)
    expect(qs.some((q) => /moat|defensib/i.test(q.query))).toBe(true)
    expect(qs.find((q) => /moat|defensib/i.test(q.query))!.why).toMatch(/never beaten 5/)
  })

  it('leaves a strong pillar alone', () => {
    const qs = ventureQueries(ideas)
    expect(qs.some((q) => /validating demand/i.test(q.query))).toBe(false)   // Desirability averages 8.5
  })

  // The live plan asked for "improving willingnesstopay in a software venture".
  // The scorer invents pillar names, and a run-together word is unsearchable.
  it('never emits a run-together pillar name as a query', () => {
    const qs = ventureQueries([idea(60, { WillingnessToPay: 4 }), idea(58, { WillingnessToPay: 4 })])
    expect(qs.some((q) => /willingnesstopay/i.test(q.query))).toBe(false)
    // Still asks the question the pillar is about, in words a publisher uses.
    expect(qs.some((q) => /pric|pay/i.test(q.query))).toBe(true)
  })

  it('splits an unknown camel-case pillar into words', () => {
    expect(splitPillarName('WillingnessToPay')).toBe('willingness to pay')
    expect(splitPillarName('Time_To_Market')).toBe('time to market')
    expect(splitPillarName('Feasibility')).toBe('feasibility')
  })

  it('names the distance from the bar for the best idea so far', () => {
    const q = ventureQueries(ideas).find((x) => /Reinsurance/.test(x.query))
    expect(q!.why).toMatch(/76\/100/)
    expect(q!.why).toMatch(/9 points short/)
  })
})

describe('opportunityQueries', () => {
  it('always looks for a route to income', () => {
    expect(opportunityQueries([]).length).toBeGreaterThan(0)
    expect(opportunityQueries([]).every((q) => q.goal === 'opportunity')).toBe(true)
  })

  it('anchors to a domain the user already works in', () => {
    const qs = opportunityQueries(['Agentic AI'])
    expect(qs.some((q) => /agentic ai/i.test(q.query))).toBe(true)
  })
})

// ── The knowledge base as a research target ─────────────────────────────────
//
// The fourth goal. The other three read to improve trading, ideas and income;
// this one reads to make the library able to answer a question it currently
// cannot.

describe('summariseCoverage', () => {
  const NOW = new Date('2026-08-24T00:00:00Z')
  const doc = (tags: string[], daysAgo: number, id = `d${tags.join()}${daysAgo}`) => ({
    id, tags, updatedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
  })

  it('counts documents per subject, thinnest first', () => {
    const c = summariseCoverage([
      doc(['Agentic AI'], 1), doc(['Agentic AI'], 2), doc(['Agentic AI'], 3),
      doc(['Options'], 5),
    ], { now: NOW })
    expect(c[0]).toMatchObject({ subject: 'Options', documents: 1 })
    expect(c[1]).toMatchObject({ subject: 'Agentic AI', documents: 3 })
  })

  it('measures age from the newest document, not the oldest', () => {
    const c = summariseCoverage([doc(['Options'], 200), doc(['Options'], 4)], { now: NOW })
    expect(c[0]!.ageDays).toBe(4)
  })

  // Otherwise the loop researches the tags it applies to its own output, and
  // spends its reading on the subject "auto-research".
  it('ignores tags that describe filing rather than subject', () => {
    const c = summariseCoverage([doc(['auto-research', 'Knowledge base', 'Options'], 1)], { now: NOW })
    expect(c.map((x) => x.subject)).toEqual(['Options'])
  })

  // A document with no usable date is not a document added today. Rounding it
  // to zero would hide the whole subject from the staleness check.
  it('treats an undated subject as infinitely old rather than fresh', () => {
    const c = summariseCoverage([{ id: 'x', tags: ['Options'] }], { now: NOW })
    expect(c[0]!.ageDays).toBe(Number.POSITIVE_INFINITY)
  })

  // The live library tags documents by what they ARE as well as what they are
  // about: experiment-plan, one-pager, landing-page, build-kit. The first run
  // of this goal planned "experiment-plan explained in depth", which is the
  // loop reading about its own filing system.
  it('ignores a tag that names the document type rather than its subject', () => {
    const c = summariseCoverage([doc(['experiment-plan', 'landing-page', 'Claude Code'], 1)], { now: NOW })
    expect(c.map((x) => x.subject)).toEqual(['Claude Code'])
  })

  it('keeps a lowercase slug that the user actually follows', () => {
    const c = summariseCoverage([doc(['ai-agents'], 1)], { now: NOW, followed: ['ai-agents'] })
    expect(c.map((x) => x.subject)).toEqual(['ai-agents'])
  })
})

describe('isResearchableSubject', () => {
  it('accepts a subject written the way a person writes one', () => {
    expect(isResearchableSubject('Claude Code')).toBe(true)
    expect(isResearchableSubject('Options')).toBe(true)
  })

  it('rejects provenance, goal labels and artefact types alike', () => {
    for (const t of ['auto-research', 'Trading edge', 'one-pager', 'build-kit', 'text']) {
      expect(isResearchableSubject(t), t).toBe(false)
    }
  })

  it('rejects an unlisted lowercase slug on shape alone', () => {
    expect(isResearchableSubject('some-new-artefact-type')).toBe(false)
  })

  it('lets an explicitly followed topic override the shape rule', () => {
    expect(isResearchableSubject('some-new-artefact-type', ['some-new-artefact-type'])).toBe(true)
  })

  it('handles empty input', () => {
    expect(isResearchableSubject('')).toBe(false)
    expect(isResearchableSubject(null as any)).toBe(false)
  })
})

describe('knowledgeQueries', () => {
  const NOW = new Date('2026-08-24T00:00:00Z')
  const doc = (tags: string[], daysAgo: number, id = `d${tags.join()}${daysAgo}`) => ({
    id, tags, updatedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
  })

  it('names a subject the library holds too thinly to answer from', () => {
    const qs = knowledgeQueries([doc(['Options'], 1)], [], NOW)
    expect(qs.some((q) => /options/i.test(q.query))).toBe(true)
    expect(qs.find((q) => /options/i.test(q.query))!.why).toMatch(/1 document/)
  })

  it('raises a subject nothing has been added to in weeks', () => {
    const stale = [doc(['Options'], 90, 'a'), doc(['Options'], 95, 'b'), doc(['Options'], 99, 'c')]
    const q = knowledgeQueries(stale, [], NOW).find((x) => /what changed/i.test(x.query))
    expect(q).toBeTruthy()
    expect(q!.why).toMatch(/90 days ago/)
  })

  // Thin and stale are the same gap seen twice on a one-document subject, and
  // filing it twice would spend two of a run's four slots on it.
  it('does not call a thin subject stale as well', () => {
    const qs = knowledgeQueries([doc(['Options'], 400)], [], NOW)
    expect(qs.filter((q) => /what changed/i.test(q.query))).toHaveLength(0)
  })

  // The biggest hole leaves no trace in the tag counts: a subject with zero
  // documents has no tag to count, so counting alone can never find it.
  it('finds a followed subject with no documents at all', () => {
    const q = knowledgeQueries([doc(['Options'], 1)], ['Quantum computing'], NOW)
      .find((x) => /quantum/i.test(x.query))
    expect(q).toBeTruthy()
    expect(q!.why).toMatch(/no document/i)
  })

  // One at a time would wedge the goal permanently on any subject the web
  // cannot answer — it would be re-planned every run and never superseded.
  it('offers more than one empty subject, so an unanswerable one cannot stall it', () => {
    const qs = knowledgeQueries([], ['Alpha', 'Beta', 'Gamma', 'Delta'], NOW)
      .filter((q) => /introduction to/.test(q.query))
    expect(qs.length).toBeGreaterThan(1)
    expect(new Set(qs.map((q) => q.subject)).size).toBe(qs.length)
  })

  it('does not queue every followed subject at once', () => {
    const many = Array.from({ length: 22 }, (_, i) => `Subject ${i}`)
    const qs = knowledgeQueries([], many, NOW).filter((q) => /introduction to/.test(q.query))
    expect(qs.length).toBeLessThanOrEqual(3)
  })

  it('says nothing when the library is well covered and current', () => {
    const full = ['a', 'b', 'c', 'd'].map((id) => doc(['Options'], 2, id))
    expect(knowledgeQueries(full, ['Options'], NOW)).toHaveLength(0)
  })

  it('gives every query a subject short enough to be judged against', () => {
    const qs = knowledgeQueries([doc(['Options'], 1)], ['Quantum computing'], NOW)
    expect(qs.every((q) => q.subject.split(' ').length <= 4)).toBe(true)
  })
})

// ── Query vs subject ────────────────────────────────────────────────────────
//
// A live run asked "reducing maximum drawdown in intraday failed breakout fade
// trading", fetched ten articles and rejected all ten at 0-7% term overlap.
// No publisher writes "failed breakout fade", so no good article could contain
// enough of the question to survive being asked it.

describe('searchability', () => {
  it('translates an internal enum into words a publisher would use', () => {
    expect(strategyPhrase('orb')).toBe('opening range breakout')
    expect(strategyPhrase('failed_breakout_fade')).toBe('false breakout fade')
  })

  it('leaves a strategy that is already ordinary vocabulary alone', () => {
    expect(strategyPhrase('momentum_breakout')).toBe('momentum breakout')
  })

  it('never asks the web for the phrase that rejected ten good articles', () => {
    for (const q of tradingQueries([cell()])) {
      expect(q.query).not.toMatch(/failed breakout fade/i)
    }
  })

  it('keeps every query short enough for a search engine to answer', () => {
    const plan = buildResearchPlan({
      scorecard: [cell()],
      ventureItems: [idea(76, { Feasibility: 6, Defensibility: 5 }, 'A reinsurance lifecycle manager for mid-size carriers')],
      documents: [{ id: 'd', tags: ['Options'], updatedAt: new Date().toISOString() }],
      topics: ['Agentic AI'],
    })
    for (const g of plan) expect(g.query.split(' ').length).toBeLessThanOrEqual(7)
  })

  // The subject is what a kept article must be about. If it were as long as
  // the query, splitting them would have bought nothing.
  it('gives every goal a subject shorter than its query', () => {
    const plan = buildResearchPlan({
      scorecard: [cell()], ventureItems: [idea(76, { Feasibility: 6 })],
      documents: [], topics: ['Agentic AI'],
    })
    for (const g of plan) {
      expect(g.subject.trim().length).toBeGreaterThan(0)
      expect(g.subject.split(' ').length).toBeLessThanOrEqual(4)
    }
  })
})

// A fixed query goes barren: rejected URLs are remembered so they are not
// re-fetched, so the same query returning the same twenty results has nothing
// fresh by its second run. Two of four topics in the live run sat at fresh: 0.

describe('angles', () => {
  it('offers a gap more than one way in, so a barren query is not the end of it', () => {
    const qs = tradingQueries([cell()])
    const drawdown = qs.filter((q) => /drawdown/i.test(q.query))
    expect(drawdown.length).toBeGreaterThan(1)
    expect(new Set(drawdown.map((q) => q.query)).size).toBe(drawdown.length)
  })

  it('never repeats a query inside one plan', () => {
    const plan = buildResearchPlan({
      scorecard: [cell()], ventureItems: [idea(76, { Feasibility: 6 })],
      documents: [{ id: 'd', tags: ['Agentic AI'], updatedAt: new Date().toISOString() }],
      topics: ['Agentic AI'],
    })
    expect(new Set(plan.map((p) => p.query)).size).toBe(plan.length)
  })
})

describe('buildResearchPlan', () => {
  const inputs = (over: Record<string, unknown> = {}) => ({
    scorecard: [cell()],
    ventureItems: [idea(76, { Feasibility: 6, Defensibility: 5 })],
    documents: [{ id: 'd1', tags: ['Options'], updatedAt: new Date().toISOString() }],
    topics: ['Agentic AI'],
    ...over,
  }) as any

  it('interleaves the goals so one cannot crowd out the others', () => {
    const plan = buildResearchPlan(inputs())
    // A run searches four queries. All four goals must be represented in them,
    // or a goal with many angles would starve the others every single run.
    expect(new Set(plan.slice(0, 4).map((p) => p.goal)).size).toBe(4)
  })

  it('still plans for income when there is no history of any kind', () => {
    const plan = buildResearchPlan(inputs({ scorecard: [], ventureItems: [], documents: [] }))
    expect(plan.length).toBeGreaterThan(0)
    expect(plan.some((p) => p.goal === 'opportunity')).toBe(true)
  })

  it('gives every entry a stated reason', () => {
    expect(buildResearchPlan(inputs()).every((p) => p.why.trim().length > 20)).toBe(true)
  })
})
