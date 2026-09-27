// src/data-flow/charts/prepareData.ts
//
// Rows, turned into the numbers a chart draws — and a record of what happened.
//
// ── This is where a wrong number would come from ──────────────────────────────
//
// Everything upstream describes data; this file computes on it. So the rules are
// strict:
//
//   • A group with no values aggregates to null, never to 0. An empty bar and a
//     zero bar say different things and only one of them is true.
//   • A row missing a value the chart needs is excluded and counted, and the
//     count reaches the reader. Silently dropping rows changes a total.
//   • Every reduction — a limit, a bucket width, a sampled subset — produces a
//     note saying so. A chart of the top twenty that says nothing about the
//     other three hundred is a chart that lies by omission.
//
// ── No code is evaluated ─────────────────────────────────────────────────────
//
// Filters are a fixed list of operators applied by this file. There is no
// expression to parse and nothing to evaluate, so there is nothing a
// specification — hand-written or produced by a model — can do here beyond
// choosing from the operators below.

import type { Dataset } from '../types/dataset.js'
import type { ChartSpec, Aggregate, FieldEncoding } from '../schemas/chartSpec.js'

/** Distinct categories past this get folded into one "Other" bar, because an
 *  axis of three hundred labels is not readable at any size. */
export const MAX_PLOTTED_CATEGORIES = 30

export interface PreparedSeries {
  name: string
  /** One value per category, aligned with `categories`. Null is a gap. */
  values: Array<number | null>
}

export interface PreparedPoint {
  x: number
  y: number
  size?: number
  series: string
}

export interface PreparedData {
  categories: string[]
  series: PreparedSeries[]
  points: PreparedPoint[]
  /** A single figure, for a KPI. */
  value: number | null
  /** What happened to the data to produce this. Shown under the chart. */
  notes: string[]
  /** Rows excluded because a value the chart needs was missing. */
  droppedRows: number
  /** Rows that reached the chart. */
  usedRows: number
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

const asText = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v)

/**
 * Reduce a list of numbers.
 *
 * An empty list returns null rather than 0, so a category with no data draws a
 * gap. `count` is the exception: nothing counted is genuinely zero.
 */
export function aggregate(values: Array<number | null>, how: Aggregate): number | null {
  const nums = values.filter((v): v is number => v !== null)
  if (how === 'count') return values.length
  if (nums.length === 0) return null
  switch (how) {
    case 'sum': return nums.reduce((a, n) => a + n, 0)
    case 'average': return nums.reduce((a, n) => a + n, 0) / nums.length
    case 'median': {
      const s = [...nums].sort((a, b) => a - b)
      const mid = Math.floor(s.length / 2)
      return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!
    }
    case 'min': return Math.min(...nums)
    case 'max': return Math.max(...nums)
    default: return null
  }
}

/** The fixed operator list. Nothing here parses or evaluates anything. */
function passes(row: Record<string, unknown>, f: NonNullable<
  NonNullable<ChartSpec['transforms']>['filters']>[number]): boolean {
  const v = row[f.field]
  const n = num(v)
  const t = asText(v)
  switch (f.operator) {
    case 'equals': return t === asText(f.value)
    case 'notEquals': return t !== asText(f.value)
    case 'contains': return t.toLowerCase().includes(asText(f.value).toLowerCase())
    case 'in': return Array.isArray(f.value) && f.value.map(asText).includes(t)
    case 'between': {
      if (!Array.isArray(f.value) || f.value.length !== 2 || n === null) return false
      const lo = num(f.value[0]), hi = num(f.value[1])
      return lo !== null && hi !== null && n >= lo && n <= hi
    }
    case 'greaterThan': { const c = num(f.value); return n !== null && c !== null && n > c }
    case 'greaterThanOrEqual': { const c = num(f.value); return n !== null && c !== null && n >= c }
    case 'lessThan': { const c = num(f.value); return n !== null && c !== null && n < c }
    case 'lessThanOrEqual': { const c = num(f.value); return n !== null && c !== null && n <= c }
    default: return true
  }
}

/** Buckets for a histogram. Width is returned so the chart can state it — the
 *  width changes the shape, so a histogram that hides it hides its own method. */
export function bucketize(values: number[], target = 10): {
  edges: number[]
  counts: number[]
  width: number
} {
  if (values.length === 0) return { edges: [], counts: [], width: 0 }
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  if (lo === hi) return { edges: [lo, lo], counts: [values.length], width: 0 }

  // Rounded to something a person would choose, so the axis reads 0–50–100
  // rather than 0–47.3–94.6.
  const rough = (hi - lo) / target
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const width = [1, 2, 2.5, 5, 10]
    .map((m) => m * magnitude)
    .find((w) => (hi - lo) / w <= target) ?? rough

  const start = Math.floor(lo / width) * width
  const edges: number[] = []
  for (let e = start; e < hi + width; e += width) edges.push(Number(e.toPrecision(12)))
  const counts = new Array(Math.max(edges.length - 1, 1)).fill(0)
  for (const v of values) {
    let i = Math.floor((v - start) / width)
    if (i < 0) i = 0
    if (i >= counts.length) i = counts.length - 1
    counts[i] += 1
  }
  return { edges, counts, width }
}

