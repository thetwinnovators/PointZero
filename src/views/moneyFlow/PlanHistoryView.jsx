// src/views/moneyFlow/PlanHistoryView.jsx
// A7 — Plan History view at /money-flow/plan/history.
// Displays a chronological list of all replans (newest first), with expandable
// cards showing item adds/removes/modifies and goal impacts.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  History, ChevronDown, ChevronRight, RefreshCw, ArrowLeft,
} from 'lucide-react'
import MoneyLayout from '../money/MoneyLayout.jsx'
import { useStoreSelector } from '../../store/useStore.js'

// ── Date formatter ────────────────────────────────────────────────────────────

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

// ── Empty state ───────────────────────────────────────────────────────────────

function EmptyState({ navigate }) {
  return (
    <div className="text-center py-12">
      <History
        size={32}
        className="mx-auto mb-4 opacity-30"
        style={{ color: '#a78bfa' }}
      />
      <p className="text-[color:var(--color-text-secondary)] mb-1">
        No plan updates yet
      </p>
      <p className="text-sm text-[color:var(--color-text-tertiary)]">
        Plan changes will appear here after your first monthly check-in.
      </p>
    </div>
  )
}

// ── Replan card (expandable accordion) ─────────────────────────────────────────

function ReplanCard({ replan }) {
  const [expanded, setExpanded] = useState(false)

  const totalChanges = (replan.itemsAdded?.length ?? 0)
    + (replan.itemsRemoved?.length ?? 0)
    + (replan.itemsModified?.length ?? 0)

  const decisionBadge = replan.userDecision === 'accepted'
    ? { label: 'Applied', color: '#2dd4bf', bg: 'rgba(45,212,191,0.10)' }
    : replan.userDecision === 'rejected'
      ? { label: 'Rejected', color: 'rgba(255,255,255,0.35)', bg: 'rgba(255,255,255,0.05)' }
      : { label: 'Pending', color: '#fde68a', bg: 'rgba(253,230,138,0.10)' }

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      {/* Header row */}
      <button
        type="button"
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-white/[0.02] transition-colors"
      >
        <RefreshCw
          size={14}
          style={{ color: '#a78bfa', flexShrink: 0 }}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-[color:var(--color-text-primary)]">
              {replan.trigger || 'Manual replan'}
            </span>
            <span
              className="text-[10px] px-1.5 py-0.5 rounded-full"
              style={{ background: decisionBadge.bg, color: decisionBadge.color }}
            >
              {decisionBadge.label}
            </span>
            <span
              className="text-[10px] px-1.5 py-0.5 rounded-full capitalize"
              style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.35)' }}
            >
              {replan.scope || 'partial'}
            </span>
          </div>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
            {fmtDate(replan.at)} · {totalChanges} change
            {totalChanges === 1 ? '' : 's'}
          </p>
        </div>
        {expanded
          ? (
            <ChevronDown
              size={14}
              style={{ color: 'rgba(255,255,255,0.25)', flexShrink: 0 }}
            />
          )
          : (
            <ChevronRight
              size={14}
              style={{ color: 'rgba(255,255,255,0.25)', flexShrink: 0 }}
            />
          )}
      </button>

      {/* Expanded body */}
      {expanded && (
        <div className="px-4 pb-4 pt-0 space-y-1.5 border-t border-white/[0.05]">
          {/* Items added */}
          {(replan.itemsAdded || []).map((item, i) => (
            <div key={`add-${i}`} className="flex items-center gap-2 text-xs">
              <span style={{ color: '#86efac' }}>+</span>
              <span style={{ color: 'rgba(255,255,255,0.65)' }}>
                {item.label}
              </span>
              {item.dollars > 0 && (
                <span
                  className="ml-auto"
                  style={{ color: 'rgba(255,255,255,0.30)' }}
                >
                  ${Math.round(item.dollars)}/mo
                </span>
              )}
            </div>
          ))}

          {/* Items removed */}
          {(replan.itemsRemoved || []).map((item, i) => (
            <div key={`rem-${i}`} className="flex items-center gap-2 text-xs">
              <span style={{ color: '#fca5a5' }}>−</span>
              <span
                style={{
                  color: 'rgba(255,255,255,0.40)',
                  textDecoration: 'line-through',
                }}
              >
                {item.label}
              </span>
            </div>
          ))}

          {/* Items modified */}
          {(replan.itemsModified || []).map((item, i) => (
            <div key={`mod-${i}`} className="flex items-center gap-2 text-xs">
              <span style={{ color: '#fde68a' }}>~</span>
              <span style={{ color: 'rgba(255,255,255,0.55)' }}>
                {item.label}
              </span>
              {item.before?.dollars !== item.after?.dollars && (
                <span
                  className="ml-auto"
                  style={{ color: 'rgba(255,255,255,0.30)' }}
                >
                  ${Math.round(item.before?.dollars ?? 0)} → $
                  {Math.round(item.after?.dollars ?? 0)}/mo
                </span>
              )}
            </div>
          ))}

          {/* Goal impacts */}
          {(replan.goalImpacts || []).map((impact, i) => (
            <div
              key={`goal-${i}`}
              className="flex items-center gap-2 text-xs mt-2 pt-2 border-t border-white/[0.05]"
            >
              <span style={{ color: '#2dd4bf' }}>→</span>
              <span style={{ color: 'rgba(255,255,255,0.55)' }}>
                {impact.label}:
                {' '}
                {impact.oldDate
                  ? new Date(impact.oldDate).toLocaleDateString('en-US', {
                    month: 'short',
                    year: 'numeric',
                  })
                  : '—'}
                {' '}
                →
                {' '}
                {impact.newDate
                  ? new Date(impact.newDate).toLocaleDateString('en-US', {
                    month: 'short',
                    year: 'numeric',
                  })
                  : '—'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Main view ─────────────────────────────────────────────────────────────────

export default function PlanHistoryView() {
  const navigate = useNavigate()
  const replans = useStoreSelector(s => s.moneyFlowReplans) || []
  const plan = useStoreSelector(s => s.moneyFlowAdvisorPlan)

  const sorted = [...replans].sort((a, b) =>
    (b.at || '').localeCompare(a.at || '')
  )

  return (
    <MoneyLayout activeTab="plan">
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/money-flow/plan')}
          className="btn text-xs flex items-center gap-1"
        >
          <ArrowLeft size={13} /> Back to plan
        </button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2.5">
            <History size={20} className="text-teal-400" /> Plan History
          </h1>
          {plan && (
            <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
              Current plan generated {fmtDate(plan.generatedAt)} · v
              {plan.generatorVersion}
            </p>
          )}
        </div>
      </div>

      {sorted.length === 0 ? (
        <EmptyState navigate={navigate} />
      ) : (
        <div className="space-y-3">
          {sorted.map(replan => (
            <ReplanCard key={replan.id} replan={replan} />
          ))}
        </div>
      )}
    </MoneyLayout>
  )
}
