// src/views/Workflows.jsx
import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Zap, Plus, CalendarDays } from 'lucide-react'
import WorkflowsTab, { WorkflowDrawer } from './workflows/WorkflowsTab.jsx'
import WorkflowEditor from './workflows/WorkflowEditor.jsx'
import ScheduledTab from './workflows/ScheduledTab.jsx'
import WorkflowExecutionsTab from './workflows/WorkflowExecutionsTab.jsx'
import WorkflowRunModal from './workflows/WorkflowRunModal.jsx'
import { useMCPIntegrations } from '../mcp/hooks/useMCPIntegrations.js'
import { setWorkflowPin, getPinnedIds, pruneRemovedWorkflows } from './workflows/workflowStorage.js'
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider.jsx'

// ── tab config ─────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'workflows',  label: 'Workflows'  },
  { id: 'scheduled',  label: 'Scheduled'  },
  { id: 'calendar',   label: 'Calendar'   },
  { id: 'executions', label: 'Executions' },
]

// ── Workflows page ─────────────────────────────────────────────────────────────

export default function Workflows() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') ?? 'workflows'

  const { integrations } = useMCPIntegrations()
  const [selectedWorkflow,  setSelectedWorkflow]  = useState(null)
  const [pinnedIds,         setPinnedIds]         = useState(() => getPinnedIds())
  const [runningWorkflow,   setRunningWorkflow]   = useState(null)
  const [editorOpen,        setEditorOpen]        = useState(false)
  const [editingWorkflow,   setEditingWorkflow]   = useState(null)

  usePublishFocus({
    type: 'workflow',
    id: selectedWorkflow?.id ?? null,
    label: selectedWorkflow?.label ?? selectedWorkflow?.name ?? null,
    snippet: (selectedWorkflow?.description ?? '').slice(0, 200) || null,
  }, [selectedWorkflow?.id])

  usePublishViewState({
    activeTab: tab,
    totalWorkflows: 0,  // not easily available without iterating — acceptable
  }, [tab])

  // One-time migration: remove stale localStorage entries for deleted workflows
  useEffect(() => { pruneRemovedWorkflows() }, [])

  function selectTab(id) {
    if (id !== tab) setSelectedWorkflow(null)
    setSearchParams({ tab: id }, { replace: true })
  }

  function openNew()  { setEditingWorkflow(null); setEditorOpen(true) }
  function openEdit(wf) { setEditingWorkflow(wf); setEditorOpen(true) }
  function handleSaved(savedWf) {
    // nothing needed — WorkflowsTab reads from workflowData.js static data currently
    // The editor creates/updates in the daemon; a page refresh picks up new workflows.
    // This is acceptable for v1 since system workflows dominate the list.
  }

  async function handlePin(id, pinned) {
    await setWorkflowPin(id, pinned)
    setPinnedIds(getPinnedIds())
    if (selectedWorkflow?.id === id) setSelectedWorkflow((wf) => wf ? { ...wf } : null)
  }

  return (
    <div className="flex min-h-full">
      {/* Left: page content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Page header */}
        <div className="px-6 pt-6 pb-3 flex-shrink-0 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
              <Zap size={20} className="text-[color:var(--color-creator)]" aria-hidden="true" />
              Workflows
            </h1>
            <p className="text-[13px] text-white/45 mt-1">
              Reusable actions that make or save money. Powered by your connected tools.
            </p>
          </div>
          <button
            onClick={openNew}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[rgba(217,70,239,0.18)] text-[#fae8ff] hover:bg-[rgba(217,70,239,0.28)] text-sm shrink-0 transition-colors"
          >
            <Plus size={14} aria-hidden="true" /> New workflow
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex gap-0 px-6 border-b border-[color:var(--color-border-subtle)] flex-shrink-0">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => selectTab(t.id)}
              className={`relative px-3 py-2 text-sm font-medium transition-colors ${
                tab === t.id ? 'text-white' : 'text-[color:var(--color-text-tertiary)] hover:text-white'
              }`}
            >
              {t.label}
              {tab === t.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-sm pointer-events-none"
                  style={{ background: 'linear-gradient(90deg, var(--color-topic), #6366f1)' }} />
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div
          className="flex-1 overflow-auto px-6 py-6"
          style={{ background: 'radial-gradient(ellipse 40% 25% at 50% 0%, rgba(217,70,239,0.06) 0%, transparent 70%)' }}
        >
          {tab === 'workflows'  && (
            <WorkflowsTab
              onWorkflowSelect={setSelectedWorkflow}
              pinnedIds={pinnedIds}
              onPin={handlePin}
              onRun={setRunningWorkflow}
              onEditWorkflow={openEdit}
            />
          )}
          {tab === 'scheduled'  && (
            <ScheduledTab
              onWorkflowSelect={setSelectedWorkflow}
            />
          )}
          {tab === 'calendar' && (
            <div className="flex flex-col items-center justify-center py-20 text-center gap-4">
              <div className="w-12 h-12 rounded-full bg-[color:var(--color-bg-glass-strong)] border border-[color:var(--color-border-default)] flex items-center justify-center">
                <CalendarDays size={20} className="text-[color:var(--color-text-tertiary)]" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white/80">Workflow Calendar</h3>
                <p className="text-sm text-[color:var(--color-text-tertiary)] mt-1 max-w-sm">
                  A calendar view of scheduled and upcoming workflow runs. Coming soon.
                </p>
              </div>
            </div>
          )}
          {tab === 'executions' && <WorkflowExecutionsTab />}
        </div>
      </div>

      {/* Right: copilot-style drawer — layout sibling, not overlay */}
      {selectedWorkflow && (
        <WorkflowDrawer
          workflow={selectedWorkflow}
          integrations={integrations}
          onClose={() => setSelectedWorkflow(null)}
          onPin={handlePin}
          isPinned={pinnedIds.includes(selectedWorkflow.id)}
          onRun={setRunningWorkflow}
        />
      )}

      {/* Run modal */}
      {runningWorkflow && (
        <WorkflowRunModal
          workflow={runningWorkflow}
          trigger={runningWorkflow.isRunnable ? 'Manual' : 'Simulated'}
          onClose={() => setRunningWorkflow(null)}
        />
      )}

      {/* WorkflowEditor slide-over */}
      {editorOpen && (
        <WorkflowEditor
          workflow={editingWorkflow}
          onClose={() => setEditorOpen(false)}
          onSaved={handleSaved}
        />
      )}
    </div>
  )
}
