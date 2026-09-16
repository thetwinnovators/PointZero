// daemon/src/integrations/poschi/analysis.ts
//
// Turning a validated Poschi report into observations, evidence and a draft.
//
// ── Nothing here is generated ────────────────────────────────────────────────
//
// Every sentence this produces is assembled from figures that arrived in the
// report. No model is called, and that is a decision rather than an omission.
// The numbers are already numbers; the only thing a model would add is prose,
// and prose is exactly where a finding acquires detail nobody measured. This
// document gets emailed to the business it is about — the cost of one invented
// clause is higher than the benefit of all the fluent ones.
//
// Where a figure is missing, the text says it is missing. It never rounds an
// absence into a number.
//
// ── The ceiling is structural ────────────────────────────────────────────────
//
// A Poschi report is application data: it records what providers did, never
// what they would have done otherwise. So every observation is `observation`
// level, never `validated`, and confidence is capped well below certainty
// however emphatic the sender's own `validity` field is. Reaching higher needs
// a different kind of evidence, not a stronger adjective.

import type { FlowEvidence } from '../../core/contracts/index.js'
import {
  POSCHI_SCOPE,
  type PoschiIntelligenceReport, type ReportObservation, type ReportRecommendation,
} from './reports/types.js'
import type { MetricValidity, PoschiMetricInput, PoschiReportInput } from './ingest/schema.js'
import { decideAll, type MetricDecision } from './decisions/decide.js'
import { EXPLANATION_LABEL } from './decisions/explanations.js'
import { POSCHI_CONTEXT_PATH, type ContextLoad } from './decisions/context.js'
import { contextNote } from './decisions/render.js'
import { chartsFor } from './charts/eligibility.js'
import { usabilityFor } from './charts/usability.js'
import type { AnalysisMode } from './charts/model.js'

/**
 * How much weight the sender's own validity rating earns.
 *
 * Capped at 0.65 at the top. "strong" is the sender's view of its own data, and
 * a single system's self-report is not strong evidence about the world however
 * clean the extract — the same reason the research agent caps web sources.
 */
const CONFIDENCE_FOR: Record<MetricValidity, number> = {
  insufficient: 0.15,
  limited: 0.35,
  usable: 0.55,
  strong: 0.65,
}

/** Keys a numeric headline plausibly hides behind. The schema leaves `overall`
 *  and `comparison` as open objects, so this looks for the usual names and
 *  reports honestly when it finds none rather than picking something. */
const VALUE_KEYS = ['rate', 'value', 'percent', 'percentage', 'share', 'count', 'total', 'n', 'median', 'mean']

/** A value under one of the plain names, and nothing else. */
function namedValue(bag: Record<string, unknown> | undefined): number | null {
  if (!bag) return null
  for (const key of VALUE_KEYS) {
    const v = bag[key]
    if (typeof v === 'number' && Number.isFinite(v)) return v
  }
  return null
}

export function numericValue(bag: Record<string, unknown> | undefined): number | null {
  if (!bag) return null
  const named = namedValue(bag)
  if (named !== null) return named
  // Fall back to a lone number, which is unambiguous. Two numbers and no
  // recognised name is ambiguous, and a guess there would silently pick one.
  const numbers = Object.values(bag).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  return numbers.length === 1 ? numbers[0]! : null
}

// ── Finding the headline figure when the keys are descriptive ────────────────
//
// `numericValue` alone read one bag at a time and matched key names exactly, so
// a bag of `activation_rate, providers_created, providers_activated, …` matched
// nothing and fell through to the lone-number rule, which cannot fire on seven
// numbers. It returned null. Every report FlowAgent had produced said "not
// stated, with nothing to compare it to" for every metric — and because
// `cohortComparisonOf` and `noiseCheck` both open by requiring those two
// numbers, the cross-cohort check and the variation estimate went dark with it.
// One null, four symptoms, and no error anywhere.
//
// The fix is not a longer list of names, and not substring matching — `overall`
// routinely holds two rates (`cancellation_rate` and `no_show_rate`), so
// "contains rate" picks one by accident. The signal is already in the payload:
// the comparison bag NAMES the figure it is the baseline of.
// `previous_period_no_show_rate` says, unambiguously and in the sender's own
// words, that the headline is `no_show_rate` and not the cancellation rate
// sitting beside it. Reading that correspondence is not a guess.

