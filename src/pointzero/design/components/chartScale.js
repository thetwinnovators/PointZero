// src/pointzero/design/components/chartScale.js — the sums behind Chart.jsx
// (component library, 2026-12-09): series colours and shapes, the one y
// axis, and the paths for columns and markers. Plain functions, no React.

/** Categorical colours in fixed order (phase 3 plan §3); a fifth series and beyond fold into Other. */
export const SERIES_COLOURS = ['var(--color-data-1)', 'var(--color-data-2)', 'var(--color-data-3)', 'var(--color-data-4)']
export const OTHER_COLOUR = 'var(--color-data-other)'
/** A shape per series too, so a series is never told by colour alone. */
export const SERIES_SHAPES = ['circle', 'square', 'diamond', 'triangle']
export const OTHER_SHAPE = 'ring'
export const MAX_SERIES = 4

/**
 * Gives each series its colour and shape by position, never by rank, so a
 * series keeps its look when others are added. Series five and beyond are
 * summed into one "Other" series, which names what it holds.
 * @param {{ id: string, name: string, values: (number|null)[] }[]} series
 */
export function foldSeries(series) {
  const kept = series.slice(0, MAX_SERIES).map((s, i) => ({ ...s, colour: SERIES_COLOURS[i], shape: SERIES_SHAPES[i] }))
  const rest = series.slice(MAX_SERIES)
  if (!rest.length) return kept
  const n = Math.max(...rest.map((s) => s.values.length))
  const values = Array.from({ length: n }, (_, i) => {
    const vs = rest.map((s) => s.values[i]).filter((v) => Number.isFinite(v))
    return vs.length ? vs.reduce((a, b) => a + b, 0) : null
  })
  return [...kept, { id: 'other', name: 'Other', holds: rest.map((s) => s.name), values, colour: OTHER_COLOUR, shape: OTHER_SHAPE }]
}

/** Round tick values from 0 up past `max`: steps of 1, 2 or 5 times a power of ten. */
export function niceTicks(max, count = 4) {
  if (!Number.isFinite(max) || max <= 0) return [0, 1]
  const raw = max / count
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow
  const top = Math.ceil(max / step) * step
  const ticks = []
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return ticks
}

/** Plain numbers, grouped in thousands. */
export const formatNumber = (v) => (Number.isFinite(v) ? v.toLocaleString('en-GB') : 'No value')

/** A column from the baseline up: square at the baseline, 4 px rounded at the data end. */
export function columnPath(x, y, w, h) {
  if (h <= 0) return ''
  const r = Math.min(4, w / 2, h)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/** A marker of at least 8 px, in its series' shape, centred on (cx, cy). */
export function markerPath(shape, cx, cy, r = 4.5) {
  switch (shape) {
    case 'square': return `M${cx - r},${cy - r}h${2 * r}v${2 * r}h${-2 * r}Z`
    case 'diamond': { const d = r * 1.3; return `M${cx},${cy - d}L${cx + d},${cy}L${cx},${cy + d}L${cx - d},${cy}Z` }
    case 'triangle': { const d = r * 1.25; return `M${cx},${cy - d}L${cx + d},${cy + d * 0.8}L${cx - d},${cy + d * 0.8}Z` }
    default: return `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0Z`
  }
}

/** The accessible text for one category: "Week 3: Online 14, Phone 9". */
export function describePoint(category, series, i, format = formatNumber) {
  return `${category}: ${series.map((s) => `${s.name} ${format(s.values[i])}`).join(', ')}`
}
