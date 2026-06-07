// src/views/moneyFlow/MoneyGoalsLanding.jsx
// M8 — Goals landing at /money-flow/goals.
// One chart, vertical goal rows (no grid — anti-pattern #114), FlowAI chip.

import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'

// ── Formatting helpers ────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Module-scope constants ────────────────────────────────────────────────────

const TIME_RANGE_OPTIONS = [
  { value: 'month', label: 'This month'    },
  { value: '3mo',   label: '3 months'      },
  { value: '6mo',   label: '6 months'      },
  { value: 'full',  label: 'Full timeline' },
]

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

export default function MoneyGoalsLanding() {
  const navigate   = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  const goals      = onboarding?.goals ?? []

  const [timeRange, setTimeRange] = useState('month')

  // ── Chart buckets ─────────────────────────────────────────────────────────
  const chartBuckets = useMemo(() => {
    const sorted    = [...goals].sort((a, b) => (b.target || 0) - (a.target || 0))
    const main      = sorted.slice(0, 5)
    const rest      = sorted.slice(5)
    const restTotal = rest.reduce((s, g) => s + (g.target || 0), 0)
    const buckets   = main.map(g => ({
      id: g.id,
      label: g.label,
      value: Math.round(g.target || 0),
      deltaGood: true,
    }))
    if (restTotal > 0) buckets.push({ id: 'other', label: 'Other', value: Math.round(restTotal), deltaGood: true })
    return buckets.filter(b => b.value > 0)
  }, [goals])

  const totalTarget = useMemo(
    () => goals.reduce((s, g) => s + (g.target || 0), 0),
    [goals]
  )

  const anchorSubline = goals.length === 0
    ? 'Add goals in onboarding to start tracking'
    : `${goals.length} active goal${goals.length === 1 ? '' : 's'}  · ${fmtDollar(totalTarget)} combined`

  return (
    <MoneyLayout activeTab="overview">
      <PageHeader title="Goals" subtitle="Set targets, track monthly contributions, and stay on pace." />

      {/* Back nav */}
      <button
        className="flex items-center gap-1.5 text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors mb-4"
        onClick={() => navigate('/money-flow')}
      >
        ← Back to Money Flow
      </button>

      {/* Chart */}
      <div data-fm-feature="money-flow-goals-chart">
      <MoneyFlowChart
        anchor={{
          label: 'Goal targets',
          value: Math.round(totalTarget),
          subline: anchorSubline,
          valuePositive: true,
        }}
        buckets={chartBuckets}
        timeRange={timeRange}
        timeRangeOptions={TIME_RANGE_OPTIONS}
        onTimeRangeChange={setTimeRange}
      />
      </div>{/* /money-flow-goals-chart */}

      {/* Empty state */}
      {goals.length === 0 && (
        <div
          className="rounded-xl p-5 mt-4"
          style={{
            background: 'var(--color-bg-glass)',
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)]">
            No goals set yet. Update your onboarding profile to add goals.
          </p>
        </div>
      )}

      {/* Goal rows — vertical list, no grid */}
      <div data-fm-feature="money-flow-goals-list">
      {goals.map(goal => {
        const pillStyle = PRIORITY_STYLES[goal.priority] ?? PRIORITY_STYLES.low
        return (
          <div
            key={goal.id}
            className="rounded-xl px-4 py-3 mt-2 flex items-center justify-between cursor-pointer hover:border-white/15 transition-colors"
            style={{
              background: 'var(--color-bg-glass)',
              border: '1px solid rgba(255,255,255,0.08)',
            }}
            onClick={() => navigate(`/money-flow/goals/${goal.id}`)}
          >
            {/* Left: label + due date */}
            <div>
              <p className="text-sm font-medium text-[color:var(--color-text-primary)]">
                {goal.label}
              </p>
              {goal.dueDate && (
                <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">
                  Due {goal.dueDate}
                </p>
              )}
            </div>

            {/* Right: amounts + priority pill */}
            <div className="flex items-center gap-2 shrink-0 ml-3">
              <span className="text-xs text-[color:var(--color-text-secondary)]">
                {fmtDollar(goal.target)} target
                {goal.monthlyNeeded > 0 && ` · ${fmtDollar(goal.monthlyNeeded)}/mo`}
              </span>
              <span
                className="text-[10px] font-medium px-2 py-0.5 rounded-full"
                style={pillStyle}
              >
                {goal.priority ?? 'low'}
              </span>
            </div>
          </div>
        )
      })}
      </div>{/* /money-flow-goals-list */}

      {/* FlowAI chip — only when goals exist, max one chip per screen */}
      {goals.length > 0 && (
        <div className="mt-5">
          <button
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg transition-all"
            style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', color: '#fff', border: 'none' }}
            onClick={() =>
              openChatWithMessage(
                `I have ${goals.length} financial goals totalling ${fmtDollar(totalTarget)}. Help me prioritise them and build a monthly contribution plan.`
              )
            }
          >
            ✨ Ask FlowAI to prioritise my goals →
          </button>
        </div>
      )}
    </MoneyLayout>
  )
}
