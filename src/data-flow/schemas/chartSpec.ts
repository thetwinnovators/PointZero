// src/data-flow/schemas/chartSpec.ts
//
// The only way a chart specification becomes trusted.
//
// ── Why this is written out rather than declared with a library ──────────────
//
// The daemon pins zod 3 and the version hoisted at the root is zod 4. A schema
// module shared by both would have to work on two majors, and a schema that is
// not shared is two schemas that will disagree. Written by hand it is one file
// both sides import, with no dependency and no version to skew.
//
// It also buys something a declarative schema gives up: every rejection carries
// a sentence saying what was wrong, in the words somebody can act on. When a
// model starts producing these specifications, "chartType must be one of bar,
// line, …; got 'barchart'" is a message that can go straight back to it.
//
// ── This is the gate, not a formality ────────────────────────────────────────
//
// A specification that has not been through `validateChartSpec` must never
// reach a renderer. The brief's rule — no generated code, no arbitrary markup,
// no field that does not exist — is enforced here and nowhere else, so there is
// one place to read to know what is possible.

import type { DataField } from '../data/inferFieldTypes.js'

export const CHART_TYPES = [
  'bar', 'horizontalBar', 'groupedBar', 'stackedBar', 'stackedBar100',
  'line', 'multiLine', 'area', 'stackedArea',
  'scatter', 'bubble', 'pie', 'donut',
  'histogram', 'heatmap', 'treemap', 'funnel', 'kpi', 'table',
  'pointMap', 'bubbleMap', 'choropleth',
] as const
export type ChartType = (typeof CHART_TYPES)[number]

export const ENCODING_TYPES = ['quantitative', 'nominal', 'ordinal', 'temporal'] as const
export type EncodingType = (typeof ENCODING_TYPES)[number]

export const AGGREGATES = ['sum', 'average', 'median', 'min', 'max', 'count'] as const
export type Aggregate = (typeof AGGREGATES)[number]

export const FORMATS = ['number', 'currency', 'percentage', 'date'] as const

export const OPERATORS = [
  'equals', 'notEquals', 'greaterThan', 'greaterThanOrEqual',
  'lessThan', 'lessThanOrEqual', 'contains', 'in', 'between',
] as const

export interface FieldEncoding {
  field: string
  type: EncodingType
  aggregate?: Aggregate
  label?: string
  format?: (typeof FORMATS)[number]
}

export interface ChartSpec {
  id: string
  chartType: ChartType
  datasetId: string
  title: string
  subtitle?: string
  encoding: {
    x?: FieldEncoding
    y?: FieldEncoding
    color?: FieldEncoding
    size?: FieldEncoding
    label?: FieldEncoding
    tooltip?: FieldEncoding[]
    // ── Geographic channels ──
    // Separate from x and y on purpose: a latitude is not an axis, and letting
    // a map borrow the x channel would mean every axis rule in the renderer had
    // to know which charts are maps.
    latitude?: FieldEncoding
    longitude?: FieldEncoding
    /** The column naming a place, plus how it names it. */
    place?: FieldEncoding & { places?: 'countryCode' | 'countryName' }
  }
  transforms?: {
    filters?: Array<{
      field: string
      operator: (typeof OPERATORS)[number]
      value: string | number | boolean | string[] | number[]
    }>
    sort?: { field: string; direction: 'asc' | 'desc' }
    limit?: number
    groupBy?: string[]
  }
  style: {
    theme: 'light' | 'dark' | 'flowagent'
    palette: string
    /** Colours chosen by hand, in series order. Sparse on purpose: a shorter
     *  list, or a null in it, leaves that series on the palette — so picking
     *  one colour never means picking all of them. */
    colors?: Array<string | null>
    showGrid?: boolean
    showLegend?: boolean
    legendPosition?: 'top' | 'bottom' | 'left' | 'right'
    showDataLabels?: boolean
    /** Only honoured with an explicit override; see `zeroBaseline` below. */
    cornerRadius?: number
    opacity?: number
  }
  axis?: {
    x?: { label?: string; tickCount?: number; show?: boolean }
    y?: {
      label?: string
      domain?: [number, number]
      tickCount?: number
      show?: boolean
      /** A bar chart that does not start at zero exaggerates every difference
       *  in it. Turning this off is allowed and produces a warning. */
      zeroBaseline?: boolean
    }
  }
  annotations?: Array<{
    id: string
    type: 'point' | 'line' | 'area' | 'text'
    field?: string
    value?: string | number
    label: string
    color?: string
  }>
  animation?: {
    enabled: boolean
    type: 'none' | 'fade' | 'grow' | 'stagger' | 'draw' | 'reveal' | 'scale' | 'transition'
    durationMs: number
    delayMs?: number
    staggerMs?: number
    easing?: string
    loop?: boolean
  }
  accessibility: {
    summary: string
    ariaLabel: string
    longDescription?: string
  }
  sourceNote?: string
  methodologyNote?: string
}

