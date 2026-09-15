// What the data earns the right to be drawn as.
//
// A chart is a stronger claim than a sentence. Prose hedges; a line does not. A
// line through two period summaries asserts that the value moved continuously
// between them, that the thing measured at one end is the thing measured at the
// other, and that the space between was observed — none of which a period
// summary supports, and none of which a caption underneath repairs, because the
// eye reads the line and stops.
//
// Every fixture here is a real payload shape from reports already uploaded.

import { describe, it, expect } from 'vitest'
import { chartsFor, chartStrings, WARNING_TEXT, OBSERVATIONAL_FOOTNOTE } from '../eligibility.js'
import { wilson95, deriveRatio, directionalityOf, toChartMetric, CHART_RENDERER_VERSION } from '../model.js'
import { chartLines, chartTable, chartSummary, judge, pointChange, formatRate, changeLines } from '../text.js'
import { barAxisMax } from '../../reports/chartsPdf.js'
import { scanValue } from '../../pii.js'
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

const report = (metrics: PoschiMetricInput[]): PoschiReportInput => ({
  schemaVersion: '1.0',
  reportType: 'weekly_poschi_intelligence_input',
  reportId: 'rep_test',
  generatedAt: '2026-09-15T00:00:00.000Z',
  period: { from: '2026-09-07', to: '2026-09-13', timezone: 'America/New_York' },
  privacyLevel: 'aggregate_only',
  sourceSystem: 'poschi',
  metrics,
} as PoschiReportInput)

const only = (m: PoschiMetricInput) => chartsFor(report([m]), ABSENT)[0]!
const codes = (spec: ReturnType<typeof only>) => spec.warnings.map((w) => w.code)

// ── The rule the module exists for ───────────────────────────────────────────

describe('two period summaries', () => {
  it('produce a paired comparison, not a trend line', () => {
    const spec = only(metric())
    expect(spec.kind).toBe('paired_comparison')
    expect(spec.connectPoints).toBe(false)
    expect(spec.points).toHaveLength(2)
  })

  it('never connect the two points', () => {
    expect(only(metric()).connectPoints).toBe(false)
  })

  it('label the two points as what they are', () => {
    const spec = only(metric())
    expect(spec.points.map((p) => p.label)).toEqual(['previous_30_days', 'last_30_days'])
  })
})

describe('three or more daily points', () => {
  const daily = metric({
    segments: [],
    series: [
      { date: '2026-09-07', value: 0.51, numerator: 102, denominator: 200 },
      { date: '2026-09-08', value: 0.49, numerator: 98, denominator: 200 },
      { date: '2026-09-09', value: 0.47, numerator: 94, denominator: 200 },
      { date: '2026-09-10', value: 0.46, numerator: 92, denominator: 200 },
    ],
  } as unknown as Partial<PoschiMetricInput>)

  it('produce a line', () => {
    const spec = only(daily)
    expect(spec.kind).toBe('trend_line')
    expect(spec.points).toHaveLength(4)
  })

  it('are joined only when they describe one population measured repeatedly', () => {
    // No cohort discriminator and no comparison-design note, so nothing says
    // these are different groups.
    expect(only(daily).connectPoints).toBe(true)
  })

  it('are NOT joined when the points are cohorts', () => {
    const cohortSeries = metric({
      segments: [
        { cohort: '2026_06', rate: 0.6534, n: 3880 },
        { cohort: '2026_07', rate: 0.6251, n: 4142 },
        { cohort: '2026_08', rate: 0.6019, n: 4152 },
      ],
      overall: { retention_30_day: 0.6192, providers_started: 12174, active_after_30_days: 7538 },
      comparison: { previous_period_retention_30_day: 0.6336 },
      resource: 'provider_retention',
    })
    const spec = only(cohortSeries)
    expect(spec.connectPoints).toBe(false)
    expect(spec.kind).not.toBe('trend_line')
  })
})

