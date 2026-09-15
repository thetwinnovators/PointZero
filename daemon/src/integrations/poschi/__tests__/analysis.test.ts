// Turning figures into a report without adding anything to them.
//
// The tests that matter here are the ones about absence. A metric with no
// comparison is not flat; a metric whose headline number sits under a key
// nobody recognised is not zero; a report that has not been reviewed is not a
// clean one. Each of those renders identically to a legitimate value unless
// something refuses to let it.

import { describe, it, expect } from 'vitest'
import {
  numericValue, formatValue, trendOf, observationFrom, evidenceFrom,
  executiveSummaryFrom, limitationsFrom, dataQualityFrom, recommendationsFromDecisions,
  buildReportDraft,
} from '../analysis.js'
import { decideAll } from '../decisions/decide.js'
import { CTX } from '../decisions/__tests__/fixtures.js'

const ABSENT = { state: 'absent' as const, path: '/nowhere/poschi-context.json' }
const recsFor = (r: PoschiReportInput) => recommendationsFromDecisions(decideAll(r, ABSENT))
import { reviewPoschiReport, mayReachOwner, mayLeaveFlowAgent } from '../review.js'
import { POSCHI_SCOPE } from '../reports/types.js'
import type { PoschiMetricInput, PoschiReportInput } from '../ingest/schema.js'

const metric = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'Share of providers registering in the window who reached a first confirmed booking.',
  sampleSize: 318,
  validity: 'usable',
  overall: { rate: 0.42 },
  comparison: { rate: 0.61 },
  segments: [{ cohort: 'last_30_days', rate: 0.42 }],
  stages: [], pages: [], stallDefinition: null,
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

const input = (over: Partial<PoschiReportInput> = {}): PoschiReportInput => ({
  schemaVersion: '1.0',
  reportType: 'weekly_poschi_intelligence_input',
  reportId: 'rep_2026w37',
  generatedAt: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacyLevel: 'aggregate_only',
  sourceSystem: 'poschi',
  metrics: [metric()],
  ...over,
})

describe('reading a headline number', () => {
  it('finds it under the usual names', () => {
    expect(numericValue({ rate: 0.42 })).toBe(0.42)
    expect(numericValue({ count: 318 })).toBe(318)
    expect(numericValue({ median: 12 })).toBe(12)
  })

  it('takes a lone number when nothing is named', () => {
    expect(numericValue({ somethingOdd: 7 })).toBe(7)
  })

  // Two numbers and no recognised name is genuinely ambiguous, and a guess
  // there would silently pick one and report it as the finding.
  it('refuses to choose between two unnamed numbers', () => {
    expect(numericValue({ a: 1, b: 2 })).toBeNull()
  })

  it('returns null rather than zero when there is nothing', () => {
    expect(numericValue({})).toBeNull()
    expect(numericValue(undefined)).toBeNull()
    expect(numericValue({ rate: 'lots' as any })).toBeNull()
  })

  it('says "not stated" rather than printing a zero', () => {
    expect(formatValue(null)).toBe('not stated')
    expect(formatValue(0)).toBe('0')
    expect(formatValue(0.42)).toBe('42%')
    expect(formatValue(318)).toBe('318')
  })
})

describe('movement', () => {
  it('calls a real change up or down', () => {
    expect(trendOf(0.42, 0.61)).toBe('down')
    expect(trendOf(0.61, 0.42)).toBe('up')
  })

  it('calls a tiny change flat rather than chasing noise', () => {
    expect(trendOf(0.611, 0.61)).toBe('flat')
  })

  // The distinction the whole module turns on.
  it('is unknown when there is nothing to compare against, never flat', () => {
    expect(trendOf(0.42, null)).toBe('unknown')
    expect(trendOf(null, 0.61)).toBe('unknown')
  })
})

