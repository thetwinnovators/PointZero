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
import { Button } from '../components/ui/Button.jsx'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'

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

  usePublishFocus({
    type: selectedId ? 'task' : null,
    id: selectedId ?? null,
    label: null,  // task label not readily available at this level
    snippet: null,
  }, [selectedId])

  usePublishViewState({}, [])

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
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden"
        style={{ background: 'radial-gradient(ellipse 60% 25% at 50% 0%, rgba(20,184,166,0.07) 0%, transparent 70%)' }}>
        {/* Header */}
        <div className="px-6 pt-6 pb-3 flex-shrink-0 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
              <ListTodo size={20} className="text-[color:var(--color-topic)] flex-shrink-0" aria-hidden="true" />
              Flow Task
            </h1>
            <p className="text-sm text-[color:var(--color-text-secondary)] mt-1">
              Schedule tasks and run workflows on autopilot.
            </p>
            <DaemonStatusPill feature="FlowTask" />
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={refresh} disabled={loading} title="Refresh" />
            <button
              onClick={() => { setEditingTask(null); setEditorDefaults(null); setEditorOpen(true) }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[13px] font-medium"
              style={{
                background: 'rgba(13,148,136,0.15)',
                border: '1px solid rgba(45,212,191,0.25)',
                color: 'var(--color-success)',
              }}
            >
              <Plus size={13} aria-hidden="true" />
              New Task
            </button>
          </div>
        </div>

        {/* Tab bar */}
        <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              onClick={() => setView(v.id)}
              className={`relative px-3 py-2 text-sm font-medium transition-colors ${
                view === v.id ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
              }`}
            >
              {v.label}
              {view === v.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                  style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
              )}
            </button>
          ))}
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
            onCreateTask={() => { setEditingTask(null); setEditorDefaults(null); setEditorOpen(true) }}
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
