// daemon/src/integrations/poschi/charts/eligibility.ts
//
// Which picture the data earns, and which it does not.
//
// ── The rule the whole file exists for ───────────────────────────────────────
//
// A trend line drawn through two points is a lie in a shape a reader trusts
// more than a sentence. It asserts that the value moved continuously between
// the endpoints, that the thing measured at one end is the thing measured at
// the other, and that the space between them was observed. A period summary
// supports none of that, and no caption underneath repairs it — the eye reads
// the line and stops.
//
// So chart kind is decided by what is present, not by what would look best:
//
//   three or more time points, same population   -> a line
//   three or more points that are COHORTS        -> bars, never joined
//   a baseline and a current figure              -> a paired comparison
//   anything less                                -> a table, and say why
//
// ── Warnings travel with the chart, not with the report ──────────────────────
//
// A comparability warning printed in a limitations section three pages later
// does not reach the person looking at the picture. Every warning here is bound
// to the chart it qualifies and renders beside it, in both the PDF and the UI.

import type { PoschiReportInput } from '../ingest/schema.js'
import type { ContextLoad } from '../decisions/context.js'
import {
  CHART_RENDERER_VERSION, contextFingerprint, sha256, toChartMetric,
  type AnalysisMode, type ChartMetric, type ChartPoint, type ChartProvenance,
} from './model.js'

export type ChartKind = 'paired_comparison' | 'trend_line' | 'segment_bars' | 'table_only'

export type WarningCode =
  | 'different_cohorts'
  | 'source_unverified'
  | 'uncertainty_unavailable'
  | 'definition_changed'
  | 'too_few_points_for_trend'
  | 'no_reliable_denominator'
  | 'simulation'

export interface ChartWarning {
  code: WarningCode
  /** Rendered verbatim beside the chart. */
  text: string
  tone: 'amber' | 'neutral'
}

export interface ChartSpec {
  chartId: string
  kind: ChartKind
  title: string
  subtitle: string
  metric: ChartMetric
  /** The points to draw, already ordered. */
  points: ChartPoint[]
  /** True only for a `trend_line`, and only where the points are joinable. */
  connectPoints: boolean
  /** Index after which the line must break, for a definition change. */
  breakAfterIndex: number | null
  warnings: ChartWarning[]
  /** Under every chart, without exception. */
  footnote: string
  provenance: ChartProvenance
}

/** The one sentence that goes under every chart in the document. */
export const OBSERVATIONAL_FOOTNOTE =
  'Observational data; no causal inference. Poschi records what happened, never what would have happened otherwise.'

export const WARNING_TEXT: Record<WarningCode, string> = {
  different_cohorts: 'Different cohorts: movement may reflect population composition.',
  source_unverified: 'Measurement source unverified in reviewed artifact.',
  uncertainty_unavailable:
    'Uncertainty unavailable: the sender supplied no numerator and denominator for this figure.',
  definition_changed: 'The metric definition changed inside this window. The series is broken at that date and '
    + 'the values either side are not comparable.',
  too_few_points_for_trend: 'Two period summaries only. Shown as a paired comparison because a line between '
    + 'two points would assert movement nobody measured.',
  no_reliable_denominator: 'No reliable denominator: this rate is shown without precision it does not have.',
  simulation: 'SIMULATION — fictional test scenario, not derived from the current Poschi repository. '
    + 'No production decision should be made from this chart.',
}

function warn(code: WarningCode, tone: 'amber' | 'neutral' = 'amber'): ChartWarning {
  return { code, text: WARNING_TEXT[code], tone }
}

