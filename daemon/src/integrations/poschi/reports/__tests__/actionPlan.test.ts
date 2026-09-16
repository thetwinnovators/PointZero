// The plan: what it will and will not claim.
//
// A recommendations section is the part of a report people act on without
// re-reading the evidence behind it, so the failures that matter here are the
// ones that read perfectly. A target that is really a forecast, a "decline"
// that is really a split between two devices, a priority order that looks
// considered and is alphabetical — none of those look wrong on the page.

import { describe, it, expect } from 'vitest'
import { buildActionPlan } from '../actionPlan.js'

const chart = (over: Record<string, unknown> = {}): any => ({
  chartId: 'chart_x', kind: 'paired_comparison', title: 'Provider activation', subtitle: '',
  metric: {
    metricId: 'provider_activation', title: 'Provider activation', unit: 'rate',
    directionality: 'higher_is_better', comparisonDesign: 'same_population_over_time',
  },
  points: [
    { label: 'Previous', value: 0.6, n: 1000, numerator: 600, interval: null },
    { label: 'Current', value: 0.45, n: 1000, numerator: 450, interval: null },
  ],
  connectPoints: false, breakAfterIndex: null, warnings: [], footnote: 'f', provenance: {},
  ...over,
})

const decision = (over: Record<string, unknown> = {}): any => ({
  metric: 'provider_activation', headline: 'Activation fell.',
  explanations: [{ kind: 'mechanism', liveness: 'live', isDefault: false, reason: 'r' }],
  bestDiagnostic: {
    kind: 'diagnostic', branch: 'mechanism', settles: [], executor: 'claude_code',
    effort: 'days', reversible: null, leverId: null, repoPaths: [], featureFlag: null,
    priorAttempt: null, text: 'Instrument every activation step.',
  },
  actionsByBranch: [], causalUpgrade: null, leverGapNote: null, measurementGaps: [],
  ...over,
})

