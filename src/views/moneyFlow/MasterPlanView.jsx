// src/views/moneyFlow/MasterPlanView.jsx
// A3 — Master Plan Checklist at /money-flow/plan.
// Renders plan items grouped by kind, collapsible sections, item drawer with
// status actions. All mutations go through updateMoneyFlowPlanItem (anti-pattern
// #126: no silent mutations — every status change is an explicit user action).

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ListChecks, ChevronRight, ChevronDown, Circle,
  CheckCircle2, Clock, AlertTriangle, RefreshCw,
  RotateCcw, X, Info,
} from 'lucide-react'
import MoneyLayout from '../money/MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (!n) return '$0'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Math.round(n))
}

function fmtDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch { return iso }
}

// ── Status icon ───────────────────────────────────────────────────────────────

function StatusIcon({ status, size = 16 }) {
  switch (status) {
    case 'done':
      return <CheckCircle2 size={size} style={{ color: '#2dd4bf' }} />
    case 'in_progress':
      return <Clock size={size} style={{ color: '#a78bfa' }} />
    case 'skipped':
      return <X size={size} style={{ color: 'rgba(255,255,255,0.3)' }} />
    case 'replanned':
      return <RotateCcw size={size} style={{ color: 'rgba(255,255,255,0.3)' }} />
    default:
      return <Circle size={size} style={{ color: 'rgba(255,255,255,0.25)' }} />
  }
}

// ── Plan item row ─────────────────────────────────────────────────────────────

function PlanItemRow({ item, onOpen }) {
  const isPast = item.status !== 'done' && new Date(item.dueDate) < new Date()
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-left transition-colors hover:bg-white/[0.04]"
      style={{
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.06)',
        borderLeft: isPast ? '3px solid rgba(248,113,113,0.5)' : undefined,
        opacity:
          item.status === 'replanned' || item.status === 'skipped' ? 0.45 : 1,
      }}
    >
      <StatusIcon status={item.status} />
      <span className="flex-1 text-sm text-[color:var(--color-text-primary)] leading-snug">
        {item.label}
        {item.recurrence === 'monthly' && (
          <span className="ml-1.5 text-[10px] text-[color:var(--color-text-tertiary)] font-normal">
            recurring
          </span>
        )}
      </span>
      {item.dollars > 0 && (
        <span className="text-xs text-[color:var(--color-text-secondary)] flex-shrink-0">
          {fmtDollar(item.dollars)}/mo
        </span>
      )}
      <span className="text-[10px] text-[color:var(--color-text-tertiary)] flex-shrink-0 hidden sm:block">
        {fmtDate(item.dueDate)}
      </span>
      <ChevronRight size={14} style={{ color: 'rgba(255,255,255,0.25)', flexShrink: 0 }} />
    </button>
  )
}

// ── Group section ─────────────────────────────────────────────────────────────

