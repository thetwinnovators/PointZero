// daemon/src/integrations/poschi/reports/chartsPdf.ts
//
// Drawing a chart onto the page, and printing the same thing underneath in
// words.
//
// ── The table is not a fallback ──────────────────────────────────────────────
//
// Every chart prints its figures as a table below the picture. That is what
// makes the document work on a greyscale printer, in a screen reader, and for a
// reader who does not trust a shape they cannot check. Both come from the same
// spec, so the picture cannot say something the table does not.
//
// ── Colour agrees with the words, and never speaks alone ─────────────────────
//
// Each value carries a mark — ^ favourable, v unfavourable, = not
// distinguishable — and the judgement is written out in the summary line.
// Colour repeats that; it never carries it. A green bar with no word next to it
// is unreadable to a red-green colour-blind reader and meaningless in print.
//
// ── Nothing is drawn that the spec did not authorise ─────────────────────────
//
// This module reads `kind`, `points` and `connectPoints` and does what they
// say. It never decides that two points are "probably a trend". That decision
// belongs to eligibility.ts, where it is tested.

import { rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import type { ChartSpec } from '../charts/eligibility.js'
import type { ChartPoint } from '../charts/model.js'
import {
  chartSummary, chartTable, changeLines, formatValue, judge, JUDGEMENT_MARK, type Judgement,
} from '../charts/text.js'

/** Same palette the rest of the document uses, plus the three verdict tones.
 *  Chosen for contrast against white at print density, not for vividness. */
const CHART_INK = {
  text: rgb(0.11, 0.13, 0.18),
  muted: rgb(0.42, 0.45, 0.52),
  rule: rgb(0.82, 0.84, 0.88),
  grid: rgb(0.90, 0.91, 0.94),
  amber: rgb(0.65, 0.42, 0.05),
  favourable: rgb(0.11, 0.42, 0.24),
  unfavourable: rgb(0.65, 0.20, 0.16),
  neutral: rgb(0.40, 0.43, 0.50),
}

const TONE: Record<Judgement, ReturnType<typeof rgb>> = {
  favourable: CHART_INK.favourable,
  unfavourable: CHART_INK.unfavourable,
  neutral: CHART_INK.neutral,
}

export interface ChartWriter {
  page: PDFPage
  y: number
  ensure(height: number): void
  text(value: string, opts?: Record<string, unknown>): void
}

export interface ChartFonts { regular: PDFFont; bold: PDFFont; italic: PDFFont }

const PLOT = { height: 96, labelWidth: 132, valueWidth: 76 }

function judgementOf(spec: ChartSpec): Judgement {
  const m = spec.metric
  if (!m.baseline || !m.current) return 'neutral'
  return judge(m.directionality, m.baseline.value, m.current.value, m.movementExceedsNoise)
}

/** Where a value sits across the plot, on an axis that starts where the data
 *  does rather than at zero — with the range printed, so a small movement is
 *  never made to look large without saying what the scale is. */
function scaleOf(points: ChartPoint[]): { min: number; max: number } {
  const values = points.map((p) => p.value)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1 }
  if (hi === lo) return { min: Math.max(0, lo - 0.01), max: lo + 0.01 }
  const pad = (hi - lo) * 0.25
  return { min: Math.max(0, lo - pad), max: hi + pad }
}

/**
 * An axis that starts at zero and is only as tall as this metric needs.
 *
 * Zero-origin is not a style choice for bars. A bar's LENGTH is what encodes
 * the value, so an axis starting at 44% draws a 46.9% bar at a third the length
 * of a 59.5% one and asserts a collapse that did not happen. Truncating a bar
 * axis is the most common way a chart lies without any number on it being
 * wrong.
 *
 * The top is per-metric rather than a shared 0-100%, which is the other half of
 * the same problem: an error rate moving 1.3% to 2.1% on an axis sized for a
 * 59% activation rate is two invisible stubs. Each metric gets its own panel
 * and its own ceiling, and the ceiling is printed so the scale is never
 * implicit.
 */
