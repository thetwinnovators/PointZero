// src/data-flow/charts/ChartRenderer.tsx
//
// A validated spec and a dataset, drawn.
//
// ── This component has no idea an LLM exists ─────────────────────────────────
//
// It takes a spec that passed `validateChartSpec` and rows that came from a
// dataset. Whether a person built the spec by clicking or a model produced it is
// not knowable from here, which is what keeps "Data Flow works without LLM
// access" structurally true rather than a claim in a document.
//
// ── The picture is never the only version of the data ───────────────────────
//
// A canvas is invisible to a screen reader and empty to a text search. So every
// chart carries its generated summary in the DOM, and the notes from
// `prepareData` — what was filtered, folded, bucketed or dropped — render as
// text under it. A reader who cannot see the chart gets the same facts.

import { useEffect, useMemo, useRef, useState } from 'react'
import * as echarts from 'echarts'
import type { ChartSpec } from '../schemas/chartSpec.js'
import type { Dataset } from '../types/dataset.js'
import { prepareData, type PreparedData } from './prepareData.js'
import { prepareGeo } from './prepareGeo.js'
import { buildOption } from './registry.js'
import { buildMapOption, isMapChart, loadWorldMap, loadedWorld } from './mapRegistry.js'
import type { WorldFeature } from '../geo/detectGeo.js'
import { colorAt, formatValue, inkFor } from './theme.js'

export interface ChartRendererProps {
  spec: ChartSpec
  dataset: Dataset
  /** Height of the drawing area in pixels. Width follows the container. */
  height?: number
  /** Hides the notes, for a thumbnail or a tight panel. The accessible summary
   *  stays either way — it is not decoration. */
  showNotes?: boolean
  className?: string
  /** Hands back the instance so a caller can export an SVG from it. */
  onReady?: (chart: echarts.ECharts) => void
}

/** A number, large. Not an ECharts chart — HTML is selectable and searchable,
 *  and a figure is the one thing a canvas makes worse. */
function KpiFigure({ spec, data }: { spec: ChartSpec; data: PreparedData }) {
  const ink = inkFor(spec.style.theme)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 py-4">
      <div
        className="text-[38px] font-semibold leading-none tracking-tight"
        style={{ color: colorAt(0) }}
      >
        {formatValue(data.value, spec.encoding.y?.format)}
      </div>
      <div className="text-[11px]" style={{ color: ink.textSecondary }}>
        {spec.encoding.y?.label ?? spec.title}
      </div>
    </div>
  )
}

/** The rows themselves. A real table element, so a screen reader can navigate it
 *  by row and column and a reader can look one value up. */