/** How an exporter marks a figure as the baseline of another one. */
const BASELINE_PREFIXES = [
  'previous_period_', 'prior_period_', 'last_period_', 'previous_', 'prior_', 'baseline_',
]
const BASELINE_SUFFIXES = ['_previous', '_prior', '_baseline']

/** The figure a baseline key is the baseline OF, or null if it is not one. */
export function baselineStem(key: string): string | null {
  for (const p of BASELINE_PREFIXES) if (key.startsWith(p) && key.length > p.length) return key.slice(p.length)
  for (const s of BASELINE_SUFFIXES) if (key.endsWith(s) && key.length > s.length) return key.slice(0, -s.length)
  return null
}

interface Pair { stem: string; current: number; previous: number; namesPeriod: boolean }

function pairsBetween(
  overall: Record<string, unknown> | undefined,
  comparison: Record<string, unknown> | undefined,
): Pair[] {
  const out: Pair[] = []
  for (const [key, prev] of Object.entries(comparison ?? {})) {
    if (typeof prev !== 'number' || !Number.isFinite(prev)) continue
    const stem = baselineStem(key)
    if (!stem) continue
    const cur = overall?.[stem]
    if (typeof cur !== 'number' || !Number.isFinite(cur)) continue
    out.push({ stem, current: cur, previous: prev, namesPeriod: /^(previous|prior|last)_period_/.test(key) })
  }
  return out
}

export type HeadlineBasis = 'named' | 'paired' | 'lone' | 'ambiguous' | 'none'

export interface HeadlineValues {
  current: number | null
  previous: number | null
  /** The `overall` key the figures were read from, when a pair named it. */
  key: string | null
  basis: HeadlineBasis
}

/**
 * The one figure a metric is about, and the one it is compared against.
 *
 * Tried in order of how much the sender actually said: a recognised plain name,
 * then a baseline key naming its own stem, then a lone number. `ambiguous`
 * returns nulls on purpose — two equally-good pairs mean the sender did not say
 * which figure is the headline, and picking one would put a number in front of
 * a reader that nobody chose.
 */
export function headlineValues(
  metric: { overall?: Record<string, unknown>; comparison?: Record<string, unknown> },
): HeadlineValues {
  const plainCurrent = namedValue(metric.overall)
  const plainPrevious = namedValue(metric.comparison)
  if (plainCurrent !== null && plainPrevious !== null) {
    return { current: plainCurrent, previous: plainPrevious, key: null, basis: 'named' }
  }

  let pairs = pairsBetween(metric.overall, metric.comparison)
  // `previous_period_x` states the comparison it is making; `previous_x` only
  // implies one. When both are present the explicit one is what was meant.
  if (pairs.length > 1) {
    const explicit = pairs.filter((p) => p.namesPeriod)
    if (explicit.length > 0) pairs = explicit
  }
  // A proportion is the figure the rest of this engine can actually work with —
  // the variation estimate is defined on proportions and on nothing else.
  if (pairs.length > 1) {
    const rates = pairs.filter((p) => p.current > 0 && p.current <= 1 && p.previous > 0 && p.previous <= 1)
    if (rates.length > 0) pairs = rates
  }
  if (pairs.length === 1) {
    const p = pairs[0]!
    return { current: p.current, previous: p.previous, key: p.stem, basis: 'paired' }
  }
  if (pairs.length > 1) {
    return { current: null, previous: null, key: null, basis: 'ambiguous' }
  }

  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)
  return {
    current,
    previous,
    key: null,
    basis: current === null && previous === null ? 'none' : 'lone',
  }
}

/** Present a rate as a percentage and a count as itself. Guessing wrong in
 *  either direction misstates the finding, so the 0-1 test is the only rule. */
export function formatValue(v: number | null): string {
  if (v === null) return 'not stated'
  if (v > 0 && v <= 1) return `${Math.round(v * 1000) / 10}%`
  return String(Math.round(v * 100) / 100)
}

