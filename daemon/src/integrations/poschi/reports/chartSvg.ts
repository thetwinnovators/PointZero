// daemon/src/integrations/poschi/reports/chartSvg.ts
//
// The charts, as SVG, for the HTML report.
//
// ── Every rule the chart spec earned is enforced in the drawing ──────────────
//
// The eligibility layer already decided what each metric may be drawn as, and
// that decision is on the report. This file's job is to not undo it:
//
//   Zero origin, always. A bar's LENGTH is the claim, so a truncated axis makes
//   a 2-point move look like a collapse while every number on the page stays
//   correct. This is the one chart lie that survives fact-checking.
//
//   No line unless `connectPoints`. Joining two period summaries draws a
//   trajectory through time nobody observed — the points either side of a
//   definition change are not even the same measurement.
//
//   Intervals where they exist, and silence where they do not. A bar with no
//   interval must not look more precise than one with a wide interval, so the
//   absence is stated in the footnote rather than left to be inferred from a
//   missing whisker.
//
//   The footnote is not optional. It rides under every chart, because a chart
//   is the strongest claim in the document and the one most likely to be
//   screenshotted away from its caveats.

import type { ChartSpec, ChartWarning } from '../charts/eligibility.js'
import { WARNING_TEXT } from '../charts/eligibility.js'
import { POSCHI_GREEN } from './brand.js'

const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const INK = '#10141C'
const MUTED = '#8A909C'
const GRID = '#E4E7EC'

/** Nice round ceiling at or above the tallest bar, so the axis reads in steps a
 *  person can hold in their head. Never below the data — a clipped bar is the
 *  same lie as a truncated origin. */
function axisMax(values: number[], isRate: boolean): number {
  const top = Math.max(0, ...values)
  if (top === 0) return isRate ? 0.05 : 1
  if (isRate) {
    for (const step of [0.02, 0.05, 0.1, 0.25, 0.5, 1]) if (top <= step) return step
    return Math.ceil(top * 10) / 10
  }
  const mag = 10 ** Math.floor(Math.log10(top))
  for (const m of [1, 2, 2.5, 5, 10]) if (top <= mag * m) return mag * m
  return mag * 10
}

const fmt = (v: number, isRate: boolean) =>
  isRate ? `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%` : v.toLocaleString('en-GB')

/**
 * A trend line, for the one case that earns it.
 *
 * Only reached when the spec says `connectPoints` — which the eligibility layer
 * sets solely for a `trend_line`, and only where the points are a real dated
 * series. That gate is the whole point: a line between two period summaries
 * draws a trajectory through time nobody observed, and it is the most
 * persuasive thing you can put on a page. Two points get bars instead.
 *
 * `breakAfterIndex` breaks the line where the metric's definition changed. The
 * segments either side are not the same measurement, so a continuous line
 * across that date asserts a comparison that cannot be made — drawn as two
 * runs with a gap, and the warning says why.
 */
