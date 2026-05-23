// src/components/flowtask/TaskInbox.jsx
import { memo } from 'react'
import { Clock, CheckCircle2, XCircle, AlertTriangle, Play, Loader2, ListFilter, Pause, ChevronRight, Timer } from 'lucide-react'
import VirtualList from '../ui/VirtualList.jsx'

const TABS = [
  { id: 'all',       label: 'All'       },
  { id: 'today',     label: 'Today'     },
  { id: 'upcoming',  label: 'Upcoming'  },
  { id: 'running',   label: 'Running'   },
  { id: 'awaiting',  label: 'Awaiting'  },
  { id: 'completed', label: 'Completed' },
  { id: 'failed',    label: 'Failed'    },
]

const STATUS_META = {
  completed:         { Icon: CheckCircle2, color: '#2dd4bf' },
  running:           { Icon: Loader2,      color: '#6366f1' },
  failed:            { Icon: XCircle,      color: '#f87171' },
  queued:            { Icon: Clock,        color: '#fbbf24' },
  scheduled:         { Icon: Clock,        color: '#94a3b8' },
  awaiting_approval: { Icon: AlertTriangle, color: '#fbbf24' },
  cancelled:         { Icon: XCircle,      color: '#64748b' },
  draft:             { Icon: Clock,        color: '#64748b' },
}

function formatDuration(ms) {
  if (!ms) return null
  if (ms < 1000)   return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`
}

function formatRelative(ms) {
  if (!ms) return null
  const diff = Date.now() - ms
  if (diff < 0) {
    const f = -diff
    if (f < 3_600_000)  return `in ${Math.floor(f / 60_000)}m`
    if (f < 86_400_000) return `in ${Math.floor(f / 3_600_000)}h`
    return `in ${Math.floor(f / 86_400_000)}d`
  }
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

function ScheduleLabel({ task }) {
  if (task.scheduleType === 'cron' && task.cronExpr)
    return <span className="text-[11px] text-white/30 font-mono">{task.cronExpr}</span>
  if (task.scheduleType === 'once')
    return <span className="text-[11px] text-white/30">
      {task.scheduledAt ? new Date(task.scheduledAt).toLocaleString() : 'date not set'}
    </span>
  return <span className="text-[11px] text-white/20">manual</span>
}

const TaskRow = memo(function TaskRow({ task, selected, onSelect, onRunNow, onToggleEnabled }) {
  const meta = STATUS_META[task.latestRun?.status ?? 'scheduled'] ?? STATUS_META.scheduled
  const { Icon, color } = meta

  return (
    <div
      onClick={onSelect}
      className={`group flex items-center gap-3 px-4 py-3 border-b cursor-pointer transition-colors ${
        selected ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'
      }`}
      style={{ borderColor: 'rgba(255,255,255,0.05)' }}
    >
      <span
        className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg"
        style={{ background: `${color}18`, border: `1px solid ${color}28` }}
      >
        <Icon size={14} style={{ color }}
          className={task.latestRun?.status === 'running' ? 'animate-spin' : ''} />
      </span>

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-white/90 truncate">{task.title}</span>
          {!task.enabled && (
            <span className="text-[10px] px-1.5 py-0.5 rounded font-medium"
              style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.3)' }}>
              Disabled
            </span>
          )}
          {task.requiresApproval && (
            <span className="text-[10px] px-1.5 py-0.5 rounded font-medium"
              style={{ background: 'rgba(245,158,11,0.15)', color: '#fbbf24' }}>
              Approval
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-0.5">
          <ScheduleLabel task={task} />
          {task.nextRunAt && (
            <span className="text-[11px] text-white/25">
              Next: {formatRelative(task.nextRunAt)}
            </span>
          )}
          {task.latestRun?.durationMs != null && (
            <span className="text-[11px] flex items-center gap-1 text-white/25">
              <Timer size={10} />
              {formatDuration(task.latestRun.durationMs)}
            </span>
          )}
          {task.runCount > 0 && (
            <span className="text-[11px] text-white/20">{task.runCount} runs</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0">
        <button
          onClick={(e) => { e.stopPropagation(); onRunNow() }}
          className="p-1.5 rounded-md hover:bg-white/[0.08] transition-colors"
          style={{ color: '#2dd4bf' }}
          title="Run now"
        >
          <Play size={12} />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onToggleEnabled() }}
          className="p-1.5 rounded-md hover:bg-white/[0.08] transition-colors"
          style={{ color: 'rgba(255,255,255,0.35)' }}
          title={task.enabled ? 'Disable' : 'Enable'}
        >
          <Pause size={12} />
        </button>
      </div>

      {selected && <ChevronRight size={13} className="flex-shrink-0 text-white/25" />}
    </div>
  )
})

function TaskListSkeleton() {
  return (
    <div className="flex flex-col gap-0">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3 border-b animate-pulse"
          style={{ borderColor: 'rgba(255,255,255,0.05)' }}>
          <div className="w-8 h-8 rounded-lg bg-white/[0.06]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3 w-2/3 rounded bg-white/[0.06]" />
            <div className="h-2.5 w-1/3 rounded bg-white/[0.04]" />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function TaskInbox({ tasks, loading, tab, onTabChange, selectedId, onSelect, onRunNow, onToggleEnabled }) {
  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Status tabs */}
      <div className="flex gap-0.5 px-4 border-b overflow-x-auto flex-shrink-0"
        style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            onClick={() => onTabChange(id)}
            className={`px-3 py-2 text-[12px] font-medium whitespace-nowrap transition-colors border-b-2 -mb-px ${
              tab === id
                ? 'text-white border-teal-400'
                : 'text-white/40 border-transparent hover:text-white/70'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Task list */}
      <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
        {loading && tasks.length === 0 && <TaskListSkeleton />}
        {!loading && tasks.length === 0 && (
          <div className="px-4 py-12 text-center">
            <ListFilter size={22} className="mx-auto mb-2 text-white/15" />
            <div className="text-[12px] text-white/25">No tasks in this view</div>
          </div>
        )}
        {tasks.length > 0 && (
          <VirtualList
            items={tasks}
            rowHeight={60}
            style={{ height: '100%', minHeight: 0, flex: 1 }}
            renderRow={(task) => (
              <TaskRow
                key={task.id}
                task={task}
                selected={selectedId === task.id}
                onSelect={() => onSelect(task.id)}
                onRunNow={() => onRunNow(task.id)}
                onToggleEnabled={() => onToggleEnabled(task)}
              />
            )}
          />
        )}
      </div>
    </div>
  )
}
