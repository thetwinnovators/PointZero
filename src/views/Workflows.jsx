// src/views/Workflows.jsx
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Zap, Plus } from 'lucide-react'
import WorkflowsTab, { WorkflowDrawer } from './workflows/WorkflowsTab.jsx'
import WorkflowEditor from './workflows/WorkflowEditor.jsx'
import ScheduledTab from './workflows/ScheduledTab.jsx'
import WorkflowExecutionsTab from './workflows/WorkflowExecutionsTab.jsx'
import WorkflowRunModal from './workflows/WorkflowRunModal.jsx'
import { useMCPIntegrations } from '../mcp/hooks/useMCPIntegrations.js'
import { setWorkflowPin, getPinnedIds } from './workflows/workflowStorage.js'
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
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm shrink-0"
          >
            <Plus size={14} /> New workflow
          </button>
        </div>

        {/* Pill tab bar */}
        <div
          className="flex items-center gap-1 mb-6 p-1 rounded-lg w-fit"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-bg-glass-strong)' }}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => selectTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
                tab === t.id
                  ? 'bg-white/10 text-white/80'
                  : 'text-white/30 hover:text-white/50'
              }`}
            >
              {t.label}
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
