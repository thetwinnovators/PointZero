// src/data-flow/DataFlowWorkspace.tsx
//
// The charts, the reasons they were suggested, and what is true about them.
//
// ── A recommendation is shown with its reason, always ────────────────────────
//
// The picker is not a grid of chart icons. Each option carries the sentence
// saying why it suits this data, and the caveats saying what will read badly.
// Somebody choosing a pie over a bar here is doing it knowing what the pie
// costs, which is the whole point of the feature.
//
// ── Every chart says how it was made ─────────────────────────────────────────
//
// Underneath the drawing: what was filtered, folded, bucketed or dropped, taken
// from `prepareData` rather than written by hand, so the note cannot drift from
// the computation it describes.

import { useCallback, useMemo, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, Check, Download, Plus, Redo2, Trash2, Undo2, X,
} from 'lucide-react'
import { ChartRenderer } from './charts/ChartRenderer.js'
import { ChartGlyph } from './charts/ChartGlyph.js'
import { recommendCharts, type ChartRecommendation } from './charts/recommend.js'
import { buildSpec } from './charts/buildSpec.js'
import { useDataFlow, useDataFlowActions } from './state/dataFlowStore.js'
import { exportChartSvg, downloadText, exportDatasetCsv } from './export/exportChart.js'
import type { ChartSpec } from './schemas/chartSpec.js'
import type { ECharts } from 'echarts'

const CHART_LABEL: Record<string, string> = {
  bar: 'Bar', horizontalBar: 'Horizontal bar', groupedBar: 'Grouped bar',
  stackedBar: 'Stacked bar', stackedBar100: '100% stacked bar',
  line: 'Line', multiLine: 'Multi-line', area: 'Area', stackedArea: 'Stacked area',
  scatter: 'Scatter', bubble: 'Bubble', pie: 'Pie', donut: 'Donut',
  histogram: 'Histogram', heatmap: 'Heatmap', treemap: 'Treemap',
  funnel: 'Funnel', kpi: 'Single figure', table: 'Table',
}

export interface DataFlowWorkspaceProps {
  /** Back to the setup screen, to read something else. */
  onChangeData: () => void
}

