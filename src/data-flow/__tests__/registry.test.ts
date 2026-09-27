// src/data-flow/__tests__/registry.test.ts
//
// The option objects the renderer hands to ECharts. Checkable without a browser,
// which is the point of keeping option-building separate from the component.
//
// What these guard: a bar starts at zero, a gap in the data draws as a gap,
// colour is never the only thing separating two series, and no formatter is ever
// a string for ECharts to compile.

import { describe, it, expect } from 'vitest'
import { parseDelimited } from '../data/parseDelimited.js'
import { inferFields } from '../data/inferFieldTypes.js'
import { normalizeDataset } from '../data/normalizeDataset.js'
import { recommendCharts } from '../charts/recommend.js'
import { buildSpec } from '../charts/buildSpec.js'
import { prepareData } from '../charts/prepareData.js'
import { buildOption, CHART_BUILDERS } from '../charts/registry.js'
import { isMapChart } from '../charts/mapRegistry.js'
import { SERIES_COLORS, SERIES_SYMBOLS, formatValue, shortLabel } from '../charts/theme.js'
import { CHART_TYPES, validateChartSpec } from '../schemas/chartSpec.js'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'

const build = (csv: string, name = 'test'): Dataset => {
  const t = parseDelimited(csv)
  const fields = inferFields(t.headers, t.rows)
  return normalizeDataset({ name, sourceType: 'paste', headers: t.headers, rows: t.rows, fields })
}

/** Throws rather than falling back to another chart type. A silent substitution
 *  would let a test claim to check a stacked area while actually checking a
 *  line, and would hide a recommendation disappearing. */
const specFor = (ds: Dataset, chartType: string, over: Partial<ChartSpec> = {}): ChartSpec => {
  const rec = recommendCharts(ds).find((r) => r.chartType === chartType)
  if (!rec) {
    throw new Error(`${chartType} is not recommended for this dataset; it offers `
      + recommendCharts(ds).map((r) => r.chartType).join(', '))
  }
  const r = buildSpec(rec, ds)
  if (!r.ok) throw new Error(JSON.stringify(r.problems))
  return { ...r.spec, ...over }
}

const optionFor = (ds: Dataset, chartType: string, over: Partial<ChartSpec> = {}) => {
  const spec = specFor(ds, chartType, over)
  return buildOption(spec, prepareData(spec, ds))
}

const CATEGORY = build('Region,Revenue\nNorth,100\nSouth,200\nEast,300')
const TIME = build('Month,Revenue\n2026-01-15,100\n2026-02-15,200\n2026-03-15,150')
const SPLIT = build([
  'Month,Channel,Revenue',
  '2026-01-15,Web,100',
  '2026-02-15,Web,120', '2026-02-15,Shop,80',
].join('\n'))
const POINTS = build('Spend,Revenue,Reach\n100,1200,50\n200,1400,80\n150,1300,65')
/** Ninety distinct days — more than the category cap, which is the case a line
 *  chart is for. */
const DAILY = build(['Day,Revenue',
  ...Array.from({ length: 90 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i))
    return `${d.toISOString().slice(0, 10)},${100 + i}`
  })].join('\n'))

describe('the registry covers what the schema promises', () => {
  // A chart type the schema accepts but nothing can draw would be a spec that
  // validates and then renders nothing. kpi and table are drawn as HTML on
  // purpose; everything else needs a builder.
  it('draws every chart type one of the three ways, and no type two ways', () => {
    // Three routes, and every type takes exactly one: HTML for the two that are
    // better as markup, the map registry for the three that need a base map,
    // and the ECharts registry for the rest. A type on none of them validates
    // and then renders nothing.
    const drawnAsHtml = ['kpi', 'table']
    for (const t of CHART_TYPES) {
      const html = drawnAsHtml.includes(t)
      const map = isMapChart(t)
      const echarts = typeof CHART_BUILDERS[t] === 'function'
      const routes = [html, map, echarts].filter(Boolean).length
      expect(routes, `${t} is drawn ${routes} ways; it should be exactly one`).toBe(1)
    }
  })

  it('returns null rather than a broken option for the HTML ones', () => {
    const ds = build('Revenue\n1200')
    expect(optionFor(ds, 'kpi')).toBeNull()
    expect(optionFor(CATEGORY, 'table')).toBeNull()
  })
})

