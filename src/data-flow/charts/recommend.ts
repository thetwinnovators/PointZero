// src/data-flow/charts/recommend.ts
//
// Which charts suit this data, decided by rules rather than by a model.
//
// ── No model is involved, on purpose ─────────────────────────────────────────
//
// This is what makes "Data Flow works without LLM access" true rather than
// aspirational. Everything a person can do here they can do with the network
// unplugged; a model, when there is one, edits what these rules produced.
//
// ── Every recommendation says why ────────────────────────────────────────────
//
// A ranked list with no reasons is a black box, and the first time it suggests
// something odd there is nothing to argue with. Each recommendation carries the
// sentence that justifies it, in the words of the data: "Region has 4 values and
// Revenue is a number, so a bar per region reads directly."
//
// ── Caveats travel with the recommendation, not after it ─────────────────────
//
// A pie of twelve slices is offered, because sometimes that is what somebody
// wants, and it is offered carrying the reason it will read badly. The rule
// throughout Data Flow is that nothing is silently prevented and nothing is
// silently allowed.

import type { Dataset, DataField } from '../types/dataset.js'
import { describeGeo, type GeoShape, type WorldFeature } from '../geo/detectGeo.js'
import type { ChartType, Aggregate, EncodingType } from '../schemas/chartSpec.js'
import { MAX_PIE_SLICES } from '../data/validateDataset.js'

/** Past this many lines on one chart nobody can follow an individual line. */
export const MAX_READABLE_LINES = 7

/** A category label longer than this turns a vertical bar axis into a diagonal
 *  smear, so the bars are laid on their side instead. */
export const LONG_LABEL_CHARS = 14

/** Below this, a bar per row is more honest than bucketing it into a shape. */
export const MIN_HISTOGRAM_ROWS = 20

export interface RecommendedEncoding {
  channel: 'x' | 'y' | 'color' | 'size' | 'label' | 'latitude' | 'longitude' | 'place'
  field: string
  type: EncodingType
  aggregate?: Aggregate
}

export interface ChartRecommendation {
  chartType: ChartType
  /** 0–100. Ordering only — it is not a claim about how good the chart is. */
  score: number
  /** Why this chart, in terms of this data. Shown to the reader. */
  reason: string
  encoding: RecommendedEncoding[]
  /** What will read badly if this is chosen. Never a reason not to offer it. */
  caveats: string[]
}

const defaultAggregate = (f: DataField): Aggregate =>
  f.role === 'measure' ? 'sum' : 'count'

/** Distinct values of a field in the normalized rows. Counted here rather than
 *  trusted from `uniqueCount`, which inference sampled. */
function distinct(ds: Dataset, fieldId: string): number {
  const seen = new Set<string>()
  for (const r of ds.normalizedRows) {
    const v = r[fieldId]
    if (v === null || v === undefined) continue
    seen.add(String(v))
    if (seen.size > 1000) break
  }
  return seen.size
}

function longestLabel(ds: Dataset, fieldId: string): number {
  let max = 0
  for (const r of ds.normalizedRows) {
    const v = r[fieldId]
    if (v === null || v === undefined) continue
    const n = String(v).length
    if (n > max) max = n
  }
  return max
}

export interface DataShape {
  measures: DataField[]
  categories: DataField[]
  times: DataField[]
  identifiers: DataField[]
  /** Everything not classed above — free text, mostly. */
  others: DataField[]
}

/**
 * What this dataset is, in the terms the rules below reason about.
 *
 * `geo` excludes the columns already spoken for by a map. A latitude is a
 * number and would otherwise be the first measure in the list, which is how a
 * bubble map came to be sized by latitude and a bar chart came to be offered as
 * "latitude by city" — both of which render, and both of which mean nothing.
 */
export function describeShape(ds: Dataset, geo?: GeoShape): DataShape {
  const spokenFor = new Set(
    [geo?.latitude?.id, geo?.longitude?.id].filter((x): x is string => Boolean(x)))
  const shape: DataShape = { measures: [], categories: [], times: [], identifiers: [], others: [] }
  for (const f of ds.fields) {
    if (spokenFor.has(f.id)) continue
    if (f.role === 'measure') shape.measures.push(f)
    else if (f.role === 'time') shape.times.push(f)
    else if (f.role === 'identifier') shape.identifiers.push(f)
    else if (f.role === 'category' || f.role === 'dimension') shape.categories.push(f)
    else shape.others.push(f)
  }
  return shape
}

