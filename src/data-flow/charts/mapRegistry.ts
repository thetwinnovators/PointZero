// src/data-flow/charts/mapRegistry.ts
//
// The base map, and the ECharts options for the three chart types that use it.
//
// ── The map is bundled, and loaded only when one is drawn ────────────────────
//
// `world.geo.json` is a simplified Natural Earth outline committed to this
// repository, not fetched from anywhere. Data Flow tells people their file never
// leaves the browser, and a chart that quietly reaches out to a CDN to draw
// itself would make that untrue — as well as failing offline, which is the whole
// point of a local-first tool. It is behind a dynamic import, so the 170KB costs
// nothing unless somebody asks for a map.
//
// ── Registered once ──────────────────────────────────────────────────────────
//
// ECharts keeps registered maps in a module-level registry. Registering the same
// name twice is wasted work on every re-render, so it happens once and the
// promise is shared.

import * as echarts from 'echarts'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { PreparedGeo } from './prepareGeo.js'
import type { WorldFeature } from '../geo/detectGeo.js'
import {
  seriesColor, formatValue, inkFor, FONT_FAMILY, SEQUENTIAL_COLORS, withAlpha,
} from './theme.js'

export const WORLD_MAP_NAME = 'flowagent-world'

let loading: Promise<WorldFeature[]> | null = null
let features: WorldFeature[] | null = null

/**
 * The world outline, registered with ECharts and returned for matching.
 *
 * Safe to call repeatedly: the first call does the work and every later one gets
 * the same promise.
 */
export function loadWorldMap(): Promise<WorldFeature[]> {
  if (loading) return loading
  loading = import('../geo/world.geo.json')
    .then((mod) => {
      const geo = (mod.default ?? mod) as { features: WorldFeature[] }
      // The cast is to ECharts' own loose GeoJSON type; the file is a plain
      // FeatureCollection and nothing here reshapes it.
      echarts.registerMap(WORLD_MAP_NAME, geo as never)
      features = geo.features
      return geo.features
    })
    .catch((e) => {
      // Reset so a later attempt can retry rather than being stuck on a failure
      // that may have been a one-off.
      loading = null
      throw new Error(`The world map could not be loaded: ${(e as Error).message}`)
    })
  return loading
}

/** The features if the map is already loaded, without triggering a load. */
export const loadedWorld = (): WorldFeature[] | null => features

const isMap = (t: string): boolean =>
  t === 'pointMap' || t === 'bubbleMap' || t === 'choropleth'

export const isMapChart = isMap

/** Shared map chrome: the land, the borders and the sea. */
const geoBase = (spec: ChartSpec) => {
  const ink = inkFor(spec.style.theme)
  const light = spec.style.theme === 'light'
  return {
    map: WORLD_MAP_NAME,
    roam: true,
    // Antarctica is a third of the picture and almost never the subject.
    // Trimming the bottom gives the rest of the world the space instead.
    boundingCoords: [[-180, 84], [180, -58]],
    itemStyle: {
      areaColor: light ? '#eceef3' : 'rgba(255,255,255,0.045)',
      borderColor: light ? 'rgba(11,13,24,0.18)' : 'rgba(255,255,255,0.13)',
      borderWidth: 0.6,
    },
    emphasis: {
      // A country lighting up under the cursor on a chart where colour means a
      // value would read as a change in the value.
      disabled: false,
      itemStyle: { areaColor: light ? '#dfe3ec' : 'rgba(255,255,255,0.09)' },
      label: { show: false },
    },
    select: { disabled: true },
    label: { show: false },
    textStyle: { fontFamily: FONT_FAMILY, color: ink.textSecondary },
  }
}

/**
 * The ECharts option for a map, or null when the chart type is not one.
 *
 * Kept out of `registry.ts` because these need the base map and the geographic
 * preparation, and nothing else in the registry should have to know either
 * exists.
 */