function DataTable({ spec, dataset }: { spec: ChartSpec; dataset: Dataset }) {
  const ink = inkFor(spec.style.theme)
  const rows = dataset.normalizedRows.slice(0, 200)
  const hidden = dataset.rowCount - rows.length
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-[11px]">
          <caption className="sr-only">{spec.accessibility.summary}</caption>
          <thead className="sticky top-0 bg-[#0b0d18]">
            <tr>
              {dataset.fields.map((f) => (
                <th
                  key={f.id}
                  scope="col"
                  className="border-b px-2 py-1.5 text-left font-medium"
                  style={{ borderColor: ink.axis, color: ink.textSecondary }}
                >
                  {f.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {dataset.fields.map((f) => (
                  <td
                    key={f.id}
                    className="border-b px-2 py-1 tabular-nums"
                    style={{ borderColor: 'rgba(255,255,255,0.04)', color: ink.text }}
                  >
                    {r[f.id] === null || r[f.id] === undefined
                      ? <span style={{ color: ink.textTertiary }}>—</span>
                      : String(r[f.id])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <p className="pt-1.5 text-[10.5px]" style={{ color: ink.textTertiary }}>
          Showing the first {rows.length.toLocaleString()} of{' '}
          {dataset.rowCount.toLocaleString()} rows.
        </p>
      )}
    </div>
  )
}

/**
 * Draw a chart.
 *
 * Re-uses one ECharts instance across spec changes rather than disposing and
 * recreating it, so editing a chart animates from what was there to what is now
 * there instead of blinking.
 */
export function ChartRenderer({
  spec,
  dataset,
  height = 320,
  showNotes = true,
  className = '',
  onReady,
}: ChartRendererProps) {
  const holder = useRef<HTMLDivElement | null>(null)
  const chart = useRef<echarts.ECharts | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const needsMap = isMapChart(spec.chartType)
  const [world, setWorld] = useState<WorldFeature[] | null>(loadedWorld)
  const [mapFailure, setMapFailure] = useState<string | null>(null)

  // Only loaded when a map is actually on screen, so the base map costs nothing
  // for the charts that do not use it.
  useEffect(() => {
    if (!needsMap || world) return
    let live = true
    loadWorldMap()
      .then((f) => { if (live) setWorld(f) })
      .catch((e) => { if (live) setMapFailure((e as Error).message) })
    return () => { live = false }
  }, [needsMap, world])

  const data = useMemo(() => prepareData(spec, dataset), [spec, dataset])
  const geo = useMemo(
    () => (needsMap && world ? prepareGeo(spec, dataset, world) : null),
    [needsMap, world, spec, dataset],
  )
  const option = useMemo(
    () => (needsMap
      ? (geo ? buildMapOption(spec, geo) : null)
      : buildOption(spec, data)),
    [needsMap, geo, spec, data],
  )
  const ink = inkFor(spec.style.theme)

  const drawnByEcharts = option !== null

  useEffect(() => {
    if (!drawnByEcharts || !holder.current) return
    if (!chart.current) {
      // SVG rather than canvas, because a chart here is something people take
      // away: it copies as real markup, downloads as true vector, prints
      // sharply, and its text is selectable and findable on the page. Canvas
      // would give a bitmap for all of that. The datasets are capped well below
      // the size where the SVG renderer's cost shows.
      chart.current = echarts.init(holder.current, undefined, { renderer: 'svg' })
      onReady?.(chart.current)
    }
    try {
      // `notMerge` so a removed series does not linger from the previous option.
      chart.current.setOption(option as echarts.EChartsOption, { notMerge: true })
      setFailure(null)
    } catch (e) {
      // A chart that cannot draw says so. An empty panel with no explanation is
      // the one outcome worth ruling out.
      setFailure((e as Error).message)
    }
  }, [option, drawnByEcharts, onReady])

  useEffect(() => {
    if (!drawnByEcharts) return
    const el = holder.current
    if (!el) return
    const ro = new ResizeObserver(() => chart.current?.resize())
    ro.observe(el)
    return () => ro.disconnect()
  }, [drawnByEcharts])

  useEffect(() => () => {
    chart.current?.dispose()
    chart.current = null
  }, [])

  const notes = geo ? geo.notes : data.notes

  return (
    <figure className={`m-0 flex flex-col ${className}`}>
      <figcaption className="mb-1.5">
        <h3 className="text-[13px] font-medium" style={{ color: ink.text }}>{spec.title}</h3>
        {spec.subtitle && (
          <p className="text-[11px]" style={{ color: ink.textSecondary }}>{spec.subtitle}</p>
        )}
      </figcaption>

      {/* The chart for anybody who cannot see the chart. Present always, whether
          or not the notes are shown, because it is not decoration. */}
      <p className="sr-only">{spec.accessibility.longDescription ?? spec.accessibility.summary}</p>

      {spec.chartType === 'kpi' ? (
        <div style={{ height }} role="img" aria-label={spec.accessibility.ariaLabel}>
          <KpiFigure spec={spec} data={data} />
        </div>
      ) : spec.chartType === 'table' ? (
        <div style={{ height }}>
          <DataTable spec={spec} dataset={dataset} />
        </div>
      ) : needsMap && mapFailure ? (
        <div
          style={{ height, color: 'var(--color-danger)' }}
          className="flex items-center justify-center rounded-sm bg-white/[0.03] px-4
            text-center text-[11px]"
        >
          {mapFailure}
        </div>
      ) : needsMap && !world ? (
        <div
          style={{ height, color: ink.textSecondary }}
          className="flex items-center justify-center rounded-sm bg-white/[0.03] px-4
            text-center text-[11px]"
        >
          Loading the world map…
        </div>
      ) : !drawnByEcharts ? (
        <div
          style={{ height, color: ink.textSecondary }}
          className="flex items-center justify-center rounded-sm bg-white/[0.03] px-4 text-center text-[11px]"
        >
          There is no renderer for a {spec.chartType} chart yet, so nothing is drawn rather than
          something misleading.
        </div>
      ) : failure ? (
        <div
          style={{ height, color: 'var(--color-danger)' }}
          className="flex items-center justify-center rounded-sm bg-white/[0.03] px-4 text-center text-[11px]"
        >
          This chart could not be drawn: {failure}
        </div>
      ) : (
        <div
          ref={holder}
          style={{ height }}
          role="img"
          aria-label={spec.accessibility.ariaLabel}
        />
      )}

      {showNotes && (notes.length > 0 || spec.sourceNote) && (
        <div className="mt-2 space-y-0.5">
          {notes.map((n, i) => (
            <p key={i} className="text-[10.5px] leading-snug" style={{ color: ink.textTertiary }}>
              {n}
            </p>
          ))}
          {spec.sourceNote && (
            <p className="text-[10.5px] leading-snug" style={{ color: ink.textTertiary }}>
              {spec.sourceNote}
            </p>
          )}
        </div>
      )}
    </figure>
  )
}

export default ChartRenderer