describe('bars', () => {
  it('starts the value axis at zero', () => {
    const o = optionFor(CATEGORY, 'bar') as Record<string, Record<string, unknown>>
    expect(o.yAxis!.min).toBe(0)
  })

  it('honours an explicit override, which validation already warned about', () => {
    const o = optionFor(CATEGORY, 'bar', {
      axis: { y: { zeroBaseline: false } },
    }) as Record<string, Record<string, unknown>>
    expect(o.yAxis!.min).toBeUndefined()
  })

  // A bar's length is the value, so zero is not optional. A line's slope is the
  // value, and forcing zero on a series between 9,800 and 16,400 spends most of
  // the plot on empty space and flattens the movement.
  it('starts the charts whose size is the value at zero, and not the others', () => {
    const min = (ds: Dataset, t: string) =>
      (optionFor(ds, t) as Record<string, Record<string, unknown>>).yAxis!.min
    expect(min(TIME, 'area'), 'area').toBe(0)
    expect(min(SPLIT, 'stackedArea'), 'stackedArea').toBe(0)
    expect(min(CATEGORY, 'bar'), 'bar').toBe(0)
    expect(min(TIME, 'line'), 'line').toBeUndefined()
    expect(min(SPLIT, 'multiLine'), 'multiLine').toBeUndefined()
  })

  it('still starts a line at zero when the spec asks for it', () => {
    const o = optionFor(TIME, 'line', {
      axis: { y: { zeroBaseline: true } },
    }) as Record<string, Record<string, unknown>>
    expect(o.yAxis!.min).toBe(0)
  })

  it('puts the categories on the y axis when the bars are horizontal', () => {
    const o = optionFor(CATEGORY, 'horizontalBar') as Record<string, Record<string, unknown>>
    expect(o.yAxis!.type).toBe('category')
    expect(o.xAxis!.type).toBe('value')
  })

  it('stacks only the chart types that say they stack', () => {
    const series = (t: string) =>
      (optionFor(SPLIT, t) as { series: Array<{ stack?: string }> }).series
    expect(series('groupedBar')[0]!.stack).toBeUndefined()
    const stacked = specFor(SPLIT, 'groupedBar', { chartType: 'stackedBar' })
    const o = buildOption(stacked, prepareData(stacked, SPLIT)) as { series: Array<{ stack?: string }> }
    expect(o.series[0]!.stack).toBe('total')
  })
})

describe('lines', () => {
  // A line drawn straight through a missing month asserts a value that is not
  // in the data.
  it('never connects across a gap', () => {
    const o = optionFor(SPLIT, 'multiLine') as { series: Array<{ connectNulls: boolean; data: unknown[] }> }
    for (const s of o.series) expect(s.connectNulls).toBe(false)
    const shop = o.series.find((_, i) => i === 1)!
    expect(shop.data).toContain(null)
  })

  it('gives every series its own shape as well as its own colour', () => {
    const o = optionFor(SPLIT, 'multiLine') as { series: Array<{ symbol: string; itemStyle: { color: string } }> }
    const symbols = o.series.map((s) => s.symbol)
    const colors = o.series.map((s) => s.itemStyle.color)
    expect(new Set(symbols).size).toBe(o.series.length)
    expect(new Set(colors).size).toBe(o.series.length)
  })

  it('stops drawing point markers once there are too many to see', () => {
    const o = optionFor(DAILY, 'line') as { series: Array<{ showSymbol: boolean }> }
    expect(o.series[0]!.showSymbol).toBe(false)
    const few = optionFor(TIME, 'line') as { series: Array<{ showSymbol: boolean }> }
    expect(few.series[0]!.showSymbol).toBe(true)
  })

  // The category cap exists because an axis of three hundred labels cannot be
  // read. Three hundred points in time can — capping them would silently plot a
  // different, shorter period under the same title.
  it('draws a long time series in full rather than truncating it', () => {
    const p = prepareData(specFor(DAILY, 'line'), DAILY)
    expect(p.categories).toHaveLength(90)
    expect(p.notes.join(' ')).not.toMatch(/Showing/)
  })

  it('still honours a limit somebody asked for, and says which end it kept', () => {
    const p = prepareData(specFor(DAILY, 'line', { transforms: { limit: 10 } }), DAILY)
    expect(p.categories).toHaveLength(10)
    expect(p.notes.join(' ')).toMatch(/the earliest first/)
    expect(p.notes.join(' ')).not.toMatch(/largest first/)
  })

  it('fills an area chart faintly enough not to hide its own line', () => {
    const o = optionFor(TIME, 'area') as {
      series: Array<{ areaStyle?: { color: { colorStops: Array<{ color: string }> } } }>
    }
    const stops = o.series[0]!.areaStyle!.color.colorStops
    expect(alphaOf(stops[0]!.color)).toBeLessThan(0.3)
    expect(alphaOf(stops[1]!.color)).toBeLessThan(alphaOf(stops[0]!.color))
  })
})

