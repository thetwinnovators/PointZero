// src/data-flow/charts/registry.ts
//
// One builder per chart type, each turning a validated spec plus prepared data
// into an ECharts option object.
//
// ── A registry, so a chart type is one entry and not a branch everywhere ─────
//
// Adding a chart means adding a key here. Nothing else in Data Flow gains a
// case: the renderer looks the type up, the recommender names it, the schema
// lists it. A type missing from this map is a rendering error the reader sees,
// not a blank panel.
//
// ── Nothing here evaluates anything ─────────────────────────────────────────
//
// Formatters are functions in this file, never strings compiled by ECharts, and
// no value from a specification reaches a template. A title and a label arrive
// as text and are set as text.

import type { ChartSpec, ChartType } from '../schemas/chartSpec.js'
import type { PreparedData } from './prepareData.js'
import {
  CHART_INK, seriesColor, symbolAt, inkFor, FONT_FAMILY,
  SEQUENTIAL_COLORS, formatValue, shortLabel, formatCategory,
  barFill, areaFill, sliceFill, lineStroke, withAlpha,
} from './theme.js'

/** ECharts options are a large open-ended object; typing it precisely would
 *  mean restating their schema. `unknown` values with known keys is honest. */
export type EChartsOption = Record<string, unknown>

export interface BuildContext {
  spec: ChartSpec
  data: PreparedData
  ink: ReturnType<typeof inkFor>
  /** True while rendering for export, where nothing may animate or hover. */
  isStatic: boolean
}

type Builder = (ctx: BuildContext) => EChartsOption

const valueFormat = (spec: ChartSpec) => spec.encoding.y?.format
const axisName = (spec: ChartSpec, channel: 'x' | 'y'): string | undefined =>
  spec.axis?.[channel]?.label ?? spec.encoding[channel]?.label

/** Shared chrome: grid, tooltip, legend. Kept in one place so a chart cannot
 *  quietly differ in how it labels itself. */
function base(ctx: BuildContext, opts: { hasAxes: boolean } = { hasAxes: true }): EChartsOption {
  const { spec, ink, data } = ctx
  const legend = spec.style.showLegend && data.series.length > 1
  // Both the axis name and the legend sit under the plot, and `containLabel`
  // reserves room for the tick labels but not for either of them. Left to
  // ECharts they overlap, which is what "Month" printed through the legend was.
  const hasXName = Boolean(axisName(spec, 'x'))
  const bottom = (legend ? 26 : 0) + (hasXName ? 24 : 8)
  return {
    backgroundColor: ink.canvas,
    textStyle: { fontFamily: FONT_FAMILY, color: ink.textSecondary, fontSize: 11 },
    animation: !ctx.isStatic && (spec.animation?.enabled ?? true),
    animationDuration: spec.animation?.durationMs ?? 420,
    animationEasing: spec.animation?.easing ?? 'cubicOut',
    grid: opts.hasAxes
      ? { left: 8, right: 16, top: 16, bottom, containLabel: true }
      : undefined,
    legend: legend
      ? {
        show: true,
        bottom: 0,
        itemWidth: 9,
        itemHeight: 9,
        itemGap: 14,
        icon: 'roundRect',
        textStyle: { color: ink.textSecondary, fontSize: 11 },
      }
      : { show: false },
    tooltip: ctx.isStatic ? { show: false } : {
      trigger: opts.hasAxes ? 'axis' : 'item',
      backgroundColor: ink.tooltipBg,
      borderColor: ink.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: ink.text, fontSize: 11 },
      axisPointer: { type: 'line', lineStyle: { color: ink.axis } },
    },
  }
}

const categoryAxis = (ctx: BuildContext, name?: string): EChartsOption => {
  const temporal = (ctx.spec.encoding.x ?? ctx.spec.encoding.label)?.type === 'temporal'
  return {
    type: 'category',
    // Formatted here rather than in a tick formatter so the values ECharts lays
    // out are the ones it measures for overlap.
    data: ctx.data.categories.map((c) => formatCategory(c, temporal)),
    name,
    nameLocation: 'middle',
    nameGap: 26,
    nameTextStyle: { color: ctx.ink.textTertiary, fontSize: 10 },
    axisLine: { lineStyle: { color: ctx.ink.axis } },
    axisTick: { show: false },
    axisLabel: { color: ctx.ink.textTertiary, fontSize: 10, hideOverlap: true },
  }
}

