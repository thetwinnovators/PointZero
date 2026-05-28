// src/components/flowtask/TaskToday.jsx
import { useEffect, useState, useCallback } from 'react'
import { Sun, Zap, Play, Edit2, RotateCcw, CalendarDays, ChevronRight, Sparkles, GitBranch, ExternalLink } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import * as api from '../../flowtask/flowtaskApi.js'
import { getWorkflowCalendarEvents } from '../../views/workflows/workflowCalendarUtils.js'
import { STATUS_META } from './statusMeta.js'
import { formatRelative, formatDuration } from './timeFormat.js'
import { EmptyState } from '../ui/EmptyState.jsx'

const TASK_TODAY_SEEDS = [
  { id: 'wf_research_digest_with_actions', icon: Sparkles,     label: 'Daily 8AM brief',           hint: 'Sends a digest each morning' },
  { id: 'wf_repo_health_scan',             icon: GitBranch,    label: 'Repo health · Mondays',     hint: 'Audits your GitHub repos weekly' },
  { id: 'wf_linkedin_thought_leader',      icon: ExternalLink, label: 'LinkedIn drafts · Tuesdays', hint: 'Drafts 3 posts in your voice' },
]

// Date helpers
function startOfDay(date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

// Section header component
function SectionHeader({ icon: Icon, title, count, iconColor }) {
  return (
    <div className="flex items-center gap-2 px-4 py-2">
      <Icon size={12} style={{ color: iconColor ?? 'rgba(255,255,255,0.3)' }} />
      <span className="text-[11px] font-semibold uppercase tracking-wider text-white/35">{title}</span>
      {count != null && (
        <span className="text-[10px] text-white/25 ml-auto">{count}</span>
      )}
    </div>
  )
}

// Hero "Next Up" card
function NextUpCard({ task, onRunNow, onEdit, onSelect }) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const i = setInterval(() => setTick(c => c + 1), 60_000)
    return () => clearInterval(i)
  }, [])

  const meta = STATUS_META[task.latestRun?.status ?? 'scheduled'] ?? STATUS_META.scheduled
  const timeLabel = task.nextRunAt ? formatRelative(task.nextRunAt) : '—'

  return (
    <div
      className="mx-4 mb-1 rounded-lg p-4 cursor-pointer"
      style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.18)' }}
      onClick={() => onSelect(task.id)}
    >
      <div className="flex items-start gap-3">
        <span
          className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-lg mt-0.5"
          style={{ background: `${meta.color}18`, border: `1px solid ${meta.color}28` }}
        >
          <meta.Icon size={15} style={{ color: meta.color }}
            className={task.latestRun?.status === 'running' ? 'animate-spin' : ''} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-semibold text-white/90 truncate">{task.title}</div>
          <div className="text-[12px] text-teal-300/70 mt-0.5 font-medium">{timeLabel}</div>
          {task.isWorkflow && (
            <span className="text-[10px] px-1.5 py-0.5 rounded font-semibold mt-1 inline-block"
              style={{ background: 'rgba(99,102,241,0.15)', color: 'rgb(129,140,248)', border: '1px solid rgba(99,102,241,0.3)' }}>
              Workflow
            </span>
          )}
        </div>
        <div className="flex flex-col gap-1.5 flex-shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); onRunNow(task.id) }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
            style={{ background: 'rgba(45,212,191,0.12)', color: 'var(--color-success)', border: '1px solid rgba(45,212,191,0.22)' }}
          >
            <Play size={10} />Run now
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onEdit(task) }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.4)', border: '1px solid var(--color-border-subtle)' }}
          >
            <Edit2 size={10} />Edit
          </button>
        </div>
      </div>
    </div>
  )
}

// Compact row for "later today" tasks
function TodayTaskRow({ task, onRunNow, onSelect }) {
  const timeStr = task.nextRunAt
    ? new Date(task.nextRunAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : '—'

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 hover:bg-white/[0.025] cursor-pointer transition-colors"
      onClick={() => onSelect(task.id)}
    >
      <span className="text-[12px] text-white/35 w-16 flex-shrink-0 text-right tabular-nums">{timeStr}</span>
      {task.isWorkflow ? (
        <Zap size={11} className="text-indigo-400 flex-shrink-0" />
      ) : null}
      <span className="text-[13px] text-white/75 flex-1 truncate">{task.title}</span>
      <button
        onClick={(e) => { e.stopPropagation(); onRunNow(task.id) }}
        className="p-1.5 rounded hover:bg-white/[0.08] transition-colors opacity-0 group-hover:opacity-100 flex-shrink-0"
        style={{ color: 'var(--color-success)' }}
        title="Run now"
      >
        <Play size={11} />
      </button>
    </div>
  )
}

