// src/components/flowtask/TaskCalendar.jsx
import { useEffect, useState, useCallback } from 'react'
import { ChevronLeft, ChevronRight, Calendar, Plus, Zap } from 'lucide-react'
import PillTabs from '../ui/PillTabs.jsx'
import { useNavigate } from 'react-router-dom'
import * as api from '../../flowtask/flowtaskApi.js'
import { getWorkflowCalendarEvents } from '../../views/workflows/workflowCalendarUtils.js'
import { STATUS_META } from './statusMeta.js'

// Worst-first status priority for the heatmap border
const STATUS_PRIORITY = ['failed', 'awaiting_approval', 'cancelled', 'running', 'queued', 'completed', 'scheduled', 'draft']

function worstStatusColor(tasks) {
  for (const s of STATUS_PRIORITY) {
    if (tasks.some(t => (t.latestRun?.status ?? 'scheduled') === s)) {
      return STATUS_META[s]?.color ?? '#94a3b8'
    }
  }
  return null
}

// Locale-aware day labels: Sunday = 0, Saturday = 6
const DAY_LABELS = Array.from({ length: 7 }, (_, i) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2023, 0, i + 1))
)

// ── Date helpers ──────────────────────────────────────────────────────────────
function startOfWeek(date) {
  const d = new Date(date)
  d.setDate(d.getDate() - d.getDay())
  d.setHours(0, 0, 0, 0)
  return d
}

function startOfMonth(date) {
  const d = new Date(date)
  d.setDate(1)
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
}

function addMonths(date, n) {
  const d = new Date(date)
  d.setMonth(d.getMonth() + n)
  return d
}

// Returns the 42-cell grid (6 rows × 7 cols) for the month containing `anchor`
function getMonthGrid(anchor) {
  const monthStart = startOfMonth(anchor)
  const gridStart  = startOfWeek(monthStart)
  return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
}

function groupByDay(tasks) {
  const map = {}
  for (const t of tasks) {
    const key = new Date(t.nextRunAt).toDateString()
    if (!map[key]) map[key] = []
    map[key].push(t)
  }
  return map
}

// ── Chips ─────────────────────────────────────────────────────────────────────
function TaskChip({ task, onTaskClick }) {
  const color = STATUS_META[task.latestRun?.status ?? 'scheduled']?.color ?? '#94a3b8'
  return (
    <button
      onClick={() => onTaskClick?.(task)}
      title={task.title}
      className="w-full text-left px-1.5 py-[3px] text-[10px] font-medium truncate transition-colors hover:brightness-125 mb-[2px] block"
      style={{
        borderLeft:   `2px solid ${color}`,
        background:   `${color}14`,
        color:        'rgba(255,255,255,0.68)',
        borderRadius: '0 3px 3px 0',
      }}
    >
      {task.title}
    </button>
  )
}

function WorkflowChip({ task }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate('/workflows?tab=scheduled')}
      title={`${task.title} · ${task.schedule}`}
      className="w-full text-left px-1.5 py-[3px] text-[10px] font-medium transition-colors hover:brightness-125 mb-[2px] flex items-center gap-1"
      style={{
        borderLeft:   '2px solid rgb(99,102,241)',
        background:   'rgba(99,102,241,0.08)',
        color:        'rgba(255,255,255,0.68)',
        borderRadius: '0 3px 3px 0',
      }}
    >
      <Zap size={8} className="flex-shrink-0 text-indigo-400" style={{ flexShrink: 0 }} />
      <span className="truncate">{task.title}</span>
    </button>
  )
}

