// src/views/moneyFlow/MoneyFlowLanding.jsx
// M4 — Weekly Budget landing page for /money-flow (post-onboarding).
// Spec §2.1 and §4: one chart + three action buttons, no card grid, no above-fold banner.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { TrendingUp, CreditCard, Target, ListChecks, ChevronRight, AlertTriangle } from 'lucide-react'
import MoneyFlowChart from '../../components/moneyFlow/MoneyFlowChart.jsx'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { useStoreSelector } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import { evaluateCheckIn } from '../../lib/moneyFlow/replanEngine.js'
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'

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

function DailyCheckin({ onboarding, advisorPlan, checkIns, advisorGoals, navigate }) {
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
    } catch {}
    setDismissed(true)
  }

  if (!onboarding?.completedAt || dismissed) return null

  // ── Priority 1: Monthly check-in due (1st–7th of month, not yet done) ────────
  const today = new Date()
  const isCheckInWindow = today.getDate() >= 1 && today.getDate() <= 7
  const lastMonth = (() => {
    const d = new Date()
    d.setMonth(d.getMonth() - 1)
    return d.toISOString().slice(0, 7)
  })()
  const checkInDoneThisMonth = (checkIns || []).some(c => c.forMonth === lastMonth)

  if (isCheckInWindow && !checkInDoneThisMonth && advisorPlan) {
    return (
      <div
        className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
        style={{ background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.25)' }}
      >
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <span style={{ fontSize: 13, flexShrink: 0 }}>📅</span>
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">Monthly check-in due</p>
            <p className="text-sm text-[color:var(--color-text-secondary)]">
              Takes 30 seconds — just two numbers.{' '}
              <button
                onClick={() => navigate('/money-flow/checkin')}
                className="font-medium transition-colors"
                style={{ color: '#2dd4bf' }}
              >
                Start now →
              </button>
            </p>
          </div>
        </div>
        <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors flex-shrink-0" style={{ fontSize: 16, lineHeight: 1, marginTop: 1 }}>×</button>
      </div>
    )
  }

  // ── Priority 2: Off-track warning ─────────────────────────────────────────────
  if (advisorPlan && advisorPlan.progress) {
    const { onTrackPercent, totalItems } = advisorPlan.progress
    if (totalItems > 0 && onTrackPercent < 90) {
      // Also check last check-in for >10% deviation
      const lastCheckIn = (checkIns || [])
        .sort((a, b) => (b.forMonth || '').localeCompare(a.forMonth || ''))
        [0]
      const result = lastCheckIn
        ? evaluateCheckIn(lastCheckIn, advisorPlan, advisorGoals)
        : { shouldReplan: false }

      if (result.shouldReplan) {
        return (
          <div
            className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
            style={{ background: 'rgba(251,146,60,0.08)', border: '1px solid rgba(251,146,60,0.25)' }}
          >
            <div className="flex items-start gap-2 flex-1 min-w-0">
              <span style={{ fontSize: 13, flexShrink: 0 }}>⚠️</span>
              <div>
                <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">Plan may need updating</p>
                <p className="text-sm text-[color:var(--color-text-secondary)]">
                  {result.reason}.{' '}
                  <button
                    onClick={() => navigate('/money-flow/checkin')}
                    className="font-medium transition-colors"
                    style={{ color: '#fb923c' }}
                  >
                    Review →
                  </button>
                </p>
              </div>
            </div>
            <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors flex-shrink-0" style={{ fontSize: 16, lineHeight: 1, marginTop: 1 }}>×</button>
          </div>
        )
      }
    }
  }

  // ── Priority 3: Existing onboarding-based insights (original logic) ───────────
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
      style={{ background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.25)' }}
    >
      <div className="flex items-start gap-2 flex-1 min-w-0">
        <span style={{ fontSize: 13, flexShrink: 0 }}>⚡</span>
        <div>
          <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">FlowAI daily check-in</p>
          <p className="text-sm text-[color:var(--color-text-secondary)]">{insight}</p>
        </div>
      </div>
      <button onClick={handleDismiss} aria-label="Dismiss daily check-in" className="text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors flex-shrink-0" style={{ fontSize: 16, lineHeight: 1, marginTop: 1 }}>×</button>
    </div>
  )
}

