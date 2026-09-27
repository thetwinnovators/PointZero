// src/data-flow/charts/buildSpec.ts
//
// A recommendation, turned into a specification that passes its own gate.
//
// ── Accessible text is written here, not asked for later ─────────────────────
//
// `validateChartSpec` refuses a chart with no summary and no label, which would
// be an annoying rule if producing them were somebody's job. It is this file's
// job: the summary is generated from the encoding and the data, so every chart
// has a real one from the moment it exists, and a person editing it later is
// improving a sentence rather than filling in a blank.
//
// ── Defaults that are choices ────────────────────────────────────────────────
//
// A bar chart starts at zero. A heatmap labels its cells, because colour alone
// is not a way to carry a number. These are not cosmetic defaults — they are the
// quality rules, applied where they cannot be forgotten.

import type { Dataset, DataField } from '../types/dataset.js'
import type { ChartRecommendation } from './recommend.js'
import type { ChartSpec, ChartType, FieldEncoding } from '../schemas/chartSpec.js'
import { validateChartSpec } from '../schemas/chartSpec.js'

let seq = 0
const newId = (): string => `chart_${Date.now().toString(36)}_${(seq++).toString(36)}`

const BAR_LIKE: ChartType[] = ['bar', 'horizontalBar', 'groupedBar', 'stackedBar', 'stackedBar100']
const PART_TO_WHOLE: ChartType[] = ['pie', 'donut', 'treemap', 'funnel']
const MAPS: ChartType[] = ['pointMap', 'bubbleMap', 'choropleth']

const formatFor = (f: DataField): FieldEncoding['format'] | undefined =>
  f.type === 'currency' ? 'currency'
  : f.type === 'percentage' ? 'percentage'
  : f.type === 'date' ? 'date'
  : f.role === 'measure' ? 'number'
  : undefined

const CHART_WORDS: Record<ChartType, string> = {
  bar: 'Bar chart', horizontalBar: 'Horizontal bar chart', groupedBar: 'Grouped bar chart',
  stackedBar: 'Stacked bar chart', stackedBar100: 'Hundred percent stacked bar chart',
  line: 'Line chart', multiLine: 'Multi-series line chart', area: 'Area chart',
  stackedArea: 'Stacked area chart', scatter: 'Scatter plot', bubble: 'Bubble chart',
  pie: 'Pie chart', donut: 'Donut chart', histogram: 'Histogram', heatmap: 'Heatmap',
  treemap: 'Treemap', funnel: 'Funnel chart', kpi: 'Single figure', table: 'Table',
  pointMap: 'Point map', bubbleMap: 'Bubble map', choropleth: 'Choropleth map',
}

/** A readable title from the encoding. "Revenue by Region", not "chart 1". */
export function titleFor(rec: ChartRecommendation, ds: Dataset): string {
  const name = (id: string): string => ds.fields.find((f) => f.id === id)?.name ?? id
  const by = (ch: string) => rec.encoding.find((e) => e.channel === ch)
  const value = by('y') ?? by('size')
  const axis = by('x') ?? by('label')
  const split = by('color')

  if (rec.chartType === 'table') return ds.name
  if (rec.chartType === 'kpi') return value ? name(value.field) : ds.name
  if (rec.chartType === 'choropleth') {
    const place = rec.encoding.find((e) => e.channel === 'place')
    if (value && place) return `${name(value.field)} by ${name(place.field)}`
  }
  if (rec.chartType === 'pointMap' || rec.chartType === 'bubbleMap') {
    const size = rec.encoding.find((e) => e.channel === 'size')
    const split = rec.encoding.find((e) => e.channel === 'color')
    if (size) return `Where ${name(size.field)} is, by size`
    if (split) return `Where these are, by ${name(split.field)}`
    return `Where these ${ds.rowCount.toLocaleString()} rows are`
  }
  if (rec.chartType === 'histogram') return axis ? `Distribution of ${name(axis.field)}` : ds.name
  if (rec.chartType === 'scatter' || rec.chartType === 'bubble') {
    if (axis && value) return `${name(value.field)} against ${name(axis.field)}`
  }
  if (value && axis) {
    const base = `${name(value.field)} by ${name(axis.field)}`
    return split ? `${base}, split by ${name(split.field)}` : base
  }
  return ds.name
}

