// daemon/src/integrations/poschi/charts/model.ts
//
// What a metric looks like when it is about to become a picture.
//
// ── A chart is a claim, and a stronger one than a sentence ───────────────────
//
// Prose hedges; a line does not. Two points joined by a line say "this moved
// continuously between these dates" whether or not anything was measured in
// between, and a reader believes the line over the caveat beside it. So the
// normalisation here records not just the numbers but what is missing around
// them — whether the two figures describe the same population, whether an
// interval can be computed at all, whether anybody verified where the number
// came from — and the eligibility rules downstream refuse to draw shapes those
// answers do not support.
//
// ── Nothing is inferred that is not already true in the payload ──────────────
//
// Two derivations look like guesses and are not. The numerator and denominator
// are FOUND, not assumed: a pair of counts is accepted only when its quotient
// reproduces the rate the sender already stated, to the precision the sender
// stated it. And directionality comes from a table of metrics whose meaning is
// settled, defaulting to `neutral` — which renders grey — for anything else,
// because colouring a movement good or bad is a judgement and a wrong one is
// worse than no colour at all.

import { createHash } from 'node:crypto'
import type { PoschiMetricInput, PoschiReportInput } from '../ingest/schema.js'
import { headlineValues, trendOf, type Trend } from '../analysis.js'
import { cohortComparisonOf, noiseCheck, classifyNotes } from '../decisions/explanations.js'
import type { ContextLoad } from '../decisions/context.js'

/** Bumped when the drawn output changes in a way a reader would notice. A
 *  chart in a filed report is evidence; which version drew it is part of it. */
export const CHART_RENDERER_VERSION = '1.0.0'

export type Directionality = 'higher_is_better' | 'lower_is_better' | 'neutral'
export type ChartUnit = 'rate' | 'count' | 'duration_ms' | 'unknown'
export type AnalysisMode = 'current_reality' | 'future_simulation'

export type ComparisonDesign =
  | 'same_population_over_time'
  | 'different_cohorts'
  | 'different_segments'
  | 'unknown'

export type SourceVerification = 'verified' | 'unverified' | 'unknown'

export interface Interval {
  low: number
  high: number
  method: 'wilson_95'
}

export interface ChartPoint {
  label: string
  value: number
  /** Denominator behind this point. Null when the sender did not state one. */
  n: number | null
  numerator: number | null
  /** Null when no interval could be computed — which the chart must say. */
  interval: Interval | null
}

export interface Period { from: string; to: string; timezone: string }

export interface ChartMetric {
  metricId: string
  title: string
  unit: ChartUnit
  directionality: Directionality
  numerator: number | null
  denominator: number | null
  current: ChartPoint | null
  baseline: ChartPoint | null
  currentPeriod: Period | null
  baselinePeriod: Period | null
  comparisonDesign: ComparisonDesign
  sampleSize: number | null
  /** Ordered time points. Empty is the normal case today: the report schema
   *  carries period summaries, not a daily series. */
  series: ChartPoint[]
  /** Aggregate slices. Never rows, never identities. */
  segments: ChartPoint[]
  dataQualityFlags: string[]
  sourceVerification: SourceVerification
  /** The date a definition changed inside the window, when one is recorded.
   *  A series must be broken here rather than drawn through it. */
  definitionChangedAt: string | null
  /** Movement relative to ordinary variation. `flat` and `noise_live` both mean
   *  the chart must not colour the change as good or bad. */
  trend: Trend
  movementExceedsNoise: boolean
  metricDefinition: string
}

// ── Uncertainty ──────────────────────────────────────────────────────────────

const Z_95 = 1.959963984540054

/**
 * Wilson score interval at 95%.
 *
 * Chosen over the normal approximation because these rates run close to zero —
 * a no-show rate of 6% on a few thousand appointments — where the normal
 * interval reaches below zero and reports an impossible lower bound. Wilson
 * stays inside [0, 1] by construction.
 *
 * Null rather than a wide interval when the inputs do not support one: an
 * invented interval is read as a measurement.
 */
export function wilson95(numerator: number | null, denominator: number | null): Interval | null {
  if (numerator === null || denominator === null) return null
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null
  if (denominator <= 0 || numerator < 0 || numerator > denominator) return null

  const n = denominator
  const p = numerator / n
  const z2 = Z_95 * Z_95
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n)
  const half = (Z_95 / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
  return {
    low: Math.max(0, centre - half),
    high: Math.min(1, centre + half),
    method: 'wilson_95',
  }
}

/**
 * The counts behind a stated rate, when the payload already contains them.
 *
 * Not a guess: a pair is accepted only when its quotient reproduces the stated
 * rate to the precision the rate was stated at. Two pairs that both reproduce
 * it means the payload does not say which is meant, and the answer is null —
 * the chart then says uncertainty is unavailable, which is true.
 */