// ── Main landing ───────────────────────────────────────────────────────────────

// ── Sub-tools quick-access ─────────────────────────────────────────────────────

const SUB_TOOLS = [
  { label: '401(k) Planner', path: '/money-flow/401k',  Icon: TrendingUp  },
  { label: 'Debt Eliminator', path: '/money-flow/debt', Icon: CreditCard  },
  { label: 'Goals',          path: '/money-flow/goals', Icon: Target       },
  { label: 'My Plan',        path: '/money-flow/plan',     Icon: ListChecks },
]

// ── Your Plan tile ────────────────────────────────────────────────────────────

function YourPlanTile({ plan, goals, navigate }) {
  const TEAL = '#2dd4bf'

  // ── No plan yet ──────────────────────────────────────────────────────────────
  if (!plan) {
    return (
      <div
        className="rounded-xl px-4 py-4 mb-5"
        data-fm-feature="money-flow-plan-tile"
        style={{
          background: 'rgba(45,212,191,0.05)',
          border: '1px solid rgba(45,212,191,0.18)',
        }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ListChecks size={16} style={{ color: TEAL }} />
            <span className="text-sm font-medium text-[color:var(--color-text-primary)]">Your plan</span>
          </div>
          <button
            onClick={() => navigate('/money-flow/goals/new')}
            className="text-xs font-medium transition-colors flex items-center gap-1"
            style={{ color: TEAL }}
          >
            Set goals → build plan <ChevronRight size={12} />
          </button>
        </div>
        <p className="text-xs text-[color:var(--color-text-tertiary)] mt-1.5">
          Generate your personalised checklist — takes about 2 minutes.
        </p>
      </div>
    )
  }

  // ── Plan exists ──────────────────────────────────────────────────────────────
  const { progress, items = [] } = plan
  const activeGoals = goals.filter(g => g.status === 'active')

  // This week / this month items
  const today = new Date()
  const endOfWeek = new Date(today)
  endOfWeek.setDate(today.getDate() + (7 - today.getDay()))
  const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0)

  const weekItems = items.filter(i =>
    i.status !== 'done' && i.status !== 'replanned' &&
    new Date(i.dueDate) <= endOfWeek
  ).slice(0, 3)

  const monthItems = items.filter(i =>
    i.status !== 'done' && i.status !== 'replanned' &&
    new Date(i.dueDate) > endOfWeek &&
    new Date(i.dueDate) <= endOfMonth
  ).slice(0, 3)

  const offTrack = progress.onTrackPercent < 90 && progress.totalItems > 0

  function fmtDollarLocal(n) {
    const v = Number(n) || 0
    if (v >= 1000) return `$${(v / 1000).toFixed(1)}k`
    return `$${Math.round(v)}`
  }

  return (
    <div
      className="rounded-xl px-4 py-4 mb-5"
      data-fm-feature="money-flow-plan-tile"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      {/* Header row */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <ListChecks size={15} style={{ color: TEAL }} />
          <span className="text-sm font-medium text-[color:var(--color-text-primary)]">Your plan</span>
          {offTrack && (
            <span className="flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-full" style={{ background: 'rgba(251,146,60,0.12)', color: '#fb923c', border: '1px solid rgba(251,146,60,0.25)' }}>
              <AlertTriangle size={9} /> off track
            </span>
          )}
        </div>
        <button
          onClick={() => navigate('/money-flow/plan')}
          className="text-[11px] transition-colors flex items-center gap-0.5"
          style={{ color: 'rgba(255,255,255,0.35)' }}
          onMouseEnter={e => e.currentTarget.style.color = TEAL}
          onMouseLeave={e => e.currentTarget.style.color = 'rgba(255,255,255,0.35)'}
        >
          Open full plan <ChevronRight size={11} />
        </button>
      </div>

      {/* Goal progress bars */}
      {activeGoals.length > 0 && (
        <div className="space-y-2 mb-3">
          {activeGoals.slice(0, 2).map(goal => {
            const pct = goal.target > 0
              ? Math.min(100, Math.round(((goal.savedAmount ?? 0) / goal.target) * 100))
              : 0
            return (
              <div key={goal.id}>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span style={{ color: 'rgba(255,255,255,0.55)' }}>{goal.label}</span>
                  <span style={{ color: 'rgba(255,255,255,0.35)' }}>{fmtDollarLocal(goal.monthlyNeeded)}/mo</span>
                </div>
                <div className="h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.07)' }}>
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${pct}%`, background: 'linear-gradient(90deg, #2dd4bf, #a78bfa)' }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* This week / This month rollup */}
      {weekItems.length > 0 && (
        <div className="mb-2">
          <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: 'rgba(255,255,255,0.25)' }}>This week</p>
          <div className="space-y-1">
            {weekItems.map(item => (
              <div key={item.id} className="flex items-center gap-2 text-xs">
                <span style={{ color: item.status === 'done' ? TEAL : 'rgba(255,255,255,0.25)' }}>
                  {item.status === 'done' ? '✓' : '◌'}
                </span>
                <span style={{ color: item.status === 'done' ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.70)', textDecoration: item.status === 'done' ? 'line-through' : 'none' }}>
                  {item.label}
                </span>
                {item.dollars > 0 && (
                  <span className="ml-auto flex-shrink-0" style={{ color: 'rgba(255,255,255,0.30)' }}>{fmtDollarLocal(item.dollars)}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {monthItems.length > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: 'rgba(255,255,255,0.25)' }}>This month</p>
          <div className="space-y-1">
            {monthItems.map(item => (
              <div key={item.id} className="flex items-center gap-2 text-xs">
                <span style={{ color: 'rgba(255,255,255,0.25)' }}>◌</span>
                <span style={{ color: 'rgba(255,255,255,0.55)' }}>{item.label}</span>
                {item.dollars > 0 && (
                  <span className="ml-auto flex-shrink-0" style={{ color: 'rgba(255,255,255,0.30)' }}>{fmtDollarLocal(item.dollars)}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Overall progress mini-bar */}
      <div className="mt-3 pt-3 border-t border-white/[0.05] flex items-center gap-3">
        <div className="flex-1 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.07)' }}>
          <div
            className="h-full rounded-full"
            style={{ width: `${progress.onTrackPercent}%`, background: TEAL }}
          />
        </div>
        <span className="text-[11px] flex-shrink-0" style={{ color: 'rgba(255,255,255,0.35)' }}>
          {progress.doneItems}/{progress.totalItems} done
        </span>
      </div>

      {/* Monthly check-in prompt (first 7 days of month) */}
      {new Date().getDate() <= 7 && (
        <button
          onClick={() => navigate('/money-flow/checkin')}
          className="mt-3 w-full rounded-lg py-2 text-xs font-medium text-center transition-colors"
          style={{ background: 'rgba(45,212,191,0.10)', color: TEAL, border: '1px solid rgba(45,212,191,0.22)' }}
        >
          Monthly check-in due — takes 30 seconds →
        </button>
      )}
    </div>
  )
}

// ── Stat chip ─────────────────────────────────────────────────────────────────

function StatChip({ label, value, sub, color = '#2dd4bf' }) {
  return (
    <div
      className="rounded-xl p-3 flex flex-col gap-1.5"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: `1px solid ${color}1a`,
      }}
    >
      <span
        className="text-[10px] uppercase tracking-widest leading-none"
        style={{ color: 'rgba(255,255,255,0.32)' }}
      >
        {label}
      </span>
      <span className="text-base font-bold leading-none" style={{ color }}>
        {value}
      </span>
      {sub && (
        <span className="text-[11px] leading-none" style={{ color: 'rgba(255,255,255,0.32)' }}>
          {sub}
        </span>
      )}
    </div>
  )
}

// ── Budget allocation bar ─────────────────────────────────────────────────────

function BudgetAllocationBar({ income, bills, goalsMonthly }) {
  if (!income || income <= 0) return null

  const billsPct  = Math.round((bills / income) * 100)
  const goalsPct  = Math.min(Math.round((goalsMonthly / income) * 100), Math.max(0, 100 - billsPct))
  const discPct   = Math.max(0, 100 - billsPct - goalsPct)

  const segments = [
    { label: 'Bills',  pct: billsPct, color: 'rgba(251,146,60,0.80)' },
    { label: 'Goals',  pct: goalsPct, color: 'rgba(167,139,250,0.80)' },
    { label: 'Free',   pct: discPct,  color: 'rgba(45,212,191,0.80)'  },
  ].filter(s => s.pct > 0)

  if (!segments.length) return null

  return (
    <div
      className="rounded-xl px-3 py-3 mb-3"
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p
        className="text-[10px] uppercase tracking-widest mb-2"
        style={{ color: 'rgba(255,255,255,0.32)' }}
      >
        Monthly Budget Flow
      </p>
      {/* Stacked bar */}
      <div
        className="flex rounded-full overflow-hidden gap-px mb-2"
        style={{ height: 10, background: 'rgba(255,255,255,0.05)' }}
      >
        {segments.map(s => (
          <div
            key={s.label}
            style={{ width: `${s.pct}%`, background: s.color, transition: 'width 0.6s ease' }}
            title={`${s.label}: ${s.pct}%`}
          />
        ))}
      </div>
      {/* Legend */}
      <div className="flex items-center gap-4 flex-wrap">
        {segments.map(s => (
          <div key={s.label} className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: s.color }} />
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.50)' }}>
              {s.label}
            </span>
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.28)' }}>
              {s.pct}%
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── 6-month history chart ─────────────────────────────────────────────────────

function MonthHistoryChart({ income, bills }) {
  if (!income || income <= 0) return null

  const data = Array.from({ length: 6 }, (_, i) => {
    const d = new Date()
    d.setDate(1)
    d.setMonth(d.getMonth() - (5 - i))
    return {
      month: d.toLocaleDateString('en-US', { month: 'short' }),
      income: Math.round(income),
      bills:  Math.round(bills),
      isCurrent: i === 5,
    }
  })

  function HistTooltip({ active, payload, label }) {
    if (!active || !payload?.length) return null
    return (
      <div
        style={{
          background: 'rgba(10,12,22,0.95)',
          border: '1px solid rgba(255,255,255,0.12)',
          borderRadius: 8,
          padding: '8px 12px',
          fontSize: 12,
        }}
      >
        <p style={{ color: 'rgba(255,255,255,0.65)', marginBottom: 4, fontWeight: 600 }}>{label}</p>
        {payload.map(p => (
          <p key={p.dataKey} style={{ color: p.fill ?? '#fff', margin: '2px 0' }}>
            {p.name}:{' '}
            {p.value >= 1000 ? `$${(p.value / 1000).toFixed(1)}k` : `$${p.value}`}
          </p>
        ))}
      </div>
    )
  }

  return (
    <div
      className="rounded-xl px-3 py-3 mt-3"
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
        backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.02) 1px, transparent 1px)',
        backgroundSize: '16px 16px',
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <p
          className="text-[10px] uppercase tracking-widest"
          style={{ color: 'rgba(255,255,255,0.32)' }}
        >
          6-Month Overview
        </p>
        <span className="text-[10px]" style={{ color: 'rgba(255,255,255,0.20)' }}>
          budget targets · tx log coming
        </span>
      </div>
      <ResponsiveContainer width="100%" height={100}>
        <BarChart
          data={data}
          barCategoryGap="28%"
          barGap={2}
          margin={{ top: 2, right: 2, left: 0, bottom: 0 }}
        >
          <defs>
            <linearGradient id="hist-inc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(45,212,191,0.85)" />
              <stop offset="100%" stopColor="rgba(45,212,191,0.30)" />
            </linearGradient>
            <linearGradient id="hist-bill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(251,146,60,0.75)" />
              <stop offset="100%" stopColor="rgba(251,146,60,0.25)" />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="month"
            tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis hide />
          <Tooltip
            content={HistTooltip}
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
          />
          <Bar dataKey="income" name="Income" fill="url(#hist-inc)" radius={[4, 4, 0, 0]}>
            {data.map((entry, idx) => (
              <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />
            ))}
          </Bar>
          <Bar dataKey="bills" name="Bills" fill="url(#hist-bill)" radius={[4, 4, 0, 0]}>
            {data.map((entry, idx) => (
              <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Main landing ───────────────────────────────────────────────────────────────

export default function MoneyFlowLanding() {
  const navigate = useNavigate()
  const onboarding    = useStoreSelector(s => s.moneyFlowOnboarding)
  const moneyFlowPlan = useStoreSelector(s => s.moneyFlowPlan)
  const advisorPlan   = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const checkIns      = useStoreSelector(s => s.moneyFlowCheckIns) || []
  const advisorGoals  = useStoreSelector(s => s.moneyFlowGoals)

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

  const totalGoalsMonthly = (onboarding?.goals ?? []).reduce(
    (sum, g) => sum + (Number(g.monthlyNeeded) || 0),
    0,
  )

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
        <YourPlanTile plan={advisorPlan} goals={advisorGoals} navigate={navigate} />

        {/* Monthly snapshot header */}
        <div className="flex items-center justify-between mb-2.5 mt-1">
          <p
            className="text-[10px] uppercase tracking-widest"
            style={{ color: 'rgba(255,255,255,0.32)' }}
          >
            {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </p>
        </div>

        {/* Stat chips — income / bills / free cash */}
        {monthlyNetIncome > 0 && (
          <div className="grid grid-cols-3 gap-2 mb-3">
            <StatChip
              label="Monthly Income"
              value={fmtDollar(monthlyNetIncome)}
              sub="net / month"
              color="#2dd4bf"
            />
            <StatChip
              label="Fixed Bills"
              value={fmtDollar(totalFixedBills)}
              sub={`${Math.round((totalFixedBills / monthlyNetIncome) * 100)}% of income`}
              color="#fb923c"
            />
            <StatChip
              label="Free Cash"
              value={fmtDollar(Math.max(0, monthlyNetIncome - totalFixedBills - totalGoalsMonthly))}
              sub="after bills & goals"
              color="#a78bfa"
            />
          </div>
        )}

        {/* Budget allocation bar */}
        <BudgetAllocationBar
          income={monthlyNetIncome}
          bills={totalFixedBills}
          goalsMonthly={totalGoalsMonthly}
        />

        {/* This Week chart */}
        <MoneyFlowChart
          anchor={{
            label: 'This Week',
            value: leftToSpend,
            subline: `of ${fmtDollar(weeklyDiscretionary)} weekly`,
            valuePositive: leftToSpend >= 0,
          }}
          buckets={weeklyBuckets}
          selectedBucket={selectedBucket}
          onBucketSelect={setSelectedBucket}
          timeRange={timeRange}
          timeRangeOptions={TIME_RANGE_OPTIONS}
          onTimeRangeChange={setTimeRange}
        />

        {/* 6-month overview */}
        <MonthHistoryChart income={monthlyNetIncome} bills={totalFixedBills} />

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
        <DailyCheckin
          onboarding={onboarding}
          advisorPlan={advisorPlan}
          checkIns={checkIns}
          advisorGoals={advisorGoals}
          navigate={navigate}
        />
      </div>

      {/* Three action buttons — §2.1 */}
      <div className="flex items-center gap-3 justify-end mt-6" data-fm-feature="money-flow-weekly-actions">
        <button className="btn btn-primary" onClick={() => setShowLogSpend(true)}>
          Log spend
        </button>
        <button className="btn" onClick={() => navigate('/money-flow/plan-week')}>
          Plan next week
        </button>
        <button className="btn flex items-center gap-1.5" onClick={handleAskFlowAI} style={{ background: 'linear-gradient(135deg, #2dd4bf 0%, #d946ef 100%)', color: '#fff', border: 'none' }}>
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
