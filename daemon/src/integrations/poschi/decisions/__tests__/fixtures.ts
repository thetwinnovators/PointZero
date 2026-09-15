// daemon/src/integrations/poschi/decisions/__tests__/fixtures.ts
//
// Shared test shapes for the decision engine.
//
// One module, so a schema change breaks in one place instead of four — and so
// no test can quietly keep asserting against a shape the loader no longer
// reads.
//

import type { PoschiMetricInput, PoschiReportInput } from '../../ingest/schema.js'
import { checkPoschiContext, type ContextLoad } from '../context.js'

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
  stages: [], pages: [], stallDefinition: null,
  dataQuality: { missingDataNotes: [], trackingNotes: [], privacyLevel: 'aggregate_only' },
  ...over,
})

export const REPORT = (metrics: PoschiMetricInput[] = [METRIC()]): PoschiReportInput => ({
  schemaVersion: '1.0', reportType: 'weekly_intelligence', reportId: 'w37',
  generatedAt: '2026-09-14T00:00:00.000Z', period: PERIOD,
  privacyLevel: 'aggregate_only', sourceSystem: 'poschi', metrics,
})

// ── The context-file half ───────────────────────────────────────────────────
//
// Schema 1.1, mirroring docs/poschi/poschi-context-prompt.md exactly. If the
// prompt changes shape, this is where the tests find out.

export const LEVER = (over: Record<string, unknown> = {}) => ({
  id: 'provider_onboarding_flow', name: 'Provider onboarding flow', status: 'active',
  what: 'Change the steps a provider goes through before listing services.',
  kind: 'code', affects: ['provider_activation'], surfaces: ['provider_signup'],
  repoPaths: ['apps/web/src/onboarding/**'],
  effort: 'days', reversible: true, canStageRollout: true,
  featureFlagOrConfig: 'provider_onboarding_v2', verification: 'verified', note: '',
  ...over,
})

export const CHANGE = (over: Record<string, unknown> = {}) => ({
  changeId: 'release_2026_09_02_provider_verification',
  date: '2026-09-02', what: 'Provider signup now requires ID verification.',
  levers: ['provider_onboarding_flow'], surfaces: ['provider_signup'],
  scope: 'all_new_providers', rolloutMechanism: 'direct_release',
  source: { type: 'release_tag', reference: 'git:v2.4.0' },
  intended: 'Reduce no-show providers.', outcome: null,
  verification: 'verified', correctsChangeId: null, note: '',
  ...over,
})

export const SURFACE = (over: Record<string, unknown> = {}) => ({
  id: 'provider_signup', name: 'Provider signup and onboarding', side: 'providers',
  status: 'active', description: 'Registration through to first service listed.',
  steps: [{
    id: 'provider_account_created', name: 'Account created', instrumented: true,
    event: 'provider_registered', eventLocation: 'apps/web/src/onboarding/register.ts',
    platformCoverage: ['web'], note: '',
  }],
  repoPaths: ['apps/web/src/onboarding/**'], note: '',
  ...over,
})

export const RAW_CONTEXT = (over: Record<string, unknown> = {}) => ({
  schemaVersion: '1.1',
  contextId: 'poschi_product_context',
  contextVersion: '1.0',
  generatedAt: '2026-09-14T09:00:00.000Z',
  lastVerifiedAt: '2026-09-14T09:00:00.000Z',
  // Spans the fixture period, so "nothing changed" is a usable inference by
  // default. Narrow it in a test to check the opposite.
  coverage: { repoHistoryReviewedFrom: '2026-03-14', repoHistoryReviewedTo: '2026-09-14', notes: [] },
  business: {
    summary: 'A marketplace connecting service providers with clients.',
    sides: [
      { id: 'providers', name: 'Providers', description: 'People selling a service.' },
      { id: 'clients', name: 'Clients', description: 'People booking one.' },
    ],
    healthyWeekDefinition: ['Most registering providers reach a first booking.'],
    note: '',
  },
  metricDefinitions: [{
    id: 'provider_activation', name: 'Provider activation',
    definition: 'Share of registering providers reaching a first booking.',
    numerator: 'Providers with at least one accepted booking',
    denominator: 'Providers who completed registration',
    primarySide: 'providers',
    knownLimitations: ['Offline bookings arranged outside Poschi are not counted.'],
    note: '',
  }],
  surfaces: [SURFACE()],
  levers: [LEVER()],
  changes: [],
  instrumentationGaps: [],
  constraints: [{
    id: 'team_capacity', description: 'One developer is available for Poschi work.',
    source: 'repository documentation', note: '',
  }],
  ...over,
})

/** A loaded context. Overrides are applied to the raw object before checking,
 *  so a test can express a malformed file as easily as a good one. */
export const CTX = (over: Record<string, unknown> = {}): ContextLoad =>
  checkPoschiContext(RAW_CONTEXT(over))

export const ABSENT: ContextLoad = { state: 'absent', path: '/nowhere/poschi-context.json' }

export const REFUSED: ContextLoad = {
  state: 'refused', path: '/x/poschi-context.json',
  rejections: [{ path: 'constraints[0].description', detail: 'contains what looks like an email address' }],
}