export interface SpecProblem {
  path: string
  message: string
}

export type SpecResult =
  | { ok: true; spec: ChartSpec; warnings: SpecProblem[] }
  | { ok: false; problems: SpecProblem[]; warnings: SpecProblem[] }

/** Anything that would make a string executable somewhere downstream. Checked
 *  on every free-text field because the brief's hard rule is that no generated
 *  markup or code reaches a renderer, and a title is a string like any other. */
const EXECUTABLE = /<\s*script|<\s*\/\s*script|javascript\s*:|on[a-z]+\s*=|<\s*iframe|<\s*svg|data:text\/html/i

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * Check a specification against the dataset it claims to describe.
 *
 * `fields` is what the dataset actually has. Validating a specification without
 * it would let through a chart of a column that does not exist, which is the
 * single most likely thing for a model to produce.
 */
export function validateChartSpec(input: unknown, fields: DataField[]): SpecResult {
  const problems: SpecProblem[] = []
  const warnings: SpecProblem[] = []
  const fail = (path: string, message: string) => problems.push({ path, message })
  const warn = (path: string, message: string) => warnings.push({ path, message })

  if (!isPlainObject(input)) {
    return { ok: false, problems: [{ path: '', message: 'The specification is not an object.' }], warnings }
  }

  const known = new Set(fields.map((f) => f.id))
  const byId = new Map(fields.map((f) => [f.id, f]))
  const s = input as Partial<ChartSpec> & Record<string, unknown>

  // ── Text that must not be executable ──
  for (const key of ['title', 'subtitle', 'sourceNote', 'methodologyNote'] as const) {
    const v = s[key]
    if (v === undefined) continue
    if (typeof v !== 'string') { fail(key, `${key} must be text.`); continue }
    if (EXECUTABLE.test(v)) {
      fail(key, `${key} contains markup or script, which is never rendered. Plain text only.`)
    }
  }

  if (typeof s.title !== 'string' || s.title.trim() === '') {
    fail('title', 'A chart needs a title. It is what the export is named after and what a '
      + 'screen reader announces first.')
  }

  // ── Chart type ──
  if (typeof s.chartType !== 'string' || !(CHART_TYPES as readonly string[]).includes(s.chartType)) {
    fail('chartType', `chartType must be one of ${CHART_TYPES.join(', ')}; got `
      + `${JSON.stringify(s.chartType)}.`)
  }

  // ── Encodings ──
  const checkEncoding = (path: string, e: unknown): FieldEncoding | null => {
    if (!isPlainObject(e)) { fail(path, 'Encoding must be an object.'); return null }
    const field = e.field
    if (typeof field !== 'string' || field === '') {
      fail(`${path}.field`, 'Encoding must name a field.')
      return null
    }
    if (!known.has(field)) {
      fail(`${path}.field`, `There is no field called ${JSON.stringify(field)} in this dataset. `
        + `Available: ${[...known].join(', ')}.`)
      return null
    }
    if (typeof e.type !== 'string' || !(ENCODING_TYPES as readonly string[]).includes(e.type)) {
      fail(`${path}.type`, `type must be one of ${ENCODING_TYPES.join(', ')}.`)
    }
    if (e.aggregate !== undefined) {
      if (!(AGGREGATES as readonly string[]).includes(e.aggregate as string)) {
        fail(`${path}.aggregate`, `aggregate must be one of ${AGGREGATES.join(', ')}.`)
      } else {
        const f = byId.get(field)!
        const numericAggregate = ['sum', 'average', 'median'].includes(e.aggregate as string)
        if (numericAggregate && f.role === 'identifier') {
          fail(`${path}.aggregate`, `${f.name} is an identifier, so ${e.aggregate} of it would `
            + 'produce a number that means nothing. Count it instead, or change its type.')
        } else if (numericAggregate && f.role !== 'measure') {
          fail(`${path}.aggregate`, `${f.name} is not a number, so it cannot be ${e.aggregate}ed. `
            + 'Use count, or pick a numeric field.')
        }
      }
    }
    return e as unknown as FieldEncoding
  }

  if (!isPlainObject(s.encoding)) {
    fail('encoding', 'A chart needs an encoding saying which fields it draws.')
  } else {
    for (const channel of
      ['x', 'y', 'color', 'size', 'label', 'latitude', 'longitude', 'place'] as const) {
      if (s.encoding[channel] !== undefined) checkEncoding(`encoding.${channel}`, s.encoding[channel])
    }
    const tip = (s.encoding as Record<string, unknown>).tooltip
    if (tip !== undefined) {
      if (!Array.isArray(tip)) fail('encoding.tooltip', 'tooltip must be a list of encodings.')
      else tip.forEach((t, i) => checkEncoding(`encoding.tooltip[${i}]`, t))
    }
  }

  // ── Transforms ──
  const t = s.transforms
  if (t !== undefined) {
    if (!isPlainObject(t)) fail('transforms', 'transforms must be an object.')
    else {
      if (t.filters !== undefined) {
        if (!Array.isArray(t.filters)) fail('transforms.filters', 'filters must be a list.')
        else t.filters.forEach((f, i) => {
          const p = `transforms.filters[${i}]`
          if (!isPlainObject(f)) { fail(p, 'A filter must be an object.'); return }
          if (typeof f.field !== 'string' || !known.has(f.field)) {
            fail(`${p}.field`, `Filter names a field that does not exist: ${JSON.stringify(f.field)}.`)
          }
          if (!(OPERATORS as readonly string[]).includes(f.operator as string)) {
            fail(`${p}.operator`, `operator must be one of ${OPERATORS.join(', ')}.`)
          }
          if (f.operator === 'between' && (!Array.isArray(f.value) || f.value.length !== 2)) {
            fail(`${p}.value`, 'A between filter needs exactly two values.')
          }
          if (f.operator === 'in' && !Array.isArray(f.value)) {
            fail(`${p}.value`, 'An in filter needs a list of values.')
          }
        })
      }
      if (t.sort !== undefined) {
        if (!isPlainObject(t.sort)) fail('transforms.sort', 'sort must be an object.')
        else {
          if (typeof t.sort.field !== 'string' || !known.has(t.sort.field)) {
            fail('transforms.sort.field', `Sort names a field that does not exist: `
              + `${JSON.stringify(t.sort.field)}.`)
          }
          if (!['asc', 'desc'].includes(t.sort.direction as string)) {
            fail('transforms.sort.direction', 'direction must be asc or desc.')
          }
        }
      }
      if (t.limit !== undefined) {
        if (typeof t.limit !== 'number' || !Number.isInteger(t.limit) || t.limit < 1) {
          fail('transforms.limit', 'limit must be a whole number of 1 or more.')
        }
      }
      if (t.groupBy !== undefined) {
        if (!Array.isArray(t.groupBy)) fail('transforms.groupBy', 'groupBy must be a list of fields.')
        else t.groupBy.forEach((g, i) => {
          if (typeof g !== 'string' || !known.has(g)) {
            fail(`transforms.groupBy[${i}]`, `groupBy names a field that does not exist: `
              + `${JSON.stringify(g)}.`)
          }
        })
      }
    }
  }

  // ── Style ──
  if (!isPlainObject(s.style)) {
    fail('style', 'style is required, so a chart cannot render half-themed.')
  } else {
    if (!['light', 'dark', 'flowagent'].includes(s.style.theme as string)) {
      fail('style.theme', 'theme must be light, dark or flowagent.')
    }
    if (typeof s.style.palette !== 'string' || s.style.palette === '') {
      fail('style.palette', 'style needs a palette name.')
    }
    if (s.style.colors !== undefined) {
      if (!Array.isArray(s.style.colors)) {
        fail('style.colors', 'colors must be a list of hex colours.')
      } else {
        s.style.colors.forEach((c, i) => {
          // A hole is a value here, and it means "leave this series on the
          // palette". Overriding the third series must not require choosing
          // colours for the first two, and JSON turns the resulting gap into
          // null on the way to storage — so both spellings of absent pass.
          if (c === undefined || c === null) return
          // Otherwise only #rgb and #rrggbb. A colour reaches a fill, a stroke
          // and an exported SVG, so anything that is not plainly a colour — a
          // CSS function, a variable, a url() — is refused rather than passed
          // through to find out what it does.
          if (typeof c !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) {
            fail(`style.colors[${i}]`,
              `A colour must be a hex value like #d946ef; got ${JSON.stringify(c)}.`)
          }
        })
      }
    }
    if (s.style.opacity !== undefined) {
      const o = s.style.opacity
      if (typeof o !== 'number' || o < 0 || o > 1) {
        fail('style.opacity', 'opacity must be between 0 and 1.')
      }
    }
  }

  // ── Axis, and the one that misleads ──
  const y = s.axis?.y
  if (y?.domain !== undefined) {
    if (!Array.isArray(y.domain) || y.domain.length !== 2
      || typeof y.domain[0] !== 'number' || typeof y.domain[1] !== 'number') {
      fail('axis.y.domain', 'domain must be two numbers.')
    } else if (y.domain[0] >= y.domain[1]) {
      fail('axis.y.domain', 'The start of the domain must be below the end.')
    }
  }

  const barLike = ['bar', 'horizontalBar', 'groupedBar', 'stackedBar', 'stackedBar100']
  if (barLike.includes(s.chartType as string)) {
    const truncated = y?.zeroBaseline === false
      || (Array.isArray(y?.domain) && typeof y.domain[0] === 'number' && y.domain[0] > 0)
    if (truncated) {
      // Allowed, because sometimes it is deliberate — and warned about every
      // time, because a bar chart that does not start at zero exaggerates every
      // difference in it and most readers will not notice the axis.
      warn('axis.y', 'This bar chart does not start at zero, which makes every difference in it '
        + 'look larger than it is. Readers rarely check the axis. Keep it only if the exaggeration '
        + 'is the point and the chart says so.')
    }
  }

  // ── Accessibility ──
  if (!isPlainObject(s.accessibility)) {
    fail('accessibility', 'A chart needs an accessible summary and label. A picture with no '
      + 'text alternative is unreadable to anybody who cannot see it.')
  } else {
    for (const k of ['summary', 'ariaLabel'] as const) {
      const v = s.accessibility[k]
      if (typeof v !== 'string' || v.trim() === '') {
        fail(`accessibility.${k}`, `accessibility.${k} is required.`)
      } else if (EXECUTABLE.test(v)) {
        fail(`accessibility.${k}`, 'Accessible text must be plain text.')
      }
    }
  }

  // ── Animation ──
  if (s.animation !== undefined) {
    if (!isPlainObject(s.animation)) fail('animation', 'animation must be an object.')
    else {
      const d = s.animation.durationMs
      if (typeof d !== 'number' || d < 0 || d > 60_000) {
        fail('animation.durationMs', 'durationMs must be between 0 and 60000.')
      }
    }
  }

  if (problems.length > 0) return { ok: false, problems, warnings }
  return { ok: true, spec: input as unknown as ChartSpec, warnings }
}