export function barAxisMax(points: ChartPoint[], unit: string): number {
  const hi = Math.max(...points.map((p) => Math.max(p.value, p.interval?.high ?? 0)))
  if (!Number.isFinite(hi) || hi <= 0) return unit === 'rate' ? 1 : 1
  if (unit === 'rate') {
    // Legible steps, so the bar fills a useful share of the track without the
    // ceiling landing on an arbitrary number.
    const steps = [0.02, 0.05, 0.1, 0.25, 0.5, 1]
    return steps.find((s) => hi <= s * 0.85) ?? 1
  }
  const magnitude = Math.pow(10, Math.floor(Math.log10(hi)))
  return Math.ceil((hi / magnitude) * 1.15) * magnitude
}

/**
 * Baseline against current, as two labelled horizontal bars.
 *
 * Bars rather than a dumbbell because the evidence is two aggregates and
 * nothing between them: two bars say "these are two measurements" where a track
 * with two dots on it invites the eye to read the gap as a journey.
 *
 * Baseline is always neutral grey. Only the current bar carries a verdict, and
 * only when there is one to carry — a movement inside ordinary variation stays
 * grey however large it looks.
 */
function drawPaired(
  w: ChartWriter, fonts: ChartFonts, spec: ChartSpec, left: number, width: number,
): void {
  const m = spec.metric
  if (!m.baseline || !m.current) return
  const judgement = judgementOf(spec)
  const track = { x: left + PLOT.labelWidth, w: width - PLOT.labelWidth - PLOT.valueWidth }
  const max = barAxisMax([m.baseline, m.current], m.unit)
  const len = (v: number) => Math.max(1, (Math.min(v, max) / max) * track.w)

  const rows: Array<{ point: ChartPoint; colour: ReturnType<typeof rgb>; mark: string }> = [
    { point: m.baseline, colour: CHART_INK.neutral, mark: '-' },
    { point: m.current, colour: TONE[judgement], mark: JUDGEMENT_MARK[judgement] },
  ]

  for (const row of rows) {
    w.ensure(20)
    const rowY = w.y - 12
    w.page.drawRectangle({
      x: track.x, y: rowY - 4, width: len(row.point.value), height: 9,
      color: row.colour, opacity: row.colour === CHART_INK.neutral ? 0.45 : 0.85,
    })
    // The interval, drawn on the bar rather than beside it, so the precision of
    // the measurement and its magnitude are read together.
    if (row.point.interval) {
      const lo = track.x + (row.point.interval.low / max) * track.w
      const hi = track.x + (Math.min(row.point.interval.high, max) / max) * track.w
      w.page.drawLine({
        start: { x: lo, y: rowY + 0.5 }, end: { x: hi, y: rowY + 0.5 },
        thickness: 1.2, color: CHART_INK.text, opacity: 0.55,
      })
      for (const x of [lo, hi]) {
        w.page.drawLine({
          start: { x, y: rowY - 2.5 }, end: { x, y: rowY + 3.5 },
          thickness: 1.2, color: CHART_INK.text, opacity: 0.55,
        })
      }
    }
    w.page.drawText(`${row.mark} ${row.point.label}`.slice(0, 30), {
      x: left, y: rowY - 2, size: 7.5, font: fonts.regular, color: CHART_INK.text,
    })
    w.page.drawText(
      `${formatValue(row.point.value, m.unit)}${row.point.n === null ? '' : `  n=${row.point.n}`}`,
      { x: track.x + track.w + 6, y: rowY - 2, size: 7.5, font: fonts.regular, color: CHART_INK.muted },
    )
    w.y = rowY - 8
  }

  // The axis, stated rather than implied.
  w.page.drawLine({
    start: { x: track.x, y: w.y + 3 }, end: { x: track.x + track.w, y: w.y + 3 },
    thickness: 0.6, color: CHART_INK.rule,
  })
  w.page.drawText('0', { x: track.x, y: w.y - 6, size: 6.5, font: fonts.regular, color: CHART_INK.muted })
  w.page.drawText(formatValue(max, m.unit), {
    x: track.x + track.w - 20, y: w.y - 6, size: 6.5, font: fonts.regular, color: CHART_INK.muted,
  })
  w.y -= 12
}

