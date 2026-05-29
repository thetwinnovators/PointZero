// src/views/moneyFlow/MoneyFlowLanding.jsx
// M4 — Weekly Budget landing page for /money-flow (post-onboarding).
// Spec §2.1 and §4: one chart + three action buttons, no card grid, no above-fold banner.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TrendingUp, CreditCard, Target, Settings } from 'lucide-react'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'

// ── Formatting helpers ─────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Time-range options ─────────────────────────────────────────────────────────

const TIME_RANGE_OPTIONS = [
  { value: 'this-week', label: 'This week' },
  { value: 'last-week', label: 'Last week' },
  { value: 'month',     label: 'This month' },
]

// ── Log Spend inline modal ─────────────────────────────────────────────────────

const SPEND_CATEGORIES = [
  'Groceries', 'Bills', 'Fun', 'Transport', 'Health',
  'Dining', 'Shopping', 'Other',
]

function LogSpendModal({ onClose }) {
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('Groceries')
  const [merchant, setMerchant] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))

  const handleSubmit = (e) => {
    e.preventDefault()
    // Placeholder — transaction log shipping in a later milestone.
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
      onClick={onClose}
    >
      <div
        className="rounded-2xl p-6 w-full max-w-sm"
        style={{
          background: 'var(--color-bg-glass-strong)',
          border: '1px solid rgba(255,255,255,0.10)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
        }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-sm font-semibold text-[color:var(--color-text-primary)] uppercase tracking-widest">
            Log Spend
          </h2>
          <button
            onClick={onClose}
            className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors text-lg leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Amount */}
          <div>
            <label className="block text-xs text-[color:var(--color-text-tertiary)] mb-1.5 uppercase tracking-widest">
              Amount
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--color-text-tertiary)] text-sm pointer-events-none">$</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder="0.00"
                className="glass-input w-full pl-7"
                autoFocus
                required
              />
            </div>
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs text-[color:var(--color-text-tertiary)] mb-1.5 uppercase tracking-widest">
              Category
            </label>
            <select
              value={category}
              onChange={e => setCategory(e.target.value)}
              className="glass-input w-full"
            >
              {SPEND_CATEGORIES.map(c => (
                <option key={c} value={c} style={{ background: '#1a1c2e' }}>{c}</option>
              ))}
            </select>
          </div>

          {/* Merchant */}
          <div>
            <label className="block text-xs text-[color:var(--color-text-tertiary)] mb-1.5 uppercase tracking-widest">
              Merchant
            </label>
            <input
              type="text"
              value={merchant}
              onChange={e => setMerchant(e.target.value)}
              placeholder="e.g. Sainsbury's"
              className="glass-input w-full"
            />
          </div>

          {/* Date */}
          <div>
            <label className="block text-xs text-[color:var(--color-text-tertiary)] mb-1.5 uppercase tracking-widest">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={e => setDate(e.target.value)}
              className="glass-input w-full"
            />
          </div>

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="btn flex-1 justify-center">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary flex-1 justify-center">
              Log
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Bucket drill panel ─────────────────────────────────────────────────────────