/** Charts where the mark's size is the value, so the axis has to start at zero
 *  or the mark misstates it. A line encodes change through slope and is not in
 *  this list: forcing zero on a series between 9,800 and 16,400 spends most of
 *  the plot on empty space and flattens the movement the chart exists to show. */
const NEEDS_ZERO: ChartType[] = [
  'bar', 'horizontalBar', 'groupedBar', 'stackedBar', 'stackedBar100',
  'area', 'stackedArea', 'histogram',
]

const valueAxis = (ctx: BuildContext, name?: string): EChartsOption => {
  const y = ctx.spec.axis?.y
  // Explicitly on, explicitly off, or decided by whether the mark's size is the
  // value. Turning it off on a bar chart produced a warning at validation.
  const zero = y?.zeroBaseline ?? NEEDS_ZERO.includes(ctx.spec.chartType)
  return {
    type: 'value',
    name,
    nameLocation: 'end',
    nameGap: 12,
    nameTextStyle: { color: ctx.ink.textTertiary, fontSize: 10, align: 'left' },
    min: y?.domain ? y.domain[0] : (zero ? 0 : undefined),
    max: y?.domain ? y.domain[1] : undefined,
    splitNumber: y?.tickCount,
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: {
      show: ctx.spec.style.showGrid !== false,
      lineStyle: { color: ctx.ink.grid },
    },
    axisLabel: {
      color: ctx.ink.textTertiary,
      fontSize: 10,
      formatter: (v: number) => formatValue(v, valueFormat(ctx.spec)),
    },
  }
}

/** Series shared by the bar and line families. `connectNulls: false` is the
 *  point: a gap in the data draws as a gap, not as a line straight through it. */
function seriesFor(
  ctx: BuildContext,
  kind: 'bar' | 'line',
  extra: EChartsOption = {},
): EChartsOption[] {
  const { spec, data } = ctx
  const stack = spec.chartType === 'stackedBar' || spec.chartType === 'stackedArea'
    ? 'total'
    : spec.chartType === 'stackedBar100' ? 'percent' : undefined
  const area = spec.chartType === 'area' || spec.chartType === 'stackedArea'

  const horizontal = spec.chartType === 'horizontalBar'

  return data.series.map((s, i) => ({
    name: s.name,
    type: kind,
    data: s.values,
    stack,
    connectNulls: false,
    itemStyle: {
      // Bars fade toward their baseline; a line's markers stay solid so they
      // read as points rather than as smudges.
      color: kind === 'bar' ? barFill(seriesColor(i, spec.style.colors), horizontal) : seriesColor(i, spec.style.colors),
      borderRadius: kind === 'bar'
        ? (horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0])
        : undefined,
    },
    lineStyle: kind === 'line' ? { width: 1.6, color: lineStroke(seriesColor(i, spec.style.colors)) } : undefined,
    symbol: kind === 'line' ? symbolAt(i) : undefined,
    symbolSize: kind === 'line' ? 5 : undefined,
    showSymbol: kind === 'line' && data.categories.length <= 40,
    areaStyle: area ? { color: areaFill(seriesColor(i, spec.style.colors)) } : undefined,
    emphasis: { focus: 'series' },
    label: spec.style.showDataLabels
      ? {
        show: true,
        position: spec.chartType === 'horizontalBar' ? 'right' : 'top',
        color: ctx.ink.textSecondary,
        fontSize: 10,
        formatter: (p: { value: number | null }) => formatValue(p.value, valueFormat(spec)),
      }
      : { show: false },
    ...extra,
  }))
}

const barBuilder: Builder = (ctx) => {
  const horizontal = ctx.spec.chartType === 'horizontalBar'
  const cat = categoryAxis(ctx, axisName(ctx.spec, 'x'))
  const val = valueAxis(ctx, axisName(ctx.spec, 'y'))
  return {
    ...base(ctx),
    xAxis: horizontal ? val : cat,
    yAxis: horizontal ? cat : val,
    series: seriesFor(ctx, 'bar'),
  }
}

const lineBuilder: Builder = (ctx) => ({
  ...base(ctx),
  xAxis: { ...categoryAxis(ctx, axisName(ctx.spec, 'x')), boundaryGap: false },
  yAxis: valueAxis(ctx, axisName(ctx.spec, 'y')),
  series: seriesFor(ctx, 'line'),
})

/** Slices, shared by pie and donut. The percentage is shown alongside the value
 *  because "what share" is the only question this chart answers well. */
function sliceData(ctx: BuildContext): Array<{ name: string; value: number }> {
  const first = ctx.data.series[0]
  if (!first) return []
  return ctx.data.categories
    .map((c, i) => ({ name: c, value: first.values[i] ?? 0 }))
    .filter((d) => d.value !== 0)
}

