// src/data-flow/charts/theme.ts
//
// What a Data Flow chart looks like, in the colours the rest of FlowAgent uses.
//
// ── Read from the tokens, not guessed alongside them ─────────────────────────
//
// The values here are the ones in `src/index.css`. They are duplicated as
// literals because ECharts needs real colours, not `var(--color-accent)` — a CSS
// variable in a canvas fill silently renders as black, and in an exported SVG it
// resolves to nothing at all. So the export is the reason: a chart has to carry
// its colours with it.
//
// ── Colour is never the only thing carrying meaning ──────────────────────────
//
// Every categorical series has a paired marker shape, and the sequential scale
// is monotonic in lightness as well as hue. A reader who cannot distinguish two
// of these hues can still tell the series apart, and a chart printed in
// greyscale still ranks its values.

/** The categorical series palette: FlowAgent's own node-type colours, in an
 *  order chosen rather than inherited.
 *
 *  Two rules decide it. It leads with the accent and stays in the violet-to-cyan
 *  range the rest of the application lives in, so a chart looks like it belongs
 *  here rather than like a chart library's defaults. And it excludes the status
 *  tokens — `--color-warning` amber, `--color-danger` red, `--color-signal` rose
 *  — because those carry meaning everywhere else in FlowAgent, and an amber band
 *  in a chart would read as a warning about the data rather than as the West
 *  region.
 *
 *  Adjacent entries alternate between the warm violet end and the cool cyan end,
 *  so two neighbouring series never sit next to each other in hue. */
export const SERIES_COLORS = [
  '#d946ef', // accent / topic — the FlowAgent colour
  '#06b6d4', // tool
  '#8b5cf6', // social
  '#14b8a6', // creator
  '#6366f1', // article
  '#ec4899', // video
  '#3b82f6', // company
  '#10b981', // learning
  '#a855f7', // memory
  '#94a3b8', // concept
] as const

/** Paired with the palette above, index for index. Colour alone is not a way to
 *  tell two series apart. */
export const SERIES_SYMBOLS = [
  'circle', 'triangle', 'rect', 'diamond', 'roundRect',
  'pin', 'arrow', 'circle', 'triangle', 'rect',
] as const

/** A heatmap scale that rises in lightness as well as hue, so it still ranks
 *  correctly in greyscale. */
export const SEQUENTIAL_COLORS = [
  '#0b0d18', '#312e5f', '#5b2f8f', '#8b2fa8', '#d946ef', '#f9a8f4',
] as const

/** The ink a chart draws with. An interface rather than `typeof CHART_INK`,
 *  which would fix every value to the dark theme's literal string and leave the
 *  light one unassignable to it. */
export interface ChartInk {
  canvas: string
  text: string
  textSecondary: string
  textTertiary: string
  grid: string
  axis: string
  tooltipBg: string
  tooltipBorder: string
}

export const CHART_INK: ChartInk = {
  canvas: 'transparent',
  text: 'rgba(255,255,255,0.92)',
  textSecondary: 'rgba(255,255,255,0.62)',
  textTertiary: 'rgba(255,255,255,0.38)',
  grid: 'rgba(255,255,255,0.06)',
  axis: 'rgba(255,255,255,0.16)',
  tooltipBg: 'rgba(11,13,24,0.94)',
  tooltipBorder: 'rgba(255,255,255,0.11)',
} as const

/** The same, for a chart destined for a white page — a PDF or a printed report,
 *  where the dark theme would come out as a black rectangle. */
export const CHART_INK_LIGHT: ChartInk = {
  canvas: '#ffffff',
  text: '#0b0d18',
  textSecondary: 'rgba(11,13,24,0.68)',
  textTertiary: 'rgba(11,13,24,0.45)',
  grid: 'rgba(11,13,24,0.08)',
  axis: 'rgba(11,13,24,0.22)',
  tooltipBg: '#ffffff',
  tooltipBorder: 'rgba(11,13,24,0.12)',
} as const

export const inkFor = (theme: 'light' | 'dark' | 'flowagent'): ChartInk =>
  theme === 'light' ? CHART_INK_LIGHT : CHART_INK