describe('an observation', () => {
  it('leads with the definition, because a number nobody defined means anything', () => {
    const o = observationFrom(metric())
    expect(o.summary).toContain('Share of providers registering')
    expect(o.summary).toContain('42%')
    expect(o.summary).toContain('61%')
  })

  // Product data records what happened, never what would have happened
  // otherwise, so it can never validate anything.
  it('is never validated, whatever the sender claimed', () => {
    for (const validity of ['insufficient', 'limited', 'usable', 'strong'] as const) {
      expect(observationFrom(metric({ validity })).evidenceLevel, validity).toBe('observation')
    }
  })

  it('caps confidence well below certainty even for "strong"', () => {
    expect(observationFrom(metric({ validity: 'strong' })).confidence).toBeLessThanOrEqual(0.65)
    expect(observationFrom(metric({ validity: 'insufficient' })).confidence).toBeLessThan(0.2)
  })

  it('keeps a null baseline as null, and says so in the prose', () => {
    const o = observationFrom(metric({ comparison: {} }))
    expect(o.comparisonValue).toBeNull()
    expect(o.trend).toBe('unknown')
    expect(o.summary).toContain('nothing comparable was supplied')
  })

  it('carries the sample size through untouched', () => {
    expect(observationFrom(metric({ sampleSize: 8 })).sampleSize).toBe(8)
  })
})

describe('evidence', () => {
  it('is application data, which caps the causal ladder', () => {
    expect(evidenceFrom(input(), metric(), 'poschi-intelligence').kind).toBe('application_data')
  })

  it('points at the report and the resource it came from', () => {
    const e = evidenceFrom(input(), metric(), 'poschi-intelligence', 'task_1')
    expect(e.sourceRef).toBe('poschi:rep_2026w37:provider_activation')
    expect(e.taskId).toBe('task_1')
  })

  it('states the period and the record count in the claim itself', () => {
    const e = evidenceFrom(input(), metric(), 'poschi-intelligence')
    expect(e.claim).toContain('2026-09-06')
    expect(e.claim).toContain('318 record(s)')
  })
})

describe('the executive summary', () => {
  it('names what moved', () => {
    const s = executiveSummaryFrom([observationFrom(metric())], input().period)
    expect(s).toContain('provider activation down')
    expect(s).toContain('42%')
  })

  // A metric nobody could compare is not a metric that stayed the same.
  it('separates unknown from flat instead of folding them together', () => {
    const s = executiveSummaryFrom([observationFrom(metric({ comparison: {} }))], input().period)
    expect(s).toContain('without a comparison period')
    expect(s).not.toContain('unchanged')
  })

  it('refuses to claim a cause', () => {
    const s = executiveSummaryFrom([observationFrom(metric())], input().period)
    expect(s).toContain('does not establish why')
  })

  it('says so plainly when there is nothing at all', () => {
    expect(executiveSummaryFrom([], input().period)).toContain('nothing to report')
  })
})

describe('limitations', () => {
  // The one assessCausality cannot know: several metrics agreeing is weaker
  // corroboration when all of them share an instrumentation.
  it('always names the shared instrumentation', () => {
    expect(limitationsFrom(input()).join(' ')).toContain('single system and a single instrumentation')
  })

  it('always says product data cannot see the counterfactual', () => {
    expect(limitationsFrom(input()).join(' ')).toContain('would have done otherwise')
  })

  it('calls out a thin sample', () => {
    expect(limitationsFrom(input({ metrics: [metric({ sampleSize: 8 })] })).join(' '))
      .toContain('fewer than 30 records')
  })

  it('calls out a metric with nothing to compare against', () => {
    expect(limitationsFrom(input({ metrics: [metric({ comparison: {} })] })).join(' '))
      .toContain('no comparable previous figure')
  })

  it('says an absence of notes is not an absence of problems', () => {
    expect(dataQualityFrom(input()).join(' ')).toContain('not the same as the data having none')
  })

  it('carries the sender\'s own notes through, labelled by metric', () => {
    const notes = dataQualityFrom(input({
      metrics: [metric({
        dataQuality: {
          missingDataNotes: ['Offline bookings are not counted.'],
          trackingNotes: ['Event added 2026-07-01.'],
          privacyLevel: 'aggregate_only',
        },
      })],
    }))
    expect(notes.join(' ')).toContain('provider activation: Offline bookings')
    expect(notes.join(' ')).toContain('(tracking): Event added')
  })
})