export function deriveRatio(
  bag: Record<string, unknown> | undefined,
  value: number | null,
): { numerator: number; denominator: number } | null {
  if (!bag || value === null || !Number.isFinite(value)) return null
  if (value < 0 || value > 1) return null

  const counts = Object.values(bag)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && Number.isInteger(v))
  if (counts.length < 2) return null

  // The rate arrives rounded. Accept a pair only if it lands inside that
  // rounding, so a coincidental near-match on unrelated counts is rejected.
  const decimals = (String(value).split('.')[1] ?? '').length
  const tolerance = Math.max(0.5 * Math.pow(10, -Math.max(decimals, 3)), 1e-9)

  const hits: Array<{ numerator: number; denominator: number }> = []
  for (const denominator of counts) {
    if (denominator <= 0) continue
    for (const numerator of counts) {
      if (numerator > denominator) continue
      if (Math.abs(numerator / denominator - value) <= tolerance) {
        hits.push({ numerator, denominator })
      }
    }
  }
  if (hits.length !== 1) return null
  return hits[0]!
}

// ── Meaning that is not in the payload ───────────────────────────────────────

/**
 * Which way is better, for metrics whose meaning is settled.
 *
 * Deliberately a short list with a `neutral` default. Colour is an assertion
 * about whether the business should be pleased, and the report schema carries
 * no field saying so. Guessing from a name — treating anything containing
 * "rate" as good — would eventually paint a rising error rate green.
 */
const DIRECTIONALITY: Record<string, Directionality> = {
  provider_activation: 'higher_is_better',
  provider_retention: 'higher_is_better',
  booking_funnel: 'higher_is_better',
  cancellations: 'lower_is_better',
  cancellations_and_no_shows: 'lower_is_better',
  product_health: 'lower_is_better',
}

export function directionalityOf(metricId: string): Directionality {
  return DIRECTIONALITY[metricId] ?? 'neutral'
}

const TITLES: Record<string, string> = {
  provider_activation: 'Provider activation',
  provider_retention: 'Provider retention',
  booking_funnel: 'Booking funnel conversion',
  cancellations: 'Late client cancellations',
  cancellations_and_no_shows: 'Cancellations and no shows',
  product_health: 'Product health error rate',
}

export function titleOf(metricId: string): string {
  return TITLES[metricId] ?? metricId.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

function unitOf(value: number | null): ChartUnit {
  if (value === null) return 'unknown'
  return value > 0 && value <= 1 ? 'rate' : 'count'
}

/**
 * Whether anyone established where the number comes from.
 *
 * Read from the context file's own account of the metric, not from the sender's
 * confidence in itself. A metric whose limitations say the source could not be
 * traced in the reviewed code is `unverified`, and its chart carries that on
 * its face rather than in a footnote.
 */
export function sourceVerificationOf(metricId: string, ctx: ContextLoad): SourceVerification {
  if (ctx.state !== 'loaded') return 'unknown'
  const def = ctx.context.metricDefinitions.find((m) => m.id === metricId)
  if (!def) return 'unknown'
  const untraceable = def.knownLimitations.some((l) =>
    /cannot be traced|no source|not be established|has no source|does not exist in the reviewed/i.test(l))
  return untraceable ? 'unverified' : 'verified'
}

function comparisonDesignOf(metric: PoschiMetricInput): ComparisonDesign {
  const cc = cohortComparisonOf(metric)
  if (cc) return cc.key === 'segment' ? 'different_segments' : 'different_cohorts'
  const notes = classifyNotes(metric)
  if (notes.some((n) => n.kind === 'comparison_design')) return 'different_cohorts'
  return 'unknown'
}

const DISCRIMINATORS = ['cohort', 'period', 'window', 'segment'] as const

/** Aggregate slices, with a denominator where one was given. */
function segmentsOf(metric: PoschiMetricInput): ChartPoint[] {
  const out: ChartPoint[] = []
  for (const seg of metric.segments ?? []) {
    const key = DISCRIMINATORS.find((k) => typeof (seg as Record<string, unknown>)[k] === 'string')
    if (!key) continue
    const raw = seg as Record<string, unknown>
    const value = typeof raw.rate === 'number' ? raw.rate
      : typeof raw.value === 'number' ? raw.value : null
    if (value === null || !Number.isFinite(value)) continue
    const n = typeof raw.n === 'number' ? raw.n : null
    const numerator = n !== null && value >= 0 && value <= 1 ? Math.round(value * n) : null
    out.push({
      label: String(raw[key]),
      value,
      n,
      numerator,
      interval: wilson95(numerator, n),
    })
  }
  return out
}

/** Time points, when the sender supplies them. Absent from the schema today. */
function seriesOf(metric: PoschiMetricInput): ChartPoint[] {
  const raw = (metric as unknown as { series?: unknown }).series
  if (!Array.isArray(raw)) return []
  const out: ChartPoint[] = []
  for (const p of raw) {
    if (!p || typeof p !== 'object') continue
    const r = p as Record<string, unknown>
    const date = typeof r.date === 'string' ? r.date : null
    const value = typeof r.value === 'number' ? r.value : null
    if (!date || value === null || !Number.isFinite(value)) continue
    const n = typeof r.denominator === 'number' ? r.denominator : null
    const numerator = typeof r.numerator === 'number' ? r.numerator : null
    out.push({ label: date, value, n, numerator, interval: wilson95(numerator, n) })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label))
}