/**
 * What this chart shows, in a sentence, for a reader who cannot see it.
 *
 * Built from the data rather than from the chart type, so it says something —
 * the range, the number of categories, the period covered — instead of
 * restating the title with the words "bar chart" in front of it.
 */
export function summaryFor(rec: ChartRecommendation, ds: Dataset): string {
  const field = (id: string): DataField | undefined => ds.fields.find((f) => f.id === id)
  const name = (id: string) => field(id)?.name ?? id
  const by = (ch: string) => rec.encoding.find((e) => e.channel === ch)
  const value = by('y') ?? by('size')
  const axis = by('x') ?? by('label')
  const split = by('color')

  const parts: string[] = [`${CHART_WORDS[rec.chartType]}.`]

  const place = rec.encoding.find((e) => e.channel === 'place')
  if (place) {
    const seen = new Set(ds.normalizedRows.map((r) => String(r[place.field] ?? '')).filter(Boolean))
    parts.push(`Shades ${seen.size} place${seen.size === 1 ? '' : 's'} named in `
      + `${name(place.field)}${value ? `, by ${value.aggregate ?? 'sum'} of ${name(value.field)}` : ''}.`)
    parts.push(`Based on ${ds.rowCount} row${ds.rowCount === 1 ? '' : 's'}.`)
    return parts.join(' ')
  }

  const lat = rec.encoding.find((e) => e.channel === 'latitude')
  const lon = rec.encoding.find((e) => e.channel === 'longitude')
  if (lat && lon) {
    const size = rec.encoding.find((e) => e.channel === 'size')
    const split = rec.encoding.find((e) => e.channel === 'color')
    const lats = ds.normalizedRows.map((r) => r[lat.field])
      .filter((v): v is number => typeof v === 'number')
    const lons = ds.normalizedRows.map((r) => r[lon.field])
      .filter((v): v is number => typeof v === 'number')
    parts.push(`Plots ${Math.min(lats.length, lons.length)} points on a world map`)
    if (lats.length > 0 && lons.length > 0) {
      parts[parts.length - 1] += `, spanning latitudes ${Math.min(...lats).toFixed(1)} to `
        + `${Math.max(...lats).toFixed(1)} and longitudes ${Math.min(...lons).toFixed(1)} to `
        + `${Math.max(...lons).toFixed(1)}`
    }
    parts[parts.length - 1] += '.'
    if (size) parts.push(`Each point is sized by ${name(size.field)}.`)
    if (split) {
      const seen = new Set(ds.normalizedRows.map((r) => String(r[split.field] ?? '')).filter(Boolean))
      parts.push(`Coloured into ${seen.size} groups by ${name(split.field)}.`)
    }
    parts.push(`Based on ${ds.rowCount} row${ds.rowCount === 1 ? '' : 's'}.`)
    return parts.join(' ')
  }

  if (rec.chartType === 'table') {
    parts.push(`${ds.rowCount} rows across ${ds.fields.length} columns: `
      + `${ds.fields.map((f) => f.name).join(', ')}.`)
    return parts.join(' ')
  }

  if (value) {
    const f = field(value.field)
    const nums = ds.normalizedRows
      .map((r) => r[value.field])
      .filter((v): v is number => typeof v === 'number')
    if (nums.length > 0) {
      const lo = Math.min(...nums)
      const hi = Math.max(...nums)
      const total = nums.reduce((a, n) => a + n, 0)
      const agg = value.aggregate && value.aggregate !== 'count' ? `${value.aggregate} of ` : ''
      parts.push(`Shows ${agg}${f?.name ?? value.field}, ranging from `
        + `${lo.toLocaleString()} to ${hi.toLocaleString()}`
        + (PART_TO_WHOLE.includes(rec.chartType) ? ` of a total of ${total.toLocaleString()}` : '')
        + '.')
    } else {
      parts.push(`Shows ${f?.name ?? value.field}.`)
    }
  }

  if (axis) {
    const f = field(axis.field)
    if (f && (f.role === 'time' || f.type === 'date')) {
      const dates = ds.normalizedRows
        .map((r) => r[axis.field])
        .filter((v): v is string => typeof v === 'string' && v !== '')
        .sort()
      if (dates.length > 0) {
        parts.push(`Across ${f.name}, from ${dates[0]!.slice(0, 10)} to `
          + `${dates[dates.length - 1]!.slice(0, 10)}.`)
      }
    } else {
      const seen = new Set(ds.normalizedRows.map((r) => String(r[axis.field] ?? '')).filter(Boolean))
      parts.push(`Grouped by ${name(axis.field)}, which has ${seen.size} `
        + `value${seen.size === 1 ? '' : 's'}.`)
    }
  }

  if (split) {
    const seen = new Set(ds.normalizedRows.map((r) => String(r[split.field] ?? '')).filter(Boolean))
    parts.push(`Split into ${seen.size} series by ${name(split.field)}.`)
  }

  parts.push(`Based on ${ds.rowCount} row${ds.rowCount === 1 ? '' : 's'}.`)
  return parts.join(' ')
}

