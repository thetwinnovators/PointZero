// daemon/src/integrations/poschi/decisions/__tests__/fixtures.ts
//
// Shared test shapes for the decision engine.
//
// One module, so a schema change breaks in one place instead of four — and so
// no test can quietly keep asserting against a shape the loader no longer
// reads.
//
// The context-file half is added in Task 4, once context.ts exists. Everything
// here is report-side and depends on nothing but the ingest schema.

import type { PoschiMetricInput, PoschiReportInput } from '../../ingest/schema.js'

export const PERIOD = { from: '2026-09-06', to: '2026-09-13', timezone: 'Europe/London' }

/** The real shape from docs/poschi/poschi-intelligence-report.example.json:
 *  two cohorts, 0.42 against 0.61, 318 against 294. */
export const METRIC = (over: Partial<PoschiMetricInput> = {}): PoschiMetricInput => ({
  resource: 'provider_activation',
  metricDefinition: 'Share of registering providers reaching a first booking.',
  sampleSize: 318,
  validity: 'usable',
  overall: { rate: 0.42 },
  comparison: { rate: 0.61 },
  segments: [
    { cohort: 'last_30_days', rate: 0.42, n: 318 },
    { cohort: 'previous_30_days', rate: 0.61, n: 294 },
  ],
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

export const REPORT = (metrics: PoschiMetricInput[] = [METRIC()]): PoschiReportInput => ({
  schemaVersion: '1.0', reportType: 'weekly_intelligence', reportId: 'w37',
  generatedAt: '2026-09-14T00:00:00.000Z', period: PERIOD,
  privacyLevel: 'aggregate_only', sourceSystem: 'poschi', metrics,
})
