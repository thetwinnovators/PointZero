// src/data-flow/DataFlowWorkspace.tsx
//
// The charts, the reasons they were suggested, and what is true about them.
//
// ── Every option is on screen ────────────────────────────────────────────────
//
// Not the best six with the rest behind a link. A picker that hides its options
// makes somebody click to find out what they could have had, and the reasons are
// the content here — hiding them hides the part worth reading.
//
// ── Including the ones that do not fit ───────────────────────────────────────
//
// Search reaches every chart type FlowAgent can draw, including the ones this
// data cannot support, each saying what it would need. "Bubble needs three
// numeric columns and this has two" is something somebody can act on; a chart
// type simply missing from the list looks like an application that lacks it.
//
// ── Every chart says how it was made ─────────────────────────────────────────
//
// Underneath the drawing: what was filtered, folded, bucketed or dropped, taken
// from `prepareData` rather than written by hand, so the note cannot drift from
// the computation it describes. The same sentences travel with a copied chart.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, BarChart3, Check, Code2, Copy, Download, FileText,
  Loader2, Palette, Plus, Redo2, Save, Search, Share2, Trash2, Undo2, X,
} from 'lucide-react'
import { ChartRenderer } from './charts/ChartRenderer.js'
import { ChartGlyph } from './charts/ChartGlyph.js'
import ColorPicker from './charts/ColorPicker.js'
import {
  recommendCharts, unavailableCharts,
  type ChartRecommendation, type UnavailableChart,
} from './charts/recommend.js'
import { buildSpec } from './charts/buildSpec.js'
import { prepareData } from './charts/prepareData.js'
import { loadWorldMap, loadedWorld } from './charts/mapRegistry.js'
import { describeGeo, type WorldFeature } from './geo/detectGeo.js'
import { useDataFlow, useDataFlowActions, useEditChart } from './state/dataFlowStore.js'
import { exportChartSvg, downloadText, exportDatasetCsv } from './export/exportChart.js'
import { chartAsHtml, chartAsHtmlDocument, chartAsText, copyText } from './export/shareChart.js'
import { createProject, updateProject, DaemonError } from './api.js'
import type { ReadDescription } from './data/ingest.js'
import type { ChartSpec, ChartType } from './schemas/chartSpec.js'
import type { Dataset } from './types/dataset.js'
import type { ECharts } from 'echarts'

const CHART_LABEL: Record<string, string> = {
  bar: 'Bar', horizontalBar: 'Horizontal bar', groupedBar: 'Grouped bar',
  stackedBar: 'Stacked bar', stackedBar100: '100% stacked bar',
  line: 'Line', multiLine: 'Multi-line', area: 'Area', stackedArea: 'Stacked area',
  scatter: 'Scatter', bubble: 'Bubble', pie: 'Pie', donut: 'Donut',
  histogram: 'Histogram', heatmap: 'Heatmap', treemap: 'Treemap',
  funnel: 'Funnel', kpi: 'Single figure', table: 'Table',
  pointMap: 'Point map', bubbleMap: 'Bubble map', choropleth: 'Choropleth map',
}

/** Words that should find a chart type beyond its own name. */
const SYNONYMS: Partial<Record<ChartType, string>> = {
  bar: 'column compare ranking',
  horizontalBar: 'column compare ranking sideways',
  groupedBar: 'clustered side by side compare',
  stackedBar: 'composition parts total',
  stackedBar100: 'percentage share composition proportion',
  line: 'trend time series over time',
  multiLine: 'trend time series compare series',
  area: 'trend filled volume over time',
  stackedArea: 'composition over time total trend',
  scatter: 'correlation relationship points xy',
  bubble: 'correlation three variables size points',
  pie: 'share proportion percentage parts of a whole',
  donut: 'share proportion percentage ring',
  histogram: 'distribution spread frequency buckets',
  heatmap: 'matrix grid density intensity colour',
  treemap: 'hierarchy nested area proportion',
  funnel: 'stages conversion drop-off pipeline',
  kpi: 'number figure metric single total',
  table: 'grid rows values raw data',
  pointMap: 'map geography location where places coordinates world',
  bubbleMap: 'map geography location magnitude where places world bubbles',
  choropleth: 'map geography countries regions shaded world heat by country',
}

