// The Critic step on a Poschi report.
//
// The generic review returns a review record and leaves the conclusion alone.
// A report needs more than that: it carries its own state machine, and only a
// review can move it from `generated` to `ready_for_owner_review`. So this
// branch is the only thing that can open that gate, which is precisely why the
// gate is worth having.
//
// The blocked-on-no-evidence case is not defensive padding. The evidence WAS
// silently dropped once, by a scope check that did not recognise a namespaced
// scope — and a report reviewed against nothing would pass for lack of
// anything to fail, then reach the owner looking checked.

import { describe, it, expect } from 'vitest'
import { createFlowCriticAgent } from '../flowCriticAgent.js'
import { buildReportDraft, evidenceFrom } from '../../../integrations/poschi/analysis.js'
import { mayReachOwner } from '../../../integrations/poschi/review.js'
import type { AgentContext } from '../../contracts/index.js'
import type { PoschiReportInput } from '../../../integrations/poschi/ingest/schema.js'

const INPUT: PoschiReportInput = {
  schemaVersion: '1.0',
  reportType: 'weekly_poschi_intelligence_input',
  reportId: 'rep_2026w37',
  generatedAt: '2026-09-13T02:00:00.000Z',
  period: { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' },
  privacyLevel: 'aggregate_only',
  sourceSystem: 'poschi',
  metrics: [
    {
      resource: 'provider_activation',
      metricDefinition: 'Share of providers registering in the window who reached a first confirmed booking.',
      sampleSize: 318, validity: 'usable',
      overall: { rate: 0.42 }, comparison: { rate: 0.61 }, segments: [],
      dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
    },
    {
      resource: 'cancellations',
      metricDefinition: 'Share of confirmed bookings cancelled within 24 hours of the slot.',
      sampleSize: 1240, validity: 'strong',
      overall: { rate: 0.11 }, comparison: { rate: 0.11 }, segments: [],
      dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
    },
    {
      resource: 'provider_retention',
      metricDefinition: 'Providers active in the window who were also active 90 days earlier.',
      sampleSize: 22, validity: 'limited',
      overall: { rate: 0.58 }, comparison: {}, segments: [],
      dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
    },
  ],
}

const draft = () => buildReportDraft({ report: INPUT, agentId: 'poschi-intelligence' })
const evidence = () => INPUT.metrics.map((m, i) => ({
  ...evidenceFrom(INPUT, m, 'poschi-intelligence'),
  id: `evd_${i}`,
  createdAt: '2026-09-13T02:00:00.000Z',
}))

const ctx = (over: Partial<AgentContext> = {}): AgentContext => ({
  task: {
    id: 'task_1',
    objective: 'Review the Poschi report for claim strength, confounders and data quality',
    type: 'poschi_report_analysis',
  },
  taskObjective: 'analyse the poschi intelligence report',
  evidence: evidence(),
  priorOutputs: { poschiReportDraft: draft() },
  ...over,
} as AgentContext)

const critic = createFlowCriticAgent()

describe('the Critic takes the Poschi step', () => {
  it('claims the review step by its objective', () => {
    expect(critic.canHandle({
      type: 'poschi_report_analysis',
      objective: 'Review the Poschi report for claim strength, confounders and data quality',
    } as any)).toBe(true)
  })

  it('reviews the draft and moves it to owner review', async () => {
    const r = await critic.execute(ctx())
    expect(r.status).toBe('completed')
    const reviewed = (r.outputs as any).poschiReport
    expect(reviewed.state).toBe('ready_for_owner_review')
    expect(reviewed.criticReview).toBeDefined()
  })

  // The gate the whole step exists to open.
  it('turns a report mayReachOwner refused into one it accepts', async () => {
    expect(mayReachOwner(draft()).ok).toBe(false)
    const r = await critic.execute(ctx())
    expect(mayReachOwner((r.outputs as any).poschiReport).ok).toBe(true)
  })

  it('publishes the reviewed report under the name downstream reads', async () => {
    // Both names carry the reviewed version, so an exporter cannot pick up the
    // unreviewed draft by reaching for the older key.
    const r = await critic.execute(ctx())
    expect((r.outputs as any).poschiReportDraft.criticReview).toBeDefined()
    expect((r.outputs as any).poschiReport.criticReview).toBeDefined()
  })

  it('never rates a single Poschi extract as controlled', async () => {
    const r = await critic.execute(ctx())
    const review = (r.outputs as any).poschiReport.criticReview
    expect(review.causalConfidence).not.toBe('controlled')
    expect(review.framing).not.toBe('likely_cause')
  })

  it('reports the failed checks as risks rather than burying them', async () => {
    const r = await critic.execute(ctx())
    // Three metrics from one extract is one voice, so diversity must fail.
    expect(r.risks!.join(' ')).toMatch(/source diversity/)
  })

  it('says the report may not be sent when the verdict is do not proceed', async () => {
    // Forced through a draft whose claim overreaches: causal wording on
    // observational data is what produces do_not_proceed.
    const overreaching = { ...draft(), executiveSummary: 'The new checklist caused activation to fall.' }
    const r = await critic.execute(ctx({ priorOutputs: { poschiReportDraft: overreaching } }))
    expect(r.status).toBe('completed')
    const rec = (r.outputs as any).poschiReviewRecommendation
    if (rec === 'do_not_proceed') {
      expect(r.nextRecommendedAction).toMatch(/may not be sent/)
    } else {
      // Whatever the verdict, a causal claim on observational data must be
      // restated rather than left standing.
      expect((r.outputs as any).poschiReport.executiveSummary).toMatch(/not shown to cause|Associated/)
    }
  })
})

describe('a draft with nothing behind it', () => {
  // The failure that actually happened: evidence silently dropped upstream.
  it('blocks rather than reviewing a report against no evidence', async () => {
    const r = await critic.execute(ctx({ evidence: [] }))
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/no evidence behind it/i)
  })

  it('says retrying will not help, and points at the scope', async () => {
    const r = await critic.execute(ctx({ evidence: [] }))
    expect(r.shortfall?.selfClearing).toBe(false)
    expect(r.nextRecommendedAction).toMatch(/may write evidence/i)
  })

  it('leaves the draft unreviewed rather than half-reviewed', async () => {
    const r = await critic.execute(ctx({ evidence: [] }))
    expect((r.outputs as any).poschiReportDraft.criticReview).toBeUndefined()
    expect((r.outputs as any).poschiReportDraft.state).toBe('generated')
  })

  it('refuses a report that is already with the owner', async () => {
    const already = { ...draft(), state: 'ready_for_owner_review' as const }
    const r = await critic.execute(ctx({ priorOutputs: { poschiReportDraft: already } }))
    expect(r.status).toBe('blocked')
  })
})

describe('the generic path still works', () => {
  // The Poschi branch must not have swallowed every other review.
  it('reviews an ordinary hypothesis when no draft is present', async () => {
    const r = await critic.execute(ctx({
      priorOutputs: { hypothesis: 'Independent providers lose clients who book once and never return.' },
    }))
    expect(r.status).toBe('completed')
    expect((r.outputs as any).review).toBeDefined()
    expect((r.outputs as any).poschiReport).toBeUndefined()
  })

  it('still blocks an ordinary review with no evidence', async () => {
    const r = await critic.execute(ctx({ evidence: [], priorOutputs: { hypothesis: 'something' } }))
    expect(r.status).toBe('blocked')
    expect(r.summary).toMatch(/no evidence was passed/i)
  })
})
