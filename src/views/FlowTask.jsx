// src/views/FlowTask.jsx
import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ListTodo, CalendarDays, Sun, Plus, RefreshCw } from 'lucide-react'
import TaskInbox from '../components/flowtask/TaskInbox.jsx'
import TaskToday from '../components/flowtask/TaskToday.jsx'
import TaskDetail from '../components/flowtask/TaskDetail.jsx'
import TaskCalendar from '../components/flowtask/TaskCalendar.jsx'
import TaskEditor from '../components/flowtask/TaskEditor.jsx'
import * as api from '../flowtask/flowtaskApi.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'
import { showToast } from '../notifications/toastStore.js'

const VIEWS = [
  { id: 'today',    label: 'Today',     Icon: Sun          },
  { id: 'calendar', label: 'Calendar',  Icon: CalendarDays },
  { id: 'inbox',    label: 'All Tasks', Icon: ListTodo     },
]

// Format a Date to the value expected by <input type="datetime-local">
function toDateTimeLocal(date) {
  const d = new Date(date)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function FlowTask() {
  const [searchParams, setSearchParams] = useSearchParams()

  const [view,          setView]          = useState('today')
  const [tasks,         setTasks]         = useState([])
  const [loading,       setLoading]       = useState(false)
  const [selectedId,    setSelectedId]    = useState(null)
  const [editorOpen,    setEditorOpen]    = useState(false)
  const [editingTask,   setEditingTask]   = useState(null)
  // Pre-fill values when opening the editor from a calendar day click
  const [editorDefaults, setEditorDefaults] = useState(null)

  // Derive inbox tab from URL; default to 'all'
  const inboxTab = searchParams.get('tab') ?? 'all'
  function setInboxTab(tab) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', tab)
      return next
    }, { replace: true })
  }

  // Auto-select a task when navigated from a notification (?taskId=...)
  useEffect(() => {
    const id = searchParams.get('taskId')
    if (id) setSelectedId(id)
  }, [searchParams])

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const { tasks: data } = await api.getInbox({ tab: inboxTab })
      setTasks(data)
    } catch { /* daemon may be offline — fail silently */ }
    finally { setLoading(false) }
  }, [inboxTab])

  useEffect(() => { refresh() }, [refresh])

  async function handleRunNow(taskId) {
    try {
      await api.runNow(taskId)
      await refresh()
    } catch (err) {
      showToast({ severity: 'error', title: 'Run failed', body: err.message })
    }
  }

  async function handleToggleEnabled(task) {
    try {
      if (task.enabled) await api.disableTask(task.id)
      else await api.enableTask(task.id)
      await refresh()
    } catch (err) {
      showToast({ severity: 'error', title: 'Toggle failed', body: err?.message ?? 'Could not reach daemon' })
    }
  }

  async function handleSave(data) {
    try {
      if (editingTask) await api.updateTask(editingTask.id, data)
      else             await api.createTask(data)
      await refresh()
      setEditorOpen(false)
      setEditingTask(null)
      setEditorDefaults(null)
    } catch (err) {
      showToast({ severity: 'error', title: 'Save failed', body: err.message })
    }
  }

  // Called when the user clicks an empty future day on the calendar
  function handleDayClick(date) {
    // Default to 9:00 AM on the clicked day
    const d = new Date(date)
    d.setHours(9, 0, 0, 0)
    setEditingTask(null)
    setEditorDefaults({
      scheduleType: 'once',
      scheduledAt:  toDateTimeLocal(d),
    })
    setEditorOpen(true)
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left pane */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 flex-shrink-0">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">FlowTask</h1>
            <div className="flex items-center gap-0.5 rounded-lg p-0.5"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}>
              {VIEWS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => setView(id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[13px] font-medium transition-colors ${
                    view === id ? 'bg-white/[0.08] text-white' : 'text-white/40 hover:text-white/70'
                  }`}
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button onClick={refresh} disabled={loading} className="btn p-2" title="Refresh">
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={() => { setEditingTask(null); setEditorDefaults(null); setEditorOpen(true) }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium"
              style={{
                background: 'rgba(13,148,136,0.15)',
                border: '1px solid rgba(45,212,191,0.25)',
                color: 'var(--color-success)',
              }}
            >
              <Plus size={13} />
              New Task
            </button>
          </div>
        </div>

        {/* Daemon status */}
        <div className="px-6 flex-shrink-0">
          <DaemonStatusPill feature="FlowTask" />
        </div>

        {/* Content */}
        {view === 'today' ? (
          <TaskToday
            onRunNow={handleRunNow}
            onEdit={(task) => { setEditingTask(task); setEditorDefaults(null); setEditorOpen(true) }}
            onSelect={(id) => setSelectedId(selectedId === id ? null : id)}
            onRefresh={refresh}
          />
        ) : view === 'inbox' ? (
          <TaskInbox
            tasks={tasks}
            loading={loading}
            tab={inboxTab}
            onTabChange={(t) => { setInboxTab(t); setSelectedId(null); setTasks([]) }}
            selectedId={selectedId}
            onSelect={(id) => setSelectedId(selectedId === id ? null : id)}
            onRunNow={handleRunNow}
            onToggleEnabled={handleToggleEnabled}
          />
        ) : (
          <TaskCalendar
            onTaskClick={(task) => setSelectedId(task.id)}
            onDayClick={handleDayClick}
          />
        )}
      </div>

      {/* Right pane: detail panel */}
      {selectedId && (
        <TaskDetail
          taskId={selectedId}
          onClose={() => setSelectedId(null)}
          onEdit={(task) => { setEditingTask(task); setEditorDefaults(null); setEditorOpen(true) }}
          onRunNow={() => handleRunNow(selectedId)}
          onRefresh={refresh}
        />
      )}

      {/* Task editor modal */}
      {editorOpen && (
        <TaskEditor
          task={editingTask}
          defaults={editorDefaults}
          onSave={handleSave}
          onClose={() => { setEditorOpen(false); setEditingTask(null); setEditorDefaults(null) }}
        />
      )}
    </div>
  )
}