describe('recommendations', () => {
  // Recommending a change on observational data is the exact move the causal
  // ladder exists to prevent.
  it('proposes a test, never a change', () => {
    const r = recsFor(input())
    const all = r.map((x) => x.action).join(' ')
    expect(all).toMatch(/Recompute|Plot|Split the window|Confirm the event|Widen the window|independently gathered/)
    // Never an instruction to change the product on the strength of a
    // correlation — that is the move the ladder exists to prevent.
    expect(all).not.toMatch(/(roll out|ship|launch|enable|switch on)/i)
  })

  // Now derived from the metric rather than substituted into a template, so it
  // names the cohorts the comparison was actually between. This report's own
  // fixture carries one segment, so a two-cohort metric is used here — the
  // whole point is that the text follows the data.
  it('names what was compared rather than filling in a template', () => {
    const twoCohorts = input({
      metrics: [metric({
        segments: [
          { cohort: 'last_30_days', rate: 0.42, n: 318 },
          { cohort: 'previous_30_days', rate: 0.61, n: 294 },
        ],
      })],
    })
    const r = recsFor(twoCohorts)
    expect(r[0]!.action).toContain('provider activation')
    expect(r[0]!.action).toContain('previous_30_days')
  })

  // And with one segment it says something different, because there is no
  // cohort comparison to describe.
  it('does not invent a cohort comparison the data does not carry', () => {
    expect(recsFor(input())[0]!.action).not.toContain('previous_30_days')
  })

  it('requires approval for anything that would act', () => {
    for (const rec of recsFor(input())) expect(rec.requiresApproval).toBe(true)
  })

  it('says nothing is recommended rather than returning an empty list', () => {
    // No metrics at all: nothing to explain and nothing known to change.
    const r = recommendationsFromDecisions([])
    expect(r).toHaveLength(1)
    expect(r[0]!.action).toContain('No action is recommended')
    expect(r[0]!.requiresApproval).toBe(false)
  })

  // One engine. A parallel recommendation path is the bug class that has
  // already bitten this integration twice.
  it('agrees with the decisions it was derived from', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: ABSENT })
    expect(draft.recommendations.map((r) => r.action))
      .toEqual(recommendationsFromDecisions(draft.decisions!).map((r) => r.action))
  })

  it('gives a remedial recommendation the repo paths its lever named', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: CTX() })
    const remedial = draft.recommendations.find((r) => (r.repoPaths ?? []).length > 0)
    expect(remedial!.repoPaths).toEqual(['apps/web/src/onboarding/**'])
    expect(remedial!.featureFlag).toBe('provider_onboarding_v2')
  })
})

describe('what the draft carries from the business context', () => {
  it('records the context note, so "none configured" reaches a reader', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: ABSENT })
    expect(draft.decisionContextNote!.join(' ')).toContain('No business context is configured')
  })

  it('puts a decision on the draft for every metric', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: ABSENT })
    expect(draft.decisions).toHaveLength(input().metrics.length)
  })

  // What a metric cannot see is true of every week it appears in.
  it('carries what a metric cannot see into the report limitations', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: CTX() })
    expect(draft.limitations.join(' ')).toContain('Offline bookings arranged outside Poschi are not counted')
  })

  it('carries the owner constraints onto the draft', () => {
    const draft = buildReportDraft({ report: input(), agentId: 'a', context: CTX() })
    expect(draft.decisionConstraints).toContain('One developer is available for Poschi work.')
  })
})

describe('the draft', () => {
  it('is Poschi-scoped and generated, never ready for the owner', () => {
    const d = buildReportDraft({ report: input(), agentId: 'poschi-intelligence' })
    expect(d.domainScope).toBe(POSCHI_SCOPE)
    // The Critic has not seen it. A report reaching the owner unreviewed is
    // the one outcome the lifecycle exists to prevent.
    expect(d.state).toBe('generated')
    expect(d.criticReview).toBeUndefined()
  })

  it('raises no confounders yet, because there is no reviewed claim to match', () => {
    expect(buildReportDraft({ report: input(), agentId: 'a' }).possibleConfounders).toEqual([])
  })

  it('names its source resources, so a reader can check it against its inputs', () => {
    const d = buildReportDraft({ report: input({ metrics: [metric(), metric({ resource: 'cancellations' })] }), agentId: 'a' })
    expect(d.sourceResourceKeys).toEqual(['provider_activation', 'cancellations'])
  })
})

