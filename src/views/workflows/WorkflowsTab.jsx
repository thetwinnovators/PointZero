// src/views/workflows/WorkflowsTab.jsx
import { useState } from 'react'
import {
  Play, Clock, CheckCircle2, AlertCircle, ChevronRight,
  Filter, Zap, TrendingUp, DollarSign, BarChart2,
  MessageSquare, FileText, Lightbulb, Calendar,
} from 'lucide-react'
import { WORKFLOWS } from './workflowData.js'

// ── helpers ────────────────────────────────────────────────────────────────────

function approvalChipStyle(approvalMode) {
  switch (approvalMode) {
    case 'Auto':              return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
    case 'Approval required': return 'bg-amber-500/10 text-amber-400 border-amber-500/20'
    case 'Read only':         return 'bg-sky-500/10 text-sky-400 border-sky-500/20'
    case 'Restricted':        return 'bg-red-500/10 text-red-400 border-red-500/20'
    default:                  return 'bg-white/5 text-white/40 border-white/10'
  }
}

function valueLevelStyle(valueLevel) {
  switch (valueLevel) {
    case 'High':   return 'bg-purple-500/10 text-purple-300/80 border-purple-500/20'
    case 'Medium': return 'bg-indigo-500/10 text-indigo-300/60 border-indigo-500/20'
    case 'Low':    return 'bg-white/5 text-white/30 border-white/10'
    default:       return 'bg-white/5 text-white/30 border-white/10'
  }
}

function riskLevelStyle(riskLevel) {
  switch (riskLevel) {
    case 'Low':    return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
    case 'Medium': return 'bg-amber-500/10 text-amber-400 border-amber-500/20'
    case 'High':   return 'bg-red-500/10 text-red-400 border-red-500/20'
    default:       return 'bg-white/5 text-white/30 border-white/10'
  }
}

// ── WorkflowRow ────────────────────────────────────────────────────────────────

function WorkflowRow({ workflow }) {
  function handleRun(e) {
    e.stopPropagation()
    console.log('run workflow', workflow.id)
  }

  return (
    <div className="flex items-center gap-4 px-4 py-3 border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors last:border-0">
      {/* Left: name + description */}
      <div className="flex-1 min-w-0">
        <div className="text-[13px] font-semibold text-white/85 truncate">{workflow.name}</div>
        <div className="text-[12px] text-white/40 truncate mt-0.5">{workflow.description}</div>
      </div>

      {/* Middle: chips */}
      <div className="hidden sm:flex items-center gap-1.5 flex-shrink-0 flex-wrap max-w-[320px]">
        <span className="text-[10px] px-1.5 py-0.5 rounded border bg-white/5 text-white/35 border-white/10">
          {workflow.category}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded border bg-white/5 text-white/35 border-white/10">
          {workflow.triggerType}
        </span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${approvalChipStyle(workflow.approvalMode)}`}>
          {workflow.approvalMode}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded border bg-white/5 text-white/35 border-white/10">
          {workflow.moneyImpactType}
        </span>
      </div>

      {/* Right: value badge + run + risk */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${valueLevelStyle(workflow.valueLevel)}`}>
          {workflow.valueLevel}
        </span>

        {workflow.isRunnable && (
          <button
            onClick={handleRun}
            className="p-1 rounded text-indigo-400 hover:bg-indigo-500/10 hover:text-indigo-300 transition-colors"
            title={`Run ${workflow.name}`}
          >
            <Play size={13} />
          </button>
        )}

        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${riskLevelStyle(workflow.riskLevel)}`}>
          {workflow.riskLevel}
        </span>
      </div>
    </div>
  )
}

// ── CategoryGroup ──────────────────────────────────────────────────────────────

function CategoryGroup({ category, workflows }) {
  return (
    <div
      className="mb-4 rounded-xl overflow-hidden"
      style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}
    >
      <div className="text-[10px] uppercase tracking-wide text-white/30 px-4 pt-4 pb-2">
        {category} <span className="text-white/20">({workflows.length})</span>
      </div>
      {workflows.map((wf) => (
        <WorkflowRow key={wf.id} workflow={wf} />
      ))}
    </div>
  )
}

// ── WorkflowsTab ───────────────────────────────────────────────────────────────

const ALL_CATEGORIES = [...new Set(WORKFLOWS.map((w) => w.category))]
const ALL_APPROVAL   = [...new Set(WORKFLOWS.map((w) => w.approvalMode))]
const ALL_TRIGGERS   = [...new Set(WORKFLOWS.map((w) => w.triggerType))]

function FilterButton({ label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${
        active
          ? 'bg-white/10 text-white/80 border-white/15'
          : 'bg-transparent text-white/35 border-white/8 hover:text-white/55 hover:border-white/15'
      }`}
    >
      {label}
    </button>
  )
}