function trendSvg(spec: ChartSpec, width: number, isRate: boolean): string {
  const pts = spec.points
  const padL = 46
  const padR = 18
  const padT = 10
  const plotH = 132
  const plotW = width - padL - padR
  const max = axisMax(pts.map((p) => p.value), isRate)
  const stepX = pts.length > 1 ? plotW / (pts.length - 1) : 0
  const X = (i: number) => padL + i * stepX
  // Zero origin, as for bars. A line chart cropped at the bottom exaggerates
  // every movement in it while every label stays correct.
  const Y = (v: number) => padT + plotH - (max > 0 ? (v / max) * plotH : 0)

  const ticks = [0, max / 2, max]
  const grid = ticks.map((t) => `
      <line x1="${padL}" x2="${padL + plotW}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}"
            stroke="${GRID}" stroke-width="1"/>
      <text x="${padL - 6}" y="${(Y(t) + 3).toFixed(1)}" font-size="7.5" fill="${MUTED}"
            text-anchor="end">${esc(fmt(t, isRate))}</text>`).join('')

  // One run per unbroken stretch.
  const runs: Array<typeof pts> = []
  let run: typeof pts = []
  pts.forEach((p, i) => {
    run.push(p)
    if (spec.breakAfterIndex !== null && i === spec.breakAfterIndex) { runs.push(run); run = [] }
  })
  if (run.length) runs.push(run)

  let offset = 0
  const lines = runs.map((r) => {
    const d = r.map((p, j) => `${X(offset + j).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ')
    offset += r.length
    return r.length > 1
      ? `<polyline points="${d}" fill="none" stroke="${POSCHI_GREEN}" stroke-width="2"
                   stroke-linejoin="round" stroke-linecap="round"/>`
      : ''
  }).join('')

  const dots = pts.map((p, i) => `
      <circle cx="${X(i).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="3" fill="#fff"
              stroke="${POSCHI_GREEN}" stroke-width="2"/>
      <text x="${X(i).toFixed(1)}" y="${(Y(p.value) - 9).toFixed(1)}" font-size="8" font-weight="700"
            fill="${INK}" text-anchor="middle">${esc(fmt(p.value, isRate))}</text>
      <text x="${X(i).toFixed(1)}" y="${padT + plotH + 14}" font-size="7.5" fill="${MUTED}"
            text-anchor="middle">${esc(p.label)}</text>`).join('')

  const breakMark = spec.breakAfterIndex !== null && spec.breakAfterIndex < pts.length - 1
    ? `<line x1="${((X(spec.breakAfterIndex) + X(spec.breakAfterIndex + 1)) / 2).toFixed(1)}"
             x2="${((X(spec.breakAfterIndex) + X(spec.breakAfterIndex + 1)) / 2).toFixed(1)}"
             y1="${padT}" y2="${padT + plotH}" stroke="#B8352E" stroke-width="1"
             stroke-dasharray="3 3"/>`
    : ''

  return `<svg width="${width}" height="${padT + plotH + 26}" viewBox="0 0 ${width} ${padT + plotH + 26}"
       role="img" aria-label="${esc(spec.title)}">${grid}${breakMark}${lines}${dots}</svg>`
}

/**
 * One chart.
 *
 * Bars by default, and horizontal ones: the labels here are phrases ("Deposit
 * policy not enabled"), and vertical bars would either truncate them or turn
 * them on their side. A chart whose categories cannot be read is decoration.
 *
 * A line only when the spec earned one — see `trendSvg`.
 */
export function chartSvg(spec: ChartSpec, { width = 560 } = {}): string {
  const isRate = spec.metric.unit === 'rate'
  const pts = spec.points ?? []
  if (pts.length === 0) {
    return `<div class="chart"><div class="chart-t">${esc(spec.title)}</div>`
      + `<p class="chart-none">No points were supplied for this chart, so nothing is drawn. `
      + `An empty frame would suggest a measurement of zero.</p></div>`
  }

  if (spec.connectPoints && pts.length > 1) {
    const warnsT = (spec.warnings ?? []) as ChartWarning[]
    const warnTextT = warnsT.map((w: any) => WARNING_TEXT[w.code as keyof typeof WARNING_TEXT] ?? w.code)
    return `<div class="chart">
      <div class="chart-t">${esc(spec.title)}</div>
      ${spec.subtitle ? `<div class="chart-s">${esc(spec.subtitle)}</div>` : ''}
      ${trendSvg(spec, width, isRate)}
      ${warnTextT.length ? `<ul class="chart-w">${warnTextT.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="chart-f">${esc(spec.footnote)}</div>
    </div>`
  }

  const labelW = 132
  const padR = 56

  // ── The chart has a height budget, like everything else on the sheet ──
  //
  // A fixed row height meant the chart grew with the number of segments, and a
  // metric with eight of them pushed the blocks beside it under the band pinned
  // to the foot of the sheet — where the text is in the file and invisible on
  // the page. The rows share a budget instead: more of them means tighter rows.
  //
  // Below the floor a row cannot carry a readable label, so the chart stops
  // drawing rows and SAYS how many it left out. Cropping silently and shrinking
  // into a grey smear lose the same rows; only one of them tells you.
  const BUDGET = 232
  const FLOOR = 17
  const shown = Math.min(pts.length, Math.max(1, Math.floor(BUDGET / FLOOR)))
  const omitted = pts.length - shown
  const drawn = pts.slice(0, shown)
  const slot = Math.min(34, BUDGET / Math.max(1, shown))
  const rowH = Math.round(slot * 0.76)
  const gap = Math.round(slot * 0.24)
  const barFont = Math.min(9.5, Math.max(6.5, slot * 0.34)).toFixed(1)
  const nFont = Math.min(7.5, Math.max(5.5, slot * 0.26)).toFixed(1)
  const plotW = width - labelW - padR
  const h = shown * (rowH + gap)
  const max = axisMax(pts.map((p) => p.value), isRate)
  const x = (v: number) => (max > 0 ? Math.max(1, (v / max) * plotW) : 1)

  // Gridlines at 0, ½, max — enough to read against, few enough not to fence
  // the data in.
  const ticks = [0, max / 2, max]

  const bars = drawn.map((p, i) => {
    const y = i * (rowH + gap)
    const w = x(p.value)
    const iv = p.interval
    const lo = iv ? x(Math.max(0, iv.low)) : null
    const hi = iv ? x(Math.min(max, iv.high)) : null
    return `
      <text x="0" y="${y + rowH / 2 + 4}" font-size="${barFont}" fill="${INK}">${esc(p.label)}</text>
      <rect x="${labelW}" y="${y}" width="${w}" height="${rowH}" rx="1.5" fill="${POSCHI_GREEN}" opacity="0.92"/>
      ${iv ? `<line x1="${labelW + lo!}" x2="${labelW + hi!}" y1="${y + rowH / 2}" y2="${y + rowH / 2}"
              stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>
             <line x1="${labelW + lo!}" x2="${labelW + lo!}" y1="${y + 6}" y2="${y + rowH - 6}" stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>
             <line x1="${labelW + hi!}" x2="${labelW + hi!}" y1="${y + 6}" y2="${y + rowH - 6}" stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>` : ''}
      <text x="${labelW + w + 7}" y="${y + rowH / 2 + 4}" font-size="${barFont}" font-weight="700" fill="${INK}">${esc(fmt(p.value, isRate))}</text>
      ${p.n != null ? `<text x="${labelW + w + 7}" y="${y + rowH / 2 + Number(barFont) + 3}" font-size="${nFont}" fill="${MUTED}">n=${p.n.toLocaleString('en-GB')}</text>` : ''}`
  }).join('')

  const grid = ticks.map((t) => `
      <line x1="${labelW + x(t)}" x2="${labelW + x(t)}" y1="-4" y2="${h - gap + 2}" stroke="${GRID}" stroke-width="1"/>
      <text x="${labelW + x(t)}" y="${h + 8}" font-size="7.5" fill="${MUTED}" text-anchor="middle">${esc(fmt(t, isRate))}</text>`).join('')

  const warns = (spec.warnings ?? []) as ChartWarning[]
  const warnText = warns.map((w: any) => WARNING_TEXT[w.code as keyof typeof WARNING_TEXT] ?? w.code)

  return `<div class="chart">
    <div class="chart-t">${esc(spec.title)}</div>
    ${spec.subtitle ? `<div class="chart-s">${esc(spec.subtitle)}</div>` : ''}
    <svg width="${width}" height="${h + 20}" viewBox="0 0 ${width} ${h + 20}" role="img"
         aria-label="${esc(spec.title)}">
      <g transform="translate(0,8)">${grid}${bars}</g>
    </svg>
    ${omitted > 0
      ? `<div class="chart-f" style="color:#B8352E">${omitted} further `
        + `${omitted === 1 ? 'category is' : 'categories are'} not drawn here — there is no room to label `
        + 'them legibly on one page. Every value is in the data this chart was built from.</div>'
      : ''}
    ${warnText.length ? `<ul class="chart-w">${warnText.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="chart-f">${esc(spec.footnote)}</div>
  </div>`
}

export const CHART_CSS = `
.chart { margin: 0 0 6mm; }
/* No tracking. Chromium writes letter-spaced text one positioned glyph at a
   time, and readers then extract it with a space between every letter — a
   chart title nobody can search for is a chart title nobody can cite. */
.chart-t { font-size: 8pt; letter-spacing: 0; text-transform: uppercase; font-weight: 700; color: #6B7280; margin-bottom: 1mm; }
.chart-s { font-size: 9pt; color: #6B7280; margin-bottom: 3mm; }
.chart svg { display: block; }
.chart-w { margin: 2.5mm 0 0; padding-left: 4mm; }
.chart-w li { font-size: 8pt; color: #B8352E; margin-bottom: .8mm; }
.chart-f { font-size: 7.5pt; color: #9AA0AB; margin-top: 2mm; max-width: 150mm; line-height: 1.4; }
.chart-none { font-size: 9.5pt; color: #8A909C; font-style: italic; margin: 0; }
`