describe('the review, and the gate it opens', () => {
  const draft = () => buildReportDraft({ report: input(), agentId: 'poschi-intelligence' })
  const evidence = () => input().metrics.map((m) => ({
    ...evidenceFrom(input(), m, 'poschi-intelligence'),
  }))

  it('attaches a verdict and advances the state', () => {
    const r = reviewPoschiReport({ report: draft(), evidence: evidence() })
    expect(r.ok, r.ok ? '' : JSON.stringify(r.rejections)).toBe(true)
    if (!r.ok) return
    expect(r.report.state).toBe('ready_for_owner_review')
    expect(r.report.criticReview).toBeDefined()
    expect(r.report.criticReview!.checks.length).toBeGreaterThan(0)
  })

  it('never rates a single Poschi extract as controlled', () => {
    const r = reviewPoschiReport({ report: draft(), evidence: evidence() })
    expect(r.ok && r.report.criticReview!.causalConfidence).not.toBe('controlled')
    expect(r.ok && r.report.criticReview!.framing).not.toBe('likely_cause')
  })

  it('raises confounders once there is a claim to match them against', () => {
    const r = reviewPoschiReport({ report: draft(), evidence: evidence() })
    expect(r.ok && r.report.possibleConfounders.length).toBeGreaterThan(0)
    // Activation wording pulls the activation family.
    expect(r.ok && r.report.possibleConfounders.join(' ')).toMatch(/cohort maturity|acquisition channel|survivorship/i)
  })

  it('does not mutate the report it was given', () => {
    const original = draft()
    reviewPoschiReport({ report: original, evidence: evidence() })
    expect(original.state).toBe('generated')
    expect(original.criticReview).toBeUndefined()
  })

  it('refuses to review a report that is already with the owner', () => {
    const r = reviewPoschiReport({
      report: { ...draft(), state: 'ready_for_owner_review' },
      evidence: evidence(),
    })
    expect(r.ok === false && r.rejections.some((x) => x.code === 'wrong_state')).toBe(true)
  })

  it('refuses to review a report with nothing in it', () => {
    const r = reviewPoschiReport({ report: { ...draft(), observations: [] }, evidence: [] })
    expect(r.ok === false && r.rejections.some((x) => x.code === 'no_observations')).toBe(true)
  })
})

describe('what may reach the owner, and what may leave', () => {
  const reviewed = () => {
    const r = reviewPoschiReport({
      report: buildReportDraft({ report: input(), agentId: 'a' }),
      evidence: input().metrics.map((m) => evidenceFrom(input(), m, 'a')),
    })
    if (!r.ok) throw new Error('fixture failed')
    return r.report
  }

  it('lets a reviewed report reach the owner', () => {
    expect(mayReachOwner(reviewed()).ok).toBe(true)
  })

  // The guard that stops a report reviewing itself into owner review.
  it('refuses one with no review attached', () => {
    const check = mayReachOwner({ ...reviewed(), criticReview: undefined })
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('cannot review itself')
  })

  it('refuses to send one the Critic told you not to proceed on', () => {
    const report = reviewed()
    const check = mayLeaveFlowAgent({
      criticReview: { ...report.criticReview!, recommendation: 'do_not_proceed' },
    })
    expect(check.ok).toBe(false)
    expect(check.reason).toContain('fresh approval')
  })

  it('allows a revise verdict to leave, because that is the owner\'s call', () => {
    const report = reviewed()
    expect(mayLeaveFlowAgent({ criticReview: { ...report.criticReview!, recommendation: 'revise' } }).ok).toBe(true)
  })

  it('refuses to send one with no review at all', () => {
    expect(mayLeaveFlowAgent({ criticReview: undefined }).ok).toBe(false)
  })
})