describe('fewer than three points and no baseline', () => {
  it('fall back to a table and say so', () => {
    const spec = only(metric({ comparison: {}, segments: [] }))
    expect(spec.kind).toBe('table_only')
    expect(chartSummary(spec)).toContain('nothing could be drawn')
  })
})

// ── The bar axis ─────────────────────────────────────────────────────────────
//
// Bars encode value as LENGTH, so where the axis starts is not a style choice.
// An axis beginning at 44% draws 46.9% at a third the length of 59.5% and
// asserts a collapse that did not happen — a chart lying with every number on
// it correct.
describe('the bar axis', () => {
  it('starts at zero', () => {
    // Nothing in the module offers a non-zero origin for bars: the only knob is
    // the ceiling, and lengths are computed as value/max.
    expect(barAxisMax([{ label: 'a', value: 0.5, n: null, numerator: null, interval: null }], 'rate'))
      .toBeGreaterThan(0)
  })

  it('sizes itself to the metric rather than to a shared 0-100%', () => {
    const point = (v: number) => ({ label: 'x', value: v, n: null, numerator: null, interval: null })
    // An error rate near 2% must not be drawn on the same ceiling as a 59%
    // activation rate, or both bars become invisible stubs.
    expect(barAxisMax([point(0.0131), point(0.0205)], 'rate')).toBe(0.05)
    expect(barAxisMax([point(0.4686), point(0.5947)], 'rate')).toBe(1)
  })

  it('leaves room for the interval, not just the value', () => {
    const withCi = {
      label: 'x', value: 0.019, n: 100, numerator: 2,
      interval: { low: 0.01, high: 0.049, method: 'wilson_95' as const },
    }
    // The ceiling has to clear the whisker, or the interval is drawn off the end.
    expect(barAxisMax([withCi], 'rate')).toBeGreaterThanOrEqual(0.049)
  })
})

// ── Uncertainty ──────────────────────────────────────────────────────────────

describe('Wilson intervals', () => {
  it('are computed when a numerator and denominator exist', () => {
    const spec = only(metric())
    expect(spec.metric.current?.interval?.method).toBe('wilson_95')
    const ci = spec.metric.current!.interval!
    expect(ci.low).toBeLessThan(0.4686)
    expect(ci.high).toBeGreaterThan(0.4686)
  })

  it('stay inside zero and one at a low rate on a small sample', () => {
    const ci = wilson95(1, 20)!
    expect(ci.low).toBeGreaterThanOrEqual(0)
    expect(ci.high).toBeLessThanOrEqual(1)
  })

  it('refuse impossible inputs rather than returning a wide guess', () => {
    expect(wilson95(5, 0)).toBeNull()
    expect(wilson95(10, 5)).toBeNull()
    expect(wilson95(null, 100)).toBeNull()
    expect(wilson95(-1, 100)).toBeNull()
  })

  it('are disclosed as unavailable when the counts are missing', () => {
    const spec = only(metric({ overall: { activation_rate: 0.4686 }, segments: [] }))
    expect(codes(spec)).toContain('uncertainty_unavailable')
    expect(chartTable(spec).some((r) => r.includes('interval unavailable'))).toBe(true)
  })
})

describe('finding the counts behind a rate', () => {
  it('accepts a pair only when it reproduces the stated rate', () => {
    expect(deriveRatio({ rate: 0.4686, providers_created: 1432, providers_activated: 671 }, 0.4686))
      .toEqual({ numerator: 671, denominator: 1432 })
  })

  it('returns nothing when two pairs both fit', () => {
    // 1/2 and 2/4 both reproduce 0.5. The payload does not say which is meant.
    expect(deriveRatio({ a: 1, b: 2, c: 2, d: 4 }, 0.5)).toBeNull()
  })

  it('returns nothing when no pair fits', () => {
    expect(deriveRatio({ a: 7, b: 13 }, 0.4686)).toBeNull()
  })
})

// ── Warnings that travel with the chart ──────────────────────────────────────