export type Trend = 'up' | 'down' | 'flat' | 'unknown'

/** Movement between the period and its comparison. `unknown` when either side
 *  is missing — which is different from "flat", and must not render as it. */
export function trendOf(current: number | null, previous: number | null): Trend {
  if (current === null || previous === null) return 'unknown'
  if (previous === 0) return current === 0 ? 'flat' : 'up'
  const change = (current - previous) / Math.abs(previous)
  if (Math.abs(change) < 0.02) return 'flat'
  return change > 0 ? 'up' : 'down'
}

export function observationFrom(metric: PoschiMetricInput): ReportObservation {
  const { current, previous } = headlineValues(metric)
  const trend = trendOf(current, previous)

  const movement = trend === 'unknown'
    ? `${formatValue(current)} this period; nothing comparable was supplied for the previous one.`
    : trend === 'flat'
      ? `${formatValue(current)}, materially unchanged from ${formatValue(previous)}.`
      : `${formatValue(current)}, ${trend} from ${formatValue(previous)}.`

  return {
    title: `${metric.resource.replace(/_/g, ' ')}: ${trend === 'unknown' ? 'measured' : trend}`,
    // The definition leads, because a number whose definition nobody read means
    // whatever the reader assumes it means.
    summary: `${metric.metricDefinition} ${movement}`,
    confidence: CONFIDENCE_FOR[metric.validity],
    // Never `validated`. Product data cannot validate anything — it records
    // what happened, not what would have happened otherwise.
    evidenceLevel: 'observation',
    metric: metric.resource,
    currentValue: current ?? undefined,
    // Null rather than omitted: "nothing to compare against" is a fact about
    // the finding, and dropping the field would hide it.
    comparisonValue: previous,
    trend,
    sampleSize: metric.sampleSize,
  }
}

/** One evidence record per metric.
 *
 *  `sourceRef` names the report AND the resource, because different resources
 *  are different measurements. They are not independent — see the shared
 *  instrumentation limitation below, which every report carries. */
export function evidenceFrom(
  report: PoschiReportInput,
  metric: PoschiMetricInput,
  agentId: string,
  taskId?: string,
): Omit<FlowEvidence, 'id' | 'createdAt'> {
  const { current, previous } = headlineValues(metric)
  return {
    claim: `${metric.metricDefinition} Measured ${formatValue(current)} over ${report.period.from} to `
      + `${report.period.to}, against ${formatValue(previous)} previously, across ${metric.sampleSize} record(s).`,
    stance: 'supports',
    // The kind that caps the causal ladder at correlational, whatever else is
    // true of it.
    kind: 'application_data',
    sourceRef: `poschi:${report.reportId}:${metric.resource}`,
    reliability: CONFIDENCE_FOR[metric.validity],
    relatedEntityIds: [],
    goalIds: [],
    createdByAgentId: agentId,
    taskId,
  }
}

/**
 * The summary, assembled from what actually moved.
 *
 * Ordered by size of movement rather than by the order the metrics arrived, so
 * the first sentence is about the largest change rather than about whichever
 * resource the sender happened to list first.
 */
export function executiveSummaryFrom(
  observations: ReportObservation[],
  period: PoschiReportInput['period'],
): string {
  if (observations.length === 0) {
    return `No metrics were supplied for ${period.from} to ${period.to}, so there is nothing to report.`
  }

  const moved = observations.filter((o) => o.trend === 'up' || o.trend === 'down')
  const flat = observations.filter((o) => o.trend === 'flat')
  const unknown = observations.filter((o) => o.trend === 'unknown')

  const parts: string[] = []
  if (moved.length === 0) {
    parts.push(`Nothing moved materially between ${period.from} and ${period.to}.`)
  } else {
    const named = moved
      .slice(0, 3)
      .map((o) => `${o.metric?.replace(/_/g, ' ')} ${o.trend} to ${formatValue(
        typeof o.currentValue === 'number' ? o.currentValue : null,
      )}`)
    parts.push(
      `Between ${period.from} and ${period.to}, ${named.join('; ')}`
      + `${moved.length > 3 ? `, and ${moved.length - 3} other metric(s) moved` : ''}.`,
    )
  }
  if (flat.length) parts.push(`${flat.length} metric(s) were materially unchanged.`)
  // Stated rather than quietly excluded — a metric nobody could compare is not
  // a metric that stayed the same.
  if (unknown.length) {
    parts.push(`${unknown.length} metric(s) arrived without a comparison period and cannot be called moved or flat.`)
  }
  parts.push('This describes what the data shows. It does not establish why, and nothing here was intervened in.')
  return parts.join(' ')
}