const AGG_WORD: Record<Aggregate, string> = {
  sum: 'Totalled', average: 'Averaged', median: 'Took the median of',
  min: 'Took the smallest', max: 'Took the largest', count: 'Counted',
}

/**
 * Everything a renderer needs, plus the sentences explaining how it was reached.
 *
 * Takes the dataset rather than bare rows so it can name fields in its notes,
 * and reads `normalizedRows` — the originals are never charted, only kept.
 */
export function prepareData(spec: ChartSpec, ds: Dataset): PreparedData {
  const notes: string[] = []
  const name = (id: string): string => ds.fields.find((f) => f.id === id)?.name ?? id

  let rows = ds.normalizedRows

  // ── Filters ──
  const filters = spec.transforms?.filters ?? []
  if (filters.length > 0) {
    const before = rows.length
    rows = rows.filter((r) => filters.every((f) => passes(r, f)))
    const removed = before - rows.length
    if (removed > 0) {
      notes.push(`${removed} of ${before} rows are filtered out, so this chart is of the `
        + `${rows.length} that remain.`)
    }
  }

  const xEnc = spec.encoding.x
  const yEnc = spec.encoding.y
  const colorEnc = spec.encoding.color
  const sizeEnc = spec.encoding.size
  const labelEnc = spec.encoding.label
  const axisEnc: FieldEncoding | undefined = xEnc ?? labelEnc

  const empty: PreparedData = {
    categories: [], series: [], points: [], value: null,
    notes, droppedRows: 0, usedRows: rows.length,
  }

  // ── A single figure ──
  if (spec.chartType === 'kpi') {
    if (!yEnc) return empty
    const values = rows.map((r) => num(r[yEnc.field]))
    const missing = values.filter((v) => v === null).length
    const how = yEnc.aggregate ?? 'sum'
    const value = aggregate(values, how)
    if (missing > 0) {
      notes.push(`${missing} of ${rows.length} rows have no ${name(yEnc.field)} and are excluded `
        + 'from this figure.')
    }
    notes.push(`${AGG_WORD[how]} ${name(yEnc.field)} across ${rows.length - missing} rows.`)
    return { ...empty, value, droppedRows: missing, usedRows: rows.length - missing }
  }

  // ── A distribution ──
  if (spec.chartType === 'histogram') {
    const f = xEnc ?? yEnc
    if (!f) return empty
    const all = rows.map((r) => num(r[f.field]))
    const values = all.filter((v): v is number => v !== null)
    const missing = all.length - values.length
    const { edges, counts, width } = bucketize(values)
    if (missing > 0) {
      notes.push(missing === 1
        ? `1 row has no ${name(f.field)} and is not in this distribution.`
        : `${missing} rows have no ${name(f.field)} and are not in this distribution.`)
    }
    if (width > 0) {
      notes.push(`Buckets are ${width.toLocaleString()} wide. The width changes the shape a `
        + 'histogram shows, which is why it is stated.')
    }
    return {
      categories: counts.map((_, i) =>
        `${edges[i]!.toLocaleString()}–${edges[i + 1]!.toLocaleString()}`),
      series: [{ name: name(f.field), values: counts }],
      points: [], value: null, notes,
      droppedRows: missing, usedRows: values.length,
    }
  }

  // ── Points ──
  if (spec.chartType === 'scatter' || spec.chartType === 'bubble') {
    if (!xEnc || !yEnc) return empty
    const points: PreparedPoint[] = []
    let dropped = 0
    for (const r of rows) {
      const x = num(r[xEnc.field])
      const y = num(r[yEnc.field])
      if (x === null || y === null) { dropped += 1; continue }
      const size = sizeEnc ? num(r[sizeEnc.field]) : null
      if (sizeEnc && size === null) { dropped += 1; continue }
      points.push({
        x, y,
        ...(size !== null ? { size } : {}),
        series: colorEnc ? asText(r[colorEnc.field]) || '(blank)' : name(yEnc.field),
      })
    }
    if (dropped > 0) {
      notes.push(`${dropped} of ${rows.length} rows are missing a value this chart needs and are `
        + 'not plotted.')
    }
    const names = [...new Set(points.map((p) => p.series))]
    return {
      categories: [], points, value: null, notes,
      series: names.map((n) => ({ name: n, values: [] })),
      droppedRows: dropped, usedRows: points.length,
    }
  }

  // ── Category and series ──
  if (!axisEnc) return empty

  const how: Aggregate = yEnc?.aggregate ?? (yEnc ? 'sum' : 'count')
  const valueField = yEnc?.field

  // Grouped so a repeated category is aggregated rather than plotted twice.
  const groups = new Map<string, Map<string, Array<number | null>>>()
  const seriesOrder: string[] = []
  const categoryOrder: string[] = []
  let dropped = 0

  for (const r of rows) {
    const cat = asText(r[axisEnc.field])
    if (cat === '') { dropped += 1; continue }
    const ser = colorEnc ? (asText(r[colorEnc.field]) || '(blank)') : (valueField ? name(valueField) : 'Count')
    if (!groups.has(cat)) { groups.set(cat, new Map()); categoryOrder.push(cat) }
    const byCat = groups.get(cat)!
    if (!byCat.has(ser)) { byCat.set(ser, []); if (!seriesOrder.includes(ser)) seriesOrder.push(ser) }
    byCat.get(ser)!.push(valueField ? num(r[valueField]) : 1)
  }

  if (dropped > 0) {
    notes.push(dropped === 1
      ? `1 row has no ${name(axisEnc.field)} and is not on this chart.`
      : `${dropped} rows have no ${name(axisEnc.field)} and are not on this chart.`)
  }

  // ── Sort, then limit ──
  const totalFor = (cat: string): number =>
    [...(groups.get(cat)?.values() ?? [])]
      .flat()
      .filter((v): v is number => v !== null)
      .reduce((a, n) => a + n, 0)

  let categories = categoryOrder
  const sort = spec.transforms?.sort
  // Recorded rather than inferred later, so a note about what was left off can
  // say which end of the ordering it came from. Guessing "the largest first"
  // when the ordering was by date is a caption that contradicts the chart.
  let orderedBy: 'given' | 'size' | 'time' | 'label' = 'given'
  if (sort) {
    const dir = sort.direction === 'asc' ? 1 : -1
    if (sort.field === axisEnc.field) {
      categories = [...categories].sort((a, b) => a.localeCompare(b) * dir)
      orderedBy = axisEnc.type === 'temporal' ? 'time' : 'label'
    } else {
      categories = [...categories].sort((a, b) => (totalFor(a) - totalFor(b)) * dir)
      orderedBy = 'size'
    }
  } else if (axisEnc.type === 'temporal') {
    // Time reads left to right or it reads as nothing.
    categories = [...categories].sort((a, b) => a.localeCompare(b))
    orderedBy = 'time'
  } else if (['bar', 'horizontalBar', 'pie', 'donut', 'treemap', 'funnel']
    .includes(spec.chartType)) {
    // Largest first, so a reader gets the ranking without having to scan.
    categories = [...categories].sort((a, b) => totalFor(b) - totalFor(a))
    orderedBy = 'size'
  }

  const limit = spec.transforms?.limit
  // The automatic cap exists because an axis of three hundred *labels* cannot be
  // read. Three hundred points in time can — that is what a line is for — and
  // capping a time series would silently truncate it to its earliest thirty
  // days, which is a different chart with the same title. An explicit limit
  // still applies, because that is somebody asking.
  const autoCap = axisEnc.type !== 'temporal' && categories.length > MAX_PLOTTED_CATEGORIES
    ? MAX_PLOTTED_CATEGORIES
    : null
  const cap = limit ?? autoCap
  let foldedInto: string | null = null
  if (cap !== null && categories.length > cap) {
    const shown = categories.slice(0, cap)
    const rest = categories.slice(cap)
    const partToWhole = ['pie', 'donut', 'treemap'].includes(spec.chartType)
    if (partToWhole) {
      // A pie must still add up, so the remainder becomes one slice rather than
      // disappearing and leaving the percentages wrong.
      foldedInto = 'Other'
      const other = new Map<string, Array<number | null>>()
      for (const cat of rest) {
        for (const [ser, vals] of groups.get(cat) ?? []) {
          if (!other.has(ser)) other.set(ser, [])
          other.get(ser)!.push(...vals)
        }
      }
      groups.set('Other', other)
      categories = [...shown, 'Other']
      notes.push(`${rest.length} of ${rest.length + shown.length} values of `
        + `${name(axisEnc.field)} are combined into "Other", so the shares still add up.`)
    } else {
      categories = shown
      const which =
        orderedBy === 'size' ? ', the largest first'
        : orderedBy === 'time' ? ', the earliest first'
        : orderedBy === 'label' ? ', in label order'
        : ''
      notes.push(`Showing ${shown.length} of ${shown.length + rest.length} values of `
        + `${name(axisEnc.field)}${which}. The other ${rest.length} are not on this chart.`)
    }
  }

  const series: PreparedSeries[] = seriesOrder.map((ser) => ({
    name: ser,
    values: categories.map((cat) => {
      const vals = groups.get(cat)?.get(ser)
      // Absent, not zero: this series has no row in this category.
      if (!vals || vals.length === 0) return null
      return aggregate(vals, how)
    }),
  }))

  const plotted = categories.reduce((a, cat) =>
    a + [...(groups.get(cat)?.values() ?? [])].reduce((b, v) => b + v.length, 0), 0)

  if (valueField) {
    const label = foldedInto
      ? `${name(axisEnc.field)}, with the smallest combined`
      : name(axisEnc.field)
    notes.push(`${AGG_WORD[how]} ${name(valueField)} by ${label}.`)
  } else {
    notes.push(`Counted rows by ${name(axisEnc.field)}.`)
  }

  return {
    categories, series, points: [], value: null, notes,
    droppedRows: dropped, usedRows: plotted,
  }
}
