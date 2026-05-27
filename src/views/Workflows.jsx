// src/views/Workflows.jsx
import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Zap, Plus } from 'lucide-react'
import WorkflowsTab, { WorkflowDrawer } from './workflows/WorkflowsTab.jsx'
import WorkflowEditor from './workflows/WorkflowEditor.jsx'
import ScheduledTab from './workflows/ScheduledTab.jsx'
import WorkflowExecutionsTab from './workflows/WorkflowExecutionsTab.jsx'
import WorkflowRunModal from './workflows/WorkflowRunModal.jsx'
import { useMCPIntegrations } from '../mcp/hooks/useMCPIntegrations.js'
import { setWorkflowPin, getPinnedIds, pruneRemovedWorkflows } from './workflows/workflowStorage.js'
import DaemonStatusPill from '../components/DaemonStatusPill.jsx'

// ── tab config ─────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'workflows',  label: 'Workflows'  },
  { id: 'scheduled',  label: 'Scheduled'  },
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
    <div className="flex" style={{ minHeight: '100%' }}>
      {/* Left: page content */}
      <div className="flex-1 min-w-0 p-6">
        {/* Page header */}
        <div className="mb-6 flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
              <Zap size={20} className="text-[color:var(--color-creator)]" />
              Workflows
            </h1>
            <p className="text-[13px] text-white/45 mt-1">
              Reusable actions that make or save money. Powered by your connected tools.
            </p>
            <DaemonStatusPill feature="scheduling & workflow runs" />
          </div>
          <button
            onClick={openNew}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[rgba(217,70,239,0.18)] text-[#fae8ff] hover:bg-[rgba(217,70,239,0.28)] text-sm shrink-0 transition-colors"
          >
            <Plus size={14} /> New workflow
          </button>
        </div>

        {/* Tab bar */}
        <div className="flex border-b border-[color:var(--color-border-subtle)] mb-6">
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
        {tab === 'executions' && <WorkflowExecutionsTab />}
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
