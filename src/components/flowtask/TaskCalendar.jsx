// src/components/flowtask/TaskCalendar.jsx
import { useEffect, useState, useCallback } from 'react'
import { ChevronLeft, ChevronRight, Calendar } from 'lucide-react'
import * as api from '../../flowtask/flowtaskApi.js'

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const STATUS_COLOR = {
  completed: '#2dd4bf', running: '#6366f1', failed: '#f87171',
  queued: '#fbbf24', scheduled: '#94a3b8', awaiting_approval: '#fbbf24',
}

function startOfWeek(date) {
  const d = new Date(date)
  d.setDate(d.getDate() - d.getDay())
  d.setHours(0, 0, 0, 0)
  return d
}

function addDays(date, n) {
  const d = new Date(date)
  d.setDate(d.getDate() + n)
  return d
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

function TaskChip({ task, onTaskClick }) {
  const color = STATUS_COLOR[task.latestRun?.status ?? 'scheduled'] ?? '#94a3b8'
  return (
    <button
      onClick={() => onTaskClick?.(task)}
      title={task.title}
      className="w-full text-left px-1.5 py-0.5 rounded text-[10px] truncate transition-opacity hover:opacity-70 mb-0.5"
      style={{ background: `${color}1a`, color, border: `1px solid ${color}2a` }}
    >
      {task.title}
    </button>
  )
}

export default function TaskCalendar({ onTaskClick }) {
  const [calView, setCalView] = useState('week')
  const [anchor, setAnchor] = useState(() => startOfWeek(new Date()))
  const [tasks, setTasks] = useState([])
  const [loading, setLoading] = useState(false)

  const loadTasks = useCallback(async () => {
    setLoading(true)
    try {
      const from = anchor.getTime()
      const to   = addDays(anchor, calView === 'week' ? 7 : 14).getTime()
      const { tasks: data } = await api.getCalendar({ from, to })
      setTasks(data)
    } catch { /* silent */ }
    finally { setLoading(false) }
  }, [anchor, calView])

  useEffect(() => { loadTasks() }, [loadTasks])

  const step    = calView === 'week' ? 7 : 14
  const today   = new Date().toDateString()
  const byDay   = groupByDay(tasks)
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(anchor, i))
  const agendaDays = Array.from({ length: step }, (_, i) => addDays(anchor, i))
    .filter((d) => byDay[d.toDateString()])

  return (
    <div className="flex flex-col flex-1 min-h-0 px-4 pb-4 overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-2 mb-4 flex-shrink-0">
        <button onClick={() => setAnchor((a) => addDays(a, -step))} className="btn p-1.5">
          <ChevronLeft size={14} />
        </button>
        <button onClick={() => setAnchor(startOfWeek(new Date()))}
          className="text-[12px] text-white/45 hover:text-white/70 px-2 py-1 rounded transition-colors">
          Today
        </button>
        <button onClick={() => setAnchor((a) => addDays(a, step))} className="btn p-1.5">
          <ChevronRight size={14} />
        </button>
        <span className="flex-1 text-[13px] text-white/50">
          {anchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </span>
        {/* View switcher */}
        <div className="flex items-center gap-0.5 rounded-lg p-0.5"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
          {['week', 'agenda'].map((v) => (
            <button key={v} onClick={() => setCalView(v)}
              className={`px-3 py-1 rounded-md text-[12px] font-medium capitalize transition-colors ${
                calView === v ? 'bg-white/[0.08] text-white' : 'text-white/40 hover:text-white/70'
              }`}>
              {v}
            </button>
          ))}
        </div>
      </div>

      {/* Week view: 7 equal columns */}
      {calView === 'week' && (
        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-7" style={{ gap: 1, background: 'rgba(255,255,255,0.04)' }}>
            {weekDays.map((day) => {
              const ds       = day.toDateString()
              const isToday  = ds === today
              const dayTasks = byDay[ds] ?? []
              return (
                <div key={ds} className="min-h-[130px] p-2" style={{ background: '#0b0e1a' }}>
                  <div className="text-center mb-2">
                    <div className="text-[10px] text-white/25">{DAY_LABELS[day.getDay()]}</div>
                    <div className={`text-[14px] font-medium ${isToday ? 'text-teal-400' : 'text-white/45'}`}>
                      {day.getDate()}
                    </div>
                  </div>
                  {dayTasks.map((t) => <TaskChip key={t.id} task={t} onTaskClick={onTaskClick} />)}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Agenda view */}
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
                <div className={`text-[12px] font-semibold mb-2 px-1 ${isToday ? 'text-teal-400' : 'text-white/35'}`}>
                  {isToday
                    ? 'Today'
                    : day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                </div>
                <div className="space-y-1.5">
                  {dayTasks.map((task) => {
                    const color = STATUS_COLOR[task.latestRun?.status ?? 'scheduled'] ?? '#94a3b8'
                    return (
                      <button
                        key={task.id}
                        onClick={() => onTaskClick?.(task)}
                        className="w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors hover:bg-white/[0.03]"
                        style={{ border: '1px solid rgba(255,255,255,0.06)' }}
                      >
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: color }} />
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] text-white/80">{task.title}</div>
                          {task.description && (
                            <div className="text-[11px] text-white/30 truncate">{task.description}</div>
                          )}
                        </div>
                        <span className="text-[11px] text-white/25 flex-shrink-0">
                          {new Date(task.nextRunAt).toLocaleTimeString('en-US', {
                            hour: 'numeric', minute: '2-digit',
                          })}
                        </span>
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