/**
 * Charts worth offering for this dataset, best first.
 *
 * Returns an empty list only when there is genuinely nothing to draw — no rows,
 * or no field that can carry either an axis or a value. The caller says so
 * rather than showing an empty picker with no explanation.
 */
export function recommendCharts(ds: Dataset, world?: WorldFeature[]): ChartRecommendation[] {
  const out: ChartRecommendation[] = []
  if (ds.rowCount === 0) return out

  // Geography is only considered when the base map is loaded. Without it,
  // coordinate pairs are still found — a point map needs no country outlines to
  // be meaningful — but country matching cannot be checked against anything and
  // is not guessed at.
  const geo = describeGeo(ds, world)

  const { measures, categories, times } = describeShape(ds, geo)
  const m = measures[0]
  const m2 = measures[1]
  const m3 = measures[2]
  const c = categories[0]
  const c2 = categories[1]
  const t = times[0]

  const add = (r: ChartRecommendation) => out.push(r)

  /**
   * Whether colouring by a column actually groups anything.
   *
   * A column with one distinct value per row gives every point its own colour
   * and turns the legend into a list of the rows — eleven countries, eleven
   * colours, eleven legend entries, and no grouping conveyed. Colour has to
   * collapse rows into a few groups to be worth a channel.
   */
  const groupsUsefully = (f: DataField | undefined): boolean => {
    if (!f) return false
    const n = distinct(ds, f.id)
    return n > 1 && n < ds.rowCount && n <= MAX_READABLE_LINES
  }

  /** The best column to colour by: the first that actually groups, not simply
   *  the first category. A table of cities and regions lists cities first, and
   *  it is the region that separates the points into something readable. */
  const grouping = categories.find((f) => groupsUsefully(f))

  // ── A single number ──
  if (m && categories.length === 0 && times.length === 0 && ds.rowCount >= 1) {
    add({
      chartType: 'kpi',
      score: ds.rowCount === 1 ? 95 : 55,
      reason: ds.rowCount === 1
        ? `One row and one number, so ${m.name} is the whole story — a figure reads better than a chart of it.`
        : `${m.name} with nothing to break it down by. A total is the only thing there is to show.`,
      encoding: [{ channel: 'y', field: m.id, type: 'quantitative', aggregate: 'sum' }],
      caveats: ds.rowCount > 1
        ? [`This totals all ${ds.rowCount} rows. If they are not meant to be added together, `
          + 'the figure will be wrong in a way the chart cannot show.']
        : [],
    })
  }

  // ── Time and a measure ──
  if (t && m) {
    const periods = distinct(ds, t.id)
    add({
      chartType: 'line',
      score: 92,
      reason: `${t.name} is a date and ${m.name} is a number, so a line shows how `
        + `${m.name} moved across ${periods} point${periods === 1 ? '' : 's'} in time.`,
      encoding: [
        { channel: 'x', field: t.id, type: 'temporal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: periods < 3
        ? [`Only ${periods} point${periods === 1 ? '' : 's'} in time. A line between two points `
          + 'implies a trend that two readings cannot establish.']
        : [],
    })
    add({
      chartType: 'area',
      score: 74,
      reason: `The same movement in ${m.name} over ${t.name}, filled to emphasise the total `
        + 'rather than the rate of change.',
      encoding: [
        { channel: 'x', field: t.id, type: 'temporal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: [],
    })

    // ── Time, a category and a measure ──
    if (c) {
      const series = distinct(ds, c.id)
      const tooMany = series > MAX_READABLE_LINES
      add({
        chartType: 'multiLine',
        score: tooMany ? 66 : 88,
        reason: `${c.name} splits ${m.name} into ${series} series, so one line each shows which `
          + 'moved differently from the rest.',
        encoding: [
          { channel: 'x', field: t.id, type: 'temporal' },
          { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
          { channel: 'color', field: c.id, type: 'nominal' },
        ],
        caveats: tooMany
          ? [`${series} lines is more than anybody can follow individually — past about `
            + `${MAX_READABLE_LINES} they read as texture. Chart the few that matter, or use a `
            + 'small multiple.']
          : [],
      })
      add({
        chartType: 'stackedArea',
        score: 70,
        reason: `How ${c.name} made up the total of ${m.name} over ${t.name}, and how that `
          + 'composition changed.',
        encoding: [
          { channel: 'x', field: t.id, type: 'temporal' },
          { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
          { channel: 'color', field: c.id, type: 'nominal' },
        ],
        caveats: ['Only the bottom band sits on a straight baseline, so the ones above it are '
          + 'hard to read individually. Good for the total, poor for comparing bands.'],
      })
      add({
        chartType: 'groupedBar',
        score: 72,
        reason: `${series} bars per period, so ${c.name} can be compared within each point in `
          + `${t.name} rather than across a line.`,
        encoding: [
          { channel: 'x', field: t.id, type: 'temporal' },
          { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
          { channel: 'color', field: c.id, type: 'nominal' },
        ],
        caveats: series > 4
          ? [`${series} bars in every group is a lot of bars. Grouping reads well up to about four.`]
          : [],
      })
    }
  }

  // ── A category and a measure ──
  if (c && m && !t) {
    const slices = distinct(ds, c.id)
    const labelLen = longestLabel(ds, c.id)
    const longLabels = labelLen > LONG_LABEL_CHARS

    add({
      chartType: longLabels ? 'horizontalBar' : 'bar',
      score: 94,
      reason: longLabels
        ? `${c.name} has ${slices} values and its longest label is ${labelLen} characters, so `
          + 'horizontal bars keep the labels readable instead of tilting them.'
        : `${c.name} has ${slices} value${slices === 1 ? '' : 's'} and ${m.name} is a number, so `
          + 'a bar per value compares them directly.',
      encoding: [
        { channel: 'x', field: c.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: [],
    })
    add({
      chartType: longLabels ? 'bar' : 'horizontalBar',
      score: 80,
      reason: longLabels
        ? 'The same comparison upright, if the labels can be shortened.'
        : 'The same comparison on its side, which suits long labels and many categories.',
      encoding: [
        { channel: 'x', field: c.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: [],
    })

    const pieCaveats: string[] = []
    if (slices > MAX_PIE_SLICES) {
      pieCaveats.push(`${slices} slices is past the ${MAX_PIE_SLICES} a pie can show. Beyond that `
        + 'it becomes a colour-matching exercise — a bar chart answers the same question.')
    }
    pieCaveats.push('A pie answers "what share of the whole", and only if the parts really do '
      + 'make up a whole. It is the wrong chart for comparing sizes, which is what a bar does.')
    add({
      chartType: 'pie',
      score: slices > MAX_PIE_SLICES ? 40 : 68,
      reason: `${c.name} splits ${m.name} into ${slices} part${slices === 1 ? '' : 's'}, so a pie `
        + 'shows each as a share of the total.',
      encoding: [
        { channel: 'label', field: c.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: pieCaveats,
    })
    add({
      chartType: 'donut',
      score: slices > MAX_PIE_SLICES ? 38 : 64,
      reason: 'The same shares, with room in the middle for the total.',
      encoding: [
        { channel: 'label', field: c.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: pieCaveats,
    })

    if (slices > 2 && slices <= 12) {
      add({
        chartType: 'funnel',
        score: 34,
        reason: `If ${c.name} is a sequence of stages rather than a set of categories, a funnel `
          + 'shows what fell away at each one.',
        encoding: [
          { channel: 'label', field: c.id, type: 'nominal' },
          { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
        ],
        caveats: ['A funnel asserts that the stages are ordered and that each follows from the '
          + 'one before. Nothing in the data says they are — only you know that.'],
      })
    }

    add({
      chartType: 'treemap',
      score: slices > MAX_PIE_SLICES ? 58 : 44,
      reason: `${slices} values of ${c.name} sized by ${m.name}, which stays readable at counts `
        + 'where a pie or a bar axis does not.',
      encoding: [
        { channel: 'label', field: c.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: ['Area is harder to compare precisely than length. Good for seeing which few are '
        + 'large, poor for reading how much larger.'],
    })
  }

  // ── Two categories and a measure ──
  if (c && c2 && m) {
    const rows = distinct(ds, c.id)
    const cols = distinct(ds, c2.id)
    add({
      chartType: 'heatmap',
      score: 76,
      reason: `${c.name} against ${c2.name} is a ${rows}×${cols} grid, so colour per cell shows `
        + `where ${m.name} concentrates.`,
      encoding: [
        { channel: 'x', field: c2.id, type: 'nominal' },
        { channel: 'y', field: c.id, type: 'nominal' },
        { channel: 'color', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: ['Colour is the only thing carrying the value here, so the cells are labelled with '
        + 'their numbers as well — a reader who cannot distinguish the shades still gets the data.'],
    })
  }

  // ── Two measures ──
  if (m && m2) {
    add({
      chartType: 'scatter',
      score: 84,
      reason: `${m.name} and ${m2.name} are both numbers, so a point per row shows whether they `
        + 'move together.',
      encoding: [
        { channel: 'x', field: m.id, type: 'quantitative' },
        { channel: 'y', field: m2.id, type: 'quantitative' },
      ],
      caveats: ['A scatter can show that two things move together. It cannot show that one '
        + 'causes the other, and reading it that way is the most common mistake made with it.'],
    })
    if (m3) {
      add({
        chartType: 'bubble',
        score: 72,
        reason: `The same two against each other, with ${m3.name} as the size of each point — a `
          + 'third number without a third axis.',
        encoding: [
          { channel: 'x', field: m.id, type: 'quantitative' },
          { channel: 'y', field: m2.id, type: 'quantitative' },
          { channel: 'size', field: m3.id, type: 'quantitative' },
        ],
        caveats: ['Bubbles are sized by area, not radius, because radius exaggerates. Even so, '
          + 'size is read loosely — it shows rank, not amount.'],
      })
    }
    if (grouping) {
      add({
        chartType: 'scatter',
        score: 78,
        reason: `The same points coloured by ${grouping.name}, so a group that behaves `
          + 'differently becomes visible.',
        encoding: [
          { channel: 'x', field: m.id, type: 'quantitative' },
          { channel: 'y', field: m2.id, type: 'quantitative' },
          { channel: 'color', field: grouping.id, type: 'nominal' },
        ],
        caveats: ['Point shape varies with the colour as well, so the groups stay apart in '
          + 'greyscale and for a reader who cannot tell the colours apart.'],
      })
    }
  }

  // ── One measure, distribution ──
  if (m) {
    const enoughRows = ds.rowCount >= MIN_HISTOGRAM_ROWS
    add({
      chartType: 'histogram',
      score: enoughRows ? 70 : 30,
      reason: `How ${ds.rowCount} values of ${m.name} are spread — where they cluster and how far `
        + 'the extremes reach, which a total hides.',
      encoding: [{ channel: 'x', field: m.id, type: 'quantitative' }],
      caveats: enoughRows
        ? ['The bucket width changes the shape a histogram shows, so it is stated on the chart.']
        : [`${ds.rowCount} rows is too few for a distribution to mean much — the shape will be `
          + `the bucket boundaries rather than the data. A bar per row is more honest below about `
          + `${MIN_HISTOGRAM_ROWS}.`],
    })
  }

  // ── Places ──
  if (geo.hasPoints) {
    const lat = geo.latitude!
    const lon = geo.longitude!
    add({
      chartType: 'pointMap',
      score: 90,
      reason: `${lat.name} and ${lon.name} are coordinates, so a point per row shows where these `
        + `${ds.rowCount} rows actually are.`,
      encoding: [
        { channel: 'latitude', field: lat.id, type: 'quantitative' },
        { channel: 'longitude', field: lon.id, type: 'quantitative' },
        ...(grouping
          ? [{ channel: 'color' as const, field: grouping.id, type: 'nominal' as const }]
          : []),
        // Without a grouping colour, the label still names each point in its
        // tooltip — so nothing is lost by not colouring them.
        ...(c ? [{ channel: 'label' as const, field: c.id, type: 'nominal' as const }] : []),
      ],
      caveats: ['Points close together overlap at this scale, so a dense cluster reads as one '
        + 'mark rather than as many.'],
    })
    if (m) {
      add({
        chartType: 'bubbleMap',
        score: 86,
        reason: `The same places with ${m.name} as the size of each point — where, and how much.`,
        encoding: [
          { channel: 'latitude', field: lat.id, type: 'quantitative' },
          { channel: 'longitude', field: lon.id, type: 'quantitative' },
          { channel: 'size', field: m.id, type: 'quantitative' },
          ...(grouping
            ? [{ channel: 'color' as const, field: grouping.id, type: 'nominal' as const }]
            : []),
          ...(c ? [{ channel: 'label' as const, field: c.id, type: 'nominal' as const }] : []),
        ],
        caveats: ['Bubbles are sized by area, not radius, because radius exaggerates. Even so, '
          + 'size is read loosely — it shows rank, not amount.'],
      })
    }
  }

  if (geo.hasRegions && m) {
    const place = geo.place!
    add({
      chartType: 'choropleth',
      score: 88,
      reason: `${place.name} names countries the map recognises, so shading each one by `
        + `${m.name} shows which places are highest.`,
      encoding: [
        { channel: 'place', field: place.id, type: 'nominal' },
        { channel: 'y', field: m.id, type: 'quantitative', aggregate: defaultAggregate(m) },
      ],
      caveats: [
        'A choropleth shades whole countries, so it reads as area rather than as amount — a '
        + 'large country with a small value still dominates the picture.',
        'Any row whose place the map does not recognise is left out, and the chart says how many.',
      ],
    })
  }

  // ── Always available, and never a fallback nobody chose ──
  add({
    chartType: 'table',
    score: 25,
    reason: 'The numbers themselves. Sometimes a reader wants to look one up rather than see a '
      + 'shape, and a table is the only thing that lets them.',
    encoding: [],
    caveats: [],
  })

  // Highest score first; ties keep the order the rules are written in, which
  // runs from the most direct reading of the data to the most interpretive.
  return out
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (b.r.score - a.r.score) || (a.i - b.i))
    .map(({ r }) => r)
}

/** The one chart to show first, or null when there is nothing to draw. */
export function bestChart(ds: Dataset): ChartRecommendation | null {
  return recommendCharts(ds)[0] ?? null
}

/** What a chart type needs that this dataset does not have. */
export interface UnavailableChart {
  chartType: ChartType
  /** Plain language, naming the missing thing. */
  reason: string
}

/** What each chart type requires, in the terms `describeShape` produces. */
const REQUIREMENTS: Record<ChartType, (s: DataShape, g: GeoShape) => string | null> = {
  pointMap: (_s, g) => (g.hasPoints
    ? null : 'a latitude and a longitude column'),
  bubbleMap: (s, g) => (g.hasPoints && s.measures.length > 0
    ? null : 'a latitude, a longitude and a number to size by'),
  choropleth: (s, g) => (g.hasRegions && s.measures.length > 0
    ? null : 'a column of country names or codes the world map recognises, and a number'),
  bar: (s) => (s.categories.length > 0 && s.measures.length > 0
    ? null : 'a column to group by and a number to measure'),
  horizontalBar: (s, g) => REQUIREMENTS.bar(s, g),
  groupedBar: (s) => (s.times.length > 0 && s.categories.length > 0 && s.measures.length > 0
    ? null : 'a date, a column to split by and a number'),
  stackedBar: (s) => (s.categories.length > 0 && s.measures.length > 0
    ? null : 'a column to group by and a number to measure'),
  stackedBar100: (s, g) => REQUIREMENTS.stackedBar(s, g),
  line: (s) => (s.times.length > 0 && s.measures.length > 0
    ? null : 'a date column and a number'),
  multiLine: (s) => (s.times.length > 0 && s.categories.length > 0 && s.measures.length > 0
    ? null : 'a date, a column to split by and a number'),
  area: (s, g) => REQUIREMENTS.line(s, g),
  stackedArea: (s, g) => REQUIREMENTS.multiLine(s, g),
  scatter: (s) => (s.measures.length >= 2 ? null : 'two numeric columns'),
  bubble: (s) => (s.measures.length >= 3
    ? null : 'three numeric columns — two for the axes and one for the size'),
  pie: (s, g) => REQUIREMENTS.bar(s, g),
  donut: (s, g) => REQUIREMENTS.bar(s, g),
  histogram: (s) => (s.measures.length > 0 ? null : 'a numeric column'),
  heatmap: (s) => (s.categories.length >= 2 && s.measures.length > 0
    ? null : 'two columns to group by and a number'),
  treemap: (s, g) => REQUIREMENTS.bar(s, g),
  funnel: (s, g) => REQUIREMENTS.bar(s, g),
  kpi: (s) => (s.measures.length > 0 ? null : 'a numeric column'),
  table: () => null,
}

/**
 * The chart types this data cannot support, each saying what it would need.
 *
 * Offered so a search can reach every chart type rather than silently omitting
 * the ones that do not fit. "Bubble needs three numeric columns and this has
 * two" is something somebody can act on; a chart type that simply is not in the
 * list looks like an application that does not have it.
 */
export function unavailableCharts(ds: Dataset, world?: WorldFeature[]): UnavailableChart[] {
  const offered = new Set(recommendCharts(ds, world).map((r) => r.chartType))
  const geo = describeGeo(ds, world)
  const shape = describeShape(ds, geo)
  const out: UnavailableChart[] = []
  for (const chartType of Object.keys(REQUIREMENTS) as ChartType[]) {
    if (offered.has(chartType)) continue
    const missing = REQUIREMENTS[chartType](shape, geo)
    out.push({
      chartType,
      reason: missing
        ? `Needs ${missing}, which this data does not have.`
        : 'Another chart reads this data better, so it is not suggested — but it can be built.',
    })
  }
  return out
}