/** The alpha out of an `rgba(r, g, b, a)` string. */
const alphaOf = (rgba: string): number =>
  Number(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/.exec(rgba)?.[1] ?? '1')

describe('the palette', () => {
  // Amber and red mean "warning" and "danger" everywhere else in FlowAgent. A
  // band in one of them would read as a statement about the data.
  it('uses none of the status colours as a series colour', () => {
    const status = ['#fbbf24', '#f87171', '#f43f5e', '#2dd4bf']
    for (const s of status) expect(SERIES_COLORS as readonly string[]).not.toContain(s)
  })

  it('leads with the FlowAgent accent', () => {
    expect(SERIES_COLORS[0]).toBe('#d946ef')
  })

  it('never puts two neighbouring series at the same point on the wheel', () => {
    const hue = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as
        [number, number, number]
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
      if (d === 0) return 0
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
      return ((h * 60) + 360) % 360
    }
    for (let i = 1; i < SERIES_COLORS.length; i++) {
      const diff = Math.abs(hue(SERIES_COLORS[i]!) - hue(SERIES_COLORS[i - 1]!))
      expect(Math.min(diff, 360 - diff), `${SERIES_COLORS[i - 1]} vs ${SERIES_COLORS[i]}`)
        .toBeGreaterThan(20)
    }
  })
})

describe('gradients', () => {
  it('fades a column toward its baseline rather than filling it flat', () => {
    const o = optionFor(CATEGORY, 'bar') as {
      series: Array<{ itemStyle: { color: { colorStops: Array<{ color: string }>; y2: number } } }>
    }
    const fill = o.series[0]!.itemStyle.color
    expect(fill.y2).toBe(1)
    expect(alphaOf(fill.colorStops[0]!.color))
      .toBeGreaterThan(alphaOf(fill.colorStops[1]!.color))
  })

  it('runs the fade along the bar when the bars are horizontal', () => {
    const o = optionFor(CATEGORY, 'horizontalBar') as {
      series: Array<{ itemStyle: { color: { x2: number; y2: number } } }>
    }
    expect(o.series[0]!.itemStyle.color.x2).toBe(1)
    expect(o.series[0]!.itemStyle.color.y2).toBe(0)
  })

  // A gradient along a line reads as meaning something, and here it would mean
  // nothing.
  it('leaves a line one colour', () => {
    const o = optionFor(TIME, 'line') as { series: Array<{ lineStyle: { color: string } }> }
    expect(typeof o.series[0]!.lineStyle.color).toBe('string')
  })
})

describe('axis labels', () => {
  it('prints a date rather than a full ISO timestamp', () => {
    const o = optionFor(TIME, 'line') as { xAxis: { data: string[] } }
    for (const label of o.xAxis.data) {
      expect(label).not.toMatch(/T\d{2}:\d{2}/)
      expect(label).toMatch(/2026/)
    }
  })

  it('leaves an ordinary category alone', () => {
    const o = optionFor(CATEGORY, 'bar') as { xAxis: { data: string[] } }
    expect(o.xAxis.data.sort()).toEqual(['East', 'North', 'South'])
  })

  // The axis name and the legend both sit under the plot, and containLabel
  // reserves room for neither.
  it('makes room under the plot for both the axis name and the legend', () => {
    const withBoth = optionFor(SPLIT, 'multiLine') as { grid: { bottom: number } }
    const withNeither = optionFor(CATEGORY, 'bar') as { grid: { bottom: number } }
    expect(withBoth.grid.bottom).toBeGreaterThan(withNeither.grid.bottom)
  })
})

describe('slices', () => {
  it('labels each slice with its share', () => {
    const o = optionFor(CATEGORY, 'pie') as {
      series: Array<{ label: { formatter: (p: { name: string; value: number }) => string } }>
    }
    const label = o.series[0]!.label.formatter({ name: 'North', value: 300 })
    expect(label).toMatch(/North/)
    expect(label).toMatch(/50%/)
  })

  it('makes a donut a ring and a pie a disc', () => {
    const pie = optionFor(CATEGORY, 'pie') as { series: Array<{ radius: unknown }> }
    const donut = optionFor(CATEGORY, 'donut') as { series: Array<{ radius: unknown }> }
    expect(Array.isArray(pie.series[0]!.radius)).toBe(false)
    expect(Array.isArray(donut.series[0]!.radius)).toBe(true)
  })

  it('keeps a funnel in the order the data gave it', () => {
    const o = optionFor(CATEGORY, 'funnel') as { series: Array<{ sort: string }> }
    expect(o.series[0]!.sort).toBe('none')
  })
})

