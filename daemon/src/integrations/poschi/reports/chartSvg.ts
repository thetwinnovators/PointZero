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
 * One chart.
 *
 * Horizontal bars: the labels here are phrases ("Deposit policy not enabled"),
 * and vertical bars would either truncate them or turn them on their side. A
 * chart whose categories cannot be read is decoration.
 */
export function chartSvg(spec: ChartSpec, { width = 560 } = {}): string {
  const isRate = spec.metric.unit === 'rate'
  const pts = spec.points ?? []
  if (pts.length === 0) {
    return `<div class="chart"><div class="chart-t">${esc(spec.title)}</div>`
      + `<p class="chart-none">No points were supplied for this chart, so nothing is drawn. `
      + `An empty frame would suggest a measurement of zero.</p></div>`
  }

  const labelW = 132
  const rowH = 26
  const gap = 8
  const padR = 56
  const plotW = width - labelW - padR
  const h = pts.length * (rowH + gap)
  const max = axisMax(pts.map((p) => p.value), isRate)
  const x = (v: number) => (max > 0 ? Math.max(1, (v / max) * plotW) : 1)

  // Gridlines at 0, ½, max — enough to read against, few enough not to fence
  // the data in.
  const ticks = [0, max / 2, max]

  const bars = pts.map((p, i) => {
    const y = i * (rowH + gap)
    const w = x(p.value)
    const iv = p.interval
    const lo = iv ? x(Math.max(0, iv.low)) : null
    const hi = iv ? x(Math.min(max, iv.high)) : null
    return `
      <text x="0" y="${y + rowH / 2 + 4}" font-size="9.5" fill="${INK}">${esc(p.label)}</text>
      <rect x="${labelW}" y="${y}" width="${w}" height="${rowH}" rx="1.5" fill="${POSCHI_GREEN}" opacity="0.92"/>
      ${iv ? `<line x1="${labelW + lo!}" x2="${labelW + hi!}" y1="${y + rowH / 2}" y2="${y + rowH / 2}"
              stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>
             <line x1="${labelW + lo!}" x2="${labelW + lo!}" y1="${y + 6}" y2="${y + rowH - 6}" stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>
             <line x1="${labelW + hi!}" x2="${labelW + hi!}" y1="${y + 6}" y2="${y + rowH - 6}" stroke="#10141C" stroke-opacity=".55" stroke-width="1.2"/>` : ''}
      <text x="${labelW + w + 7}" y="${y + rowH / 2 + 4}" font-size="9.5" font-weight="700" fill="${INK}">${esc(fmt(p.value, isRate))}</text>
      ${p.n != null ? `<text x="${labelW + w + 7}" y="${y + rowH / 2 + 15}" font-size="7.5" fill="${MUTED}">n=${p.n.toLocaleString('en-GB')}</text>` : ''}`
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
    ${warnText.length ? `<ul class="chart-w">${warnText.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    <div class="chart-f">${esc(spec.footnote)}</div>
  </div>`
}

export const CHART_CSS = `
.chart { margin: 0 0 6mm; }
.chart-t { font-size: 8pt; letter-spacing: .13em; text-transform: uppercase; font-weight: 700; color: #6B7280; margin-bottom: 1mm; }
.chart-s { font-size: 9pt; color: #6B7280; margin-bottom: 3mm; }
.chart svg { display: block; }
.chart-w { margin: 2.5mm 0 0; padding-left: 4mm; }
.chart-w li { font-size: 8pt; color: #B8352E; margin-bottom: .8mm; }
.chart-f { font-size: 7.5pt; color: #9AA0AB; margin-top: 2mm; max-width: 150mm; line-height: 1.4; }
.chart-none { font-size: 9.5pt; color: #8A909C; font-style: italic; margin: 0; }
`