/** A recorded definition change inside the window breaks a series rather than
 *  being drawn through. Read from the sender's own note. */
function definitionChangeIn(metric: PoschiMetricInput): string | null {
  for (const n of classifyNotes(metric)) {
    if (n.kind !== 'instrumentation_changed') continue
    const m = /\b(\d{4}-\d{2}-\d{2})\b/.exec(n.text)
    if (m) return m[1]!
  }
  return null
}

export function toChartMetric(
  metric: PoschiMetricInput,
  report: PoschiReportInput,
  ctx: ContextLoad,
): ChartMetric {
  const { current, previous } = headlineValues(metric)
  const ratio = deriveRatio(metric.overall, current)
  const baselineRatio = (() => {
    // The baseline's counts are rarely restated; where the sender gave a cohort
    // size for it, use that with the rate it stated.
    const cc = cohortComparisonOf(metric)
    if (previous === null || cc?.previousN == null) return null
    return { numerator: Math.round(previous * cc.previousN), denominator: cc.previousN }
  })()

  const cc = cohortComparisonOf(metric)
  const noise = noiseCheck(metric)

  const comparison = (metric.comparison ?? {}) as Record<string, unknown>
  const baselinePeriod: Period | null =
    typeof comparison.comparison_period_from === 'string'
      && typeof comparison.comparison_period_to === 'string'
      ? {
          from: comparison.comparison_period_from,
          to: comparison.comparison_period_to,
          timezone: report.period.timezone,
        }
      : null

  return {
    metricId: metric.resource,
    title: titleOf(metric.resource),
    unit: unitOf(current),
    directionality: directionalityOf(metric.resource),
    numerator: ratio?.numerator ?? null,
    denominator: ratio?.denominator ?? null,
    current: current === null ? null : {
      label: cc?.currentLabel ?? 'Current',
      value: current,
      n: ratio?.denominator ?? cc?.currentN ?? metric.sampleSize ?? null,
      numerator: ratio?.numerator ?? null,
      interval: wilson95(ratio?.numerator ?? null, ratio?.denominator ?? null),
    },
    baseline: previous === null ? null : {
      label: cc?.previousLabel ?? 'Baseline',
      value: previous,
      n: baselineRatio?.denominator ?? cc?.previousN ?? null,
      numerator: baselineRatio?.numerator ?? null,
      interval: wilson95(baselineRatio?.numerator ?? null, baselineRatio?.denominator ?? null),
    },
    currentPeriod: { from: report.period.from, to: report.period.to, timezone: report.period.timezone },
    baselinePeriod,
    comparisonDesign: comparisonDesignOf(metric),
    sampleSize: typeof metric.sampleSize === 'number' ? metric.sampleSize : null,
    series: seriesOf(metric),
    segments: segmentsOf(metric),
    dataQualityFlags: [
      ...(metric.dataQuality?.trackingNotes ?? []),
      ...(metric.dataQuality?.missingDataNotes ?? []),
    ],
    sourceVerification: sourceVerificationOf(metric.resource, ctx),
    definitionChangedAt: definitionChangeIn(metric),
    trend: trendOf(current, previous),
    movementExceedsNoise: noise.liveness === 'ruled_out',
    metricDefinition: metric.metricDefinition,
  }
}

// ── Provenance ───────────────────────────────────────────────────────────────

export interface ChartProvenance {
  chartId: string
  reportId: string
  reportVersion: number
  reportDataHash: string
  contextId: string | null
  contextVersion: string | null
  contextHash: string | null
  mode: AnalysisMode
  periodFrom: string
  periodTo: string
  timezone: string
  aggregationGrain: 'period_summary' | 'daily' | 'segment'
  segmentDefinition: string
  metricDefinition: string
  comparisonDesign: ComparisonDesign
  uncertaintyMethod: 'wilson_95' | 'none'
  dataQualityFlags: string[]
  generatedAt: string
  rendererVersion: string
}

export function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex')
}

export function contextFingerprint(ctx: ContextLoad): {
  id: string | null; version: string | null; hash: string | null
} {
  if (ctx.state !== 'loaded') return { id: null, version: null, hash: null }
  return {
    id: ctx.context.contextId,
    version: ctx.context.contextVersion,
    hash: sha256(ctx.context),
  }
}