/**
 * Whether these points may be joined by a line.
 *
 * Two different comparisons get confused here and must not be. `comparisonDesign`
 * describes the BASELINE against the CURRENT figure — whether those two numbers
 * describe the same people. A daily series is a separate thing: one metric
 * computed on successive days, where consecutive points are consecutive
 * observations by construction. A cross-cohort baseline does not make Tuesday
 * and Wednesday incomparable, so it warns without forbidding the line.
 *
 * What does forbid it is points that are not days at all. Retention by signup
 * cohort gives three values in a row — 2026_06, 2026_07, 2026_08 — and joining
 * them draws a trajectory no provider ever travelled, because each point is a
 * different set of people measured once. Those are bars.
 */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function joinable(metric: ChartMetric): boolean {
  if (metric.series.length < 3) return false
  return metric.series.every((p) => ISO_DATE.test(p.label))
}

function warningsFor(metric: ChartMetric, kind: ChartKind, mode: AnalysisMode): ChartWarning[] {
  const out: ChartWarning[] = []
  if (mode === 'future_simulation') out.push(warn('simulation'))
  if (metric.comparisonDesign === 'different_cohorts') out.push(warn('different_cohorts'))
  if (metric.sourceVerification === 'unverified') out.push(warn('source_unverified'))
  if (metric.definitionChangedAt) out.push(warn('definition_changed'))
  if (kind === 'paired_comparison' && metric.series.length > 0 && metric.series.length < 3) {
    out.push(warn('too_few_points_for_trend', 'neutral'))
  }
  const hasInterval = Boolean(metric.current?.interval || metric.baseline?.interval)
  if (metric.unit === 'rate' && !hasInterval) out.push(warn('uncertainty_unavailable'))
  if (metric.unit === 'rate' && metric.denominator === null && metric.sampleSize === null) {
    out.push(warn('no_reliable_denominator'))
  }
  return out
}

function kindFor(metric: ChartMetric): ChartKind {
  if (metric.series.length >= 3) return joinable(metric) ? 'trend_line' : 'segment_bars'
  if (metric.current && metric.baseline) return 'paired_comparison'
  if (metric.segments.length >= 2) return 'segment_bars'
  return 'table_only'
}

function pointsFor(metric: ChartMetric, kind: ChartKind): ChartPoint[] {
  if (kind === 'trend_line') return metric.series
  if (kind === 'segment_bars') return metric.series.length >= 3 ? metric.series : metric.segments
  if (kind === 'paired_comparison') {
    return [metric.baseline, metric.current].filter((p): p is ChartPoint => p !== null)
  }
  return []
}

function breakIndexFor(metric: ChartMetric, points: ChartPoint[]): number | null {
  if (!metric.definitionChangedAt) return null
  const at = points.findIndex((p) => p.label >= metric.definitionChangedAt!)
  return at > 0 ? at - 1 : null
}

export interface ChartOptions {
  mode?: AnalysisMode
  now?: Date
}

function provenanceFor(
  chartId: string,
  metric: ChartMetric,
  report: PoschiReportInput,
  reportVersion: number,
  ctx: ContextLoad,
  kind: ChartKind,
  mode: AnalysisMode,
  now: Date,
): ChartProvenance {
  const fp = contextFingerprint(ctx)
  const grain = kind === 'trend_line' ? 'daily'
    : kind === 'segment_bars' ? 'segment'
      : 'period_summary'
  return {
    chartId,
    reportId: report.reportId,
    reportVersion,
    reportDataHash: sha256(report.metrics),
    contextId: fp.id,
    contextVersion: fp.version,
    contextHash: fp.hash,
    mode,
    periodFrom: report.period.from,
    periodTo: report.period.to,
    timezone: report.period.timezone,
    aggregationGrain: grain,
    segmentDefinition: kind === 'segment_bars' && metric.segments.length > 0
      ? metric.segments.map((s) => s.label).join(', ')
      : 'none',
    metricDefinition: metric.metricDefinition,
    comparisonDesign: metric.comparisonDesign,
    uncertaintyMethod: metric.current?.interval || metric.baseline?.interval ? 'wilson_95' : 'none',
    dataQualityFlags: metric.dataQualityFlags,
    generatedAt: now.toISOString(),
    rendererVersion: CHART_RENDERER_VERSION,
  }
}