describe('points', () => {
  it('sizes a bubble by area rather than radius', () => {
    const o = optionFor(POINTS, 'bubble') as {
      series: Array<{ symbolSize: (v: unknown, p: { dataIndex: number }) => number }>
    }
    const size = o.series[0]!.symbolSize
    const small = size(null, { dataIndex: 0 })  // Reach 50
    const large = size(null, { dataIndex: 1 })  // Reach 80
    // Area-proportional: 80/50 is 1.6x the value but only sqrt(1.6) ≈ 1.26x the
    // radius. Sizing by radius would make it look 1.6x bigger in each direction.
    expect(large).toBeGreaterThan(small)
    expect(large / small).toBeLessThan(1.6)
  })

  it('does not force a scatter axis to zero, because it is not comparing magnitudes', () => {
    const o = optionFor(POINTS, 'scatter') as Record<string, Record<string, unknown>>
    expect(o.xAxis!.min).toBeUndefined()
    expect(o.yAxis!.min).toBeUndefined()
  })
})

describe('the heatmap, where colour carries the value', () => {
  const ds = build([
    'Region,Channel,Revenue',
    'North,Web,100', 'North,Shop,80', 'South,Web,120', 'South,Shop,90',
  ].join('\n'))

  it('labels every cell with its number', () => {
    const o = optionFor(ds, 'heatmap') as { series: Array<{ label: { show: boolean } }> }
    expect(o.series[0]!.label.show).toBe(true)
  })

  it('uses a scale that still ranks in greyscale', () => {
    const o = optionFor(ds, 'heatmap') as { visualMap: { inRange: { color: string[] } } }
    const colors = o.visualMap.inRange.color
    // Monotonic in lightness: each step is brighter than the one before, so the
    // ordering survives a reader who cannot distinguish the hues.
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16)
      return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114
    }
    for (let i = 1; i < colors.length; i++) {
      expect(lum(colors[i]!)).toBeGreaterThan(lum(colors[i - 1]!))
    }
  })
})

describe('formatters are functions, never strings', () => {
  // A string formatter is a template ECharts compiles, which is a place a value
  // from a specification could become executable. These are closures in our own
  // module and nothing from a spec reaches a template.
  it('passes no string formatter anywhere in any option', () => {
    const seen: string[] = []
    const walk = (v: unknown, path: string) => {
      if (v === null || typeof v !== 'object') return
      for (const [k, child] of Object.entries(v as Record<string, unknown>)) {
        if (k === 'formatter' && typeof child === 'string') seen.push(`${path}.${k}`)
        walk(child, `${path}.${k}`)
      }
    }
    for (const ds of [CATEGORY, TIME, SPLIT, POINTS]) {
      for (const rec of recommendCharts(ds)) {
        const r = buildSpec(rec, ds)
        if (!r.ok) continue
        const o = buildOption(r.spec, prepareData(r.spec, ds))
        if (o) walk(o, rec.chartType)
      }
    }
    expect(seen).toEqual([])
  })
})

describe('every recommendation builds an option without throwing', () => {
  it('produces something for each chart of each shape', () => {
    const datasets = [CATEGORY, TIME, SPLIT, POINTS, build('Revenue\n1200'),
      build('Region,Channel,Revenue\nNorth,Web,100\nSouth,Shop,80')]
    let drawn = 0
    for (const ds of datasets) {
      for (const rec of recommendCharts(ds)) {
        const r = buildSpec(rec, ds)
        expect(r.ok).toBe(true)
        if (!r.ok) continue
        const o = buildOption(r.spec, prepareData(r.spec, ds))
        if (rec.chartType === 'kpi' || rec.chartType === 'table') {
          expect(o).toBeNull()
        } else {
          expect(o, `${rec.chartType} produced no option`).toBeTruthy()
          expect((o as { series: unknown[] }).series).toBeTruthy()
          drawn += 1
        }
      }
    }
    expect(drawn).toBeGreaterThan(20)
  })
})

