// A chart, all the way from the payload to the page.
//
// The part worth testing here is not that a picture appears. It is that the
// picture and the words underneath it come from the same decision, that the
// decision was made once, and that a chart cannot reach the PDF carrying
// something the gate would have caught in prose.

import { describe, it, expect } from 'vitest'
import { buildReportDraft } from '../../analysis.js'
import { renderReportPdf } from '../../reports/pdf.js'
import { chartLines } from '../text.js'
import { OBSERVATIONAL_FOOTNOTE, WARNING_TEXT } from '../eligibility.js'
import type { ContextLoad } from '../../decisions/context.js'
import type { PoschiMetricInput, PoschiReportInput } from '../../ingest/schema.js'

const ABSENT: ContextLoad = { state: 'absent', path: 'nowhere' }

const metric = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'Providers created in the period who completed onboarding.',
  sampleSize: 1432,
  validity: 'strong',
  overall: { activation_rate: 0.4686, providers_created: 1432, providers_activated: 671 },
  comparison: { change_percentage_points: -12.61, previous_period_activation_rate: 0.5947 },
  segments: [
    { cohort: 'last_30_days', rate: 0.4686, n: 1432 },
    { cohort: 'previous_30_days', rate: 0.5947, n: 1368 },
  ],
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
} as PoschiMetricInput)

const input = (metrics: PoschiMetricInput[]): PoschiReportInput => ({
  schemaVersion: '1.0',
  reportType: 'weekly_poschi_intelligence_input',
  reportId: 'rep_e2e',
  generatedAt: '2026-09-15T00:00:00.000Z',
  period: { from: '2026-09-07', to: '2026-09-13', timezone: 'America/New_York' },
  privacyLevel: 'aggregate_only',
  sourceSystem: 'poschi',
  metrics,
} as PoschiReportInput)

const draft = (metrics: PoschiMetricInput[], over: Record<string, unknown> = {}) =>
  buildReportDraft({
    report: input(metrics), agentId: 'poschi-intelligence', context: ABSENT, ...over,
  } as Parameters<typeof buildReportDraft>[0])

describe('the draft carries the charts', () => {
  it('decides once, on the record, rather than in each renderer', () => {
    const r = draft([metric()])
    expect(r.charts).toHaveLength(1)
    expect(r.charts![0]!.kind).toBe('paired_comparison')
  })

  it('gives every metric a chart', () => {
    const r = draft([
      metric(),
      metric({
        resource: 'product_health',
        overall: { error_rate: 0.0205, sessions: 41260, total_errors: 846 },
        comparison: { previous_period_error_rate: 0.0131 },
        segments: [],
      }),
    ])
    expect(r.charts!.map((c) => c.metric.metricId))
      .toEqual(['provider_activation', 'product_health'])
  })

  it('stamps the mode onto every chart provenance', () => {
    const r = draft([metric()], { mode: 'future_simulation' })
    expect(r.charts![0]!.provenance.mode).toBe('future_simulation')
    expect(r.charts![0]!.warnings.map((w) => w.code)).toContain('simulation')
  })
})

describe('the PDF and the accessible rendering agree', () => {
  const report = () => draft([metric()])

  it('renders a document with the charts in it', async () => {
    const out = await renderReportPdf(report())
    expect(out.ok).toBe(true)
    if (out.ok) expect(out.bytes.byteLength).toBeGreaterThan(2000)
  })

  it('puts the same figures in the table that the chart was drawn from', () => {
    const spec = report().charts![0]!
    const lines = chartLines(spec).join('\n')
    // 59.5% and 46.9% are the two drawn points.
    expect(lines).toContain('59.5%')
    expect(lines).toContain('46.9%')
    expect(lines).toContain('-12.6 pp')
  })

  it('carries the cohort warning into the rendered lines', () => {
    expect(chartLines(report().charts![0]!).join('\n'))
      .toContain(WARNING_TEXT.different_cohorts)
  })

  it('carries the observational footnote', () => {
    expect(chartLines(report().charts![0]!)).toContain(OBSERVATIONAL_FOOTNOTE)
  })
})

describe('the gate sees the charts', () => {
  // A refusal is a returned outcome rather than a thrown error, the same way an
  // import rejection is: the reader needs to see WHY the document was withheld.
  it('refuses a PDF whose chart label carries a personal value', async () => {
    const poisoned = metric({
      segments: [
        { cohort: 'someone@example.com', rate: 0.4686, n: 1432 },
        { cohort: 'previous_30_days', rate: 0.5947, n: 1368 },
      ],
    })
    const out = await renderReportPdf(draft([poisoned]))
    expect(out.ok).toBe(false)
    // And it names the chart, so the offending label can be found.
    expect(JSON.stringify(out)).toMatch(/chart\[/)
  })

  it('renders when every label is aggregate', async () => {
    const out = await renderReportPdf(draft([metric()]))
    expect(out.ok).toBe(true)
  })
})