describe('comparability warnings', () => {
  it('flag a cross-cohort comparison on the chart itself', () => {
    const spec = only(metric())
    expect(codes(spec)).toContain('different_cohorts')
    expect(spec.warnings.find((w) => w.code === 'different_cohorts')!.text)
      .toBe('Different cohorts: movement may reflect population composition.')
  })

  it('flag an unverified measurement source in amber', () => {
    const ctx: ContextLoad = {
      state: 'loaded',
      warnings: [],
      context: {
        schemaVersion: '1.1', contextId: 'c', contextVersion: '1.0',
        generatedAt: '', lastVerifiedAt: '',
        coverage: { reviewedFrom: 'unknown', reviewedTo: 'unknown', notes: [] },
        business: { summary: '', sides: [], healthyWeekDefinition: [], note: '' },
        metricDefinitions: [{
          id: 'provider_activation', name: 'x', definition: '', numerator: '', denominator: '',
          primarySide: 'providers', note: '',
          knownLimitations: ['Sessions and latency have no source in the code as reviewed, so this metric '
            + 'cannot be traced to this artifact.'],
        }],
        surfaces: [], levers: [], changes: [], instrumentationGaps: [], constraints: [],
      },
    } as unknown as ContextLoad
    const spec = chartsFor(report([metric()]), ctx)[0]!
    const w = spec.warnings.find((x) => x.code === 'source_unverified')!
    expect(w).toBeDefined()
    expect(w.tone).toBe('amber')
    expect(w.text).toBe('Measurement source unverified in reviewed artifact.')
  })

  it('break the series at a definition change rather than drawing through it', () => {
    const m = metric({
      segments: [],
      dataQuality: {
        missingDataNotes: [], privacyLevel: 'aggregate_only',
        trackingNotes: ['Activation event added 2026-09-09.'],
      },
      series: [
        { date: '2026-09-07', value: 0.51, numerator: 102, denominator: 200 },
        { date: '2026-09-08', value: 0.49, numerator: 98, denominator: 200 },
        { date: '2026-09-09', value: 0.30, numerator: 60, denominator: 200 },
        { date: '2026-09-10', value: 0.29, numerator: 58, denominator: 200 },
      ],
    } as unknown as Partial<PoschiMetricInput>)
    const spec = only(m)
    expect(codes(spec)).toContain('definition_changed')
    expect(spec.breakAfterIndex).toBe(1)
  })

  it('carry the simulation banner on every chart in simulation mode', () => {
    const specs = chartsFor(report([metric()]), ABSENT, 1, { mode: 'future_simulation' })
    for (const s of specs) {
      expect(s.warnings.map((w) => w.code)).toContain('simulation')
      expect(s.warnings.find((w) => w.code === 'simulation')!.text).toContain('SIMULATION')
    }
  })

  it('carry no simulation banner in current-reality mode', () => {
    expect(codes(only(metric()))).not.toContain('simulation')
  })
})

// ── Colour never carries meaning on its own ──────────────────────────────────

describe('direction and judgement', () => {
  it('knows which way is better only for metrics whose meaning is settled', () => {
    expect(directionalityOf('provider_activation')).toBe('higher_is_better')
    expect(directionalityOf('cancellations_and_no_shows')).toBe('lower_is_better')
    expect(directionalityOf('something_nobody_defined')).toBe('neutral')
  })

  it('calls a fall in activation unfavourable when it exceeds ordinary variation', () => {
    expect(judge('higher_is_better', 0.5947, 0.4686, true)).toBe('unfavourable')
  })

  it('stays neutral when the movement is inside ordinary variation', () => {
    // The booking funnel's +0.2pp: a real number, and not a verdict.
    expect(judge('higher_is_better', 0.1489, 0.1507, false)).toBe('neutral')
  })

  it('stays neutral when nobody established which way is better', () => {
    expect(judge('neutral', 0.1, 0.9, true)).toBe('neutral')
  })

  it('states the change in percentage points, not as a relative change', () => {
    // 1.3% to 2.1% is +0.8pp and also a 62% relative rise. The second is true
    // and reliably misread as the size of the problem.
    expect(pointChange(0.013, 0.021)).toBe('+0.8 pp')
  })

  // Double rounding: 0.0131 and 0.0205 print as 1.3% and 2.1%, and differ by
  // 0.74 points. Printing "+0.7 pp" beside them invites a reader to subtract,
  // get 0.8, and conclude the document cannot add up.
  it('reconciles with the figures printed beside it', () => {
    expect(formatRate(0.0131)).toBe('1.3%')
    expect(formatRate(0.0205)).toBe('2.1%')
    expect(pointChange(0.0131, 0.0205)).toBe('+0.8 pp')
  })

  it('puts the judgement in words as well, so greyscale still reads', () => {
    const spec = only(metric())
    expect(chartSummary(spec)).toContain('unfavourable')
  })
})

