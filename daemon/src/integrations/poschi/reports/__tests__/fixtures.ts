// One report that exercises every section, shared by the tests that need a
// whole document rather than a fragment.
//
// A function, not a constant: the layout tests mutate their copy to push a
// section past what fits, and a shared object would carry that mutation into
// whichever test happened to run next.

export function REPORT_WITH_EVERYTHING(): any {
  const R: any = {
    id: 'poschi_weekly_20260914', domainScope: 'business:poschi', version: 2,
    title: 'Weekly Intelligence',
    period: { start: '2026-09-07', end: '2026-09-13', timezone: 'Europe/London' },
    classification: 'internal_business_intelligence', privacyLevel: 'aggregate_only',
    executiveSummary: 'Provider activation, booking behaviour, attendance, retention and product reliability — organised for decisions, not dashboard theatre.',
    observations: [
      { title: 'Provider activation is down', confidence: 0.6, evidenceLevel: 'observation',
        summary: 'Activation fell from 59.5% to 46.9% across the two reported signup cohorts.',
        metric: 'provider_activation', currentValue: 0.469, comparisonValue: 0.595, trend: 'down', sampleSize: 1432 },
      { title: 'Mobile booking conversion trails desktop', confidence: 0.55, evidenceLevel: 'observation',
        summary: 'Mobile web converts at 12.7% versus 18.3% on desktop.',
        metric: 'booking_funnel', currentValue: 0.127, comparisonValue: 0.183, trend: 'flat', sampleSize: 52840 },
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
    usability: [
      {
        metricId: 'provider_activation', title: 'Provider activation funnel',
        steps: [
          { id: 'signup', name: 'Signed up', reached: 1432, instrumented: true, event: 'provider_signed_up',
            note: '', shareOfEntry: 1, dropFromPrevious: null, afterBlind: false },
          { id: 'profile', name: 'Name and photo entered', reached: null, instrumented: false, event: null,
            note: 'No event fires here.', shareOfEntry: null, dropFromPrevious: null, afterBlind: false },
          { id: 'availability', name: 'Availability saved', reached: 902, instrumented: true,
            event: 'availability_saved', note: '', shareOfEntry: 0.6299, dropFromPrevious: null, afterBlind: true },
          { id: 'listed', name: 'Listed publicly', reached: 814, instrumented: true, event: 'provider_listed',
            note: '', shareOfEntry: 0.5684, dropFromPrevious: { lost: 88, rate: 0.0976 }, afterBlind: false },
          { id: 'booked', name: 'First confirmed booking', reached: 671, instrumented: true,
            event: 'booking_confirmed', note: '', shareOfEntry: 0.4686,
            dropFromPrevious: { lost: 143, rate: 0.1757 }, afterBlind: false },
        ],
        reading: {
          drops: [
            { fromId: 'availability', fromName: 'Availability saved', toId: 'listed', toName: 'Listed publicly',
              fromReached: 902, toReached: 814, lost: 88, dropRate: 0.0976 },
            { fromId: 'listed', fromName: 'Listed publicly', toId: 'booked', toName: 'First confirmed booking',
              fromReached: 814, toReached: 671, lost: 143, dropRate: 0.1757 },
          ],
          largestDrop: { fromId: 'listed', fromName: 'Listed publicly', toId: 'booked',
            toName: 'First confirmed booking', fromReached: 814, toReached: 671, lost: 143, dropRate: 0.1757 },
          blindSegments: [{ afterId: 'signup', afterName: 'Signed up', stageIds: ['profile'],
            stageNames: ['Name and photo entered'], beforeId: 'availability', beforeName: 'Availability saved' }],
          instrumentedCount: 4, stageCount: 5, hasBlindSpot: true,
        },
        surfaces: [
          { path: '/client/stylist/:id', name: 'Provider page', visits: 48210, exits: 9160,
            exitRate: 0.19, stalls: 2410, stallRate: 0.05, medianDwellMs: 42300, clickThroughRate: 0.183, note: '' },
          { path: '/book/:id/slots', name: 'Slot picker', visits: 31204, exits: 11233,
            exitRate: 0.36, stalls: 4368, stallRate: 0.14, medianDwellMs: 88100, clickThroughRate: 0.127, note: '' },
          { path: '/book/:id/confirm', name: 'Confirm booking', visits: 19970, exits: 2596,
            exitRate: 0.13, stalls: 998, stallRate: 0.05, medianDwellMs: 21400, clickThroughRate: 0.871, note: '' },
          { path: '/provider/availability', name: 'Availability editor', visits: 5104, exits: null,
            exitRate: null, stalls: null, stallRate: null, medianDwellMs: null, clickThroughRate: null,
            note: 'Exits are not instrumented on this surface.' },
        ],
        stallDefinition: 'a session that stayed on the page longer than 90 seconds without acting',
        hasBlindSpot: true,
      },
    ],
    charts: [
      {
        chartId: 'chart_provider_activation', kind: 'grouped_bar', title: 'Provider activation',
        subtitle: 'Share of new providers reaching a first confirmed booking',
        metric: { metricId: 'provider_activation', title: 'Provider activation', unit: 'rate',
                 directionality: 'higher_is_better', comparisonDesign: 'different_cohorts' },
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
        metric: { metricId: 'booking_funnel', title: 'Conversion by device', unit: 'rate',
                 directionality: 'higher_is_better', comparisonDesign: 'different_segments' },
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
  return R
}
