// daemon/src/integrations/poschi/reports/usabilitySvg.ts
//
// The usability data, drawn.
//
// ── An unmeasured step is drawn as unmeasured ────────────────────────────────
//
// This is the whole reason these are not ordinary bar charts. A funnel step
// that emits no event has no bar, no zero and no gridline value: it is a
// hatched band across the plot that says "not measured", and the funnel's line
// BREAKS either side of it. Drawing it as a short bar would be the most
// convincing lie in the document — a reader would see a cliff and act on it,
// when the truth is that nobody is watching that step at all.
//
// ── A line is earned here, where it is not earned between two dates ──────────
//
// The report refuses to join two period summaries with a line, because that
// asserts movement through time nobody observed. A funnel is different: the
// steps are ORDERED by construction and each is a subset of the one before, so
// the sloping edge between two instrumented steps describes a real narrowing.
// It is still broken across a blind step, for the same reason the trend line
// breaks at a definition change — the two ends are not adjacent in the data.

import type { UsabilityReading, FunnelStep, SurfaceRow } from '../charts/usability.js'
import { USABILITY_FOOTNOTE } from '../charts/usability.js'
import { POSCHI_GREEN } from './brand.js'

const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const INK = '#10141C'
const MUTED = '#8A909C'
const GRID = '#E4E7EC'
const ALERT = '#B8352E'
const BLIND = '#9AA0AB'

const n0 = (v: number) => v.toLocaleString('en-GB')
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 2 : 1)}%`

/** Milliseconds as something a person reads at a glance. */
function dwell(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`
}

/** The hatch an unmeasured step is filled with. One definition, referenced by
 *  both drawings, so the two cannot drift into meaning different things. */
const HATCH = `<pattern id="unmeasured" width="6" height="6" patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)">
    <rect width="6" height="6" fill="#F3F4F6"/>
    <line x1="0" y1="0" x2="0" y2="6" stroke="${BLIND}" stroke-width="1.1" stroke-opacity=".55"/>
  </pattern>`

/**
 * The funnel.
 *
 * Bars for what was counted, a hatched band for what was not, and the sloping
 * edge joining consecutive measured steps. The drop between two steps is
 * printed only where both of them emit an event.
 */
/** Pixels a funnel may occupy on a sheet, measured against the real layout
 *  rather than estimated: 210mm less the section header, the band pinned to the
 *  foot and the footer, less this chart's own title and footnotes. */
const FUNNEL_BUDGET = 215
/** The same, for the surfaces chart, which carries one less footnote line. */
const SURFACE_BUDGET = 208