const pieBuilder: Builder = (ctx) => {
  const donut = ctx.spec.chartType === 'donut'
  const slices = sliceData(ctx)
  const total = slices.reduce((a, d) => a + d.value, 0)
  return {
    ...base(ctx, { hasAxes: false }),
    series: [{
      type: 'pie',
      radius: donut ? ['52%', '76%'] : '74%',
      center: ['50%', '46%'],
      data: slices.map((d, i) => ({ ...d, itemStyle: { color: sliceFill(seriesColor(i, ctx.spec.style.colors)) } })),
      label: {
        show: true,
        color: ctx.ink.textSecondary,
        fontSize: 10,
        formatter: (p: { name: string; value: number }) =>
          `${shortLabel(p.name, 14)}  ${total > 0 ? Math.round((p.value / total) * 100) : 0}%`,
      },
      labelLine: { length: 8, length2: 8, lineStyle: { color: ctx.ink.axis } },
      itemStyle: { borderColor: '#0b0d18', borderWidth: 1 },
      emphasis: { scale: false, itemStyle: { opacity: 0.88 } },
    }],
  }
}

const scatterBuilder: Builder = (ctx) => {
  const { spec, data } = ctx
  const names = [...new Set(data.points.map((p) => p.series))]
  const sizes = data.points.map((p) => p.size ?? 0)
  const maxSize = Math.max(1, ...sizes)

  return {
    ...base(ctx),
    tooltip: ctx.isStatic ? { show: false } : {
      trigger: 'item',
      backgroundColor: ctx.ink.tooltipBg,
      borderColor: ctx.ink.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: ctx.ink.text, fontSize: 11 },
    },
    xAxis: {
      ...valueAxis(ctx, axisName(spec, 'x')),
      // A scatter's x axis is not a magnitude being compared, so it may start
      // where the data starts.
      min: undefined,
      axisLabel: {
        color: ctx.ink.textTertiary,
        fontSize: 10,
        formatter: (v: number) => formatValue(v, spec.encoding.x?.format),
      },
    },
    yAxis: { ...valueAxis(ctx, axisName(spec, 'y')), min: undefined },
    series: names.map((n, i) => ({
      name: n,
      type: 'scatter',
      // Shape as well as colour, so the groups stay apart in greyscale.
      symbol: symbolAt(i),
      // Area-proportional, because sizing by radius exaggerates the large ones.
      symbolSize: (_: unknown, p: { dataIndex: number }) => {
        const pts = data.points.filter((q) => q.series === n)
        const s = pts[p.dataIndex]?.size
        if (s === undefined) return 8
        return 6 + 22 * Math.sqrt(Math.max(s, 0) / maxSize)
      },
      itemStyle: { color: withAlpha(seriesColor(i, spec.style.colors), spec.style.opacity ?? 0.78) },
      data: data.points.filter((p) => p.series === n).map((p) => [p.x, p.y]),
    })),
  }
}

const histogramBuilder: Builder = (ctx) => ({
  ...base(ctx),
  xAxis: {
    ...categoryAxis(ctx, ctx.spec.encoding.x?.label),
    axisLabel: { color: ctx.ink.textTertiary, fontSize: 9, hideOverlap: true },
  },
  yAxis: { ...valueAxis(ctx, 'Rows'), min: 0 },
  legend: { show: false },
  series: [{
    type: 'bar',
    data: ctx.data.series[0]?.values ?? [],
    barCategoryGap: '2%',
    itemStyle: { color: barFill(seriesColor(0, ctx.spec.style.colors)), borderRadius: [2, 2, 0, 0] },
  }],
})

