// Every query has to trace back to a number that is short. The previous
// version read about "UX Design" because it was a followed topic — pleasant,
// and it moved neither money goal.

import { describe, it, expect } from 'vitest'
import {
  buildResearchPlan, opportunityQueries, splitPillarName, summarisePillars, tradingQueries, ventureQueries,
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
  it('asks about the worst cell by name, not day trading in general', () => {
    const [q] = tradingQueries([cell()])
    expect(q!.query).toMatch(/failed breakout fade/)
    expect(q!.query).toMatch(/range mean reversion/)
    expect(q!.why).toMatch(/0\.31R/)
    expect(q!.why).toMatch(/92 trades/)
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
    expect(qs.some((q) => /pay/i.test(q.query))).toBe(true)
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
    expect(opportunityQueries([])).toHaveLength(1)
  })

  it('anchors to a domain the user already works in', () => {
    const qs = opportunityQueries(['Agentic AI'])
    expect(qs.some((q) => /agentic ai/i.test(q.query))).toBe(true)
  })
})

describe('buildResearchPlan', () => {
  it('interleaves the goals so one cannot crowd out the others', () => {
    const plan = buildResearchPlan(
      [cell()],
      [idea(76, { Feasibility: 6, Defensibility: 5 })],
      ['Agentic AI'],
    )
    // First three entries must cover all three goals.
    expect(new Set(plan.slice(0, 3).map((p) => p.goal)).size).toBe(3)
  })

  it('still plans for income when there is no trading or idea history', () => {
    const plan = buildResearchPlan([], [], ['Agentic AI'])
    expect(plan.length).toBeGreaterThan(0)
    expect(plan.every((p) => p.goal === 'opportunity')).toBe(true)
  })

  it('gives every entry a stated reason', () => {
    const plan = buildResearchPlan([cell()], [idea(76, { Feasibility: 6 })], ['Agentic AI'])
    expect(plan.every((p) => p.why.trim().length > 20)).toBe(true)
  })
})