export const colorAt = (i: number): string => SERIES_COLORS[i % SERIES_COLORS.length]!

/**
 * The colour for a series, honouring a hand-picked override.
 *
 * `custom` is shorter than the number of series whenever somebody has changed
 * one colour and left the rest, so a gap falls back to the palette rather than
 * to nothing — picking one colour must not mean picking all of them.
 */
export const seriesColor = (i: number, custom?: Array<string | null>): string =>
  custom?.[i] ?? colorAt(i)
export const symbolAt = (i: number): string => SERIES_SYMBOLS[i % SERIES_SYMBOLS.length]!

/** A hex colour at a given opacity, as rgba. ECharts needs a real colour value,
 *  so `color-mix` and CSS variables are not available here. */
export function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** An ECharts linear gradient. `vertical` runs top to bottom, which is what a
 *  column wants; a horizontal bar gets the same fade along its length. */
export function gradient(
  hex: string,
  from: number,
  to: number,
  direction: 'vertical' | 'horizontal' = 'vertical',
): Record<string, unknown> {
  const vertical = direction === 'vertical'
  return {
    type: 'linear',
    x: 0, y: 0,
    x2: vertical ? 0 : 1,
    y2: vertical ? 1 : 0,
    colorStops: [
      { offset: 0, color: withAlpha(hex, from) },
      { offset: 1, color: withAlpha(hex, to) },
    ],
  }
}

/**
 * The fill for a bar.
 *
 * Bright where the value is and fading toward the baseline, so a chart of eight
 * bars reads as eight heights rather than eight blocks of colour. Flat
 * saturated fills at this size overwhelm everything around them on a dark
 * canvas — the axis, the labels and each other.
 */
export const barFill = (hex: string, horizontal = false): Record<string, unknown> =>
  horizontal
    ? gradient(hex, 0.28, 0.82, 'horizontal')
    : gradient(hex, 0.82, 0.26, 'vertical')

/** The fill under a line. Much fainter: the line carries the value and the fill
 *  is only there to say which side of it is "under". */
export const areaFill = (hex: string): Record<string, unknown> =>
  gradient(hex, 0.26, 0.01, 'vertical')

/** A slice, wedge or tile. Part-to-whole charts have no baseline to fade
 *  toward, so the gradient is gentler and exists to keep them from reading as
 *  flat blocks. */
export const sliceFill = (hex: string): Record<string, unknown> =>
  gradient(hex, 0.86, 0.5, 'vertical')

/** A line stays one colour — a gradient along a line is read as meaning
 *  something, and here it would mean nothing. Softened slightly instead. */
export const lineStroke = (hex: string): string => withAlpha(hex, 0.92)

export const FONT_FAMILY =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'

/** Number formatting that matches how the field was read, so a currency column
 *  does not lose its currency on the way to the axis. */
export function formatValue(
  v: number | null,
  format?: 'number' | 'currency' | 'percentage' | 'date',
): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  switch (format) {
    case 'currency':
      return v.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
    case 'percentage':
      return `${Number(v.toFixed(2)).toLocaleString()}%`
    case 'date':
      return new Date(v).toLocaleDateString()
    default:
      return Number.isInteger(v) ? v.toLocaleString() : Number(v.toFixed(2)).toLocaleString()
  }
}

/** A long axis label, shortened for the tick while the full text stays in the
 *  tooltip. Truncation is visible — the ellipsis says something was cut. */
export const shortLabel = (s: string, max = 18): string =>
  s.length <= max ? s : `${s.slice(0, max - 1)}…`

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?$/

/**
 * A category value as an axis tick.
 *
 * A date normalizes to a full ISO timestamp, which is the right thing to store
 * and the wrong thing to print: `2026-01-15T00:00:00.000Z` on an axis is noise
 * that crowds out the ticks either side of it. Shown as a date, with the time
 * only when there is one worth showing.
 */
export function formatCategory(value: string, isTemporal = false): string {
  if (!isTemporal && !ISO_DATE.test(value)) return shortLabel(value)
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return shortLabel(value)
  const midnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0
  return midnight
    ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
