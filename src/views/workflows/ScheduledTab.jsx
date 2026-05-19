// src/views/workflows/ScheduledTab.jsx
// Scheduled tab — list of all scheduled workflows with toggles, schedule strings, and connection status.

import { useState } from 'react'
import { useMCPIntegrations } from '../../mcp/hooks/useMCPIntegrations.js'
import { setWorkflowPin, getPinnedIds, getEnabledScheduleIds, toggleScheduleEnabled } from './workflowStorage.js'
import {
  WorkflowDrawer,
  ScheduleToggle,
  ScheduledRow,
  SCHEDULED,
} from './WorkflowsTab.jsx'

export default function ScheduledTab() {
  const { integrations } = useMCPIntegrations()
  const [pinnedIds,        setPinnedIds]        = useState(() => getPinnedIds())
  const [selectedWorkflow, setSelectedWorkflow] = useState(null)
  const [enabledIds,       setEnabledIds]       = useState(
    () => getEnabledScheduleIds(SCHEDULED.filter((w) => w.isEnabled).map((w) => w.id))
  )

  function toggleSchedule(id) {
    setEnabledIds((prev) => toggleScheduleEnabled(id, prev))
  }

  function handlePin(id, pinned) {
    setWorkflowPin(id, pinned)
    setPinnedIds(getPinnedIds())
    if (selectedWorkflow?.id === id) setSelectedWorkflow((wf) => wf ? { ...wf } : null)
  }

  const enabledCount = enabledIds.length
  const dailyCount   = SCHEDULED.filter((w) => w.schedule?.startsWith('Daily')).length
  const weeklyCount  = SCHEDULED.filter((w) => w.schedule?.startsWith('Weekly')).length

  return (
    <>
      {/* Summary strip */}
      <div className="flex items-center gap-4 mb-5 text-[11px] text-white/30">
        <span>{SCHEDULED.length} scheduled</span>
        <span className="text-white/10">·</span>
        <span className="text-indigo-400/60">{enabledCount} enabled</span>
        <span className="text-white/10">·</span>
        <span>{SCHEDULED.length - enabledCount} paused</span>
        <span className="text-white/10">·</span>
        <span>{dailyCount} daily · {weeklyCount} weekly</span>
      </div>

      {/* Table + detail sidebar */}
      <div className="flex gap-5 items-start">
        {/* Table */}
        <div
          className="flex-1 min-w-0 rounded-xl overflow-hidden"
          style={{ border: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.015)' }}
        >
          {/* Column headers */}
          <div
            className="flex items-center gap-4 px-4 py-2.5"
            style={{ borderBottom: '1px solid rgba(255,255,255,0.06)', background: 'rgba(255,255,255,0.02)' }}
          >
            <div className="w-8 flex-shrink-0" />
            <div className="flex-1 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Workflow</div>
            <div className="w-36 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Schedule</div>
            <div className="w-28 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Category</div>
            <div className="w-32 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Approval</div>
            <div className="w-24 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Status</div>
            <div className="w-16 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium text-right">Last run</div>
            <div className="w-16 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium text-right">Next run</div>
          </div>

          {/* Rows */}
          {SCHEDULED.map((wf, i) => (
            <div
              key={wf.id}
              style={i < SCHEDULED.length - 1 ? { borderBottom: '1px solid rgba(255,255,255,0.04)' } : {}}
            >
              <ScheduledRow
                workflow={wf}
                isEnabled={enabledIds.includes(wf.id)}
                onToggle={() => toggleSchedule(wf.id)}
                onOpen={() => setSelectedWorkflow(wf)}
              />
            </div>
          ))}
        </div>

        {/* Detail sidebar */}
        {selectedWorkflow && (
          <WorkflowDrawer
            workflow={selectedWorkflow}
            integrations={integrations}
            onClose={() => setSelectedWorkflow(null)}
            onPin={handlePin}
            isPinned={pinnedIds.includes(selectedWorkflow.id)}
          />
        )}
      </div>
    </>
  )
}