function BucketDrill({ selectedBucket, weeklyBuckets, bills }) {
  if (!selectedBucket) return null

  const bucket = weeklyBuckets.find(b => b.id === selectedBucket)
  const bucketLabel = bucket?.label ?? selectedBucket

  let content
  if (selectedBucket === 'bills') {
    content = (
      <div className="space-y-1.5">
        {(bills || []).length === 0 ? (
          <p className="text-xs text-[color:var(--color-text-tertiary)]">No bills recorded in onboarding.</p>
        ) : (
          bills.map((b) => (
            <div key={b.id} className="flex items-center justify-between text-xs">
              <span className="text-[color:var(--color-text-secondary)]">{b.label || 'Bill'}</span>
              <span className="text-[color:var(--color-text-primary)] font-medium">
                ${Number(b.amount || 0).toFixed(0)}{b.dueDay && b.dueDay !== 'varies' ? ` — due day ${b.dueDay}` : ''}
              </span>
            </div>
          ))
        )}
      </div>
    )
  } else if (selectedBucket === 'saved') {
    content = (
      <p className="text-xs text-[color:var(--color-text-secondary)]">
        Goals view coming soon — see{' '}
        <a href="/money-flow/goals" className="text-[#2dd4bf] hover:opacity-80 transition-opacity">/money-flow/goals</a>
      </p>
    )
  } else if (selectedBucket === 'invested') {
    content = (
      <p className="text-xs text-[color:var(--color-text-secondary)]">
        401(k) Planner — see{' '}
        <a href="/money-flow/401k" className="text-[#2dd4bf] hover:opacity-80 transition-opacity">/money-flow/401k</a>
      </p>
    )
  } else {
    content = (
      <p className="text-xs text-[color:var(--color-text-secondary)]">
        Log spend to track <strong className="text-[color:var(--color-text-primary)]">{bucketLabel}</strong> transactions
      </p>
    )
  }

  return (
    <div
      className="rounded-xl px-4 py-3 mt-3"
      style={{
        background: 'rgba(255,255,255,0.04)',
        border: '1px solid rgba(255,255,255,0.07)',
        backdropFilter: 'blur(8px)',
      }}
    >
      <p className="text-[10px] uppercase tracking-widest text-[color:var(--color-text-tertiary)] mb-2">
        {bucketLabel}
      </p>
      {content}
    </div>
  )
}

// ── Daily check-in chip — §10.2 ───────────────────────────────────────────────

function DailyCheckin({ onboarding }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('flowmap-mf-checkin') ?? '{}')
      const today = new Date().toISOString().slice(0, 10)
      return stored.dismissedDate === today
    } catch {
      return false
    }
  })

  const handleDismiss = () => {
    const today = new Date().toISOString().slice(0, 10)
    try {
      localStorage.setItem('flowmap-mf-checkin', JSON.stringify({ dismissedDate: today }))
    } catch { /* quota exceeded — dismiss in-memory only */ }
    setDismissed(true)
  }

  // Don't show before onboarding is complete
  if (!onboarding?.completedAt || dismissed) return null

  // Compute insight
  const debts    = onboarding.debts ?? []
  const goals    = onboarding.goals ?? []
  const fourOhOneK = onboarding.retirement?.fourOhOneK ?? {}

  let insight = ''

  if (debts.length > 0) {
    const totalDebt = debts.reduce((s, d) => s + (Number(d.balance) || 0), 0)
    const s = debts.length === 1 ? '' : 's'
    insight = `${debts.length} debt${s} totalling ${fmtDollar(totalDebt)} — Debt Eliminator shows your fastest payoff path.`
  } else if (fourOhOneK.enabled && fourOhOneK.contribPct != null) {
    const matchFormula = fourOhOneK.matchFormula ?? ''
    const m = matchFormula.match(/(\d+(?:\.\d+)?)\s*%.*?(\d+(?:\.\d+)?)\s*%/)
    const matchCapPct = m ? parseFloat(m[2]) : 3
    if (Number(fourOhOneK.contribPct) < matchCapPct) {
      const annualSalary = annualizeIncome(
        Number(onboarding.income?.net ?? 0),
        onboarding.income?.frequency ?? 'biweekly',
      )
      const matchRate = m ? parseFloat(m[1]) : 100
      const leavingOnTable = (annualSalary * (matchCapPct / 100)) * (matchRate / 100) - (annualSalary * (Number(fourOhOneK.contribPct) / 100)) * (matchRate / 100)
      if (leavingOnTable > 0) {
        insight = `You're contributing ${fourOhOneK.contribPct}% but your match cap is ${matchCapPct}% — ${fmtDollar(leavingOnTable)}/year left on the table.`
      }
    }
  }

  if (!insight && goals.length > 0) {
    const totalMonthlyNeeded = goals.reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)
    const s = goals.length === 1 ? '' : 's'
    insight = `${goals.length} goal${s} need${goals.length === 1 ? 's' : ''} ${fmtDollar(totalMonthlyNeeded)}/month combined. Your Goals tracker is ready.`
  }

  if (!insight) {
    insight = 'Money Flow is ready. Check your weekly plan to stay on track.'
  }

  return (
    <div
      className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
      style={{
        background: 'rgba(168,85,247,0.08)',
        border: '1px solid rgba(168,85,247,0.25)',
      }}
    >
      <div className="flex items-start gap-2 flex-1 min-w-0">
        <span style={{ fontSize: 13, flexShrink: 0 }}>⚡</span>
        <div>
          <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">FlowAI daily check-in</p>
          <p className="text-sm text-[color:var(--color-text-secondary)]">{insight}</p>
        </div>
      </div>
      <button
        onClick={handleDismiss}
        aria-label="Dismiss daily check-in"
        className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors flex-shrink-0"
        style={{ fontSize: 16, lineHeight: 1, marginTop: 1 }}
      >
        ×
      </button>
    </div>
  )
}