export default function DataFlowWorkspace({ onChangeData }: DataFlowWorkspaceProps) {
  const { state, canUndo, canRedo, orphanedCharts } = useDataFlow()
  const actions = useDataFlowActions()
  const [adding, setAdding] = useState(false)

  const dataset = state.dataset
  const recommendations = useMemo(
    () => (dataset ? recommendCharts(dataset) : []),
    [dataset],
  )

  const add = useCallback((rec: ChartRecommendation) => {
    if (!dataset) return
    const built = buildSpec(rec, dataset)
    if (built.ok) {
      actions.addChart(built.spec)
      setAdding(false)
    }
  }, [dataset, actions])

  if (!dataset) return null

  return (
    <div className="flex h-full min-h-0 flex-col" data-landmark="data-flow-workspace">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b
        border-white/[0.06] px-5 py-3">
        <div className="min-w-0">
          <h1 className="truncate text-[14px] font-medium text-white/85">{dataset.name}</h1>
          <p className="text-[11px] text-white/40">
            {dataset.rowCount.toLocaleString()} rows · {dataset.fields.length} columns ·{' '}
            {state.charts.length} chart{state.charts.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton label="Undo" onClick={actions.undo} disabled={!canUndo}>
            <Undo2 size={13} />
          </IconButton>
          <IconButton label="Redo" onClick={actions.redo} disabled={!canRedo}>
            <Redo2 size={13} />
          </IconButton>
          <IconButton
            label="Download the data as CSV"
            onClick={() => downloadText(
              `${dataset.name || 'data'}.csv`,
              exportDatasetCsv(dataset),
              'text/csv',
            )}
          >
            <Download size={13} />
          </IconButton>
          <button
            type="button"
            onClick={onChangeData}
            className="ml-1 flex items-center gap-1.5 rounded-sm px-2.5 py-1.5 text-[11.5px]
              text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white/85"
          >
            <ArrowLeft size={12} /> Different data
          </button>
        </div>
      </header>

      {state.lastRefusal && (
        <div
          role="alert"
          className="flex shrink-0 items-start gap-2 bg-white/[0.03] px-5 py-2"
          style={{ borderLeft: '2px solid var(--color-danger)' }}
        >
          <AlertTriangle size={13} className="mt-0.5 shrink-0" style={{ color: 'var(--color-danger)' }} />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] text-white/80">That change was not applied.</p>
            <ul className="mt-0.5 space-y-0.5">
              {state.lastRefusal.problems.map((p, i) => (
                <li key={i} className="text-[11px] leading-relaxed text-white/50">{p.message}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={actions.dismissRefusal}
            aria-label="Dismiss"
            className="rounded-sm p-0.5 text-white/35 hover:bg-white/[0.06] hover:text-white/70"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {orphanedCharts.length > 0 && (
        <div
          className="shrink-0 bg-white/[0.03] px-5 py-2"
          style={{ borderLeft: '2px solid var(--color-warning)' }}
        >
          <p className="text-[11.5px] text-white/70">
            {orphanedCharts.length} chart{orphanedCharts.length === 1 ? '' : 's'} refer to columns
            this data does not have, so they are not drawn.
          </p>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {state.charts.length === 0 ? (
          <Recommendations
            recommendations={recommendations}
            onChoose={add}
            heading="Charts that suit this data"
            note="Each one says why it fits, and what will read badly if you pick it."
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
              <div className="rounded-sm border border-white/[0.07] bg-white/[0.02] p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-[12.5px] font-medium text-white/75">Add another chart</h2>
                  <button
                    type="button"
                    onClick={() => setAdding(false)}
                    aria-label="Cancel"
                    className="rounded-sm p-1 text-white/35 hover:bg-white/[0.06] hover:text-white/70"
                  >
                    <X size={13} />
                  </button>
                </div>
                <Recommendations recommendations={recommendations} onChoose={add} compact />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-sm border
                  border-dashed border-white/12 py-3 text-[12px] text-white/45
                  transition-colors hover:border-white/25 hover:text-white/70"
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
  label, onClick, disabled, children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="rounded-sm p-1.5 text-white/50 transition-colors hover:bg-white/[0.06]
        hover:text-white/85 disabled:opacity-25 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}

/** The picker. Reasons and caveats are the content, not a tooltip on it. */
function Recommendations({
  recommendations, onChoose, heading, note, compact = false,
}: {
  recommendations: ChartRecommendation[]
  onChoose: (r: ChartRecommendation) => void
  heading?: string
  note?: string
  compact?: boolean
}) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? recommendations : recommendations.slice(0, compact ? 4 : 6)

  if (recommendations.length === 0) {
    return (
      <p className="text-[12px] text-white/50">
        There is nothing here that can be charted — no rows, or no column that can carry an axis
        or a value.
      </p>
    )
  }

  return (
    <div>
      {heading && <h2 className="text-[14px] font-medium text-white/85">{heading}</h2>}
      {note && <p className="mt-0.5 mb-3 text-[11.5px] text-white/45">{note}</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {shown.map((rec, i) => (
          <li key={`${rec.chartType}-${i}`}>
            <button
              type="button"
              onClick={() => onChoose(rec)}
              className="flex h-full w-full gap-3 rounded-sm border border-white/[0.07]
                bg-white/[0.02] p-3 text-left transition-colors hover:border-white/20
                hover:bg-white/[0.045] focus-visible:border-white/30 focus-visible:outline-none"
            >
              {/* A symbol of the chart's shape, not a preview of the result —
                  see ChartGlyph for why that distinction matters. */}
              <span className="mt-0.5 shrink-0 rounded-sm bg-white/[0.035] p-1.5">
                <ChartGlyph type={rec.chartType} className="opacity-80" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-white/85">
                    {CHART_LABEL[rec.chartType] ?? rec.chartType}
                  </span>
                  {i === 0 && (
                    <span
                      className="shrink-0 rounded-sm px-1.5 py-0.5 text-[9.5px] uppercase tracking-wide"
                      style={{ background: 'rgba(217,70,239,0.14)', color: 'var(--color-accent)' }}
                    >
                      Best fit
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-[11.5px] leading-relaxed text-white/50">
                  {rec.reason}
                </span>
                {rec.caveats.map((c, j) => (
                  <span
                    key={j}
                    className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-white/38"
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
      {!showAll && recommendations.length > shown.length && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-2 text-[11.5px] text-white/40 underline decoration-white/20
            underline-offset-2 hover:text-white/70"
        >
          Show the other {recommendations.length - shown.length}
        </button>
      )}
    </div>
  )
}

function ChartCard({
  spec, dataset, selected, onSelect, onRemove,
}: {
  spec: ChartSpec
  dataset: NonNullable<ReturnType<typeof useDataFlow>['state']['dataset']>
  selected: boolean
  onSelect: () => void
  onRemove: () => void
}) {
  const [instance, setInstance] = useState<ECharts | null>(null)
  const [confirming, setConfirming] = useState(false)

  return (
    <section
      onClick={onSelect}
      className={`rounded-sm border bg-white/[0.02] p-4 transition-colors
        ${selected ? 'border-white/20' : 'border-white/[0.07]'}`}
      aria-label={spec.title}
    >
      <div className="mb-1 flex items-start justify-end gap-1">
        {instance && (
          <IconButton
            label="Download this chart as SVG"
            onClick={() => {
              const svg = exportChartSvg(instance, spec)
              if (svg) downloadText(`${spec.title || 'chart'}.svg`, svg, 'image/svg+xml')
            }}
          >
            <Download size={13} />
          </IconButton>
        )}
        {confirming ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={onRemove}
              className="flex items-center gap-1 rounded-sm px-2 py-1 text-[11px]"
              style={{ background: 'rgba(248,113,113,0.14)', color: 'var(--color-danger)' }}
            >
              <Check size={11} /> Remove
            </button>
            <IconButton label="Keep it" onClick={() => setConfirming(false)}>
              <X size={13} />
            </IconButton>
          </span>
        ) : (
          <IconButton label="Remove this chart" onClick={() => setConfirming(true)}>
            <Trash2 size={13} />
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