/** One chart per metric, plus the executive comparison across all of them. */
export function chartsFor(
  report: PoschiReportInput,
  ctx: ContextLoad,
  reportVersion = 1,
  opts: ChartOptions = {},
): ChartSpec[] {
  const mode = opts.mode ?? 'current_reality'
  const now = opts.now ?? new Date()

  return report.metrics.map((m) => {
    const metric = toChartMetric(m, report, ctx)
    const kind = kindFor(metric)
    const points = pointsFor(metric, kind)
    const chartId = `chart_${report.reportId}_${metric.metricId}`

    const subtitle = kind === 'trend_line' ? 'Daily values across the window'
      : kind === 'segment_bars' && metric.series.length >= 3
        ? 'Cohorts, shown separately because they are different groups'
        : kind === 'segment_bars' ? 'Aggregate segments'
          : kind === 'paired_comparison' ? 'Baseline against current'
            : 'Not enough was supplied to draw anything'

    return {
      chartId,
      kind,
      title: metric.title,
      subtitle,
      metric,
      points,
      connectPoints: kind === 'trend_line',
      breakAfterIndex: kind === 'trend_line' ? breakIndexFor(metric, points) : null,
      warnings: warningsFor(metric, kind, mode),
      footnote: OBSERVATIONAL_FOOTNOTE,
      provenance: provenanceFor(chartId, metric, report, reportVersion, ctx, kind, mode, now),
    }
  })
}

/** The five-metric comparison that sits under the executive summary. Its own
 *  spec rather than a chart per metric, because the point of it is the set. */
export function executiveChart(specs: ChartSpec[]): ChartSpec[] {
  return specs.filter((s) => s.metric.current !== null && s.metric.baseline !== null)
}

// ── The PII gate's view of a chart ───────────────────────────────────────────

/**
 * Every string a chart contributes to the page.
 *
 * Charts go through the same gate as the prose, because a segment label is
 * sender-supplied text and nothing else stops "segment: jane@..." reaching a
 * document that gets emailed. A field added to ChartSpec and not added here is
 * a field that never gets scanned.
 */
export function chartStrings(specs: ChartSpec[]): Array<[string, string]> {
  return specs.flatMap((s, i) => [
    [`chart[${i}].title`, s.title] as [string, string],
    [`chart[${i}].subtitle`, s.subtitle] as [string, string],
    [`chart[${i}].footnote`, s.footnote] as [string, string],
    [`chart[${i}].metricDefinition`, s.metric.metricDefinition] as [string, string],
    [`chart[${i}].segmentDefinition`, s.provenance.segmentDefinition] as [string, string],
    // Every label the SPEC carries, not only the ones this chart kind happened
    // to draw. A segment that today loses to a daily series still travels with
    // the stored record, and a renderer that starts drawing it later must not
    // be the first thing to notice what is in it.
    // Defensive on every list. A chart spec is STORED, and a report filed
    // before one of these fields existed still has to pass the gate rather
    // than crash it — a scan that throws is a scan that ran on nothing, and
    // the export would refuse a clean report while reporting a type error.
    ...(s.metric.segments ?? []).map((p, j) => [`chart[${i}].segment[${j}].label`, p.label] as [string, string]),
    ...(s.metric.series ?? []).map((p, j) => [`chart[${i}].series[${j}].label`, p.label] as [string, string]),
    ...(s.points ?? []).map((p, j) => [`chart[${i}].point[${j}].label`, p.label] as [string, string]),
    ...(s.warnings ?? []).map((w, j) => [`chart[${i}].warning[${j}]`, w.text] as [string, string]),
    ...(s.metric.dataQualityFlags ?? []).map((f, j) => [`chart[${i}].dataQuality[${j}]`, f] as [string, string]),
  ])
}