export function funnelSvg(u: UsabilityReading, { width = 560 } = {}): string {
  const steps = u.steps
  if (steps.length === 0) {
    return `<div class="chart"><div class="chart-t">Funnel</div>`
      + `<p class="chart-none">This metric carries no ordered steps, so no funnel is drawn.</p></div>`
  }

  const labelW = 130
  // Room for the count and the "of everyone who started" line under it, which
  // was running off the right edge at the old width.
  const padR = 138

  // ── The height is a cap, not a preference ──
  //
  // A sheet is a fixed height and the band sits at the foot of it, so a chart
  // that grows with the number of steps runs underneath that band and hides
  // its own bottom rows. The rows share a fixed budget: more steps means
  // tighter rows and smaller labels, never a taller chart.
  //
  // Below `FLOOR` the type stops being readable, so the chart stops drawing
  // rows and SAYS how many it left out, rather than shrinking into a grey
  // smear or spilling off the sheet. Both of those lose the same rows; only
  // one of them tells you.
  const FLOOR = 13
  const shown = Math.min(steps.length, Math.max(1, Math.floor(FUNNEL_BUDGET / FLOOR)))
  const omitted = steps.length - shown
  const drawn = steps.slice(0, shown)
  const slot = Math.min(48, FUNNEL_BUDGET / Math.max(1, shown))
  const rowH = Math.round(slot * 0.58)
  const gap = Math.round(slot * 0.42)
  const nameSize = Math.min(10, Math.max(6.5, slot * 0.42)).toFixed(1)
  const valueSize = Math.min(10.5, Math.max(7, slot * 0.44)).toFixed(1)
  const subSize = Math.min(8, Math.max(5.5, slot * 0.33)).toFixed(1)
  const plotW = width - labelW - padR
  const h = shown * (rowH + gap)
  const top = Math.max(0, ...steps.map((s) => s.reached ?? 0))
  const x = (v: number) => (top > 0 ? Math.max(2, (v / top) * plotW) : 2)
  const yOf = (i: number) => i * (rowH + gap)

  const rows = drawn.map((s, i) => {
    const y = yOf(i)
    const name = `<text x="0" y="${y + rowH / 2 + 3.5}" font-size="${nameSize}" fill="${INK}">${esc(s.name)}</text>`

    // Not instrumented: a band across the whole plot, labelled. No bar, because
    // a bar of any length is a count, and there is no count.
    if (!s.instrumented || s.reached === null) {
      return `${name}
        <rect x="${labelW}" y="${y}" width="${plotW}" height="${rowH}" fill="url(#unmeasured)"
              stroke="${BLIND}" stroke-width="1" stroke-dasharray="3 2"/>
        <text x="${labelW + plotW / 2}" y="${y + rowH / 2 + 3.5}" font-size="${subSize}" fill="${BLIND}"
              text-anchor="middle" font-style="italic">not tracked — this step sends back no data</text>`
    }

    const w = x(s.reached)
    const drop = s.dropFromPrevious
    const note = drop
      ? `<text x="${labelW}" y="${y - Math.max(3, gap - 12)}" font-size="${subSize}" fill="${ALERT}">&#8595; ${esc(pct(drop.rate))} `
        + `(${esc(n0(drop.lost))} lost)</text>`
      : s.afterBlind
        ? `<text x="${labelW}" y="${y - Math.max(3, gap - 12)}" font-size="${subSize}" fill="${BLIND}" font-style="italic">`
          + `drop-off cannot be measured across an untracked step</text>`
        : ''

    return `${name}${note}
      <rect x="${labelW}" y="${y}" width="${w}" height="${rowH}" rx="1.5" fill="${POSCHI_GREEN}" opacity="0.92"/>
      <text x="${labelW + plotW + 12}" y="${y + rowH / 2 + 1}" font-size="${valueSize}" font-weight="700"
            fill="${INK}">${esc(n0(s.reached))}</text>
      ${s.shareOfEntry !== null
        ? `<text x="${labelW + plotW + 12}" y="${y + rowH / 2 + Number(subSize) + 4}" font-size="${subSize}"
                 fill="${MUTED}">${esc(pct(s.shareOfEntry))} of everyone who started</text>`
        : ''}`
  }).join('')

  // The sloping edge, one run per stretch of consecutive measured steps. A run
  // of one draws nothing: a single point is not a slope.
  const runs: number[][] = []
  let run: number[] = []
  drawn.forEach((s, i) => {
    if (s.instrumented && s.reached !== null) run.push(i)
    else { if (run.length) runs.push(run); run = [] }
  })
  if (run.length) runs.push(run)

  const edge = runs.filter((r) => r.length > 1).map((r) => {
    const pts = r.map((i) => `${(labelW + x(drawn[i]!.reached!)).toFixed(1)},${(yOf(i) + rowH / 2).toFixed(1)}`)
    return `<polyline points="${pts.join(' ')}" fill="none" stroke="${POSCHI_GREEN}" stroke-width="1.6"
             stroke-dasharray="0" stroke-linejoin="round" opacity=".85"/>`
      + r.map((i) => `<circle cx="${(labelW + x(drawn[i]!.reached!)).toFixed(1)}"
             cy="${(yOf(i) + rowH / 2).toFixed(1)}" r="2.6" fill="#fff" stroke="${POSCHI_GREEN}"
             stroke-width="1.6"/>`).join('')
  }).join('')

  // No caption here. The block beside this chart already explains what the
  // untracked steps do to the numbers, and a third copy of that qualification
  // pushed the page under the band pinned to the foot of the sheet.
  const blind = u.reading.blindSegments.length

  return `<div class="chart">
    <div class="chart-t">Where people stop</div>
    <div class="chart-s">${esc(u.title)} — ${u.reading.instrumentedCount} of ${u.reading.stageCount} steps send back data</div>
    <svg width="${width}" height="${h + 8}" viewBox="0 0 ${width} ${h + 8}" role="img"
         aria-label="Funnel for ${esc(u.title)}">
      <defs>${HATCH}</defs>
      <line x1="${labelW}" x2="${labelW}" y1="0" y2="${h - gap}" stroke="${GRID}" stroke-width="1"/>
      <g transform="translate(0,10)">${edge}${rows}</g>
    </svg>
    ${omitted > 0
      ? `<div class="chart-f" style="color:#B8352E">${omitted} further step${omitted === 1 ? '' : 's'} `
        + 'in this funnel are not drawn here — there is no room to label them legibly. Every one of '
        + 'them is listed in the record at the back.</div>'
      : ''}
    ${blind > 0
      ? `<div class="chart-f" style="color:#B8352E">${blind} step${blind === 1 ? '' : 's'} here send back `
        + 'no data. See "What cannot be seen".</div>'
      : ''}
    <div class="chart-f">${esc(USABILITY_FOOTNOTE)}</div>
  </div>`
}