export function buildMapOption(
  spec: ChartSpec,
  geo: PreparedGeo,
  options: { isStatic?: boolean } = {},
): Record<string, unknown> | null {
  if (!isMap(spec.chartType)) return null
  const ink = inkFor(spec.style.theme)
  const isStatic = options.isStatic ?? false

  const tooltip = isStatic ? { show: false } : {
    trigger: 'item' as const,
    backgroundColor: ink.tooltipBg,
    borderColor: ink.tooltipBorder,
    borderWidth: 1,
    textStyle: { color: ink.text, fontSize: 11 },
  }

  const base = {
    backgroundColor: ink.canvas,
    textStyle: { fontFamily: FONT_FAMILY, color: ink.textSecondary, fontSize: 11 },
    animation: !isStatic && (spec.animation?.enabled ?? true),
    animationDuration: spec.animation?.durationMs ?? 420,
    tooltip,
  }

  // ── Countries shaded by a value ──
  if (spec.chartType === 'choropleth') {
    const values = geo.regions
      .map((r) => r.value)
      .filter((v): v is number => v !== null)
    const format = spec.encoding.y?.format
    return {
      ...base,
      visualMap: {
        min: values.length > 0 ? Math.min(...values) : 0,
        max: values.length > 0 ? Math.max(...values) : 1,
        calculable: true,
        left: 8,
        bottom: 8,
        itemWidth: 10,
        itemHeight: 90,
        textStyle: { color: ink.textTertiary, fontSize: 10 },
        // Rises in lightness as well as hue, so the ranking survives greyscale
        // and a reader who cannot distinguish the hues.
        inRange: { color: [...SEQUENTIAL_COLORS] },
        // A country with no data is not a country with a low value. It keeps
        // the land colour, and the note under the chart says how many there are.
        outOfRange: { color: 'rgba(255,255,255,0.045)' },
      },
      series: [{
        type: 'map',
        ...geoBase(spec),
        // Every row carries its own value, so the label formatter can name the
        // place and the number together.
        data: geo.regions.map((r) => ({ name: r.name, value: r.value ?? undefined })),
        tooltip: isStatic ? { show: false } : {
          formatter: (p: { name: string; value: number | undefined }) =>
            `${p.name}: ${p.value === undefined ? 'no data' : formatValue(p.value, format)}`,
        },
      }],
    }
  }

  // ── Points on the world ──
  const seriesNames = [...new Set(geo.points.map((p) => p.series))]
  const sizes = geo.points.map((p) => p.value ?? 0)
  const maxSize = Math.max(1, ...sizes)
  const sized = spec.chartType === 'bubbleMap'
  const format = spec.encoding.size?.format

  return {
    ...base,
    geo: geoBase(spec),
    legend: seriesNames.length > 1 && spec.style.showLegend !== false
      ? {
        show: true,
        bottom: 0,
        itemWidth: 9,
        itemHeight: 9,
        icon: 'circle',
        textStyle: { color: ink.textSecondary, fontSize: 11 },
      }
      : { show: false },
    series: seriesNames.map((n, i) => ({
      name: n,
      type: 'scatter',
      coordinateSystem: 'geo',
      // Area-proportional, because sizing by radius exaggerates the large ones.
      symbolSize: sized
        ? (v: [number, number, number | null]) =>
          6 + 24 * Math.sqrt(Math.max(v[2] ?? 0, 0) / maxSize)
        : 7,
      itemStyle: {
        color: withAlpha(seriesColor(i, spec.style.colors), 0.78),
        borderColor: withAlpha(seriesColor(i, spec.style.colors), 0.95),
        borderWidth: 0.8,
      },
      emphasis: { scale: 1.2 },
      data: geo.points
        .filter((p) => p.series === n)
        .map((p) => ({ value: [p.lon, p.lat, p.value], name: p.label })),
      tooltip: isStatic ? { show: false } : {
        formatter: (p: { name: string; value: [number, number, number | null] }) => {
          const where = `${p.value[1].toFixed(2)}, ${p.value[0].toFixed(2)}`
          const what = sized && p.value[2] !== null
            ? `<br>${formatValue(p.value[2], format)}`
            : ''
          return `${p.name || n}<br>${where}${what}`
        },
      },
    })),
  }
}