export default function WorkflowsTab() {
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterApproval, setFilterApproval] = useState('all')
  const [filterTrigger,  setFilterTrigger]  = useState('all')

  const filtered = WORKFLOWS.filter((w) => {
    if (filterCategory !== 'all' && w.category    !== filterCategory) return false
    if (filterApproval  !== 'all' && w.approvalMode !== filterApproval)  return false
    if (filterTrigger   !== 'all' && w.triggerType  !== filterTrigger)   return false
    return true
  })

  const runnableCount  = filtered.filter((w) => w.isRunnable).length
  const scheduledCount = filtered.filter((w) => w.triggerType === 'Scheduled').length

  // Group by category preserving insertion order
  const grouped = filtered.reduce((acc, wf) => {
    if (!acc[wf.category]) acc[wf.category] = []
    acc[wf.category].push(wf)
    return acc
  }, {})

  return (
    <div>
      {/* Summary bar */}
      <div className="flex items-center gap-4 mb-4 text-[11px] text-white/30">
        <span>{filtered.length} workflow{filtered.length !== 1 ? 's' : ''}</span>
        <span className="text-white/15">·</span>
        <span>{runnableCount} runnable</span>
        <span className="text-white/15">·</span>
        <span>{scheduledCount} scheduled</span>
      </div>

      {/* Filter row */}
      <div className="flex items-center gap-2 flex-wrap mb-5">
        <span className="text-[10px] text-white/25 flex-shrink-0 flex items-center gap-1">
          <Filter size={10} /> Filters
        </span>

        {/* Category */}
        <FilterButton
          label="All Categories"
          active={filterCategory === 'all'}
          onClick={() => setFilterCategory('all')}
        />
        {ALL_CATEGORIES.map((cat) => (
          <FilterButton
            key={cat}
            label={cat}
            active={filterCategory === cat}
            onClick={() => setFilterCategory(cat)}
          />
        ))}

        <span className="text-white/10">|</span>

        {/* Approval */}
        <FilterButton
          label="All Approval"
          active={filterApproval === 'all'}
          onClick={() => setFilterApproval('all')}
        />
        {ALL_APPROVAL.map((a) => (
          <FilterButton
            key={a}
            label={a}
            active={filterApproval === a}
            onClick={() => setFilterApproval(a)}
          />
        ))}

        <span className="text-white/10">|</span>

        {/* Trigger */}
        <FilterButton
          label="All Triggers"
          active={filterTrigger === 'all'}
          onClick={() => setFilterTrigger('all')}
        />
        {ALL_TRIGGERS.map((t) => (
          <FilterButton
            key={t}
            label={t}
            active={filterTrigger === t}
            onClick={() => setFilterTrigger(t)}
          />
        ))}
      </div>

      {/* Grouped workflow list */}
      {Object.entries(grouped).map(([category, workflows]) => (
        <CategoryGroup key={category} category={category} workflows={workflows} />
      ))}

      {filtered.length === 0 && (
        <div className="text-center py-16 text-white/25 text-sm">
          No workflows match the selected filters.
        </div>
      )}
    </div>
  )
}