const heatmapBuilder: Builder = (ctx) => {
  const { data, spec } = ctx
  const cells: Array<[number, number, number | null]> = []
  data.series.forEach((s, si) => {
    s.values.forEach((v, ci) => { cells.push([ci, si, v]) })
  })
  const nums = cells.map((c) => c[2]).filter((v): v is number => v !== null)
  return {
    ...base(ctx, { hasAxes: true }),
    grid: { left: 8, right: 16, top: 16, bottom: 48, containLabel: true },
    tooltip: ctx.isStatic ? { show: false } : {
      trigger: 'item',
      backgroundColor: ctx.ink.tooltipBg,
      borderColor: ctx.ink.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: ctx.ink.text, fontSize: 11 },
    },
    xAxis: { ...categoryAxis(ctx, axisName(spec, 'x')), splitArea: { show: false } },
    yAxis: {
      type: 'category',
      data: data.series.map((s) => shortLabel(s.name)),
      axisLine: { lineStyle: { color: ctx.ink.axis } },
      axisTick: { show: false },
      axisLabel: { color: ctx.ink.textTertiary, fontSize: 10 },
    },
    visualMap: {
      min: nums.length > 0 ? Math.min(...nums) : 0,
      max: nums.length > 0 ? Math.max(...nums) : 1,
      calculable: false,
      orient: 'horizontal',
      left: 'center',
      bottom: 0,
      itemWidth: 10,
      itemHeight: 90,
      textStyle: { color: ctx.ink.textTertiary, fontSize: 10 },
      inRange: { color: [...SEQUENTIAL_COLORS] },
    },
    legend: { show: false },
    series: [{
      type: 'heatmap',
      data: cells,
      // Colour carries the value here, so every cell is labelled with it too.
      label: {
        show: true,
        color: '#ffffff',
        fontSize: 9,
        formatter: (p: { value: [number, number, number | null] }) =>
          formatValue(p.value[2], valueFormat(spec)),
      },
      itemStyle: { borderColor: 'rgba(11,13,24,0.7)', borderWidth: 1 },
      emphasis: { itemStyle: { borderColor: '#ffffff', borderWidth: 1 } },
    }],
  }
}

const treemapBuilder: Builder = (ctx) => ({
  ...base(ctx, { hasAxes: false }),
  series: [{
    type: 'treemap',
    roam: false,
    nodeClick: false,
    breadcrumb: { show: false },
    itemStyle: { borderColor: '#0b0d18', borderWidth: 2, gapWidth: 2 },
    label: {
      show: true,
      color: '#ffffff',
      fontSize: 11,
      formatter: (p: { name: string; value: number }) =>
        `${p.name}\n${formatValue(p.value, valueFormat(ctx.spec))}`,
    },
    data: sliceData(ctx).map((d, i) => ({ ...d, itemStyle: { color: sliceFill(seriesColor(i, ctx.spec.style.colors)) } })),
  }],
})

const funnelBuilder: Builder = (ctx) => ({
  ...base(ctx, { hasAxes: false }),
  series: [{
    type: 'funnel',
    left: '8%',
    right: '8%',
    top: 12,
    bottom: 12,
    minSize: '18%',
    // The stages keep the order the data gave them; re-sorting a funnel would
    // invent a sequence.
    sort: 'none',
    gap: 2,
    label: {
      show: true,
      position: 'inside',
      color: '#ffffff',
      fontSize: 10,
      formatter: (p: { name: string; value: number }) =>
        `${shortLabel(p.name, 20)}  ${formatValue(p.value, valueFormat(ctx.spec))}`,
    },
    itemStyle: { borderColor: '#0b0d18', borderWidth: 1 },
    data: sliceData(ctx).map((d, i) => ({ ...d, itemStyle: { color: sliceFill(seriesColor(i, ctx.spec.style.colors)) } })),
  }],
})

/** Every chart type the schema allows. A type absent here cannot render, and
 *  `ChartRenderer` says so rather than showing an empty box. */
export const CHART_BUILDERS: Partial<Record<ChartType, Builder>> = {
  bar: barBuilder,
  horizontalBar: barBuilder,
  groupedBar: barBuilder,
  stackedBar: barBuilder,
  stackedBar100: barBuilder,
  line: lineBuilder,
  multiLine: lineBuilder,
  area: lineBuilder,
  stackedArea: lineBuilder,
  scatter: scatterBuilder,
  bubble: scatterBuilder,
  pie: pieBuilder,
  donut: pieBuilder,
  histogram: histogramBuilder,
  heatmap: heatmapBuilder,
  treemap: treemapBuilder,
  funnel: funnelBuilder,
  // kpi and table are not ECharts charts. `ChartRenderer` draws them directly,
  // because a number and a grid of values are better as HTML than as a canvas —
  // selectable, searchable and readable by a screen reader without help.
}

/** The ECharts option for a chart, or null when this type is not drawn by
 *  ECharts at all. */
export function buildOption(
  spec: ChartSpec,
  data: PreparedData,
  options: { isStatic?: boolean } = {},
): EChartsOption | null {
  const builder = CHART_BUILDERS[spec.chartType]
  if (!builder) return null
  return builder({
    spec,
    data,
    ink: inkFor(spec.style.theme),
    isStatic: options.isStatic ?? false,
  })
}

export { CHART_INK }
