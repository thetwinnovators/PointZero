// daemon/src/integrations/poschi/charts/text.ts
//
// The chart as words and as a table.
//
// ── Not a fallback ───────────────────────────────────────────────────────────
//
// This is the chart's primary content, and the drawing is one rendering of it.
// The PDF and the UI both build their picture from the same spec and print this
// underneath, so a reader using a screen reader, a printed page, or a document
// whose images failed gets the same numbers rather than a caption apologising
// for what they cannot see.
//
// It is also the reason the two surfaces cannot disagree. A test asserts the
// PDF's table and the UI's table are the same strings; if one of them ever
// starts computing its own figures, that test fails.
//
// ── Colour is never the carrier ──────────────────────────────────────────────
//
// Direction is stated as a word and a mark — "down, unfavourable" with an
// arrow — so the meaning survives a greyscale printer and a red-green
// colour-blind reader. The colour in the drawing agrees with the word; it never
// says anything the word does not.

import type { ChartSpec } from './eligibility.js'
import type { ChartPoint, Directionality } from './model.js'

export function formatRate(v: number): string {
  return `${Math.round(v * 1000) / 10}%`
}

export function formatValue(v: number, unit: string): string {
  if (unit === 'rate') return formatRate(v)
  if (unit === 'duration_ms') return `${Math.round(v)}ms`
  return String(Math.round(v * 100) / 100)
}

/**
 * Percentage points, which is what a difference of two rates is.
 *
 * Saying "62% higher" of a move from 1.3% to 2.1% is true and reliably misread
 * as the size of the problem, so the difference is always stated in points.
 *
 * Computed from the ROUNDED figures, not the raw ones, and that is deliberate.
 * 0.0131 and 0.0205 print as 1.3% and 2.1% but differ by 0.74 points, so the
 * exact delta renders as "+0.7 pp" beside two numbers a reader will subtract to
 * get 0.8. The page has to add up: a reader who catches the document in an
 * arithmetic error has no way to know it is the only one, and stops trusting
 * the figures that are right.
 */
export function pointChange(baseline: number, current: number): string {
  const shown = (v: number) => Math.round(v * 1000) / 10
  const pp = Math.round((shown(current) - shown(baseline)) * 10) / 10
  return `${pp > 0 ? '+' : ''}${pp} pp`
}

export type Judgement = 'favourable' | 'unfavourable' | 'neutral'

/**
 * Whether the movement is good news, bad news, or not distinguishable.
 *
 * Neutral covers two different situations on purpose: a metric with no settled
 * direction, and a movement inside ordinary variation. Both mean the chart must
 * not paint a verdict — the second because there may be no movement at all.
 */
export function judge(
  direction: Directionality, baseline: number, current: number, movementExceedsNoise: boolean,
): Judgement {
  if (direction === 'neutral') return 'neutral'
  if (!movementExceedsNoise) return 'neutral'
  const rose = current > baseline
  if (Math.abs(current - baseline) < 1e-12) return 'neutral'
  return (direction === 'higher_is_better') === rose ? 'favourable' : 'unfavourable'
}

export const JUDGEMENT_MARK: Record<Judgement, string> = {
  favourable: '^',
  unfavourable: 'v',
  neutral: '=',
}

export const JUDGEMENT_WORD: Record<Judgement, string> = {
  favourable: 'favourable',
  unfavourable: 'unfavourable',
  neutral: 'not distinguishable from ordinary variation',
}

function intervalText(p: ChartPoint, unit: string): string {
  if (!p.interval) return 'interval unavailable'
  return `95% ${formatValue(p.interval.low, unit)} to ${formatValue(p.interval.high, unit)}`
}

/** One sentence a reader can act on without seeing the picture. */
export function chartSummary(spec: ChartSpec): string {
  const m = spec.metric
  if (spec.kind === 'table_only') {
    return `${m.title}: nothing could be drawn. ${spec.subtitle}.`
  }
  if (spec.kind === 'paired_comparison' && m.baseline && m.current) {
    const j = judge(m.directionality, m.baseline.value, m.current.value, m.movementExceedsNoise)
    return `${m.title}: ${formatValue(m.baseline.value, m.unit)} (${m.baseline.label}) to `
      + `${formatValue(m.current.value, m.unit)} (${m.current.label}), `
      + `${pointChange(m.baseline.value, m.current.value)}, ${JUDGEMENT_WORD[j]}.`
  }
  if (spec.kind === 'trend_line') {
    return `${m.title}: ${spec.points.length} daily values from ${spec.points[0]?.label} to `
      + `${spec.points[spec.points.length - 1]?.label}.`
  }
  return `${m.title}: ${spec.points.length} aggregate groups, shown side by side because they are `
    + 'different populations rather than one measured repeatedly.'
}

/** The rows behind the picture. Header first. */
export function chartTable(spec: ChartSpec): string[][] {
  const unit = spec.metric.unit
  const rows: string[][] = [['Group', 'Value', 'Sample', '95% interval']]
  for (const p of spec.points) {
    rows.push([
      p.label,
      formatValue(p.value, unit),
      p.n === null ? 'not stated' : String(p.n),
      intervalText(p, unit),
    ])
  }
  if (spec.kind === 'paired_comparison' && spec.metric.baseline && spec.metric.current) {
    rows.push([
      'Change',
      pointChange(spec.metric.baseline.value, spec.metric.current.value),
      '',
      '',
    ])
  }
  return rows
}

/** The change, its verdict and the precision either side of it — the three
 *  things a reader needs after seeing which bar is longer. */
export function changeLines(spec: ChartSpec): string[] {
  const m = spec.metric
  if (!m.baseline || !m.current) return []
  const j = judge(m.directionality, m.baseline.value, m.current.value, m.movementExceedsNoise)
  const out = [
    `Change: ${pointChange(m.baseline.value, m.current.value)}`
    + `  ${JUDGEMENT_MARK[j]} ${JUDGEMENT_WORD[j]}`,
  ]
  // Reported per side. One side having an interval and the other not is the
  // normal case — a sender restates the current period's counts and rarely the
  // baseline's — and calling the whole line "unavailable" throws away a real
  // measurement, while calling it available implies a precision for the
  // comparison that only one end of it has.
  const ci = (p: typeof m.baseline) => p?.interval
    ? `${formatValue(p.interval.low, m.unit)}-${formatValue(p.interval.high, m.unit)}`
    : null
  const lo = ci(m.baseline)
  const hi = ci(m.current)
  if (!lo && !hi) {
    out.push('95% interval: unavailable — the sender supplied no counts behind either rate.')
  } else {
    out.push(
      `95% interval: ${m.baseline.label} ${lo ?? 'unavailable'}; `
      + `${m.current.label} ${hi ?? 'unavailable'}`,
    )
    if (!lo || !hi) {
      out.push('The change itself has no interval: one side of the comparison supplied no counts.')
    }
  }
  return out
}

/** Everything the chart says, as lines. Used by the PDF, the UI and the tests,
 *  so none of the three can drift from the others. */
export function chartLines(spec: ChartSpec): string[] {
  const out: string[] = [spec.title, spec.subtitle, '', chartSummary(spec), '']
  for (const row of chartTable(spec)) out.push(row.join('  |  '))
  const change = changeLines(spec)
  if (change.length > 0) out.push('', ...change)
  out.push('')
  for (const w of spec.warnings) out.push(`! ${w.text}`)
  // The sender's own notes about this metric, beside the picture rather than
  // only in a limitations section pages away that never reaches the person
  // looking at the chart.
  for (const flag of spec.metric.dataQualityFlags) out.push(`· ${flag}`)
  out.push(spec.footnote)
  return out
}