const REPORT = (over: Record<string, unknown> = {}): any => ({
  id: 'r1', version: 1, title: 'Weekly',
  period: { start: '2026-09-07', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: '', observations: [], recommendations: [],
  limitations: [], possibleConfounders: [], affectedGroups: [], evidenceSummary: [], dataQuality: [],
  sourceResourceKeys: [], state: 'owner_review', createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-14T02:00:00.000Z', updatedAt: '2026-09-14T02:00:00.000Z',
  charts: [chart()], decisions: [decision()],
  ...over,
})

describe('what counts as a movement', () => {
  it('ranks a metric that fell against its own direction', () => {
    const plan = buildActionPlan(REPORT())
    expect(plan.priorities.map((p) => p.title)).toContain('Provider activation')
    expect(plan.priorities[0]!.because).toContain('25.0%')
  })

  // A rising error rate and a falling activation rate are both bad, and the
  // plan has to be able to rank them against each other.
  it('treats a rise as adverse when lower is better', () => {
    const plan = buildActionPlan(REPORT({
      charts: [chart({
        metric: { metricId: 'error_rate', title: 'Error rate', unit: 'rate',
          directionality: 'lower_is_better', comparisonDesign: 'same_population_over_time' },
        points: [
          { label: 'Previous', value: 0.01, n: 100, numerator: 1, interval: null },
          { label: 'Current', value: 0.02, n: 100, numerator: 2, interval: null },
        ],
      })],
      decisions: [decision({ metric: 'error_rate' })],
    }))
    expect(plan.priorities.some((p) => p.title === 'Error rate')).toBe(true)
    expect(plan.measures[0]!.target).toBe('≤ 1.00%')
  })

  // The defect this rule exists to prevent: mobile against desktop read as a
  // 30% decline, and a month of work aimed at a fall that never happened.
  it('refuses to read a split between two segments as a decline', () => {
    const plan = buildActionPlan(REPORT({
      charts: [chart({
        metric: { metricId: 'booking_funnel', title: 'Conversion by device', unit: 'rate',
          directionality: 'higher_is_better', comparisonDesign: 'different_segments' },
        points: [
          { label: 'Mobile web', value: 0.183, n: 100, numerator: 18, interval: null },
          { label: 'Desktop web', value: 0.127, n: 100, numerator: 13, interval: null },
        ],
      })],
      decisions: [decision({ metric: 'booking_funnel', bestDiagnostic: null })],
    }))
    expect(plan.measures).toEqual([])
    expect(plan.priorities.some((p) => p.because.includes('adverse movement'))).toBe(false)
  })

  // A cohort comparison IS a movement — excluding it emptied the list of the
  // metric that matters most — but the caveat travels with it.
  it('counts two cohorts as a movement and says they are different people', () => {
    const plan = buildActionPlan(REPORT({
      charts: [chart({ metric: { ...chart().metric, comparisonDesign: 'different_cohorts' } })],
    }))
    const p = plan.priorities.find((x) => x.title === 'Provider activation')!
    expect(p.because).toContain('different intakes')
    expect(plan.measures[0]!.basis).toContain('different intakes')
  })

  it('leaves a neutral metric unranked rather than guessing which way is good', () => {
    const plan = buildActionPlan(REPORT({
      charts: [chart({ metric: { ...chart().metric, directionality: 'neutral' } })],
    }))
    expect(plan.measures).toEqual([])
  })
})

describe('the order is a rule, and the rule is printed', () => {
  it('puts a tracking gap above the biggest number', () => {
    const plan = buildActionPlan(REPORT({
      decisions: [decision({ measurementGaps: ['"Photo entered" emits no event.'] })],
    }))
    expect(plan.priorities[0]!.rank).toBe('P0')
    expect(plan.priorities[0]!.because).toContain('not a number that moved')
    expect(plan.recommendation).toContain('Fix the tracking before funding anything else')
  })

  it('gives every priority a reason for sitting where it does', () => {
    const plan = buildActionPlan(REPORT({
      decisions: [decision({ measurementGaps: ['g'] })],
    }))
    for (const p of plan.priorities) expect(p.because.length).toBeGreaterThan(20)
  })
})

describe('targets are levels already reached, never forecasts', () => {
  it('sets the target to the figure the metric fell from', () => {
    const plan = buildActionPlan(REPORT())
    expect(plan.measures[0]).toMatchObject({ current: '45.0%', target: '≥ 60.0%' })
    expect(plan.measures[0]!.basis).toContain('not a forecast')
  })

  it('asks a metric that held to hold, rather than inventing a stretch', () => {
    const plan = buildActionPlan(REPORT({
      charts: [chart({
        points: [
          { label: 'Previous', value: 0.45, n: 100, numerator: 45, interval: null },
          { label: 'Current', value: 0.5, n: 100, numerator: 50, interval: null },
        ],
      })],
    }))
    expect(plan.measures[0]!.target).toBe('hold at or above 50.0%')
  })

  it('says there is no target when nothing has a baseline', () => {
    const plan = buildActionPlan(REPORT({ charts: [] }))
    expect(plan.measures).toEqual([])
  })
})

describe('a window with nothing in it says why', () => {
  it('does not invent a fix before anything has been diagnosed', () => {
    const plan = buildActionPlan(REPORT())
    const fix = plan.phases.find((p) => p.window === 'Days 4–10')!
    expect(fix.steps).toEqual([])
    expect(fix.emptyReason).toContain('days 1 to 3 are what would narrow it')
  })

  it('fills the fix window from remedial actions that fit inside one', () => {
    const plan = buildActionPlan(REPORT({
      decisions: [decision({
        actionsByBranch: [{
          branch: 'mechanism',
          actions: [{ kind: 'remedial', branch: 'mechanism', settles: [], text: 'Repair the save.',
            executor: 'claude_code', effort: 'days', reversible: true, leverId: 'l1', repoPaths: [],
            featureFlag: null, priorAttempt: null }],
        }],
      })],
    }))
    const fix = plan.phases.find((p) => p.window === 'Days 4–10')!
    expect(fix.steps.join(' ')).toContain('Repair the save.')
    expect(fix.emptyReason).toBeNull()
  })

  it('always gives every window something to hand over', () => {
    for (const ph of buildActionPlan(REPORT()).phases) {
      expect(ph.deliverable.length).toBeGreaterThan(20)
    }
  })
})

describe('what it refuses to claim', () => {
  it('states that nothing here was shown to cause anything', () => {
    expect(buildActionPlan(REPORT()).caveat).toContain('Nobody intervened')
  })

  // The rest of the document drops that sentence for a controlled design, and
  // a recommendations page that kept it would understate the one report whose
  // evidence was strong enough to matter.
  it('drops the causal clause when somebody did intervene', () => {
    const plan = buildActionPlan(REPORT({
      criticReview: { recommendation: 'proceed', confidence: 0.8, checks: [],
        causalConfidence: 'controlled', framing: 'likely_cause' },
    }))
    expect(plan.caveat).not.toContain('Nobody intervened')
    expect(plan.caveat).toContain('no stronger than the comparison behind each figure')
  })

  it('names what the format cannot carry, without accusing anyone of not tracking it', () => {
    const asks = buildActionPlan(REPORT()).asks
    expect(asks.map((a) => a.title)).toContain('Revenue and unit economics')
    expect(asks.find((a) => a.title === 'Revenue and unit economics')!.detail)
      .toContain('field in this report format')
  })

  it('says so plainly when there is no priority work', () => {
    const plan = buildActionPlan(REPORT({ charts: [], decisions: [] }))
    expect(plan.priorities).toEqual([])
    expect(plan.recommendation).toContain('not a finding that everything is working')
  })
})
