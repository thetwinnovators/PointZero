// src/views/workflows/WorkflowExecutionsTab.jsx
// Custom executions history tab — shows workflow runs stored in localStorage.

import { useState, useEffect } from 'react'
import { CheckCircle2, XCircle, Loader2, Zap, Calendar, Hand } from 'lucide-react'
import { getExecutions } from './executionStorage.js'
import Pagination from '../../components/ui/Pagination.jsx'

const EXEC_PAGE_SIZE = 20

// ── Helpers ────────────────────────────────────────────────────────────────────

function relativeTime(ts) {
  if (!ts) return '—'
  const diff = Date.now() - ts
  const s = Math.floor(diff / 1000)
  if (s < 60)  return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60)  return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24)  return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

function formatDuration(ms) {
  if (!ms) return '—'
  if (ms < 1000) return `${ms}ms`
  const s = (ms / 1000).toFixed(1)
  return `${s}s`
}

function StatusBadge({ status }) {
  if (status === 'success') return (
    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
      <CheckCircle2 size={11} /> Success
    </span>
  )
  if (status === 'failed') return (
    <span className="inline-flex items-center gap-1 text-[10px] text-red-400">
      <XCircle size={11} /> Failed
    </span>
  )
  return (
    <span className="inline-flex items-center gap-1 text-[10px] text-indigo-400 animate-pulse">
      <Loader2 size={11} className="animate-spin" /> Running
    </span>
  )
}

function TriggerIcon({ trigger }) {
  if (trigger === 'Scheduled') return <Calendar size={10} className="text-white/25" />
  return <Hand size={10} className="text-white/25" />
}

// ── Empty state ────────────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-24 text-center">
      <div
        className="w-12 h-12 rounded-lg flex items-center justify-center mb-4"
        style={{ background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.15)' }}
      >
        <Zap size={20} className="text-indigo-400/60" />
      </div>
      <div className="text-[13px] font-medium text-white/40 mb-1.5">No executions yet</div>
      <div className="text-[11.5px] text-white/25 max-w-xs">
        Run a workflow from the Workflows tab to see execution history here.
      </div>
    </div>
  )
}

// ── Main ───────────────────────────────────────────────────────────────────────

export default function WorkflowExecutionsTab() {
  const [executions, setExecutions] = useState(() => getExecutions())
  const [page, setPage] = useState(1)

  // Refresh when tab becomes visible (catches runs from other tabs)
  useEffect(() => {
    function onVisible() {
      if (!document.hidden) setExecutions(getExecutions())
    }
    document.addEventListener('visibilitychange', onVisible)
    // Also poll briefly for running executions
    const timer = setInterval(() => {
      const execs = getExecutions()
      if (execs.some((e) => e.status === 'running')) setExecutions([...execs])
    }, 1000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [])

  const running  = executions.filter((e) => e.status === 'running').length
  const success  = executions.filter((e) => e.status === 'success').length
  const failed   = executions.filter((e) => e.status === 'failed').length

  const execPageCount   = Math.ceil(executions.length / EXEC_PAGE_SIZE)
  const pagedExecutions = executions.slice((page - 1) * EXEC_PAGE_SIZE, page * EXEC_PAGE_SIZE)

  return (
    <>
      {/* Summary strip */}
      {executions.length > 0 && (
        <div className="flex items-center gap-4 mb-5 text-[11px] text-white/30">
          <span>{executions.length} runs</span>
          <span className="text-white/10">·</span>
          <span className="text-emerald-400/60">{success} succeeded</span>
          <span className="text-white/10">·</span>
          <span className="text-red-400/60">{failed} failed</span>
          {running > 0 && (
            <>
              <span className="text-white/10">·</span>
              <span className="text-indigo-400/80 animate-pulse">{running} running</span>
            </>
          )}
        </div>
      )}

      {executions.length === 0 ? (
        <EmptyState />
      ) : (
        <div
          className="rounded-lg overflow-hidden"
          style={{ border: '1px solid var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.015)' }}
        >
          {/* Column headers */}
          <div
            className="flex items-center gap-4 px-4 py-2.5"
            style={{ borderBottom: '1px solid var(--color-bg-glass-strong)', background: 'rgba(255,255,255,0.02)' }}
          >
            <div className="flex-1 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Workflow</div>
            <div className="w-20 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Trigger</div>
            <div className="w-24 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium">Status</div>
            <div className="w-16 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium text-right">Duration</div>
            <div className="w-20 flex-shrink-0 text-[9.5px] uppercase tracking-wider text-white/20 font-medium text-right">Started</div>
          </div>

          {/* Rows */}
          {pagedExecutions.map((exec, i) => (
            <div
              key={exec.id}
              className="flex items-center gap-4 px-4 py-3"
              style={i < pagedExecutions.length - 1 ? { borderBottom: '1px solid var(--color-bg-glass)' } : {}}
            >
              {/* Workflow name + category */}
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-medium text-white/75 truncate">{exec.workflowName}</div>
                <div className="text-[10px] text-white/30 mt-0.5">{exec.category}</div>
              </div>

              {/* Trigger */}
              <div className="w-20 flex-shrink-0 flex items-center gap-1.5">
                <TriggerIcon trigger={exec.trigger} />
                <span className="text-[11px] text-white/40">{exec.trigger}</span>
              </div>

              {/* Status */}
              <div className="w-24 flex-shrink-0">
                <StatusBadge status={exec.status} />
              </div>

              {/* Duration */}
              <div className="w-16 flex-shrink-0 text-right">
                <span className="text-[11px] text-white/40 font-mono">
                  {exec.status === 'running' ? <Loader2 size={10} className="inline animate-spin" /> : formatDuration(exec.durationMs)}
                </span>
              </div>

              {/* Started */}
              <div className="w-20 flex-shrink-0 text-right">
                <span className="text-[11px] text-white/40">{relativeTime(exec.startedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {execPageCount > 1 && (
        <Pagination
          page={page}
          pageCount={execPageCount}
          total={executions.length}
          pageSize={EXEC_PAGE_SIZE}
          onChange={setPage}
        />
      )}
    </>
  )
}