describe('formatting values', () => {
  it('keeps a currency column a currency', () => {
    expect(formatValue(1200, 'currency')).toMatch(/1,200/)
    expect(formatValue(12.5, 'percentage')).toBe('12.5%')
  })

  it('shows a gap as a dash rather than as zero', () => {
    expect(formatValue(null)).toBe('—')
    expect(formatValue(NaN)).toBe('—')
  })

  it('rounds a long decimal without inventing precision', () => {
    expect(formatValue(1 / 3)).toBe('0.33')
    expect(formatValue(1200)).toBe('1,200')
  })

  it('marks a shortened label so the truncation is visible', () => {
    expect(shortLabel('Research and Development', 12)).toBe('Research an…')
    expect(shortLabel('North', 12)).toBe('North')
  })

  it('pairs a symbol with every colour', () => {
    expect(SERIES_SYMBOLS).toHaveLength(SERIES_COLORS.length)
  })
})


describe('colours chosen by hand', () => {
  const withColors = (ds: Dataset, t: string, colors?: Array<string | null>) => {
    const base = specFor(ds, t)
    return buildOption(
      { ...base, style: { ...base.style, ...(colors ? { colors } : {}) } },
      prepareData(base, ds),
    )
  }

  it('draws a series in the colour it was given', () => {
    const o = withColors(SPLIT, 'multiLine', ['#ff0000', '#00ff00']) as {
      series: Array<{ lineStyle: { color: string } }>
    }
    expect(o.series[0]!.lineStyle.color).toMatch(/255, 0, 0/)
    expect(o.series[1]!.lineStyle.color).toMatch(/0, 255, 0/)
  })

  // Setting the second series must not blank the first. This is the case that
  // was refused in the browser: a hole is a value here and it means "leave this
  // one on the palette".
  it('falls back to the palette for a series with no override', () => {
    const o = withColors(SPLIT, 'multiLine', [null, '#00ff00']) as {
      series: Array<{ lineStyle: { color: string } }>
    }
    expect(o.series[0]!.lineStyle.color).toMatch(/217, 70, 239/)
    expect(o.series[1]!.lineStyle.color).toMatch(/0, 255, 0/)
  })

  it('carries an override into a bar gradient, not only the stroke', () => {
    const o = withColors(CATEGORY, 'bar', ['#ff0000']) as {
      series: Array<{ itemStyle: { color: { colorStops: Array<{ color: string }> } } }>
    }
    for (const stop of o.series[0]!.itemStyle.color.colorStops) {
      expect(stop.color).toMatch(/255, 0, 0/)
    }
  })

  // A colour reaches a fill, a stroke and an exported SVG, so anything that is
  // not plainly a colour is refused rather than passed through to find out what
  // it does.
  it('refuses anything that is not a hex colour', () => {
    const base = specFor(CATEGORY, 'bar')
    for (const bad of ['red', 'var(--color-accent)', 'url(#x)', 'rgb(1,2,3)', '#12345']) {
      const r = validateChartSpec(
        { ...base, style: { ...base.style, colors: [bad] } }, CATEGORY.fields)
      expect(r.ok, `${bad} should be refused`).toBe(false)
    }
  })

  it('accepts both short and long hex', () => {
    const base = specFor(CATEGORY, 'bar')
    const r = validateChartSpec(
      { ...base, style: { ...base.style, colors: ['#f0f', '#ff00ff'] } }, CATEGORY.fields)
    expect(r.ok).toBe(true)
  })

  // Overriding the third series must not require choosing the first two, and
  // JSON turns the resulting gap into null on the way to storage.
  it('accepts a gap, in both spellings of absent', () => {
    const base = specFor(SPLIT, 'multiLine')
    for (const colors of [[null, '#ff0000'], [undefined, '#ff0000']]) {
      const r = validateChartSpec(
        { ...base, style: { ...base.style, colors } }, SPLIT.fields)
      expect(r.ok, JSON.stringify(colors)).toBe(true)
    }
  })

  it('survives the round trip a saved project puts it through', () => {
    const base = specFor(SPLIT, 'multiLine')
    const spec = { ...base, style: { ...base.style, colors: [null, '#00ff00'] } }
    const reloaded = JSON.parse(JSON.stringify(spec))
    expect(validateChartSpec(reloaded, SPLIT.fields).ok).toBe(true)
    const o = buildOption(reloaded, prepareData(reloaded, SPLIT)) as {
      series: Array<{ lineStyle: { color: string } }>
    }
    expect(o.series[0]!.lineStyle.color).toMatch(/217, 70, 239/)
    expect(o.series[1]!.lineStyle.color).toMatch(/0, 255, 0/)
  })
})