const matches = (type: ChartType, query: string, extra = ''): boolean => {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  const hay = `${CHART_LABEL[type] ?? type} ${type} ${SYNONYMS[type] ?? ''} ${extra}`.toLowerCase()
  return q.split(/\s+/).every((word) => hay.includes(word))
}

export interface DataFlowWorkspaceProps {
  /** Back to the setup screen, to read something else. */
  onChangeData: () => void
  /** How this data was read, stored with the project so it can say so later. */
  read?: ReadDescription | null
  /** Called after a successful save, so the gallery refetches. */
  onSaved?: () => void
}

export default function DataFlowWorkspace({
  onChangeData, read = null, onSaved,
}: DataFlowWorkspaceProps) {
  const { state, canUndo, canRedo, orphanedCharts } = useDataFlow()
  const actions = useDataFlowActions()
  const [adding, setAdding] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailure, setSaveFailure] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  const [draftName, setDraftName] = useState('')

  const dataset = state.dataset

  // The base map is what decides whether a column of country names is really a
  // column of places, so the recommendations wait for it rather than offering a
  // map that might match nothing. It loads once and stays loaded.
  const [world, setWorld] = useState<WorldFeature[] | null>(loadedWorld)
  useEffect(() => {
    if (world) return
    let live = true
    loadWorldMap().then((f) => { if (live) setWorld(f) }).catch(() => { /* maps stay unoffered */ })
    return () => { live = false }
  }, [world])

  const recommendations = useMemo(
    () => (dataset ? recommendCharts(dataset, world ?? undefined) : []),
    [dataset, world],
  )
  const unavailable = useMemo(
    () => (dataset ? unavailableCharts(dataset, world ?? undefined) : []),
    [dataset, world],
  )

  const add = useCallback((rec: ChartRecommendation) => {
    if (!dataset) return
    // How the place column names places travels into the spec, so the renderer
    // never has to work it out again on every redraw.
    const places = world ? describeGeo(dataset, world).placeKind ?? undefined : undefined
    const built = buildSpec(rec, dataset, places ? { places } : {})
    if (built.ok) {
      actions.addChart(built.spec)
      setAdding(false)
    }
  }, [dataset, actions, world])

  const save = useCallback(async (name: string) => {
    if (!dataset) return
    setSaving(true)
    setSaveFailure(null)
    try {
      const input = { name, dataset, charts: state.charts, read }
      // An existing project is updated rather than copied — saving twice must not
      // leave two projects with the same name and different contents.
      const project = state.projectId
        ? await updateProject(state.projectId, input)
        : await createProject(input)
      actions.projectSaved(project.id, project.name)
      setNaming(false)
      onSaved?.()
    } catch (e) {
      setSaveFailure(e instanceof DaemonError ? e.message : (e as Error).message)
    } finally {
      setSaving(false)
    }
  }, [dataset, state.charts, state.projectId, read, actions, onSaved])

  if (!dataset) return null

  return (
    <div className="flex h-full min-h-0 flex-col" data-fm-feature="data-flow">
      {/* ── Page header ── */}
      <div className="flex flex-shrink-0 items-start justify-between gap-4 px-6 pb-3 pt-6">
        <div className="min-w-0">
          <h1 className="inline-flex items-center gap-2.5 text-2xl font-semibold tracking-tight">
            <BarChart3
              size={20}
              className="flex-shrink-0 text-[color:var(--color-topic)]"
              aria-hidden="true"
            />
            <span className="truncate">{dataset.name}</span>
          </h1>
          <p className="mt-1 text-sm text-[color:var(--color-text-secondary)]">
            {dataset.rowCount.toLocaleString()} rows · {dataset.fields.length} columns ·{' '}
            {state.charts.length} chart{state.charts.length === 1 ? '' : 's'}
            {/* A save button that looks the same whether or not there is
                anything to save tells nobody anything. */}
            {state.projectId && !state.dirty && (
              <span className="ml-2 inline-flex items-center gap-1 text-[11.5px]"
                style={{ color: 'var(--color-success)' }}>
                <Check size={10} aria-hidden="true" /> Saved
              </span>
            )}
            {state.charts.length > 0 && state.dirty && (
              <span className="ml-2 text-[11.5px] text-[color:var(--color-text-tertiary)]">
                {state.projectId ? 'Unsaved changes' : 'Not saved yet'}
              </span>
            )}
          </p>
        </div>
        <div className="flex flex-shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={saving || state.charts.length === 0}
            onClick={() => {
              if (state.projectId && state.projectName) void save(state.projectName)
              else { setDraftName(dataset.name); setNaming(true) }
            }}
            className="mr-1 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px]
              font-semibold transition-transform hover:-translate-y-[1px] disabled:opacity-40
              disabled:hover:translate-y-0"
            style={{
              background: 'rgba(99,102,241,0.14)',
              border: '1px solid rgba(99,102,241,0.35)',
              color: 'rgba(165,180,252,0.95)',
            }}
          >
            {saving
              ? <Loader2 size={12} className="animate-spin" aria-hidden="true" />
              : <Save size={12} aria-hidden="true" />}
            {saving ? 'Saving…' : state.projectId ? 'Save' : 'Save project'}
          </button>
          <IconButton label="Undo" onClick={actions.undo} disabled={!canUndo}>
            <Undo2 size={14} />
          </IconButton>
          <IconButton label="Redo" onClick={actions.redo} disabled={!canRedo}>
            <Redo2 size={14} />
          </IconButton>
          <IconButton
            label="Download the data as CSV"
            onClick={() => downloadText(
              `${dataset.name || 'data'}.csv`,
              exportDatasetCsv(dataset),
              'text/csv',
            )}
          >
            <Download size={14} />
          </IconButton>
          <button
            type="button"
            onClick={onChangeData}
            className="ml-1 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px]
              text-[color:var(--color-text-secondary)] transition-colors
              hover:bg-[color:var(--color-bg-glass)] hover:text-white"
          >
            <ArrowLeft size={12} /> Different data
          </button>
        </div>
      </div>

      {saveFailure && (
        <div
          role="alert"
          className="mx-6 mb-3 flex shrink-0 items-start gap-2 rounded-lg
            bg-[color:var(--color-bg-glass)] px-3 py-2"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
        >
          <AlertTriangle
            size={13}
            className="mt-0.5 shrink-0"
            style={{ color: 'var(--color-danger)' }}
          />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-[color:var(--color-text-primary)]">
              This project was not saved.
            </p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed
              text-[color:var(--color-text-secondary)]">{saveFailure}</p>
          </div>
          <button
            type="button"
            onClick={() => setSaveFailure(null)}
            aria-label="Dismiss"
            className="rounded p-0.5 text-[color:var(--color-text-tertiary)]
              hover:bg-[color:var(--color-bg-glass)] hover:text-white"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {naming && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="data-flow-save-title"
        >
          <form
            className="w-full max-w-sm rounded-lg border
              border-[color:var(--color-border-default)] bg-[#0b0d18] p-4"
            onSubmit={(e) => { e.preventDefault(); if (draftName.trim()) void save(draftName.trim()) }}
          >
            <h2 id="data-flow-save-title" className="text-[13.5px] font-semibold
              text-[color:var(--color-text-primary)]">
              Save this project
            </h2>
            <p className="mt-1 text-[12px] leading-relaxed
              text-[color:var(--color-text-secondary)]">
              The data and every chart on it are kept together, so opening this again gives you
              the work rather than a picture of it.
            </p>
            <label htmlFor="data-flow-project-name" className="sr-only">Project name</label>
            <input
              id="data-flow-project-name"
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              className="mt-3 w-full rounded-lg border border-[color:var(--color-border-default)]
                bg-[color:var(--color-bg-input)] px-3 py-2 text-[12.5px]
                text-[color:var(--color-text-primary)]
                focus:border-[color:var(--color-border-strong)] focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNaming(false)}
                className="rounded-lg px-3 py-1.5 text-[12px]
                  text-[color:var(--color-text-secondary)] transition-colors
                  hover:bg-[color:var(--color-bg-glass)] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || draftName.trim() === ''}
                className="rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                style={{
                  background: 'rgba(99,102,241,0.14)',
                  border: '1px solid rgba(99,102,241,0.35)',
                  color: 'rgba(165,180,252,0.95)',
                }}
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {state.lastRefusal && (
        <div
          role="alert"
          className="mx-6 mb-3 flex shrink-0 items-start gap-2 rounded-lg
            bg-[color:var(--color-bg-glass)] px-3 py-2"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
        >
          <AlertTriangle size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--color-danger)' }} />
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-[color:var(--color-text-primary)]">
              That change was not applied.
            </p>
            <ul className="mt-0.5 space-y-0.5">
              {state.lastRefusal.problems.map((p, i) => (
                <li key={i} className="text-[11.5px] leading-relaxed
                  text-[color:var(--color-text-secondary)]">{p.message}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={actions.dismissRefusal}
            aria-label="Dismiss"
            className="rounded p-0.5 text-[color:var(--color-text-tertiary)]
              hover:bg-[color:var(--color-bg-glass)] hover:text-white"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {orphanedCharts.length > 0 && (
        <div
          className="mx-6 mb-3 shrink-0 rounded-lg bg-[color:var(--color-bg-glass)] px-3 py-2"
          style={{ borderLeft: '2px solid var(--color-warning)' }}
        >
          <p className="text-[12px] text-[color:var(--color-text-primary)]">
            {orphanedCharts.length} chart{orphanedCharts.length === 1 ? '' : 's'} refer to columns
            this data does not have, so they are not drawn.
          </p>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
        {state.charts.length === 0 ? (
          <Recommendations
            recommendations={recommendations}
            unavailable={unavailable}
            onChoose={add}
            heading="Charts that suit this data"
            note="Every option is here, best fit first. Each one says why it fits and what will read badly if you pick it."
          />
        ) : (
          <div className="space-y-5">
            {state.charts.map((spec) => (
              <ChartCard
                key={spec.id}
                spec={spec}
                selected={spec.id === state.selectedChartId}
                onSelect={() => actions.selectChart(spec.id)}
                onRemove={() => actions.removeChart(spec.id)}
                dataset={dataset}
              />
            ))}

            {adding ? (
              <div className="rounded-lg border border-[color:var(--color-border-subtle)]
                bg-[color:var(--color-bg-glass)] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[13px] font-semibold text-[color:var(--color-text-primary)]">
                    Add another chart
                  </h2>
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    aria-label="Cancel"
                    className="rounded-lg p-1 text-[color:var(--color-text-tertiary)]
                      hover:bg-[color:var(--color-bg-glass)] hover:text-white"
                  >
                    <X size={13} />
                  </button>
                </div>
                <Recommendations
                  recommendations={recommendations}
                  unavailable={unavailable}
                  onChoose={add}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border
                  border-dashed border-[color:var(--color-border-default)] py-3 text-[12px]
                  text-[color:var(--color-text-secondary)] transition-colors
                  hover:border-[color:var(--color-border-strong)] hover:text-white"
              >
                <Plus size={13} /> Add a chart
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function IconButton({
  label, onClick, disabled, children, active = false,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`rounded-lg p-1.5 transition-colors disabled:opacity-25
        disabled:hover:bg-transparent ${active
          ? 'bg-[color:var(--color-bg-glass-strong)] text-white'
          : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-bg-glass)] hover:text-white'}`}
    >
      {children}
    </button>
  )
}

/** The picker. Reasons and caveats are the content, not a tooltip on it, and
 *  everything is on screen — including what this data cannot support. */
function Recommendations({
  recommendations, unavailable, onChoose, heading, note,
}: {
  recommendations: ChartRecommendation[]
  unavailable: UnavailableChart[]
  onChoose: (r: ChartRecommendation) => void
  heading?: string
  note?: string
}) {
  const [query, setQuery] = useState('')

  const shown = useMemo(
    () => recommendations.filter((r) => matches(r.chartType, query, r.reason)),
    [recommendations, query],
  )
  const blocked = useMemo(
    () => unavailable.filter((u) => matches(u.chartType, query, u.reason)),
    [unavailable, query],
  )

  if (recommendations.length === 0) {
    return (
      <p className="text-[12.5px] text-[color:var(--color-text-secondary)]">
        There is nothing here that can be charted — no rows, or no column that can carry an axis
        or a value.
      </p>
    )
  }

  return (
    <div data-fm-landmark="data-flow-chart-picker">
      {heading && (
        <h2 className="text-[15px] font-semibold text-[color:var(--color-text-primary)]">
          {heading}
        </h2>
      )}
      {note && (
        <p className="mt-0.5 text-[12px] text-[color:var(--color-text-secondary)]">{note}</p>
      )}

      <div className="relative my-3">
        <Search
          size={13}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2
            text-[color:var(--color-text-tertiary)]"
          aria-hidden="true"
        />
        <label htmlFor="data-flow-chart-search" className="sr-only">Search chart types</label>
        <input
          id="data-flow-chart-search"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search chart types — try trend, share, distribution, correlation…"
          className="w-full rounded-lg border border-[color:var(--color-border-default)]
            bg-[color:var(--color-bg-input)] py-1.5 pl-8 pr-3 text-[12.5px]
            text-[color:var(--color-text-primary)]
            placeholder:text-[color:var(--color-text-tertiary)]
            focus:border-[color:var(--color-border-strong)] focus:outline-none"
        />
      </div>

      {shown.length === 0 && blocked.length === 0 && (
        <p className="text-[12px] text-[color:var(--color-text-secondary)]">
          No chart type matches “{query}”.
        </p>
      )}

      {shown.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {shown.map((rec, i) => (
            <li key={`${rec.chartType}-${i}`}>
              <button
                type="button"
                onClick={() => onChoose(rec)}
                className="flex h-full w-full gap-3 rounded-lg border
                  border-[color:var(--color-border-subtle)] bg-[color:var(--color-bg-glass)] p-3
                  text-left transition-colors hover:border-[color:var(--color-border-strong)]
                  hover:bg-[color:var(--color-bg-glass-strong)]
                  focus-visible:border-[color:var(--color-border-strong)] focus-visible:outline-none"
              >
                {/* A symbol of the chart's shape, not a preview of the result —
                    see ChartGlyph for why that distinction matters. */}
                <span className="mt-0.5 shrink-0 rounded-lg bg-[color:var(--color-bg-glass)] p-1.5">
                  <ChartGlyph type={rec.chartType} className="opacity-80" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] font-semibold
                      text-[color:var(--color-text-primary)]">
                      {CHART_LABEL[rec.chartType] ?? rec.chartType}
                    </span>
                    {rec === recommendations[0] && (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-semibold
                          uppercase tracking-wide"
                        style={{
                          background: 'rgba(217,70,239,0.14)',
                          border: '1px solid rgba(217,70,239,0.3)',
                          color: 'var(--color-accent)',
                        }}
                      >
                        Best fit
                      </span>
                    )}
                  </span>
                  <span className="mt-1 block text-[12px] leading-relaxed
                    text-[color:var(--color-text-secondary)]">
                    {rec.reason}
                  </span>
                  {rec.caveats.map((c, j) => (
                    <span
                      key={j}
                      className="mt-1.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed
                        text-[color:var(--color-text-tertiary)]"
                    >
                      <AlertTriangle
                        size={10}
                        className="mt-[3px] shrink-0"
                        style={{ color: 'var(--color-warning)' }}
                      />
                      {c}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Present rather than omitted, so a chart type FlowAgent can draw is
          never invisible — only explained. */}
      {blocked.length > 0 && (
        <div className="mt-4">
          <h3 className="mb-2 text-[12px] font-semibold text-[color:var(--color-text-tertiary)]">
            Not suggested for this data
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {blocked.map((u) => (
              <li
                key={u.chartType}
                className="flex gap-3 rounded-lg border border-dashed
                  border-[color:var(--color-border-subtle)] p-3 opacity-60"
              >
                <span className="mt-0.5 shrink-0 rounded-lg bg-[color:var(--color-bg-glass)] p-1.5">
                  <ChartGlyph type={u.chartType} className="opacity-40" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold
                    text-[color:var(--color-text-secondary)]">
                    {CHART_LABEL[u.chartType] ?? u.chartType}
                  </span>
                  <span className="mt-1 block text-[12px] leading-relaxed
                    text-[color:var(--color-text-tertiary)]">
                    {u.reason}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** What the share menu offers, and whether it worked. */
type ShareState = { open: boolean; done: string | null }

function ChartCard({
  spec, dataset, selected, onSelect, onRemove,
}: {
  spec: ChartSpec
  dataset: Dataset
  selected: boolean
  onSelect: () => void
  onRemove: () => void
}) {
  const [instance, setInstance] = useState<ECharts | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [share, setShare] = useState<ShareState>({ open: false, done: null })
  const [colours, setColours] = useState(false)
  const menu = useRef<HTMLDivElement | null>(null)
  const coloursMenu = useRef<HTMLDivElement | null>(null)
  const editChart = useEditChart()

  const data = useMemo(() => prepareData(spec, dataset), [spec, dataset])

  // The names the picker labels its rows with. A map has no `series` in the
  // prepared data, so it falls back to the one thing it draws.
  const seriesNames = useMemo(() => {
    if (data.series.length > 0) return data.series.map((s) => s.name)
    if (data.points.length > 0) return [...new Set(data.points.map((p) => p.series))]
    return [spec.encoding.y?.label ?? spec.title]
  }, [data, spec])

  useEffect(() => {
    if (!colours) return
    const close = (e: MouseEvent) => {
      if (coloursMenu.current && !coloursMenu.current.contains(e.target as Node)) {
        setColours(false)
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [colours])

  // A menu that stays open after a click elsewhere is a menu in the way.
  useEffect(() => {
    if (!share.open) return
    const close = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) {
        setShare({ open: false, done: null })
      }
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [share.open])

  const flash = useCallback((message: string) => {
    setShare({ open: true, done: message })
    setTimeout(() => setShare((s) => (s.done === message ? { open: false, done: null } : s)), 1400)
  }, [])

  const copy = useCallback(async (what: string, produce: () => string | null) => {
    const text = produce()
    if (!text) { flash('Nothing to copy for this chart'); return }
    flash(await copyText(text) ? `${what} copied` : 'Could not reach the clipproject')
  }, [flash])

  const drawn = spec.chartType !== 'kpi' && spec.chartType !== 'table' && instance !== null

  return (
    <section
      onClick={onSelect}
      className={`rounded-lg border bg-[color:var(--color-bg-glass)] p-4 transition-colors
        ${selected
          ? 'border-[color:var(--color-border-strong)]'
          : 'border-[color:var(--color-border-subtle)]'}`}
      aria-label={spec.title}
    >
      <div className="mb-1 flex items-start justify-end gap-1">
        <div className="relative" ref={coloursMenu}>
          <IconButton
            label="Change the colours"
            active={colours}
            onClick={() => setColours((v) => !v)}
          >
            <Palette size={14} />
          </IconButton>
          {colours && (
            <div
              className="absolute right-0 top-full z-20 mt-1 w-56 rounded-lg border
                border-[color:var(--color-border-default)] bg-[#0b0d18] p-2.5 shadow-xl"
            >
              <ColorPicker
                seriesNames={seriesNames}
                colors={spec.style.colors}
                onChange={(next) => editChart(spec.id, {
                  style: { ...spec.style, ...(next ? { colors: next } : {}) },
                })}
              />
            </div>
          )}
        </div>
        <div className="relative" ref={menu}>
          <IconButton
            label="Share this chart"
            active={share.open}
            onClick={() => setShare((s) => ({ open: !s.open, done: null }))}
          >
            <Share2 size={14} />
          </IconButton>
          {share.open && (
            <div
              className="absolute right-0 top-full z-20 mt-1 w-64 overflow-hidden rounded-lg border
                border-[color:var(--color-border-default)] bg-[#0b0d18] py-1 shadow-xl"
              role="menu"
            >
              {share.done ? (
                <p className="px-3 py-2 text-[12px] text-[color:var(--color-text-primary)]">
                  {share.done}
                </p>
              ) : (
                <>
                  <ShareItem
                    icon={<Code2 size={13} />}
                    label="Copy as HTML"
                    hint="Self-contained — paste anywhere"
                    disabled={!drawn}
                    onClick={() => void copy('HTML', () =>
                      instance ? chartAsHtml(instance, spec, data) : null)}
                  />
                  <ShareItem
                    icon={<Copy size={13} />}
                    label="Copy the SVG"
                    hint="The picture on its own"
                    disabled={!drawn}
                    onClick={() => void copy('SVG', () =>
                      instance ? exportChartSvg(instance, spec) : null)}
                  />
                  <ShareItem
                    icon={<FileText size={13} />}
                    label="Copy as text"
                    hint="Title, summary and the numbers"
                    onClick={() => void copy('Text', () => chartAsText(spec, data))}
                  />
                  <div className="my-1 h-px bg-[color:var(--color-border-subtle)]" />
                  <ShareItem
                    icon={<Download size={13} />}
                    label="Download the SVG"
                    disabled={!drawn}
                    onClick={() => {
                      const svg = instance ? exportChartSvg(instance, spec) : null
                      if (svg) downloadText(`${spec.title || 'chart'}.svg`, svg, 'image/svg+xml')
                      flash(svg ? 'SVG downloaded' : 'Nothing to download for this chart')
                    }}
                  />
                  <ShareItem
                    icon={<Download size={13} />}
                    label="Download as a web page"
                    hint="One HTML file that opens anywhere"
                    disabled={!drawn}
                    onClick={() => {
                      const html = instance
                        ? chartAsHtmlDocument(instance, spec, data) : null
                      if (html) downloadText(`${spec.title || 'chart'}.html`, html, 'text/html')
                      flash(html ? 'Page downloaded' : 'Nothing to download for this chart')
                    }}
                  />
                  <ShareItem
                    icon={<Download size={13} />}
                    label="Download the data"
                    hint="CSV of the rows behind it"
                    onClick={() => {
                      downloadText(
                        `${dataset.name || 'data'}.csv`,
                        exportDatasetCsv(dataset),
                        'text/csv',
                      )
                      flash('CSV downloaded')
                    }}
                  />
                </>
              )}
            </div>
          )}
        </div>
        {confirming ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRemove}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px]"
              style={{ background: 'rgba(248,113,113,0.14)', color: 'var(--color-danger)' }}
            >
              <Check size={11} /> Remove
            </button>
            <IconButton label="Keep it" onClick={() => setConfirming(false)}>
              <X size={14} />
            </IconButton>
          </span>
        ) : (
          <IconButton label="Remove this chart" onClick={() => setConfirming(true)}>
            <Trash2 size={14} />
          </IconButton>
        )}
      </div>
      <ChartRenderer
        spec={spec}
        dataset={dataset}
        height={320}
        onReady={setInstance}
      />
    </section>
  )
}

function ShareItem({
  icon, label, hint, onClick, disabled,
}: {
  icon: React.ReactNode
  label: string
  hint?: string
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex w-full items-start gap-2.5 px-3 py-1.5 text-left transition-colors
        hover:bg-[color:var(--color-bg-glass)] disabled:opacity-35
        disabled:hover:bg-transparent"
    >
      <span className="mt-0.5 text-[color:var(--color-text-tertiary)]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[12.5px] text-[color:var(--color-text-primary)]">{label}</span>
        {hint && (
          <span className="block text-[11px] text-[color:var(--color-text-tertiary)]">{hint}</span>
        )}
      </span>
    </button>
  )
}
