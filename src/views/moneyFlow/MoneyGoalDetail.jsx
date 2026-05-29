// src/views/moneyFlow/MoneyGoalDetail.jsx
// M8 — Goal detail at /money-flow/goals/:id.
// Progress bar, projection card, action row.

import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

function addMonths(date, n) {
  const d = new Date(date)
  d.setMonth(d.getMonth() + n)
  return d
}

function fmtDate(date) {
  if (!date) return '—'
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

// ── Priority pill styles ──────────────────────────────────────────────────────

const PRIORITY_STYLES = {
  high: {
    background: 'rgba(248,113,113,0.15)',
    color: '#f87171',
    border: '1px solid rgba(248,113,113,0.3)',
  },
  medium: {
    background: 'rgba(251,191,36,0.15)',
    color: '#fbbf24',
    border: '1px solid rgba(251,191,36,0.3)',
  },
  low: {
    background: 'rgba(45,212,191,0.12)',
    color: '#2dd4bf',
    border: '1px solid rgba(45,212,191,0.25)',
  },
}

// ── Main component ────────────────────────────────────────────────────────────

export default function MoneyGoalDetail() {
  const navigate   = useNavigate()
  const { id }     = useParams()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const goals      = onboarding?.goals ?? []
  const goal       = goals.find(g => g.id === id)

  // ── Projection calculations ───────────────────────────────────────────────
  const { monthsNeeded, projDate, monthsBump } = useMemo(() => {
    if (!goal || !(goal.monthlyNeeded > 0) || !(goal.target > 0)) {
      return { monthsNeeded: null, projDate: null, monthsBump: null }
    }
    const mn = Math.ceil(goal.target / goal.monthlyNeeded)
    const pd = addMonths(new Date(), mn)
    const mb = Math.ceil(goal.target / (goal.monthlyNeeded + 50))
    return { monthsNeeded: mn, projDate: pd, monthsBump: mb }
  }, [goal])

  // ── Goal not found ────────────────────────────────────────────────────────
  if (!goal) {
    return (
      <MoneyLayout activeTab="overview">
        <button
          className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
          onClick={() => navigate('/money-flow/goals')}
        >
          ← Back to Goals
        </button>
        <div
          className="rounded-xl p-5 mt-4"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            Goal not found. It may have been removed from your onboarding profile.
          </p>
          <button
            className="btn btn-primary text-xs mt-3"
            onClick={() => navigate('/money-flow/goals')}
          >
            Back to Goals
          </button>
        </div>
      </MoneyLayout>
    )
  }

  const pillStyle = PRIORITY_STYLES[goal.priority] ?? PRIORITY_STYLES.low

  return (
    <MoneyLayout activeTab="overview">
      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow/goals')}
      >
        ← Back to Goals
      </button>

      {/* Goal header */}
      <div className="flex items-center gap-2 mb-1">
        <h2 className="text-lg font-semibold text-[color:var(--color-text-primary)]">
          {goal.label}
        </h2>
        <span
          className="text-[10px] font-medium px-2 py-0.5 rounded-full"
          style={pillStyle}
        >
          {goal.priority ?? 'low'}
        </span>
      </div>
      {goal.dueDate && (
        <p className="text-xs text-[color:var(--color-text-tertiary)] mb-2">
          Target date: {goal.dueDate}
        </p>
      )}

      {/* Progress section */}
      <div
        className="rounded-xl p-4 mt-4"
        style={{
          background: 'var(--color-bg-glass)',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-3">
          Progress
        </p>

        {/* Progress bar (0% — saved amount not tracked) */}
        <div className="flex justify-between text-xs mb-1">
          <span className="text-[color:var(--color-text-secondary)]">$0 saved</span>
          <span className="text-[color:var(--color-text-secondary)]">Target: {fmtDollar(goal.target)}</span>
        </div>
        <div
          className="h-2 rounded-full overflow-hidden"
          style={{ background: 'rgba(255,255,255,0.08)' }}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: '0%',
              background: 'linear-gradient(to right, rgba(20,184,166,0.8), rgba(20,184,166,0.5))',
            }}
          />
        </div>
        <p className="text-[11px] mt-2 text-[color:var(--color-text-tertiary)]">
          Link a savings account or log contributions to track progress here.
        </p>
      </div>

      {/* Projection card — only when monthlyNeeded is set */}
      {goal.monthlyNeeded > 0 && (
        <div
          className="rounded-xl p-4 mt-4"
          style={{
            background: 'rgba(168,85,247,0.08)',
            border: '1px solid rgba(168,85,247,0.25)',
          }}
        >
          <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-3">
            FlowAI says:
          </p>
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            At{' '}
            <span className="font-medium text-[color:var(--color-text-primary)]">
              {fmtDollar(goal.monthlyNeeded)}/mo
            </span>
            , you'll hit{' '}
            <span className="font-medium text-[color:var(--color-text-primary)]">
              {goal.label}
            </span>{' '}
            by{' '}
            <span className="font-medium text-[color:var(--color-text-primary)]">
              {fmtDate(projDate)}
            </span>
            .
          </p>
          {/* Bump hint — only show if it saves at least 1 month */}
          {monthsBump != null && monthsNeeded != null && monthsBump < monthsNeeded && (
            <p className="text-sm text-[color:var(--color-text-secondary)] mt-2">
              Bump to{' '}
              <span className="font-medium text-[color:var(--color-text-primary)]">
                {fmtDollar(goal.monthlyNeeded + 50)}/mo
              </span>{' '}
              and you'll hit it{' '}
              <span className="font-medium text-[color:var(--color-text-primary)]">
                {monthsNeeded - monthsBump} month{monthsNeeded - monthsBump === 1 ? '' : 's'} sooner
              </span>
              .
            </p>
          )}
        </div>
      )}

      {/* Action row */}
      <div className="mt-5 flex gap-3">
        <button
          className="btn btn-primary text-xs"
          onClick={() =>
            openChatWithMessage(
              `I'm working on my "${goal.label}" goal — target ${fmtDollar(goal.target)} by ${goal.dueDate ?? 'no date'}. My current monthly contribution is ${fmtDollar(goal.monthlyNeeded)}. Help me adjust my auto-save plan.`
            )
          }
        >
          Adjust auto-save
        </button>
        <button
          className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors ml-auto"
          onClick={() =>
            openChatWithMessage(
              `Tell me more about the best savings strategies for my "${goal.label}" goal (target: ${fmtDollar(goal.target)}).`
            )
          }
        >
          ✨ Ask FlowAI →
        </button>
      </div>
    </MoneyLayout>
  )
}
