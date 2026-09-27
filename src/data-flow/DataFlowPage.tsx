// src/data-flow/DataFlowPage.tsx
//
// Setup or workspace, the saved projects, and the provider around all of it.
//
// ── One screen at a time ─────────────────────────────────────────────────────
//
// Reading data and charting it are different jobs with different questions on
// screen, so they are different screens rather than two halves of one crowded
// page. Going back to read something else is deliberate and says what it will
// cost — and once a project is saved, it costs nothing, which is why the warning
// changes rather than being shown regardless.

import { useCallback, useState } from 'react'
import { Loader2 } from 'lucide-react'
import DataFlowSetup from './DataFlowSetup.js'
import DataFlowWorkspace from './DataFlowWorkspace.js'
import { DataFlowProvider, useDataFlow, useDataFlowActions } from './state/dataFlowStore.js'
import { datasetFromProject, getProject } from './api.js'
import type { IngestResult } from './data/ingest.js'
import type { ReadDescription } from './data/ingest.js'

function DataFlowInner() {
  const { state } = useDataFlow()
  const actions = useDataFlowActions()
  const [confirmingChange, setConfirmingChange] = useState(false)
  const [opening, setOpening] = useState(false)
  const [openFailure, setOpenFailure] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  /** How the current data was read, carried so a saved project can say it too. */
  const [read, setRead] = useState<ReadDescription | null>(null)

  const onReady = useCallback((result: IngestResult) => {
    setRead({
      format: result.format,
      delimiter: result.delimiter,
      ...(result.sheetNames ? { sheetNames: result.sheetNames } : {}),
    })
    actions.loadDataset(result.dataset, result.warnings)
  }, [actions])

  const openProject = useCallback(async (id: string) => {
    setOpening(true)
    setOpenFailure(null)
    try {
      const project = await getProject(id)
      const { dataset, charts, warnings } = datasetFromProject(project)
      setRead(project.read)
      actions.openProject(dataset, warnings, charts, project.id, project.name)
    } catch (e) {
      setOpenFailure((e as Error).message)
    } finally {
      setOpening(false)
    }
  }, [actions])

  if (!state.dataset) {
    return (
      <>
        <DataFlowSetup
          onReady={onReady}
          onOpenProject={(id) => void openProject(id)}
          projectsRefreshKey={refreshKey}
          openFailure={openFailure}
        />
        {opening && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45">
            <p className="flex items-center gap-2 rounded-lg border
              border-[color:var(--color-border-default)] bg-[#0b0d18] px-4 py-3 text-[12.5px]
              text-[color:var(--color-text-primary)]">
              <Loader2 size={14} className="animate-spin" /> Opening the project…
            </p>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <DataFlowWorkspace
        read={read}
        onSaved={() => setRefreshKey((k) => k + 1)}
        onChangeData={() => {
          // Charts describe the columns of the data they were built on, so
          // reading something else discards them. Once the project is saved
          // there is nothing to lose, so the question is not asked.
          if (state.charts.length > 0 && state.dirty) setConfirmingChange(true)
          else actions.clearDataset()
        }}
      />
      {confirmingChange && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="data-flow-change-title"
        >
          <div className="w-full max-w-sm rounded-lg border
            border-[color:var(--color-border-default)] bg-[#0b0d18] p-4">
            <h2 id="data-flow-change-title" className="text-[13.5px] font-semibold
              text-[color:var(--color-text-primary)]">
              Read different data?
            </h2>
            <p className="mt-1.5 text-[12px] leading-relaxed
              text-[color:var(--color-text-secondary)]">
              {state.projectId
                ? `You have changes to “${state.projectName}” that are not saved. Reading something `
                  + 'else will discard them.'
                : `Your ${state.charts.length} chart`
                  + `${state.charts.length === 1 ? '' : 's'} have not been saved to a project, and `
                  + 'they describe the columns of this data, so they will be lost.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingChange(false)}
                className="rounded-lg px-3 py-1.5 text-[12px]
                  text-[color:var(--color-text-secondary)] transition-colors
                  hover:bg-[color:var(--color-bg-glass)] hover:text-white"
              >
                Go back and save
              </button>
              <button
                type="button"
                onClick={() => { setConfirmingChange(false); actions.clearDataset() }}
                className="rounded-lg px-3 py-1.5 text-[12px]"
                style={{ background: 'rgba(248,113,113,0.18)', color: 'var(--color-danger)' }}
              >
                Discard and read something else
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default function DataFlowPage() {
  return (
    <DataFlowProvider>
      <DataFlowInner />
    </DataFlowProvider>
  )
}