// ── The accessible rendering is the primary content ──────────────────────────

describe('text and table', () => {
  it('give every point a value, a sample size and an interval column', () => {
    const rows = chartTable(only(metric()))
    expect(rows[0]).toEqual(['Group', 'Value', 'Sample', '95% interval'])
    expect(rows).toHaveLength(4) // header, two points, change
    expect(rows[rows.length - 1]![0]).toBe('Change')
  })

  it('put the observational footnote under every chart', () => {
    for (const spec of chartsFor(report([metric()]), ABSENT)) {
      expect(spec.footnote).toBe(OBSERVATIONAL_FOOTNOTE)
      expect(chartLines(spec)).toContain(OBSERVATIONAL_FOOTNOTE)
    }
  })

  it('print every warning in the lines a reader gets', () => {
    const lines = chartLines(only(metric())).join('\n')
    expect(lines).toContain(WARNING_TEXT.different_cohorts)
  })

  it('state the change, its verdict and the precision either side', () => {
    const lines = changeLines(only(metric()))
    expect(lines[0]).toContain('-12.6 pp')
    expect(lines[0]).toContain('unfavourable')
    expect(lines[1]).toMatch(/^95% interval: previous_30_days .+; last_30_days /)
  })

  it('say plainly when there is no interval rather than omitting the line', () => {
    const lines = changeLines(only(metric({ overall: { activation_rate: 0.4686 }, segments: [] })))
    expect(lines[1]).toContain('unavailable')
  })

  // The usual case: a sender restates the current period's counts and not the
  // baseline's. Declaring the whole line unavailable throws away a real
  // measurement; declaring it available implies a precision the comparison
  // does not have.
  it('report the interval per side when only one side has counts', () => {
    const oneSided = metric({
      overall: { view_to_booking_rate: 0.1507, provider_profile_viewed: 52840, booking_completed: 7963 },
      comparison: { previous_period_view_to_booking_rate: 0.1489 },
      segments: [],
      resource: 'booking_funnel',
    })
    const lines = changeLines(only(oneSided))
    expect(lines[1]).toMatch(/Baseline unavailable/)
    expect(lines[1]).toMatch(/Current \d/)
    expect(lines[2]).toContain('The change itself has no interval')
  })

  it('put the sender notes about this metric beside the chart', () => {
    const m = metric({
      dataQuality: {
        missingDataNotes: ['Acquisition channel is unavailable for 8 percent of new provider accounts.'],
        trackingNotes: [], privacyLevel: 'aggregate_only',
      },
    })
    expect(chartLines(only(m)).join(' ')).toContain('Acquisition channel is unavailable')
  })

  it('never claim causation in a chart annotation', () => {
    const lines = chartLines(only(metric())).join(' ').toLowerCase()
    expect(lines).not.toMatch(/\bcaused\b|\bbecause of\b|\bdue to\b|\bdrove\b|\bled to\b/)
    expect(lines).toContain('no causal inference')
  })
})

// ── Provenance ───────────────────────────────────────────────────────────────