/**
 * The surfaces.
 *
 * Two rates per screen on one axis, because both are shares of the same visits:
 * how many followed the primary action, and how many left the product there.
 * A missing rate leaves a gap with the word in it, never a bar of length zero.
 */
export function surfaceSvg(u: UsabilityReading, { width = 560 } = {}): string {
  const rows = u.surfaces
  if (rows.length === 0) {
    return `<div class="chart"><div class="chart-t">Surfaces</div>`
      + `<p class="chart-none">No per-surface aggregates were supplied, so nothing is drawn.</p></div>`
  }

  const labelW = 156
  const padR = 60
  const SURFACE_FLOOR = 26
  const shown = Math.min(rows.length, Math.max(1, Math.floor(SURFACE_BUDGET / SURFACE_FLOOR)))
  const omitted = rows.length - shown
  const drawn = rows.slice(0, shown)
  const rowH = Math.min(46, SURFACE_BUDGET / Math.max(1, shown))
  const barH = Math.min(13, Math.max(7, rowH * 0.27))
  const plotW = width - labelW - padR
  const h = shown * rowH
  const x = (v: number) => Math.max(1.5, v * plotW)

  const body = drawn.map((r: SurfaceRow, i) => {
    const y = i * rowH
    const bar = (v: number | null, dy: number, colour: string, label: string) =>
      v === null
        ? `<text x="${labelW}" y="${y + dy + barH - 3}" font-size="8" fill="${BLIND}" font-style="italic">${
            esc(label)} not tracked on this screen</text>`
        : `<rect x="${labelW}" y="${y + dy}" width="${x(v).toFixed(1)}" height="${barH}" rx="1"
                 fill="${colour}" opacity=".9"/>
           <text x="${labelW + x(v) + 6}" y="${y + dy + barH - 2.5}" font-size="9" font-weight="700"
                 fill="${INK}">${esc(pct(v))}</text>`

    const meta = [
      r.visits !== null ? `${n0(r.visits)} visits` : 'visits not counted',
      r.medianDwellMs !== null ? `${dwell(r.medianDwellMs)} typical` : 'time not tracked',
      r.stallRate !== null ? `${pct(r.stallRate)} stalled` : null,
    ].filter(Boolean).join(' · ')

    return `
      <text x="0" y="${y + 10}" font-size="10" font-weight="600" fill="${INK}">${esc(r.name)}</text>
      <text x="0" y="${y + 22}" font-size="8" fill="${MUTED}">${esc(r.path)}</text>
      <text x="0" y="${y + 34}" font-size="6.8" fill="${MUTED}"
            textLength="${Math.min(labelW - 8, meta.length * 3.4).toFixed(0)}"
            lengthAdjust="spacingAndGlyphs">${esc(meta)}</text>
      ${bar(r.clickThroughRate, 2, POSCHI_GREEN, 'main-action rate')}
      ${bar(r.exitRate, barH + 8, ALERT, 'exit rate')}`
  }).join('')

  const key = `<g transform="translate(${labelW},${h + 6})">
      <rect x="0" y="0" width="10" height="8" fill="${POSCHI_GREEN}" opacity=".9"/>
      <text x="15" y="7.5" font-size="8" fill="${MUTED}">did the main thing this screen is for</text>
      <rect x="150" y="0" width="10" height="8" fill="${ALERT}" opacity=".9"/>
      <text x="165" y="7.5" font-size="8" fill="${MUTED}">left the site from this screen</text>
    </g>`

  const stallNote = u.stallDefinition
    ? `A visit counts as "stalled" when it is ${u.stallDefinition}.`
    : 'Nobody said how long someone has to sit on a screen before it counts as a stall, so stall figures '
      + 'are left out entirely rather than shown against a threshold you would have to guess at.'

  return `<div class="chart">
    <div class="chart-t">Where people stall</div>
    <div class="chart-s">Each screen, as a share of the visits it received</div>
    <svg width="${width}" height="${h + 22}" viewBox="0 0 ${width} ${h + 22}" role="img"
         aria-label="Surfaces for ${esc(u.title)}">
      <line x1="${labelW}" x2="${labelW}" y1="0" y2="${h - 4}" stroke="${GRID}" stroke-width="1"/>
      ${body}${key}
    </svg>
    ${omitted > 0
      ? `<div class="chart-f" style="color:#B8352E">${omitted} further screen${omitted === 1 ? '' : 's'} `
        + 'are not drawn here for want of room. They are listed in the record at the back.</div>'
      : ''}
    <div class="chart-f">${esc(stallNote)}</div>
  </div>`
}