export interface BuildOptions {
  theme?: ChartSpec['style']['theme']
  palette?: string
  /** Overrides the generated title. */
  title?: string
  /** How a place column names places, from geographic detection. */
  places?: 'countryCode' | 'countryName'
}

export type BuildResult =
  | { ok: true; spec: ChartSpec; warnings: Array<{ path: string; message: string }> }
  | { ok: false; problems: Array<{ path: string; message: string }> }

/**
 * A recommendation, as a validated specification.
 *
 * Runs the result through `validateChartSpec` rather than trusting itself. If
 * this file ever produces something invalid that is a bug worth failing loudly
 * on, not one worth discovering at render time.
 */
export function buildSpec(
  rec: ChartRecommendation,
  ds: Dataset,
  options: BuildOptions = {},
): BuildResult {
  const field = (id: string): DataField | undefined => ds.fields.find((f) => f.id === id)

  const encoding: ChartSpec['encoding'] = {}
  for (const e of rec.encoding) {
    const f = field(e.field)
    if (!f) continue
    const fmt = formatFor(f)
    encoding[e.channel] = {
      field: e.field,
      type: e.type,
      label: f.name,
      ...(e.aggregate ? { aggregate: e.aggregate } : {}),
      ...(fmt ? { format: fmt } : {}),
      // A place column has to say whether it holds codes or names, because the
      // two resolve differently against the map and guessing at render time
      // would mean guessing again on every redraw.
      ...(e.channel === 'place' ? { places: options.places ?? 'countryName' } : {}),
    }
  }

  const title = options.title ?? titleFor(rec, ds)
  const summary = summaryFor(rec, ds)

  const spec: ChartSpec = {
    id: newId(),
    chartType: rec.chartType,
    datasetId: ds.id,
    title,
    encoding,
    style: {
      theme: options.theme ?? 'flowagent',
      palette: options.palette ?? 'default',
      showGrid: !PART_TO_WHOLE.includes(rec.chartType)
        && rec.chartType !== 'kpi'
        && !MAPS.includes(rec.chartType),
      showLegend: Boolean(encoding.color) || PART_TO_WHOLE.includes(rec.chartType),
      legendPosition: 'bottom',
      // Colour carries the whole value in a heatmap, so the cells are labelled
      // with their numbers too. This is the rule about colour never being the
      // only carrier of meaning, applied where it matters most.
      showDataLabels: rec.chartType === 'heatmap',
    },
    axis: BAR_LIKE.includes(rec.chartType)
      ? { y: { zeroBaseline: true, show: true }, x: { show: true } }
      : undefined,
    accessibility: {
      summary,
      ariaLabel: `${CHART_WORDS[rec.chartType]}: ${title}`,
      longDescription: rec.caveats.length > 0
        ? `${summary} ${rec.caveats.join(' ')}`
        : summary,
    },
    sourceNote: ds.sourceFileName
      ? `From ${ds.sourceFileName}`
      : `From ${ds.name}`,
    methodologyNote: ds.transformations.length > 0
      ? (ds.transformations.length === 1
        ? 'One transformation was applied to the source data; it is listed in the data panel.'
        : `${ds.transformations.length} transformations were applied to the source data; each is `
          + 'listed in the data panel.')
      : undefined,
  }

  // Strip the keys that were set to undefined above, so the object that goes to
  // storage matches the object that was validated.
  if (!spec.axis) delete spec.axis
  if (!spec.methodologyNote) delete spec.methodologyNote

  const result = validateChartSpec(spec, ds.fields)
  if (!result.ok) return { ok: false, problems: result.problems }
  return { ok: true, spec: result.spec, warnings: result.warnings }
}