function WorkflowAgendaCard({ task }) {
  const navigate = useNavigate()
  return (
    <button
      onClick={() => navigate('/workflows?tab=scheduled')}
      className="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-white/[0.04]"
      style={{ border: '1px solid var(--color-bg-glass-strong)', borderLeft: '3px solid rgb(99,102,241)' }}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <Zap size={11} className="text-indigo-400 flex-shrink-0" />
          <span className="text-[13px] font-medium text-white/80 truncate">{task.title}</span>
          <span
            className="text-[10px] font-semibold px-1.5 py-0.5 rounded-sm flex-shrink-0"
            style={{ background: 'rgba(99,102,241,0.15)', color: 'rgb(129,140,248)', border: '1px solid rgba(99,102,241,0.3)' }}
          >
            Workflow
          </span>
        </div>
        {task.schedule && (
          <div className="text-[11px] text-white/30 truncate mt-0.5">{task.schedule}</div>
        )}
      </div>
      <span className="text-[11px] text-white/30 flex-shrink-0">
        {new Date(task.nextRunAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
      </span>
      <ChevronRight size={12} style={{ color: 'rgba(255,255,255,0.2)', flexShrink: 0 }} />
    </button>
  )
}

function EventChip({ task, onTaskClick }) {
  if (task.isWorkflow) return <WorkflowChip task={task} />
  return <TaskChip task={task} onTaskClick={onTaskClick} />
}

// ── Main component ────────────────────────────────────────────────────────────
export default function TaskCalendar({ onTaskClick, onDayClick }) {
  const [calView, setCalView] = useState('month')
  const [anchor, setAnchor]   = useState(() => startOfMonth(new Date()))
  const [tasks,  setTasks]    = useState([])
  const [loading, setLoading] = useState(false)
  const [dense, setDense] = useState(false)

  const loadTasks = useCallback(async () => {
    setLoading(true)
    try {
      let from, to
      if (calView === 'month') {
        const grid = getMonthGrid(anchor)
        from = grid[0].getTime()
        to   = addDays(grid[41], 1).getTime()
      } else {
        const step = calView === 'week' ? 7 : 14
        from = anchor.getTime()
        to   = addDays(anchor, step).getTime()
      }
      const { tasks: data } = await api.getCalendar({ from, to })
      const wfEvents = getWorkflowCalendarEvents(from, to)
      setTasks([...data, ...wfEvents])
    } catch { /* silent */ }
    finally { setLoading(false) }
  }, [anchor, calView])

  useEffect(() => { loadTasks() }, [loadTasks])

  // Navigation
  function navPrev() {
    if (calView === 'month') setAnchor((a) => startOfMonth(addMonths(a, -1)))
    else                     setAnchor((a) => addDays(a, calView === 'week' ? -7 : -14))
  }
  function navNext() {
    if (calView === 'month') setAnchor((a) => startOfMonth(addMonths(a, 1)))
    else                     setAnchor((a) => addDays(a, calView === 'week' ? 7 : 14))
  }
  function navToday() {
    if (calView === 'month') setAnchor(startOfMonth(new Date()))
    else                     setAnchor(startOfWeek(new Date()))
  }
  function switchView(v) {
    setCalView(v)
    if (v === 'month') setAnchor(startOfMonth(new Date()))
    else               setAnchor(startOfWeek(new Date()))
  }

  const today  = new Date().toDateString()
  const byDay  = groupByDay(tasks)

  // Header label
  const headerLabel = calView === 'month'
    ? anchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : anchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })

  // Week / agenda helpers
  const step      = calView === 'week' ? 7 : 14
  const weekDays  = Array.from({ length: 7 },  (_, i) => addDays(anchor, i))
  const agendaDays = Array.from({ length: step }, (_, i) => addDays(anchor, i))
    .filter((d) => byDay[d.toDateString()])

  return (
    <div className="flex flex-col flex-1 min-h-0 px-4 pb-4 overflow-hidden">

      {/* Toolbar */}
      <div className="flex items-center gap-2 mb-4 flex-shrink-0">
        <div className="flex items-center gap-0.5">
          <button aria-label="Previous"
            onClick={navPrev}
            className="p-1.5 rounded-md hover:bg-white/[0.06] transition-colors"
            style={{ color: 'rgba(255,255,255,0.4)' }}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            onClick={navToday}
            className="px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors hover:bg-white/[0.06]"
            style={{ color: 'rgba(255,255,255,0.5)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            Today
          </button>
          <button aria-label="Next"
            onClick={navNext}
            className="p-1.5 rounded-md hover:bg-white/[0.06] transition-colors"
            style={{ color: 'rgba(255,255,255,0.4)' }}
          >
            <ChevronRight size={14} />
          </button>
        </div>

        <span className="flex-1 text-[14px] font-semibold text-white/65 pl-1">{headerLabel}</span>

        {/* View switcher */}
        <PillTabs
          tabs={[
            { id: 'month',  label: 'Month'  },
            { id: 'week',   label: 'Week'   },
            { id: 'agenda', label: 'Agenda' },
          ]}
          value={calView}
          onChange={switchView}
        />

        {/* Density toggle — month view only */}
        {calView === 'month' && (
          <button
            onClick={() => setDense(d => !d)}
            className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors hover:bg-white/[0.06]"
            style={{
              color: dense ? 'rgba(255,255,255,0.80)' : 'rgba(255,255,255,0.38)',
              border: `1px solid ${dense ? 'rgba(255,255,255,0.14)' : 'var(--color-bg-glass-strong)'}`,
              background: dense ? 'var(--color-bg-glass-strong)' : 'transparent',
            }}
            title={dense ? 'Switch to normal density' : 'Switch to compact (fewer chips per day)'}
          >
            Compact
          </button>
        )}
      </div>

      {/* ── Month view ── */}
      {calView === 'month' && (() => {
        const grid          = getMonthGrid(anchor)
        const currentMonth  = anchor.getMonth()
        const todayMidnight = new Date(); todayMidnight.setHours(0, 0, 0, 0)
        return (
          <div className="flex-1 overflow-y-auto">
            {/* Day-of-week header */}
            <div className="grid grid-cols-7 mb-1">
              {DAY_LABELS.map((l) => (
                <div key={l} className="text-center text-[10px] font-semibold uppercase tracking-widest py-1.5"
                  style={{ color: 'rgba(255,255,255,0.38)' }}>
                  {l}
                </div>
              ))}
            </div>
            {/* 6-week grid — proper bordered cells */}
            <div className="grid grid-cols-7 rounded-lg overflow-hidden"
              style={{ border: '1px solid var(--color-border-subtle)' }}>
              {grid.map((day, idx) => {
                const ds         = day.toDateString()
                const isToday    = ds === today
                const inMonth    = day.getMonth() === currentMonth
                const isPast     = day < todayMidnight
                const dayTasks   = byDay[ds] ?? []
                const maxChips   = dense ? 2 : 3
                const overflow   = dayTasks.length > maxChips
                const visible    = dayTasks.slice(0, maxChips)
                const statusColor = dayTasks.length > 0 ? worstStatusColor(dayTasks) : null
                const canAdd     = !isPast && onDayClick
                const isWeekend  = day.getDay() === 0 || day.getDay() === 6
                const isLastCol  = (idx + 1) % 7 === 0
                const isLastRow  = idx >= 35

                return (
                  <div
                    key={ds}
                    onClick={() => canAdd && onDayClick(day)}
                    className={`group min-h-[90px] p-1.5 relative transition-colors ${canAdd ? 'cursor-pointer' : ''}`}
                    style={{
                      background:   isToday
                        ? 'var(--color-flowtask-today-bg)'
                        : isWeekend && inMonth ? 'var(--color-flowtask-weekend-bg)'
                        : isPast && inMonth ? 'rgba(255,255,255,0.015)'
                        : inMonth ? 'rgba(255,255,255,0.03)'
                        : 'rgba(0,0,0,0.12)',
                      borderRight:  isLastCol ? 'none' : '1px solid var(--color-border-subtle)',
                      borderBottom: isLastRow ? 'none' : '1px solid var(--color-border-subtle)',
                      borderTop:    statusColor && !isToday ? `2px solid ${statusColor}60` : undefined,
                    }}
                    onMouseEnter={canAdd ? (e) => { e.currentTarget.style.background = isToday ? 'var(--color-flowtask-today-bg-hover)' : 'rgba(255,255,255,0.055)' } : undefined}
                    onMouseLeave={canAdd ? (e) => { e.currentTarget.style.background = isToday ? 'var(--color-flowtask-today-bg)' : isWeekend && inMonth ? 'var(--color-flowtask-weekend-bg)' : inMonth ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)' } : undefined}
                  >
                    {/* Date number */}
                    <div className="flex items-center justify-between mb-1">
                      <div className={`
                        text-[12px] font-medium w-6 h-6 flex items-center justify-center rounded-full
                        ${isToday
                          ? 'bg-teal-500 text-white font-semibold'
                          : isPast ? 'text-white/30'
                          : inMonth ? 'text-white/70' : 'text-white/25'}
                      `}>
                        {day.getDate()}
                      </div>
                      {canAdd && (
                        <div className="opacity-0 group-hover:opacity-60 transition-opacity w-4 h-4 flex items-center justify-center"
                          style={{ color: 'rgba(255,255,255,0.35)' }}>
                          <Plus size={11} />
                        </div>
                      )}
                    </div>

                    {/* Event chips */}
                    {visible.map((t) => (
                      <div key={t.id} onClick={(e) => e.stopPropagation()}>
                        <EventChip task={t} onTaskClick={onTaskClick} />
                      </div>
                    ))}
                    {overflow && (
                      <div className="text-[10px] text-white/25 px-1 mt-0.5">
                        +{dayTasks.length - maxChips} more
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )
      })()}

      {/* ── Week view ── */}
      {calView === 'week' && (
        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-7 rounded-lg overflow-hidden"
            style={{ border: '1px solid var(--color-border-subtle)' }}>
            {weekDays.map((day, idx) => {
              const ds        = day.toDateString()
              const isToday   = ds === today
              const dayTasks  = byDay[ds] ?? []
              const isLastCol = idx === 6
              return (
                <div key={ds} style={{
                  borderRight:  isLastCol ? 'none' : '1px solid var(--color-border-subtle)',
                  background:   isToday ? 'rgba(13,148,136,0.13)' : 'rgba(255,255,255,0.03)',
                  borderTop:    isToday ? '2px solid rgba(45,212,191,0.55)' : undefined,
                }}>
                  {/* Column header */}
                  <div className="text-center py-2.5 border-b" style={{ borderColor: 'var(--color-border-subtle)' }}>
                    <div className="text-[10px] uppercase tracking-widest mb-0.5"
                      style={{ color: 'rgba(255,255,255,0.38)' }}>
                      {DAY_LABELS[day.getDay()]}
                    </div>
                    <div className={`text-[18px] font-semibold leading-none ${isToday ? 'text-teal-400' : 'text-white/65'}`}>
                      {day.getDate()}
                    </div>
                  </div>
                  {/* Events */}
                  <div className="p-1.5 min-h-[110px]">
                    {dayTasks.map((t) => <EventChip key={t.id} task={t} onTaskClick={onTaskClick} />)}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Agenda view ── */}
      {calView === 'agenda' && (
        <div className="flex-1 overflow-y-auto">
          {loading && <div className="text-[12px] text-white/25 text-center py-10">Loading…</div>}
          {!loading && agendaDays.length === 0 && (
            <div className="py-12 text-center">
              <Calendar size={22} className="mx-auto mb-2 text-white/15" />
              <div className="text-[12px] text-white/25">No tasks scheduled this period</div>
            </div>
          )}
          {agendaDays.map((day) => {
            const ds       = day.toDateString()
            const isToday  = ds === today
            const dayTasks = byDay[ds] ?? []
            return (
              <div key={ds} className="mb-5">
                {/* Day heading */}
                <div className="flex items-center gap-3 mb-2 px-1">
                  {isToday ? (
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                      style={{ background: 'rgba(13,148,136,0.2)', color: 'var(--color-success)', border: '1px solid rgba(45,212,191,0.2)' }}>
                      Today
                    </span>
                  ) : (
                    <>
                      <span className="text-[12px] font-semibold text-white/40 flex-shrink-0">
                        {day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                      </span>
                      <div className="flex-1 h-px" style={{ background: 'rgba(255,255,255,0.05)' }} />
                    </>
                  )}
                </div>
                {/* Event cards */}
                <div className="space-y-1.5">
                  {dayTasks.map((task) => {
                    if (task.isWorkflow) return <WorkflowAgendaCard key={task.id} task={task} />
                    const status = task.latestRun?.status ?? 'scheduled'
                    const color  = STATUS_META[status]?.color ?? '#94a3b8'
                    return (
                      <button
                        key={task.id}
                        onClick={() => onTaskClick?.(task)}
                        className="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors hover:bg-white/[0.04]"
                        style={{ border: '1px solid var(--color-bg-glass-strong)', borderLeft: `3px solid ${color}` }}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[13px] font-medium text-white/80 truncate">{task.title}</span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-sm flex-shrink-0 capitalize"
                              style={{ background: `${color}1a`, color, border: `1px solid ${color}33` }}>
                              {status}
                            </span>
                          </div>
                          {task.description && (
                            <div className="text-[11px] text-white/30 truncate mt-0.5">{task.description}</div>
                          )}
                        </div>
                        <span className="text-[11px] text-white/30 flex-shrink-0">
                          {new Date(task.nextRunAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                        </span>
                        <ChevronRight size={12} style={{ color: 'rgba(255,255,255,0.2)', flexShrink: 0 }} />
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