/**
 * Two figures, as two bars.
 *
 * ── The caller says what the pair IS; this never guesses ─────────────────────
 *
 * The first version of this read `comparisonValue` and `currentValue` off an
 * observation and labelled them "before" and "now". That was wrong the first
 * time it met real data: for the booking funnel those two fields hold mobile
 * and desktop, and the drawing asserted a fall over time that nobody had
 * measured — under a headline that said the metric was flat. The two figures in
 * a report are sometimes two dates and sometimes two segments, and only the
 * chart layer knows which.
 *
 * So the pair arrives labelled, with `overTime` stated. The relative-change
 * line is printed only when the two points really are the same population at
 * two times; otherwise it says it is a difference between two groups, which is
 * a different sentence.
 *
 * Deliberately not a line: two points joined by one draw a path between them
 * that was never observed, which is the rule the whole chart layer is built on.
 */
export interface DeltaPair {
  aLabel: string
  a: number
  bLabel: string
  b: number
  /** The denominator behind the second figure, when one was stated. */
  n?: number | null
  /** True only for the same population measured at two times. False for two
   *  segments or two cohorts. Null when the record does not say — which is
   *  stated rather than assumed either way. */
  overTime: boolean | null
  /** A share is drawn as a share. Counts get their own top. */
  isRate: boolean
  /** Higher is better, worse, or neither — from the metric, never inferred from
   *  the direction of the movement. `neutral` draws grey, because colouring a
   *  movement good or bad is a judgement and a wrong one is worse than none. */
  direction?: 'higher_is_better' | 'lower_is_better' | 'neutral'
}

export function deltaSvg(pair: DeltaPair | null, { width = 210 } = {}): string {
  if (!pair) return ''
  const { a, b, isRate } = pair
  if (!Number.isFinite(a) || !Number.isFinite(b)) return ''

  const top = Math.max(a, b, isRate ? 0.0001 : 1)
  const labelW = 58
  const padR = 46
  const plotW = Math.max(20, width - labelW - padR)
  const barH = 11
  const w = (v: number) => Math.max(1.5, (v / top) * plotW)
  const val = (v: number) => (isRate ? pct(v) : n0(v))

  const dir = pair.direction ?? 'neutral'
  const better = dir === 'higher_is_better' ? b > a : dir === 'lower_is_better' ? b < a : null
  const color = better === null ? '#6B7280' : better ? POSCHI_GREEN : ALERT

  const row = (label: string, v: number, y: number, fill: string) => `
    <text x="0" y="${y + barH - 2}" font-size="7.5" fill="${MUTED}">${esc(label.slice(0, 13))}</text>
    <rect x="${labelW}" y="${y}" width="${w(v).toFixed(1)}" height="${barH}" rx="1" fill="${fill}" opacity=".9"/>
    <text x="${labelW + w(v) + 5}" y="${y + barH - 2}" font-size="8.5" font-weight="700" fill="${INK}">${
      esc(val(v))}</text>`

  const rel = a !== 0 ? (b - a) / Math.abs(a) : null
  const foot = rel === null
    ? ''
    : pair.overTime === true
      ? `${b < a ? '&#8595;' : '&#8593;'} ${esc(pct(Math.abs(rel)))} ${b < a ? 'lower' : 'higher'} than before`
      : pair.overTime === false
        ? `${esc(pct(Math.abs(rel)))} apart — two different groups, not a change over time`
        : `${esc(pct(Math.abs(rel)))} apart — the report does not say whether these are two dates or two groups`

  return `<svg class="delta" width="${width}" height="${barH * 2 + 21}"
       viewBox="0 0 ${width} ${barH * 2 + 21}" role="img"
       aria-label="${esc(pair.aLabel)} ${esc(val(a))}, ${esc(pair.bLabel)} ${esc(val(b))}">
    ${row(pair.aLabel, a, 0, '#C9CDD4')}
    ${row(pair.bLabel, b, barH + 5, color)}
    <text x="${labelW}" y="${barH * 2 + 18}" font-size="7" fill="${MUTED}">${foot}${
      pair.n != null ? `${foot ? ' · ' : ''}n=${esc(n0(pair.n))}` : ''}</text>
  </svg>`
}

export const USABILITY_CSS = `
svg.delta { display: block; margin: 1.5mm 0 0; }
.obs-row { display: grid; grid-template-columns: 1fr 58mm; gap: 6mm; align-items: start;
  padding: 2.5mm 0; border-bottom: 1px solid #EDEFF2; }
.obs-row:last-child { border-bottom: 0; }
.obs-row .none { font-size: 8pt; color: #9AA0AB; font-style: italic; }
`