function GroupSection({ title, items, onOpen }) {
  const [collapsed, setCollapsed] = useState(false)
  if (!items.length) return null
  return (
    <div className="mb-6">
      <button
        type="button"
        onClick={() => setCollapsed(v => !v)}
        className="flex items-center gap-2 mb-2 text-[11px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] w-full text-left"
      >
        {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        {title}
        <span className="ml-1 text-[color:var(--color-text-tertiary)] opacity-60">
          {items.filter(i => i.status === 'done').length}/{items.length}
        </span>
      </button>
      {!collapsed && (
        <div className="space-y-1.5">
          {items.map(item => (
            <PlanItemRow key={item.id} item={item} onOpen={onOpen} />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Item drawer ───────────────────────────────────────────────────────────────

function ItemDrawer({ item, onClose, onUpdate }) {
  if (!item) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)' }}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl p-6"
        style={{
          background: 'rgba(15,8,30,0.97)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.70)',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-4">
          <StatusIcon status={item.status} size={18} />
          <button
            onClick={onClose}
            className="text-white/30 hover:text-white/70 transition-colors ml-auto"
          >
            <X size={16} />
          </button>
        </div>

        <h2 className="text-[17px] font-semibold text-white/90 mb-1 leading-snug">
          {item.label}
        </h2>

        {item.rationale && (
          <div
            className="flex items-start gap-2 mt-4 mb-4 rounded-xl p-3"
            style={{
              background: 'rgba(45,212,191,0.07)',
              border: '1px solid rgba(45,212,191,0.18)',
            }}
          >
            <Info size={14} style={{ color: '#2dd4bf', flexShrink: 0, marginTop: 1 }} />
            <p className="text-sm text-white/70 leading-relaxed">{item.rationale}</p>
          </div>
        )}

        <div className="space-y-1.5 text-xs text-white/40 mb-6">
          {item.dollars > 0 && (
            <p>
              {fmtDollar(item.dollars)}/month{item.recurrence ? ` — ${item.recurrence}` : ''}
            </p>
          )}
          {item.dueDate && <p>Due {fmtDate(item.dueDate)}</p>}
          {Array.isArray(item.dependsOn) && item.dependsOn.length > 0 && (
            <p>
              Unlocks after {item.dependsOn.length} other item
              {item.dependsOn.length === 1 ? '' : 's'} complete
            </p>
          )}
          {item.completedAt && <p>Completed {fmtDate(item.completedAt)}</p>}
        </div>

        <div className="flex flex-wrap gap-2">
          {item.status !== 'done' && (
            <button
              onClick={() => {
                onUpdate(item.id, { status: 'done', completedAt: new Date().toISOString() })
                onClose()
              }}
              className="btn btn-teal text-sm flex-1 justify-center"
            >
              <CheckCircle2 size={14} /> Mark done
            </button>
          )}
          {item.status === 'pending' && (
            <button
              onClick={() => {
                onUpdate(item.id, { status: 'in_progress' })
                onClose()
              }}
              className="btn text-sm"
            >
              Set in progress
            </button>
          )}
          {item.status !== 'skipped' && item.status !== 'done' && (
            <button
              onClick={() => {
                onUpdate(item.id, { status: 'skipped' })
                onClose()
              }}
              className="btn text-sm"
            >
              Skip
            </button>
          )}
          {(item.status === 'skipped' || item.status === 'done') && (
            <button
              onClick={() => {
                onUpdate(item.id, { status: 'pending', completedAt: null })
                onClose()
              }}
              className="btn text-sm"
            >
              <RotateCcw size={13} /> Undo
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Main view ─────────────────────────────────────────────────────────────────

export default function MasterPlanView() {
  const navigate = useNavigate()
  const plan = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const { updateMoneyFlowPlanItem } = useStoreActions()
  const [openItem, setOpenItem] = useState(null)

  const items = plan?.items ?? []

  const grouped = {
    foundation: items.filter(i => i.kind === 'foundation'),
    debt:       items.filter(i => i.kind === 'debt'),
    goal:       items.filter(i => i.kind === 'goal'),
    invest:     items.filter(i => i.kind === 'invest'),
  }

  return (
    <MoneyLayout activeTab="plan">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
            <ListChecks size={20} className="text-teal-400" /> Your Master Plan
          </h1>
          {plan && (
            <p className="text-xs text-[color:var(--color-text-tertiary)] mt-1">
              Last updated {fmtDate(plan.generatedAt)}
            </p>
          )}
        </div>
        <button
          onClick={() => navigate('/money-flow/plan/history')}
          className="btn text-xs"
        >
          Plan history
        </button>
      </div>

      {/* Progress bar */}
      {plan && (
        <div
          className="mb-6 rounded-xl p-4"
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.07)',
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-[color:var(--color-text-secondary)]">
              Overall progress
            </span>
            <span className="text-sm font-medium text-[color:var(--color-text-primary)]">
              {plan.progress.doneItems}/{plan.progress.totalItems} done
            </span>
          </div>
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ background: 'rgba(255,255,255,0.08)' }}
          >
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${plan.progress.onTrackPercent}%`,
                background: 'linear-gradient(90deg, #2dd4bf, #a78bfa)',
              }}
            />
          </div>
        </div>
      )}

      {/* No-plan empty state */}
      {!plan && (
        <div className="text-center py-12">
          <ListChecks
            size={32}
            className="mx-auto mb-4 opacity-30"
            style={{ color: '#2dd4bf' }}
          />
          <p className="text-[color:var(--color-text-secondary)] mb-2">No plan yet</p>
          <p className="text-sm text-[color:var(--color-text-tertiary)] mb-5">
            Complete the Goal Planner to generate your personalised checklist.
          </p>
          <button
            onClick={() => navigate('/money-flow/goals/new')}
            className="btn btn-magenta"
          >
            Set my goals →
          </button>
        </div>
      )}

      {/* Group sections */}
      {plan && (
        <>
          <GroupSection title="Foundation" items={grouped.foundation} onOpen={setOpenItem} />
          <GroupSection title="Debt Payoff" items={grouped.debt}       onOpen={setOpenItem} />
          <GroupSection title="Goals"       items={grouped.goal}       onOpen={setOpenItem} />
          <GroupSection title="Investing"   items={grouped.invest}     onOpen={setOpenItem} />
        </>
      )}

      {/* Item drawer */}
      {openItem && (
        <ItemDrawer
          item={openItem}
          onClose={() => setOpenItem(null)}
          onUpdate={(id, patch) => {
            updateMoneyFlowPlanItem(id, patch)
            // Keep openItem in sync so the drawer reflects new status immediately
            setOpenItem(prev => prev ? { ...prev, ...patch } : null)
          }}
        />
      )}
    </MoneyLayout>
  )
}