/** Bars, for groups that are groups. Never joined. */
function drawBars(
  w: ChartWriter, fonts: ChartFonts, spec: ChartSpec, left: number, width: number,
): void {
  const { min, max } = scaleOf(spec.points)
  const track = { x: left + PLOT.labelWidth, w: width - PLOT.labelWidth - PLOT.valueWidth }
  for (const p of spec.points) {
    w.ensure(16)
    const rowY = w.y - 11
    const len = Math.max(1, ((p.value - min) / (max - min)) * track.w)
    w.page.drawRectangle({
      x: track.x, y: rowY - 3, width: len, height: 7,
      color: CHART_INK.neutral, opacity: 0.55,
    })
    w.page.drawText(p.label.slice(0, 28), {
      x: left, y: rowY - 2, size: 7.5, font: fonts.regular, color: CHART_INK.text,
    })
    w.page.drawText(
      `${formatValue(p.value, spec.metric.unit)}${p.n === null ? '' : `  n=${p.n}`}`,
      { x: track.x + track.w + 6, y: rowY - 2, size: 7.5, font: fonts.regular, color: CHART_INK.muted },
    )
    w.y = rowY - 6
  }
  w.y -= 2
}

/** A line, only where eligibility said the points may be joined. */
function drawLine(
  w: ChartWriter, fonts: ChartFonts, spec: ChartSpec, left: number, width: number,
): void {
  const pts = spec.points
  const { min, max } = scaleOf(pts)
  const plotW = width - PLOT.labelWidth * 0.4
  const x0 = left + 28
  const top = w.y - 8
  const bottom = top - PLOT.height

  w.page.drawLine({
    start: { x: x0, y: bottom }, end: { x: x0 + plotW, y: bottom },
    thickness: 0.6, color: CHART_INK.rule,
  })
  const px = (i: number) => x0 + (pts.length === 1 ? plotW / 2 : (i / (pts.length - 1)) * plotW)
  const py = (v: number) => bottom + ((v - min) / (max - min)) * PLOT.height

  for (let i = 0; i < pts.length - 1; i++) {
    // The break: a definition change means the values either side measure
    // different things, so the line stops rather than crossing it.
    if (spec.breakAfterIndex !== null && i === spec.breakAfterIndex) continue
    w.page.drawLine({
      start: { x: px(i), y: py(pts[i]!.value) },
      end: { x: px(i + 1), y: py(pts[i + 1]!.value) },
      thickness: 1.4, color: CHART_INK.neutral,
    })
  }
  for (const [i, p] of pts.entries()) {
    if (p.interval) {
      w.page.drawLine({
        start: { x: px(i), y: py(p.interval.low) }, end: { x: px(i), y: py(p.interval.high) },
        thickness: 0.8, color: CHART_INK.muted, opacity: 0.55,
      })
    }
    w.page.drawCircle({ x: px(i), y: py(p.value), size: 2.2, color: CHART_INK.text })
  }
  if (spec.breakAfterIndex !== null) {
    const bx = (px(spec.breakAfterIndex) + px(spec.breakAfterIndex + 1)) / 2
    w.page.drawLine({
      start: { x: bx, y: bottom }, end: { x: bx, y: top },
      thickness: 0.8, color: CHART_INK.amber, dashArray: [2, 2],
    })
    w.page.drawText('definition change', {
      x: bx + 3, y: top - 8, size: 6.5, font: fonts.italic, color: CHART_INK.amber,
    })
  }
  w.page.drawText(formatValue(max, spec.metric.unit), {
    x: left, y: top - 4, size: 6.5, font: fonts.regular, color: CHART_INK.muted,
  })
  w.page.drawText(formatValue(min, spec.metric.unit), {
    x: left, y: bottom - 1, size: 6.5, font: fonts.regular, color: CHART_INK.muted,
  })
  w.page.drawText(`${pts[0]!.label}  to  ${pts[pts.length - 1]!.label}`, {
    x: x0, y: bottom - 10, size: 6.5, font: fonts.regular, color: CHART_INK.muted,
  })
  w.y = bottom - 18
}

