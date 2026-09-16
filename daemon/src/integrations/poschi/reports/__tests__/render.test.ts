// Scratch renderer: writes the sample report so the layout can be looked at.
// Not an assertion test — reportHtml.test.ts holds those.
import { describe, it } from 'vitest'
import { writeFileSync } from 'node:fs'
import { buildReportHtml } from '../reportHtml.js'
import { htmlToPdf, closeHtmlPdfBrowser } from '../htmlPdf.js'

const R: any = {
  id: 'poschi_weekly_20260914', domainScope: 'business:poschi', version: 2,
  title: 'Weekly Intelligence',
  period: { start: '2026-09-07', end: '2026-09-13', timezone: 'Europe/London' },
  classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
  executiveSummary: 'Provider activation, booking behaviour, attendance, retention and product reliability — organised for decisions, not dashboard theatre.',
  observations: [
    { statement: 'Activation fell from 59.5% to 46.9% across the two reported signup cohorts', sampleSize: 1432 },
    { statement: 'Mobile web converts at 12.7% versus 18.3% on desktop', sampleSize: 52840 },
  ],
  recommendations: [
    { action: 'Provider activation is down', priority: 'high', owner: 'Product / Engineering',
      rationale: 'Activation fell from 59.5% to 46.9%. Availability setup is required for activation and sits next to the top client-side failure.' },
    { action: 'Mobile booking conversion trails', priority: 'medium', owner: 'Analytics / Product',
      rationale: 'Conversion is stable at 15.1%, but mobile web converts at 12.7% versus 18.3% on desktop. Missing funnel events prevent precise drop-off diagnosis.' },
    { action: 'Attendance and reliability worsened', priority: 'high', owner: 'Ops / Growth',
      rationale: 'No-shows reached 6.25%, while error rate reached 2.05% and p95 latency grew to 1,398 ms.' },
  ],
  limitations: ['Activation and retention comparisons use separate cohorts, so movement may reflect population composition.'],
  possibleConfounders: ['Seasonality across the two windows'],
  affectedGroups: ['Providers who registered in the last 30 days'],
  evidenceSummary: ['3 aggregate resources read'],
  dataQuality: ['Availability viewed and booking started are not instrumented'],
  criticReview: {
    causalConfidence: 'correlational', framing: 'association',
    recommendation: 'publish_with_caveats', confidence: 0.62, checks: [],
  },
  sourceResourceKeys: ['provider_activation', 'booking_funnel', 'attendance'],
  state: 'owner_review', createdByAgentId: 'poschi-intelligence',
  createdAt: '2026-09-14T02:00:00.000Z', updatedAt: '2026-09-14T02:00:00.000Z',
  decisions: [
    {
      metric: 'provider_activation', headline: 'Provider activation fell to 46.9% from 59.5%.',
      explanations: [{ kind: 'real_change', liveness: 'live', isDefault: false,
        reason: 'Availability save failures rose in the same window.' }],
      bestDiagnostic: { kind: 'diagnostic', branch: 'real_change', settles: [], executor: 'engineering',
        effort: 'medium', reversible: null, leverId: null, repoPaths: [],
        text: 'Instrument every activation step and repair the availability-save workflow.' },
      actionsByBranch: [], causalUpgrade: null, leverGapNote: null,
      measurementGaps: ['"Name and photo entered" emits no event, so anyone lost there is counted against the last step that does emit.'],
    },
    {
      metric: 'booking_funnel', headline: 'View-to-booking held at 15.1%.',
      explanations: [{ kind: 'no_change', liveness: 'live', isDefault: false,
        reason: 'Aggregate conversion is flat week over week.' }],
      bestDiagnostic: null, actionsByBranch: [], causalUpgrade: null,
      leverGapNote: null, measurementGaps: [],
    },
  ],
  charts: [
    {
      chartId: 'chart_provider_activation', kind: 'grouped_bar', title: 'Provider activation',
      subtitle: 'Share of new providers reaching a first confirmed booking',
      metric: { metricId: 'provider_activation', title: 'Provider activation', unit: 'rate', directionality: 'higher_is_better' },
      points: [
        { label: 'Previous 30 days', value: 0.595, n: 1368, numerator: 814, interval: { low: 0.569, high: 0.621 } },
        { label: 'Last 30 days', value: 0.469, n: 1432, numerator: 671, interval: { low: 0.443, high: 0.495 } },
      ],
      connectPoints: false, breakAfterIndex: null, warnings: [{ code: 'different_cohorts' }],
      footnote: 'Observational data; no causal inference. Poschi records what happened, never what would have happened otherwise.',
      provenance: {},
    },
    {
      chartId: 'chart_booking_funnel', kind: 'grouped_bar', title: 'Conversion by device',
      subtitle: 'View-to-booking, last 30 days',
      metric: { metricId: 'booking_funnel', title: 'Conversion by device', unit: 'rate', directionality: 'higher_is_better' },
      points: [
        { label: 'Mobile web', value: 0.127, n: 31204, numerator: 3963, interval: { low: 0.123, high: 0.131 } },
        { label: 'Desktop web', value: 0.183, n: 21636, numerator: 3959, interval: { low: 0.178, high: 0.188 } },
      ],
      connectPoints: false, breakAfterIndex: null, warnings: [],
      footnote: 'Observational data; no causal inference. Poschi records what happened, never what would have happened otherwise.',
      provenance: {},
    },
  ],
}

describe('sample render', () => {
  it('writes the html and the pdf', async () => {
    const { html } = buildReportHtml(R)
    writeFileSync(`${process.env.TEMP}/poschi-report.html`, html)
    writeFileSync(`${process.env.TEMP}/poschi-report.pdf`,
      await htmlToPdf(html, { stamp: new Date(R.updatedAt), title: R.title }))
    await closeHtmlPdfBrowser()
    console.log('RENDERED')
  }, 120_000)
})