// ── Main landing ───────────────────────────────────────────────────────────────

// ── Sub-tools quick-access ─────────────────────────────────────────────────────

const SUB_TOOLS = [
  { label: '401(k) Planner', path: '/money-flow/401k',  Icon: TrendingUp  },
  { label: 'Debt Eliminator', path: '/money-flow/debt', Icon: CreditCard  },
  { label: 'Goals',          path: '/money-flow/goals', Icon: Target       },
  { label: 'Edit Profile',   path: '/money-flow/settings', Icon: Settings  },
]

// ── Main landing ───────────────────────────────────────────────────────────────

export default function MoneyFlowLanding() {
  const navigate = useNavigate()
  const onboarding    = useStoreSelector(s => s.moneyFlowOnboarding)
  const moneyFlowPlan = useStoreSelector(s => s.moneyFlowPlan)

  const [selectedBucket, setSelectedBucket] = useState(null)
  const [timeRange, setTimeRange] = useState('this-week')
  const [showLogSpend, setShowLogSpend] = useState(false)

  // ── §4.1 Formula ────────────────────────────────────────────────────────────
  const monthlyNetIncome = annualizeIncome(
    Number(onboarding?.income?.net ?? 0),
    onboarding?.income?.frequency ?? 'monthly',
  ) / 12

  const totalFixedBills = (onboarding?.bills ?? []).reduce(
    (sum, b) => sum + (Number(b.amount) || 0),
    0,
  )

  const weeklyBudget        = (monthlyNetIncome * 12) / 52
  const weeklyFixedShare    = (totalFixedBills * 12) / 52
  const weeklyDiscretionary = weeklyBudget - weeklyFixedShare

  // No transaction log yet → spent = 0
  const spentThisWeek = 0
  const leftToSpend   = weeklyDiscretionary - spentThisWeek

  // ── Weekly buckets — use saved plan targets when available ──────────────────
  // If the user has never applied a plan, only show Bills (real onboarding data).
  // Dummy %-splits are removed — real allocations come from Plan next week.
  const targets       = moneyFlowPlan?.weeklyTargets ?? {}
  const hasPlannedWeek = !!(moneyFlowPlan?.appliedAt)

  const PLAN_BUCKETS = [
    { id: 'groceries', label: 'Groceries', deltaGood: false },
    { id: 'gas',       label: 'Gas',       deltaGood: false },
    { id: 'fun',       label: 'Fun',       deltaGood: false },
    { id: 'saved',     label: 'Saved',     deltaGood: true  },
    { id: 'invested',  label: 'Invested',  deltaGood: true  },
  ]

  const weeklyBuckets = [
    { id: 'bills', label: 'Bills', value: Math.round(weeklyFixedShare), deltaGood: false },
    ...(hasPlannedWeek
      ? PLAN_BUCKETS
          .map(b => ({ ...b, value: Math.round(targets[b.id] ?? 0) }))
          .filter(b => b.value > 0)
      : []),
  ].filter(b => b.value > 0)

  // ── §4.3 Ask FlowAI ────────────────────────────────────────────────────────
  const handleAskFlowAI = () => {
    const prompt = `I've spent $${spentThisWeek} of $${weeklyDiscretionary.toFixed(0)} this week on my Money Flow budget. My weekly breakdown: ${weeklyBuckets.map(b => b.label + ': $' + b.value).join(', ')}. What's your top suggestion?`
    openChatWithMessage(prompt)
  }

  return (
    <MoneyLayout activeTab="overview">
      {/* Chart + bucket drill + daily check-in chip */}
      <div data-fm-feature="money-flow-weekly-budget">
        <MoneyFlowChart
          anchor={{
            label: 'This Week',
            value: leftToSpend,
            subline: `of $${weeklyDiscretionary.toFixed(0)} weekly`,
            valuePositive: leftToSpend >= 0,
          }}
          buckets={weeklyBuckets}
          selectedBucket={selectedBucket}
          onBucketSelect={setSelectedBucket}
          timeRange={timeRange}
          timeRangeOptions={TIME_RANGE_OPTIONS}
          onTimeRangeChange={setTimeRange}
        />

        {/* Bucket drill — §4.2 */}
        <BucketDrill
          selectedBucket={selectedBucket}
          weeklyBuckets={weeklyBuckets}
          bills={onboarding?.bills ?? []}
        />

        {/* Prompt to plan when no targets saved yet */}
        {!hasPlannedWeek && (
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-3">
            Only your bills are shown — use{' '}
            <button
              className="text-[#2dd4bf] hover:opacity-80 transition-opacity"
              onClick={() => navigate('/money-flow/plan-week')}
            >
              Plan next week
            </button>
            {' '}to set your full budget targets.
          </p>
        )}

        {/* Daily check-in chip — §10.2 */}
        <DailyCheckin onboarding={onboarding} />
      </div>

      {/* Three action buttons — §2.1 */}
      <div className="flex items-center gap-3 justify-end mt-6" data-fm-feature="money-flow-weekly-actions">
        <button className="btn btn-primary" onClick={() => setShowLogSpend(true)}>
          Log spend
        </button>
        <button className="btn" onClick={() => navigate('/money-flow/plan-week')}>
          Plan next week
        </button>
        <button className="btn flex items-center gap-1.5" onClick={handleAskFlowAI}>
          <span style={{ fontSize: '12px' }}>✨</span> Ask FlowAI
        </button>
      </div>

      {/* Sub-tools quick access */}
      <div className="grid grid-cols-4 gap-2 mt-5">
        {SUB_TOOLS.map(({ label, path, Icon }) => (
          <button
            key={path}
            onClick={() => navigate(path)}
            className="flex flex-col items-center gap-1.5 rounded-xl py-3 px-2 transition-colors text-center"
            style={{
              background: 'var(--color-bg-glass)',
              border: '1px solid rgba(255,255,255,0.07)',
            }}
          >
            <Icon size={16} style={{ color: '#2dd4bf' }} />
            <span className="text-[11px] text-[color:var(--color-text-secondary)] leading-tight">{label}</span>
          </button>
        ))}
      </div>

      {/* §4.4 Disclaimer — one line at bottom, never above fold */}
      <p className="text-[10px] text-white/20 mt-5">
        <a href="/money-flow/settings" className="hover:text-white/40 transition-colors">
          How Money Flow guides you →
        </a>
      </p>

      {/* Log Spend modal */}
      {showLogSpend && <LogSpendModal onClose={() => setShowLogSpend(false)} />}
    </MoneyLayout>
  )
}
