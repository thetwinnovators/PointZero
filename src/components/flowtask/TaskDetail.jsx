// src/components/flowtask/TaskDetail.jsx
import { useEffect, useRef, useState } from 'react'
import { X, Play, Edit2, Loader2, CheckCircle2, XCircle, Clock, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import * as api from '../../flowtask/flowtaskApi.js'
import { STATUS_META } from './statusMeta.js'
import { showToast } from '../../notifications/toastStore.js'

const CHECKLIST_META = {
  completed: { Icon: CheckCircle2, color: 'var(--color-success)' },
  failed:    { Icon: XCircle,      color: 'var(--color-danger)' },
  active:    { Icon: Loader2,      color: '#6366f1' },
  pending:   { Icon: Clock,        color: '#475569' },
  skipped:   { Icon: XCircle,      color: '#475569' },
}

function fmt(ms) {
  if (!ms) return '—'
  return new Date(ms).toLocaleString()
}

function dur(ms) {
  if (!ms) return '—'
  if (ms < 1000)   return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

function Section({ title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="border-b" style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
      <button aria-label="Expand"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 w-full px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
      >
        {open
          ? <ChevronDown  size={12} className="text-white/25 flex-shrink-0" />
          : <ChevronRight size={12} className="text-white/25 flex-shrink-0" />}
        <span className="text-[11px] font-semibold uppercase tracking-wide text-white/35">{title}</span>
      </button>
      {open && <div className="pb-4">{children}</div>}
    </div>
  )
}

export default function TaskDetail({ taskId, onClose, onEdit, onRunNow, onRefresh }) {
  const mountedRef = useRef(true)
  useEffect(() => { return () => { mountedRef.current = false } }, [])

  // Close on Escape
  useEffect(() => {
    function onKeyDown(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const [task, setTask] = useState(null)
  const [runs, setRuns] = useState([])
  const [runDetail, setRunDetail] = useState(null)
  const [selectedRunId, setSelectedRunId] = useState(null)

  useEffect(() => {
    if (!taskId) return
    let alive = true
    api.getTask(taskId).then((t) => { if (alive) setTask(t) }).catch(() => {})
    api.getTaskRuns(taskId, { limit: 10 }).then(({ runs: r }) => {
      if (!alive) return
      setRuns(r)
      if (r.length > 0) {
        setSelectedRunId(r[0].id)
        api.getRunDetail(r[0].id).then((d) => { if (alive) setRunDetail(d) }).catch(() => {})
      }
    }).catch(() => {})
    return () => { alive = false }
  }, [taskId])

  async function selectRun(runId) {
    setSelectedRunId(runId)
    try {
      const d = await api.getRunDetail(runId)
      if (mountedRef.current) setRunDetail(d)
    } catch { /* silent */ }
  }

  async function handleRetry(runId) {
    try {
      await api.retryRun(runId)
      const { runs: r } = await api.getTaskRuns(taskId, { limit: 10 })
      setRuns(r)
      if (r.length > 0) { setSelectedRunId(r[0].id); selectRun(r[0].id) }
      onRefresh?.()
    } catch (err) { showToast({ severity: 'error', title: 'Retry failed', body: err?.message ?? 'Could not reach daemon' }) }
  }

  if (!task) {
    return (
      <div className="w-[360px] flex-shrink-0 border-l flex items-center justify-center"
        style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
        <Loader2 size={20} className="animate-spin text-white/20" />
      </div>
    )
  }

  return (
    <div className="w-[360px] flex-shrink-0 border-l flex flex-col overflow-hidden"
      style={{ borderColor: 'var(--color-bg-glass-strong)' }}>

      {/* Header */}
      <div className="flex items-start gap-2 px-4 py-3 border-b flex-shrink-0"
        style={{ borderColor: 'var(--color-bg-glass-strong)' }}>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold text-white/90 leading-snug line-clamp-2">{task.title}</div>
          {task.description && (
            <div className="text-[12px] text-white/35 mt-0.5 leading-snug line-clamp-2">{task.description}</div>
          )}
        </div>
        <div className="flex items-center gap-1 flex-shrink-0 mt-0.5">
          <button onClick={onRunNow} className="p-1.5 rounded-md hover:bg-white/[0.06]"
            style={{ color: 'var(--color-success)' }} title="Run now"><Play size={13} /></button>
          <button onClick={() => onEdit(task)} className="p-1.5 rounded-md hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.35)' }} title="Edit"><Edit2 size={13} /></button>
          <button aria-label="Close" onClick={onClose} className="p-1.5 rounded-md hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.35)' }}><X size={13} /></button>
        </div>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto min-h-0">

        {/* Overview */}
        <Section title="Overview">
          <div className="px-4 grid grid-cols-2 gap-x-4 gap-y-2.5">
            {[
              ['Schedule',
                task.scheduleType === 'cron' ? task.cronExpr :
                task.scheduleType === 'once' ? fmt(task.scheduledAt) : 'Manual'],
              ['Timezone',  task.timezone],
              ['Status',    task.enabled ? 'Active' : 'Disabled'],
              ['Next run',  task.nextRunAt ? fmt(task.nextRunAt) : '—'],
              ['Approval',  task.requiresApproval ? 'Required' : 'None'],
              ['Expected',  task.expectedDurationSec != null ? `${task.expectedDurationSec}s` : '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="text-[10px] uppercase tracking-wide text-white/25">{label}</div>
                <div className="text-[13px] text-white/70 mt-0.5 truncate">{value}</div>
              </div>
            ))}
          </div>
          {task.goal && (
            <div className="px-4 mt-3">
              <div className="text-[10px] uppercase tracking-wide text-white/25 mb-1">Goal</div>
              <div className="text-[13px] text-white/55 leading-snug">{task.goal}</div>
            </div>
          )}
          {task.toolPlan?.length > 0 && (
            <div className="px-4 mt-3">
              <div className="text-[10px] uppercase tracking-wide text-white/25 mb-1">Tool Plan</div>
              <div className="flex flex-wrap gap-1">
                {task.toolPlan.map((t) => (
                  <span key={t} className="text-[11px] px-2 py-0.5 rounded font-mono"
                    style={{ background: 'rgba(236,72,153,0.12)', color: '#f0abfc', border: '1px solid rgba(236,72,153,0.25)' }}>
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
        </Section>

        {/* Run history */}
        <Section title={`Run History (${task.runCount ?? runs.length})`}>
          <div className="px-2">
            {runs.length === 0 && (
              <div className="text-[12px] text-white/25 text-center py-3">No runs yet</div>
            )}
            {runs.map((run) => {
              const c = STATUS_META[run.status]?.color ?? '#94a3b8'
              return (
                <button
                  key={run.id}
                  onClick={() => selectRun(run.id)}
                  className={`w-full flex items-center gap-2 px-2 py-2 rounded-lg text-left transition-colors ${
                    selectedRunId === run.id ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: c }} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-white/70 capitalize">{run.status}</div>
                    <div className="text-[11px] text-white/25">{fmt(run.createdAt)}</div>
                  </div>
                  {run.durationMs != null && (
                    <span className="text-[11px] text-white/25 flex-shrink-0">{dur(run.durationMs)}</span>
                  )}
                  {run.status === 'failed' && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleRetry(run.id) }}
                      className="p-1 rounded hover:bg-white/[0.08]"
                      style={{ color: 'var(--color-warning)' }}
                      title="Retry"
                    >
                      <RotateCcw size={10} />
                    </button>
                  )}
                </button>
              )
            })}
          </div>
        </Section>

        {/* Checklist */}
        {runDetail && (
          <Section title={`Checklist (${runDetail.checklist.length})`}>
            <div className="px-4">
              {runDetail.checklist.length === 0 && (
                <div className="text-[12px] text-white/25 py-1">No checklist items defined</div>
              )}
              {runDetail.checklist.map((item) => {
                const cm = CHECKLIST_META[item.status] ?? CHECKLIST_META.pending
                return (
                  <div key={item.id} className="flex items-center gap-2.5 py-1.5">
                    <cm.Icon size={13} style={{ color: cm.color }}
                      className={item.status === 'active' ? 'animate-spin' : ''} />
                    <span className="text-[13px] text-white/65 flex-1">{item.label}</span>
                    {item.toolRef && (
                      <span className="text-[11px] font-mono text-white/25">{item.toolRef}</span>
                    )}
                  </div>
                )
              })}
            </div>
          </Section>
        )}

        {/* Timeline */}
        {runDetail && runDetail.events.length > 0 && (
          <Section title="Timeline" defaultOpen={false}>
            <div className="px-4 space-y-2">
              {runDetail.events.map((ev) => (
                <div key={ev.id} className="flex gap-3">
                  <div className="w-1 flex-shrink-0 rounded-full mt-1" style={{ background: 'var(--color-border-subtle)', minHeight: 32 }} />
                  <div>
                    <div className="text-[12px] text-white/55 leading-snug">{ev.message}</div>
                    <div className="text-[11px] text-white/20 mt-0.5">{fmt(ev.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          </Section>
        )}

        {/* Error detail */}
        {runDetail?.errorMessage && (
          <Section title="Error">
            <div className="px-4">
              <div className="text-[12px] text-red-400/80 bg-red-500/[0.08] rounded-lg p-3 font-mono leading-relaxed break-all">
                {runDetail.errorMessage}
              </div>
            </div>
          </Section>
        )}

      </div>
    </div>
  )
}
