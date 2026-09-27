// src/data-flow/DataFlowPage.tsx
//
// Setup or workspace, and the provider around both.
//
// ── One screen at a time ─────────────────────────────────────────────────────
//
// Reading data and charting it are different jobs with different questions on
// screen, so they are different screens rather than two halves of one crowded
// page. Going back to read something else is deliberate and says what it will
// cost, because a new dataset discards the charts made from the old one.

import { useCallback, useState } from 'react'
import DataFlowSetup from './DataFlowSetup.js'
import DataFlowWorkspace from './DataFlowWorkspace.js'
import { DataFlowProvider, useDataFlow, useDataFlowActions } from './state/dataFlowStore.js'
import type { IngestResult } from './data/ingest.js'

function DataFlowInner() {
  const { state } = useDataFlow()
  const actions = useDataFlowActions()
  const [confirmingChange, setConfirmingChange] = useState(false)

  const onReady = useCallback((result: IngestResult) => {
    actions.loadDataset(result.dataset, result.warnings)
  }, [actions])

  if (!state.dataset) return <DataFlowSetup onReady={onReady} />

  return (
    <>
      <DataFlowWorkspace
        onChangeData={() => {
          // Charts describe the columns of the data they were built on, so
          // reading something else discards them. Saying so beats a reader
          // losing six charts to a button they thought was a file picker.
          if (state.charts.length > 0) setConfirmingChange(true)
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
          <div className="w-full max-w-sm rounded-sm border border-white/10 bg-[#0b0d18] p-4">
            <h2 id="data-flow-change-title" className="text-[13.5px] font-medium text-white/85">
              Read different data?
            </h2>
            <p className="mt-1.5 text-[12px] leading-relaxed text-white/50">
              Your {state.charts.length} chart{state.charts.length === 1 ? '' : 's'} describe the
              columns of this data, so they will be removed. Download anything you want to keep
              first.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmingChange(false)}
                className="rounded-sm px-3 py-1.5 text-[12px] text-white/55
                  transition-colors hover:bg-white/[0.06] hover:text-white/85"
              >
                Keep them
              </button>
              <button
                type="button"
                onClick={() => { setConfirmingChange(false); actions.clearDataset() }}
                className="rounded-sm px-3 py-1.5 text-[12px] text-white/90"
                style={{ background: 'rgba(248,113,113,0.18)', color: 'var(--color-danger)' }}
              >
                Read something else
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
