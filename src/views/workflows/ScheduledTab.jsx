// src/views/workflows/ScheduledTab.jsx
// Scheduled tab — list of all scheduled workflows with toggles, schedule strings, and connection status.

import { useState } from 'react'
import { getEnabledScheduleIds, toggleScheduleEnabled } from './workflowStorage.js'
import {
  ScheduleToggle,
  ScheduledRow,
  SCHEDULED,
} from './WorkflowsTab.jsx'
import Pagination from '../../components/ui/Pagination.jsx'
import DaemonStatusPill from '../../components/DaemonStatusPill.jsx'

const SCHEDULED_PAGE_SIZE = 15

export default function ScheduledTab({ onWorkflowSelect }) {
  const [enabledIds, setEnabledIds] = useState(
    () => getEnabledScheduleIds(SCHEDULED.filter((w) => w.isEnabled).map((w) => w.id))
  )
  const [page, setPage] = useState(1)

  async function toggleSchedule(id) {
    const next = await toggleScheduleEnabled(id, enabledIds)
    setEnabledIds(next)
  }

  const enabledCount = enabledIds.length
  const dailyCount   = SCHEDULED.filter((w) => w.schedule?.startsWith('Daily')).length
  const weeklyCount  = SCHEDULED.filter((w) => w.schedule?.startsWith('Weekly')).length

  const schPageCount   = Math.ceil(SCHEDULED.length / SCHEDULED_PAGE_SIZE)
  const pagedScheduled = SCHEDULED.slice((page - 1) * SCHEDULED_PAGE_SIZE, page * SCHEDULED_PAGE_SIZE)

  return (
    <>
      <DaemonStatusPill feature="scheduling" />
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

      {/* Table */}
      <div
        className="rounded-xl overflow-hidden"
        style={{ border: '1px solid var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.015)' }}
      >
          {/* Column headers */}
          <div
            className="flex items-center gap-4 px-4 py-2.5"
            style={{ borderBottom: '1px solid var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}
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
          {pagedScheduled.map((wf, i) => (
            <div
              key={wf.id}
              style={i < pagedScheduled.length - 1 ? { borderBottom: '1px solid var(--color-bg-glass)' } : {}}
            >
              <ScheduledRow
                workflow={wf}
                isEnabled={enabledIds.includes(wf.id)}
                onToggle={() => toggleSchedule(wf.id)}
                onOpen={() => onWorkflowSelect?.(wf)}
              />
            </div>
          ))}
        </div>

      {schPageCount > 1 && (
        <Pagination
          page={page}
          pageCount={schPageCount}
          total={SCHEDULED.length}
          pageSize={SCHEDULED_PAGE_SIZE}
          onChange={setPage}
        />
      )}
    </>
  )
}
