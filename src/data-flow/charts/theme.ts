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

/** The categorical series palette, taken from the node-type colours — already
 *  chosen to be distinguishable from each other. */
export const SERIES_COLORS = [
  '#d946ef', // accent / topic
  '#06b6d4', // tool
  '#fbbf24', // warning
  '#3b82f6', // company
  '#10b981', // learning
  '#f43f5e', // signal
  '#8b5cf6', // social
  '#14b8a6', // creator
  '#ec4899', // video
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

export const CHART_INK = {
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
export const CHART_INK_LIGHT = {
  canvas: '#ffffff',
  text: '#0b0d18',
  textSecondary: 'rgba(11,13,24,0.68)',
  textTertiary: 'rgba(11,13,24,0.45)',
  grid: 'rgba(11,13,24,0.08)',
  axis: 'rgba(11,13,24,0.22)',
  tooltipBg: '#ffffff',
  tooltipBorder: 'rgba(11,13,24,0.12)',
} as const

export type ChartInk = typeof CHART_INK

export const inkFor = (theme: 'light' | 'dark' | 'flowagent'): ChartInk =>
  theme === 'light' ? CHART_INK_LIGHT : CHART_INK

export const colorAt = (i: number): string => SERIES_COLORS[i % SERIES_COLORS.length]!
export const symbolAt = (i: number): string => SERIES_SYMBOLS[i % SERIES_SYMBOLS.length]!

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
