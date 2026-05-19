// src/views/Workflows.jsx
import { lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Zap, Calendar } from 'lucide-react'
import WorkflowsTab from './workflows/WorkflowsTab.jsx'

const MCPExecutionLogPage = lazy(() => import('../mcp/pages/MCPExecutionLogPage.jsx'))
const MCPToolCatalogPage  = lazy(() => import('../mcp/pages/MCPToolCatalogPage.jsx'))
const MCPUseCasesPage     = lazy(() => import('../mcp/pages/MCPUseCasesPage.jsx'))

// ── tab config ─────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'workflows',  label: 'Workflows'  },
  { id: 'scheduled',  label: 'Scheduled'  },
  { id: 'executions', label: 'Executions' },
  { id: 'tools',      label: 'Tools'      },
  { id: 'use-cases',  label: 'Use Cases'  },
]

// ── Scheduled empty state ──────────────────────────────────────────────────────

function ScheduledEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center py-24 gap-3">
      <Calendar size={32} className="text-white/20" />
      <div className="text-white/60 font-medium">Scheduling coming soon</div>
      <div className="text-[13px] text-white/30">Schedule recurring workflows in Phase 4.</div>
    </div>
  )
}

// ── Workflows page ─────────────────────────────────────────────────────────────

export default function Workflows() {
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') ?? 'workflows'

  function selectTab(id) {
    setSearchParams({ tab: id }, { replace: true })
  }

  return (
    <div className="p-6">
      {/* Page header */}
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight inline-flex items-center gap-2.5">
          <Zap size={20} className="text-[color:var(--color-creator)]" />
          Workflows
        </h1>
        <p className="text-[13px] text-white/45 mt-1">
          Reusable actions that make or save money. Powered by your connected tools.
        </p>
      </div>

      {/* Pill tab bar */}
      <div
        className="flex items-center gap-1 mb-6 p-1 rounded-xl w-fit"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.06)' }}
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
      {tab === 'workflows'  && <WorkflowsTab />}
      {tab === 'scheduled'  && <ScheduledEmptyState />}
      {tab === 'executions' && (
        <Suspense fallback={null}>
          <MCPExecutionLogPage />
        </Suspense>
      )}
      {tab === 'tools' && (
        <Suspense fallback={null}>
          <MCPToolCatalogPage />
        </Suspense>
      )}
      {tab === 'use-cases' && (
        <Suspense fallback={null}>
          <MCPUseCasesPage />
        </Suspense>
      )}
    </div>
  )
}