/** What the report is about, in populations rather than people. */
export function affectedGroupsFrom(report: PoschiReportInput): string[] {
  return report.metrics.map((m) =>
    `${m.resource.replace(/_/g, ' ')}: ${m.sampleSize} record(s) over ${report.period.from} to ${report.period.to}`
    + `${m.segments.length ? `, across ${m.segments.length} segment(s)` : ''}`)
}

export function evidenceSummaryFrom(report: PoschiReportInput): string[] {
  const total = report.metrics.reduce((n, m) => n + m.sampleSize, 0)
  return [
    `${report.metrics.length} metric(s) from one Poschi extract, ${total} record(s) in aggregate.`,
    `Report ${report.reportId}, generated ${report.generatedAt}, schema ${report.schemaVersion}.`,
    'No experimental evidence of any kind is present.',
    ...report.metrics
      .filter((m) => m.validity === 'insufficient' || m.validity === 'limited')
      .map((m) => `${m.resource.replace(/_/g, ' ')} was marked "${m.validity}" by the sender.`),
  ]
}

/** What the data could not see. The sender's own notes, plus the one limitation
 *  that is true of every report of this shape. */
export function dataQualityFrom(report: PoschiReportInput): string[] {
  const notes: string[] = []
  for (const m of report.metrics) {
    const label = m.resource.replace(/_/g, ' ')
    for (const n of m.dataQuality.missingDataNotes) notes.push(`${label}: ${n}`)
    for (const n of m.dataQuality.trackingNotes) notes.push(`${label} (tracking): ${n}`)
  }
  if (notes.length === 0) {
    notes.push('The sender recorded no data-quality notes. That is not the same as the data having none.')
  }
  return notes
}

export function limitationsFrom(report: PoschiReportInput): string[] {
  const limitations = [
    'Poschi records what providers and clients did, never what they would have done otherwise.',
    // The one that matters most, and that assessCausality cannot know: several
    // metrics agreeing is weaker corroboration than it looks when all of them
    // come from one system and one instrumentation.
    'Every metric here comes from a single system and a single instrumentation, so agreement between '
      + 'them is weaker corroboration than agreement between independently gathered sources.',
  ]
  const unknownCompare = report.metrics.filter((m) => headlineValues(m).previous === null)
  if (unknownCompare.length) {
    limitations.push(
      `${unknownCompare.length} metric(s) arrived with no comparable previous figure, so no movement can be `
      + 'stated for them at all.',
    )
  }
  const thin = report.metrics.filter((m) => m.sampleSize < 30)
  if (thin.length) {
    limitations.push(
      `${thin.length} metric(s) rest on fewer than 30 records, where ordinary variation is large enough to `
      + 'produce a movement on its own.',
    )
  }
  return limitations
}

/**
 * Recommendations, flattened out of the decisions.
 *
 * One engine. The section and this list are derived from the same call, so they
 * cannot drift — a parallel recommendation path is the bug class that has
 * already bitten this integration twice.
 *
 * Still only ever "find out" or "consider", never "do". Recommending a change
 * on observational data is the move the causal ladder exists to prevent.
 */