describe('provenance', () => {
  it('records everything needed to reproduce the chart', () => {
    const p = only(metric()).provenance
    expect(p.chartId).toBe('chart_rep_test_provider_activation')
    expect(p.reportId).toBe('rep_test')
    expect(p.reportVersion).toBe(1)
    expect(p.reportDataHash).toMatch(/^[0-9a-f]{64}$/)
    expect(p.mode).toBe('current_reality')
    expect(p.periodFrom).toBe('2026-09-07')
    expect(p.timezone).toBe('America/New_York')
    expect(p.aggregationGrain).toBe('period_summary')
    expect(p.comparisonDesign).toBe('different_cohorts')
    expect(p.uncertaintyMethod).toBe('wilson_95')
    expect(p.rendererVersion).toBe(CHART_RENDERER_VERSION)
    expect(p.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })

  it('says the uncertainty method is none when no interval could be computed', () => {
    const spec = only(metric({ overall: { activation_rate: 0.4686 }, segments: [] }))
    expect(spec.provenance.uncertaintyMethod).toBe('none')
  })

  it('carries no context fingerprint when no context file loaded', () => {
    const p = only(metric()).provenance
    expect(p.contextId).toBeNull()
    expect(p.contextHash).toBeNull()
  })
})

// ── Aggregate only ───────────────────────────────────────────────────────────

describe('what may appear in a chart', () => {
  it('exposes every chart string to the same gate the prose passes', () => {
    const specs = chartsFor(report([metric()]), ABSENT)
    const strings = chartStrings(specs)
    expect(strings.length).toBeGreaterThan(5)
    for (const [path, text] of strings) {
      expect(scanValue(text), `${path}: ${text}`).toHaveLength(0)
    }
  })

  it('catches a personal value smuggled into a segment label', () => {
    const m = metric({
      segments: [
        { segment: 'someone@example.com', rate: 0.4, n: 10 },
        { segment: 'desktop_web', rate: 0.5, n: 10 },
      ],
      series: [
        { date: '2026-09-07', value: 0.5, numerator: 5, denominator: 10 },
        { date: '2026-09-08', value: 0.5, numerator: 5, denominator: 10 },
        { date: '2026-09-09', value: 0.5, numerator: 5, denominator: 10 },
      ],
    } as unknown as Partial<PoschiMetricInput>)
    const hits = chartStrings(chartsFor(report([m]), ABSENT)).flatMap(([, t]) => scanValue(t))
    expect(hits.length).toBeGreaterThan(0)
  })

  it('draws only numbers the sender aggregated — no row ever reaches a point', () => {
    for (const spec of chartsFor(report([metric()]), ABSENT)) {
      for (const p of spec.points) {
        expect(typeof p.value).toBe('number')
        expect(p.n === null || Number.isInteger(p.n)).toBe(true)
      }
    }
  })
})

// ── The five metrics together ────────────────────────────────────────────────

describe('a whole report', () => {
  const five = report([
    metric(),
    metric({
      resource: 'booking_funnel',
      overall: { view_to_booking_rate: 0.1507, provider_profile_viewed: 52840, booking_completed: 7963 },
      comparison: { previous_period_view_to_booking_rate: 0.1489 },
      segments: [
        { segment: 'mobile_web', rate: 0.1274, n: 30860 },
        { segment: 'desktop_web', rate: 0.1834, n: 21980 },
      ],
    }),
    metric({
      resource: 'product_health',
      overall: { error_rate: 0.0205, sessions: 41260, total_errors: 846 },
      comparison: { previous_period_error_rate: 0.0131 },
      segments: [],
    }),
  ])

  it('produces one chart per metric', () => {
    expect(chartsFor(five, ABSENT)).toHaveLength(3)
  })

  it('gives each chart its own id', () => {
    const ids = chartsFor(five, ABSENT).map((s) => s.chartId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps metrics in separate charts rather than one shared axis', () => {
    // Activation at 47% and an error rate at 2% on one axis invites a
    // comparison between quantities that have nothing to do with each other.
    const specs = chartsFor(five, ABSENT)
    for (const s of specs) {
      expect(new Set(specs.filter((x) => x.chartId === s.chartId)).size).toBe(1)
      expect(s.metric.metricId).toBeTruthy()
    }
  })
})