/** One chart: picture, table, warnings, footnote. In that order, always. */
export function drawChart(
  w: ChartWriter, fonts: ChartFonts, spec: ChartSpec, left: number, width: number,
): void {
  w.ensure(PLOT.height + 90)
  w.text(spec.title, { size: 9.5, leading: 12, font: fonts.bold, gapAfter: 0 })
  w.text(`${spec.subtitle}  ·  ${spec.chartId}`, {
    size: 7, leading: 9, colour: CHART_INK.muted, gapAfter: 3,
  })

  if (spec.kind === 'paired_comparison') drawPaired(w, fonts, spec, left, width)
  else if (spec.kind === 'trend_line') drawLine(w, fonts, spec, left, width)
  else if (spec.kind === 'segment_bars') drawBars(w, fonts, spec, left, width)
  else {
    w.text('Nothing could be drawn from what was supplied.', {
      size: 8, leading: 11, font: fonts.italic, colour: CHART_INK.muted, gapAfter: 3,
    })
  }

  w.text(chartSummary(spec), { size: 8, leading: 11, gapAfter: 3 })

  for (const line of changeLines(spec)) {
    w.text(line, { size: 8, leading: 11, font: fonts.bold, indent: 4, gapAfter: 0 })
  }

  // The accessible alternative, on the page rather than behind it.
  for (const row of chartTable(spec)) {
    w.text(row.join('   |   '), {
      size: 7.5, leading: 10, colour: CHART_INK.muted, indent: 4, gapAfter: 0,
    })
  }

  for (const warning of spec.warnings) {
    w.text(`! ${warning.text}`, {
      size: 7.5, leading: 10, font: fonts.italic,
      colour: warning.tone === 'amber' ? CHART_INK.amber : CHART_INK.muted,
      indent: 4, gapAfter: 0,
    })
  }
  // Metric-specific notes, from the sender rather than hard-coded here, so a
  // funnel's missing stages and a no-show's recording dependency arrive beside
  // the chart they qualify.
  for (const flag of spec.metric.dataQualityFlags) {
    w.text(`. ${flag}`, {
      size: 7, leading: 9.5, colour: CHART_INK.muted, indent: 4, gapAfter: 0,
    })
  }
  w.text(spec.footnote, {
    size: 7, leading: 9, font: fonts.italic, colour: CHART_INK.muted, indent: 4, gapAfter: 8,
  })
}

/** What every chart's provenance says, for the appendix. */
export function provenanceLines(spec: ChartSpec): string[] {
  const p = spec.provenance
  return [
    `${p.chartId}`,
    `  report ${p.reportId} v${p.reportVersion}  ·  data ${p.reportDataHash.slice(0, 12)}`,
    `  context ${p.contextId ?? 'none'} ${p.contextVersion ?? ''} ${p.contextHash ? p.contextHash.slice(0, 12) : ''}`.trimEnd(),
    `  mode ${p.mode}  ·  ${p.periodFrom} to ${p.periodTo} ${p.timezone}`,
    `  grain ${p.aggregationGrain}  ·  segments ${p.segmentDefinition}`,
    `  comparison ${p.comparisonDesign}  ·  uncertainty ${p.uncertaintyMethod}`,
    `  generated ${p.generatedAt}  ·  renderer ${p.rendererVersion}`,
  ]
}