// Compact row for completed/failed tasks
function DoneRow({ task, onRetry, onSelect }) {
  const status = task.latestRun?.status ?? 'completed'
  const meta   = STATUS_META[status] ?? STATUS_META.completed
  const timeStr = task.latestRun?.startedAt
    ? new Date(task.latestRun.startedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    : '—'
  const dur = task.latestRun?.durationMs != null ? formatDuration(task.latestRun.durationMs) : null

  return (
    <div
      className="group flex items-center gap-3 px-4 py-2 hover:bg-white/[0.025] cursor-pointer transition-colors"
      onClick={() => onSelect(task.id)}
    >
      <span className="text-[12px] text-white/35 w-16 flex-shrink-0 text-right tabular-nums">{timeStr}</span>
      <meta.Icon size={12} style={{ color: meta.color }} className="flex-shrink-0" />
      <span className="text-[13px] text-white/65 flex-1 truncate">{task.title}</span>
      {dur && <span className="text-[11px] text-white/25 flex-shrink-0">{dur}</span>}
      {status === 'failed' && onRetry && (
        <button
          onClick={(e) => { e.stopPropagation(); onRetry(task.id) }}
          className="p-1.5 rounded hover:bg-white/[0.08] opacity-0 group-hover:opacity-100 flex-shrink-0"
          style={{ color: 'var(--color-warning)' }}
          title="Retry"
        >
          <RotateCcw size={11} />
        </button>
      )}
    </div>
  )
}

// Compact row for upcoming tasks (beyond today)
function UpcomingRow({ task, onSelect }) {
  const d = new Date(task.nextRunAt)
  const dateStr = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  const timeStr = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

  return (
    <div
      className="flex items-center gap-3 px-4 py-2 hover:bg-white/[0.025] cursor-pointer transition-colors"
      onClick={() => onSelect(task.id)}
    >
      <span className="text-[11px] text-white/30 w-16 flex-shrink-0 text-right tabular-nums">{timeStr}</span>
      <span className="text-[11px] text-white/35 flex-shrink-0">{dateStr}</span>
      {task.isWorkflow && <Zap size={10} className="text-indigo-400 flex-shrink-0" />}
      <span className="text-[12px] text-white/55 flex-1 truncate">{task.title}</span>
    </div>
  )
}

export default function TaskToday({ onRunNow, onEdit, onSelect, onRefresh }) {
  const navigate = useNavigate()
  const [allItems, setAllItems] = useState([])
  const [loading, setLoading]   = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const now = Date.now()
      const from = startOfDay(now).getTime()
      const to   = addDays(startOfDay(now), 2).getTime()   // today + tomorrow (48h window)

      const [daemonResult, wfEvents] = await Promise.all([
        api.getCalendar({ from, to }).catch(() => ({ tasks: [] })),
        Promise.resolve().then(() => getWorkflowCalendarEvents(from, to)).catch(() => []),
      ])

      const daemonTasks = (daemonResult.tasks ?? [])
      const combined    = [...daemonTasks, ...wfEvents]
      setAllItems(combined)
    } catch { /* silent — offline */ }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load() }, [load])

  // Derive buckets
  const now = Date.now()
  const todayEnd  = new Date(startOfDay(now)).setHours(23, 59, 59, 999)

  const nextUp   = allItems
    .filter(t => t.nextRunAt && t.nextRunAt > now && t.nextRunAt <= todayEnd)
    .sort((a, b) => a.nextRunAt - b.nextRunAt)[0] ?? null

  const laterToday = allItems
    .filter(t => t.nextRunAt && t.nextRunAt > now && t.nextRunAt <= todayEnd && t !== nextUp)
    .sort((a, b) => a.nextRunAt - b.nextRunAt)

  const doneToday  = allItems
    .filter(t => {
      const s = t.latestRun?.status
      return (s === 'completed' || s === 'failed') &&
        t.latestRun?.startedAt &&
        t.latestRun.startedAt >= startOfDay(now).getTime()
    })
    .sort((a, b) => (b.latestRun?.startedAt ?? 0) - (a.latestRun?.startedAt ?? 0))

  const completedToday = doneToday.filter(t => t.latestRun?.status === 'completed')
  const failedToday    = doneToday.filter(t => t.latestRun?.status === 'failed')

  const upcoming = allItems
    .filter(t => t.nextRunAt && t.nextRunAt > todayEnd)
    .sort((a, b) => a.nextRunAt - b.nextRunAt)
    .slice(0, 4)

  // Summary bar counts
  const totalToday  = nextUp ? 1 + laterToday.length : laterToday.length
  const failedCount = failedToday.length

  // Date header label
  const todayLabel = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  if (loading) {
    return (
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3 animate-pulse">
            <div className="w-16 h-3 rounded bg-white/[0.06]" />
            <div className="flex-1 h-3 rounded bg-white/[0.06]" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
      {/* Summary strip */}
      <div className="flex items-center gap-4 px-4 py-2.5 border-b"
        style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
        <Sun size={13} className="text-teal-400/70 flex-shrink-0" />
        <span className="text-[12px] text-white/50">{todayLabel}</span>
        <span className="text-[11px] text-white/30 ml-auto">
          {totalToday > 0 ? `${totalToday} run${totalToday !== 1 ? 's' : ''} scheduled` : 'No tasks scheduled'}
          {failedCount > 0 ? ` · ${failedCount} failed` : ''}
        </span>
      </div>

      {/* NEXT UP */}
      {nextUp && (
        <>
          <SectionHeader icon={Play} title="Next Up" iconColor="var(--color-success)" />
          <NextUpCard task={nextUp} onRunNow={onRunNow} onEdit={onEdit} onSelect={onSelect} />
        </>
      )}

      {/* LATER TODAY */}
      {laterToday.length > 0 && (
        <>
          <SectionHeader icon={CalendarDays} title="Later Today" count={laterToday.length} />
          <div className="border-b" style={{ borderColor: 'var(--color-bg-glass)' }}>
            {laterToday.map(t => (
              <div key={t.id} className="group">
                <TodayTaskRow task={t} onRunNow={onRunNow} onSelect={onSelect} />
              </div>
            ))}
          </div>
        </>
      )}

      {/* DONE TODAY */}
      {completedToday.length > 0 && (
        <>
          <SectionHeader icon={STATUS_META.completed.Icon} title={`Done Today (${completedToday.length})`} iconColor="var(--color-success)" />
          <div className="border-b" style={{ borderColor: 'var(--color-bg-glass)' }}>
            {completedToday.map(t => (
              <DoneRow key={t.id} task={t} onSelect={onSelect} />
            ))}
          </div>
        </>
      )}

      {/* FAILED TODAY */}
      {failedToday.length > 0 && (
        <>
          <SectionHeader icon={STATUS_META.failed.Icon} title={`Failed Today (${failedToday.length})`} iconColor="var(--color-danger)" />
          <div className="border-b" style={{ borderColor: 'var(--color-bg-glass)' }}>
            {failedToday.map(t => (
              <DoneRow key={t.id} task={t} onRetry={onRunNow} onSelect={onSelect} />
            ))}
          </div>
        </>
      )}

      {/* UPCOMING */}
      {upcoming.length > 0 && (
        <>
          <SectionHeader icon={CalendarDays} title="Upcoming" count={`next ${upcoming.length}`} />
          <div className="border-b" style={{ borderColor: 'var(--color-bg-glass)' }}>
            {upcoming.map(t => (
              <UpcomingRow key={t.id} task={t} onSelect={onSelect} />
            ))}
          </div>
          <div className="px-4 py-2.5">
            <button
              onClick={() => navigate('/flowtask?view=calendar')}
              className="text-[11px] text-white/30 hover:text-white/55 transition-colors flex items-center gap-1"
            >
              <CalendarDays size={11} />View full calendar →
            </button>
          </div>
        </>
      )}

      {/* EMPTY STATE */}
      {totalToday === 0 && completedToday.length === 0 && failedToday.length === 0 && (
        <EmptyState
          icon={Sun}
          title="Nothing scheduled today"
          body="Schedule a workflow on a cadence and it'll appear here when it's due. Pick a starter or browse the full library."
          action={
            <div className="flex flex-col items-stretch gap-2 w-[320px] mx-auto">
              {TASK_TODAY_SEEDS.map(s => (
                <button
                  key={s.id}
                  onClick={() => navigate(`/workflows?run=${s.id}`)}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/[0.12] transition-colors text-left"
                >
                  <s.icon size={14} className="text-[color:var(--color-topic)] flex-shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[12px] text-white/85 font-medium truncate">{s.label}</div>
                    <div className="text-[11px] text-white/40 truncate">{s.hint}</div>
                  </div>
                </button>
              ))}
              <button
                onClick={() => navigate('/workflows')}
                className="text-[11px] text-white/45 hover:text-white/70 mt-1"
              >
                Browse all workflows →
              </button>
            </div>
          }
        />
      )}
    </div>
  )
}