export function recommendationsFromDecisions(decisions: MetricDecision[]): ReportRecommendation[] {
  const out: ReportRecommendation[] = []

  for (const d of decisions) {
    if (d.bestDiagnostic) {
      out.push({
        action: `${d.headline} — ${d.bestDiagnostic.text}`,
        priority: d.causalUpgrade ? 'high' : 'medium',
        requiresApproval: true,
        metric: d.metric,
      })
    }
    // Ranked above the diagnostics on purpose. "Plot it by day" is advice you
    // can follow and learn nothing from while a stage in the middle of the
    // funnel emits nothing.
    for (const gap of d.measurementGaps ?? []) {
      out.push({
        action: `${d.metric.replace(/_/g, ' ')}: ${gap}`,
        priority: 'high', requiresApproval: true, metric: d.metric,
      })
    }
    for (const group of d.actionsByBranch) {
      for (const a of group.actions.filter((x) => x.kind === 'remedial')) {
        out.push({
          action: `If "${EXPLANATION_LABEL[group.branch].toLowerCase()}": ${a.text}`,
          priority: a.effort === 'hours' || a.effort === 'days' ? 'medium' : 'low',
          requiresApproval: true,
          repoPaths: a.repoPaths,
          featureFlag: a.featureFlag,
          metric: d.metric,
        })
      }
    }
  }

  if (out.length === 0) {
    out.push({
      action: 'No action is recommended from this report. Nothing here is left open in a way the data can '
        + 'narrow, and nothing is known about what could be changed.',
      priority: 'low',
      requiresApproval: false,
    })
  }
  return out
}

export function buildReportDraft(input: {
  report: PoschiReportInput
  agentId: string
  now?: Date
  id?: string
  version?: number
  /** Absent when the caller has no context file. The draft says so rather than
   *  rendering a thinner section with no explanation. */
  context?: ContextLoad
  /** Which world this report describes. Reaches the charts, which carry it as a
   *  banner, so a simulation can never be mistaken for a measurement. */
  mode?: AnalysisMode
}): PoschiIntelligenceReport {
  const { report } = input
  const now = input.now ?? new Date()
  const iso = now.toISOString()
  const observations = report.metrics.map(observationFrom)
  const context: ContextLoad = input.context ?? { state: 'absent', path: POSCHI_CONTEXT_PATH }
  const decisions = decideAll(report, context)

  return {
    id: input.id ?? `prep_${report.reportId}`,
    domainScope: POSCHI_SCOPE,
    version: input.version ?? 1,
    title: `Poschi Intelligence Report, ${report.period.from} to ${report.period.to}`,
    period: { start: report.period.from, end: report.period.to, timezone: report.period.timezone },
    classification: 'internal_business_intelligence',
    privacyLevel: 'aggregate_only',
    executiveSummary: executiveSummaryFrom(observations, report.period),
    observations,
    recommendations: recommendationsFromDecisions(decisions),
    decisions,
    decisionContextNote: contextNote(context),
    decisionConstraints: context.state === 'loaded'
      ? context.context.constraints.map((c) => c.description)
      : [],
    // Decided once, here, where both the payload and the context are in hand.
    // Neither renderer gets to decide what a number may be drawn as.
    charts: chartsFor(report, context, input.version ?? 1, { mode: input.mode, now }),
    // Ordered stages and per-surface aggregates, read once here so the funnel
    // in the picture is the same funnel the decisions were made from.
    usability: usabilityFor(report),
    // What a metric cannot see is a property of the metric, not of any one
    // week's figures, so it belongs on every report that carries that metric.
    limitations: [
      ...limitationsFrom(report),
      ...(context.state === 'loaded'
        ? context.context.metricDefinitions
            .filter((m) => report.metrics.some((x) => x.resource === m.id))
            .flatMap((m) => m.knownLimitations.map((k) => `${m.name}: ${k}`))
        : []),
    ],
    // Left empty here on purpose. Confounders are raised by the Critic against
    // the claim's own wording, and inventing them at draft time would put a
    // list of suspicions into the report before anything had been reviewed.
    possibleConfounders: [],
    affectedGroups: affectedGroupsFrom(report),
    evidenceSummary: evidenceSummaryFrom(report),
    dataQuality: dataQualityFrom(report),
    sourceResourceKeys: report.metrics.map((m) => m.resource),
    state: 'generated',
    createdByAgentId: input.agentId,
    createdAt: iso,
    updatedAt: iso,
  }
}
