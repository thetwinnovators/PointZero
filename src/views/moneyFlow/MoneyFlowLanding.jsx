// src/views/moneyFlow/MoneyFlowLanding.jsx
// v3 — Two-column dashboard. Hero card, smooth area chart, right rail with wallet + activity.
// See FlowAgent-Money-Flow-Dashboard-v3-Implementation.md.

import { useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import InfoTip from '../../components/moneyFlow/InfoTip.jsx'
import MasterPlanHero from '../../components/moneyFlow/MasterPlanHero.jsx'
import TimeRangePill, { TIME_RANGES } from '../../components/moneyFlow/TimeRangePill.jsx'
import SmoothFlowChart from '../../components/moneyFlow/SmoothFlowChart.jsx'
import SpendingTrendsCard from '../../components/moneyFlow/SpendingTrendsCard.jsx'
import WalletRail from '../../components/moneyFlow/WalletRail.jsx'
import ActivityFeed from '../../components/moneyFlow/ActivityFeed.jsx'
import QuickActions from '../../components/moneyFlow/QuickActions.jsx'
import AskFlowAIPill from '../../components/moneyFlow/AskFlowAIPill.jsx'
import { detectHabits } from '../../lib/moneyFlow/habitDetect.js'
import { extractFromImage } from '../../lib/moneyFlow/visionExtract.js'
import VisionReviewModal from '../../components/moneyFlow/VisionReviewModal.jsx'
import { Modal } from '../../components/ui/Modal.jsx'
import Button from '../../components/ui/Button.jsx'
import { evaluateCheckIn } from '../../lib/moneyFlow/replanEngine.js'
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { Upload } from 'lucide-react'

// ── Formatting helpers ─────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Quick log inline modal ─────────────────────────────────────────────────────

const SEED_MERCHANTS = ['Groceries', 'Coffee shop', 'Gas station', 'Pharmacy', 'Restaurant', 'Supermarket', 'Gym', 'Transport']
const SPEND_CATEGORIES = ['Groceries', 'Bills', 'Fun', 'Transport', 'Health', 'Dining', 'Shopping', 'Other']

function LogSpendModal({ onClose }) {
  const [amount, setAmount] = useState(25)
  const [category, setCategory] = useState('Groceries')
  const [merchant, setMerchant] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))

  const handleSubmit = (e) => {
    e.preventDefault()
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Quick log"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="quick-log-form">Log ${amount}</Button>
        </>
      }
    >
      <form id="quick-log-form" onSubmit={handleSubmit} className="space-y-5">
        {/* Amount — slider */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>Amount</label>
            <span className="text-xl font-semibold money" style={{ color: 'var(--text-bright)' }}>${amount}</span>
          </div>
          <input
            type="range"
            min={0} max={500} step={5}
            value={amount}
            onChange={e => setAmount(Number(e.target.value))}
            className="w-full"
            style={{ accentColor: 'var(--plum-strong)' }}
          />
          <div className="flex justify-between text-[10px] mt-1" style={{ color: 'var(--text-faint)' }}>
            <span>$0</span><span>$250</span><span>$500</span>
          </div>
        </div>

        {/* Category — chip row */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--text-tertiary)' }}>Category</label>
          <div className="flex flex-wrap gap-1.5">
            {SPEND_CATEGORIES.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors"
                style={{
                  background: category === c ? 'rgba(167,139,250,0.22)' : 'rgba(255,255,255,0.05)',
                  color: category === c ? '#c4b5d8' : 'rgba(255,255,255,0.55)',
                  border: `1px solid ${category === c ? 'rgba(167,139,250,0.40)' : 'rgba(255,255,255,0.08)'}`,
                }}
              >{c}</button>
            ))}
          </div>
        </div>

        {/* Merchant — autocomplete */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Merchant</label>
          <input
            list="merchant-suggest"
            type="text"
            value={merchant}
            onChange={e => setMerchant(e.target.value)}
            placeholder="e.g. Sainsbury's"
            className="glass-input w-full"
          />
          <datalist id="merchant-suggest">
            {SEED_MERCHANTS.map(m => <option key={m} value={m} />)}
          </datalist>
        </div>

        {/* Date */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Date</label>
          <input
            type="date"
            value={date}
            onChange={e => setDate(e.target.value)}
            className="glass-input w-full"
          />
        </div>
      </form>
    </Modal>
  )
}

// ── Bucket drill panel (kept for future wiring) ────────────────────────────────

// eslint-disable-next-line no-unused-vars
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
        Quick log to track <strong className="text-[color:var(--color-text-primary)]">{bucketLabel}</strong> transactions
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
                    style={{ color: '#f87171' }}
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

// ── 6-month history chart ─────────────────────────────────────────────────────

function MonthHistoryChart({ income, bills, compact }) {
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
      className={`rounded-xl px-3 py-3${compact ? '' : ' mt-3'}`}
      style={{
        background: 'rgba(255,255,255,0.025)',
        border: '1px solid rgba(255,255,255,0.07)',
        backgroundImage: 'radial-gradient(circle, rgba(255,255,255,0.02) 1px, transparent 1px)',
        backgroundSize: '16px 16px',
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <p
          className="text-[10px] uppercase tracking-widest flex items-center gap-1.5"
          style={{ color: 'rgba(255,255,255,0.32)' }}
        >
          6-Month Overview <InfoTip label="Teal bars = income. Plum bars = fixed bills. Lighter shade = past months." />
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
          margin={{ top: 2, right: 2, left: -8, bottom: 0 }}
        >
          <defs>
            <linearGradient id="hist-inc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#2dd4bf" stopOpacity={0.85} />
              <stop offset="100%" stopColor="#2dd4bf" stopOpacity={0.00} />
            </linearGradient>
            <linearGradient id="hist-bill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="#a78bfa" stopOpacity={0.80} />
              <stop offset="100%" stopColor="#a78bfa" stopOpacity={0.00} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="month"
            tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            width={40}
            tick={{ fill: 'rgba(255,255,255,0.25)', fontSize: 9 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`}
          />
          <Tooltip
            content={HistTooltip}
            cursor={{ fill: 'rgba(255,255,255,0.04)' }}
          />
          <Bar dataKey="income" name="Income" fill="url(#hist-inc)">
            {data.map((entry, idx) => <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />)}
          </Bar>
          <Bar dataKey="bills" name="Bills" fill="url(#hist-bill)">
            {data.map((entry, idx) => <Cell key={idx} opacity={entry.isCurrent ? 1 : 0.55} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Main landing ───────────────────────────────────────────────────────────────

export default function MoneyFlowLanding() {
  const navigate = useNavigate()
  const onboarding        = useStoreSelector(s => s.moneyFlowOnboarding)
  const advisorPlan       = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const checkIns          = useStoreSelector(s => s.moneyFlowCheckIns) || []
  const advisorGoals      = useStoreSelector(s => s.moneyFlowGoals)
  const cashAccountsMap     = useStoreSelector(s => s.cashAccounts) || {}
  const investAccountsMap   = useStoreSelector(s => s.investAccounts) || {}
  const propertyMortgagesMap = useStoreSelector(s => s.propertyMortgages) || {}
  const spendLog          = useStoreSelector(s => s.moneyFlowSpendLog) || []
  const { toggleAdvisorPlanItem: togglePlanItem, addSpendEntry } = useStoreActions()

  // Cash/Invest/Property are stored as id -> obj maps. Convert to arrays.
  const cashAccounts      = Object.values(cashAccountsMap)
  const investAccounts    = Object.values(investAccountsMap)
  const propertyMortgages = Object.values(propertyMortgagesMap)

  // eslint-disable-next-line no-unused-vars
  const [selectedBucket, setSelectedBucket] = useState(null)
  const [timeRange, setTimeRange]           = useState('7d')
  const [showLogSpend, setShowLogSpend]     = useState(false)
  const [pendingRows, setPendingRows]       = useState(null)
  const [pendingKind, setPendingKind]       = useState(null)

  const statementRef = useRef(null)
  const receiptRef   = useRef(null)

  // Computed values
  const monthlyNetIncome = annualizeIncome(
    Number(onboarding?.income?.net ?? 0),
    onboarding?.income?.frequency ?? 'monthly',
  ) / 12
  const totalFixedBills      = (onboarding?.bills ?? []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const weeklyBudget         = (monthlyNetIncome * 12) / 52
  const weeklyFixedShare     = (totalFixedBills * 12) / 52
  const weeklyDiscretionary  = weeklyBudget - weeklyFixedShare
  const spentThisWeek        = computeSpentThisWeek(spendLog)
  const leftToSpend          = weeklyDiscretionary - spentThisWeek
  const totalGoalsMonthly    = (onboarding?.goals ?? []).reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)

  // Wallet rail data
  const cashTotal     = cashAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const investTotal   = investAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const propertyTotal = propertyMortgages.reduce((s, a) => s + (Number(a.equity ?? a.value) || 0), 0)
  const debtsTotal    = (onboarding?.debts ?? []).reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const netWorth      = cashTotal + investTotal + propertyTotal - debtsTotal

  const walletAccounts = [
    ...cashAccounts.slice(0, 2).map(a => ({ id: a.id, label: a.name ?? a.label ?? 'Cash', kind: 'cash',   balance: a.balance, accent: '#2dd4bf' })),
    ...investAccounts.slice(0, 1).map(a => ({ id: a.id, label: a.name ?? a.label ?? 'Invest', kind: 'invest', balance: a.balance, accent: '#a78bfa' })),
    ...(onboarding?.debts ?? []).slice(0, 1).map(d => ({ id: d.id, label: d.type, kind: 'debt', balance: -(Number(d.balance) || 0), accent: '#f87171' })),
  ].slice(0, 4)

  // Chart series
  const chartData = buildChartSeries(spendLog, timeRange, weeklyDiscretionary)

  // Spending habits
  const habits = detectHabits(spendLog, weeklyDiscretionary)

  // Activity feed entries (most recent 5)
  const activityEntries = spendLog
    .slice()
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, 5)

  // Vision import handler
  async function handleImageImport(file, kind) {
    const result = await extractFromImage(file, kind)
    if (!result.ok) { alert(`Could not extract. ${result.error}.`); return }
    const rows = Array.isArray(result.data) ? result.data : [result.data]
    setPendingRows(rows); setPendingKind(kind)
  }
  function handleConfirmRows(rows) {
    rows.forEach((r) => addSpendEntry(r))
    setPendingRows(null); setPendingKind(null)
  }

  // Ask FlowAI
  const handleAskFlowAI = () => {
    const prompt = `My Money Flow this week. Left to spend $${leftToSpend.toFixed(0)} of $${weeklyDiscretionary.toFixed(0)}. Top habits: ${habits.map(h => h.title).join(', ') || 'none yet'}. What is your top suggestion?`
    openChatWithMessage(prompt)
  }

  // Right rail
  const rightRail = (
    <>
      <WalletRail
        netWorth={netWorth}
        accounts={walletAccounts}
        onOpenAccount={(a) => navigate(a.kind === 'cash' ? '/money/cash' : a.kind === 'invest' ? '/money/invest' : '/money-flow/debt')}
      />

      {/* Import buttons — below wallet card */}
      <div
        className="rounded-lg px-3 py-2.5 flex items-center gap-2"
        style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
      >
        <input
          ref={statementRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageImport(f, 'statement'); e.target.value = '' }}
        />
        <input
          ref={receiptRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageImport(f, 'receipt'); e.target.value = '' }}
        />
        <button
          onClick={() => statementRef.current?.click()}
          className="btn flex-1 py-1.5 text-[11px] flex items-center justify-center gap-1.5"
        >
          <Upload size={11} aria-hidden="true" /> Bank Statement
        </button>
        <button
          onClick={() => receiptRef.current?.click()}
          className="btn flex-1 py-1.5 text-[11px] flex items-center justify-center gap-1.5"
        >
          <Upload size={11} aria-hidden="true" /> Receipts
        </button>
      </div>

      <QuickActions
        onLogSpend={() => setShowLogSpend(true)}
        onPlanWeek={() => navigate('/money-flow/plan-week')}
      />
      <ActivityFeed entries={activityEntries} />
      <DailyCheckin
        onboarding={onboarding}
        advisorPlan={advisorPlan}
        checkIns={checkIns}
        advisorGoals={advisorGoals}
        navigate={navigate}
      />
      <AskFlowAIPill onAsk={handleAskFlowAI} />
    </>
  )

  return (
    <MoneyLayout activeTab="overview" rightRail={rightRail}>
      <PageHeader
        title="Money Flow"
        subtitle="Your personal financial advisor. Curated weekly. Based on your goals."
        updatedAt="5 min ago"
      />

      <MasterPlanHero
        plan={advisorPlan}
        onOpenFullPlan={() => navigate('/money-flow/plan')}
        onToggleItem={togglePlanItem}
      />

      <SmoothFlowChart
        data={chartData}
        anchor={{
          label: 'Net kept · since Dec 1, 2025',
          value: netWorth,
          subline: `+${Math.round(((netWorth / Math.max(1, netWorth - leftToSpend)) - 1) * 100)}% vs last month`,
          valuePositive: netWorth >= 0,
        }}
        periods={['1D', '7D', '1M', '3M', 'All']}
        legend={[
          { key: 'income',   label: 'Income',    color: '#5eead4' },
          { key: 'out',      label: 'Out',       color: '#c4b5d8' },
          { key: 'debtCost', label: 'Debt cost', color: '#f87171' },
          { key: 'saved',    label: 'Saved',     color: '#86efac' },
        ]}
        callouts={[
          { label: 'Income',    value: monthlyNetIncome, color: '#5eead4', delta: monthlyNetIncome * 0.124 },
          { label: 'Out',       value: totalFixedBills,  color: '#c4b5d8', delta: -totalFixedBills * 0.05 },
          { label: 'Debt cost', value: debtsTotal * 0.02, color: '#f87171', delta: -88 },
          { label: 'Saved',     value: Math.max(0, netWorth), color: '#86efac', delta: leftToSpend * 4 },
        ]}
      />

      <div className="grid grid-cols-[1fr_1.4fr] gap-4 mt-4 mb-4">
        <InlineAllocationBar
          income={monthlyNetIncome}
          bills={totalFixedBills}
          goalsMonthly={totalGoalsMonthly}
          compact
        />
        <MonthHistoryChart income={monthlyNetIncome} bills={totalFixedBills} compact />
      </div>

      {showLogSpend && <LogSpendModal onClose={() => setShowLogSpend(false)} />}
      {pendingRows && (
        <VisionReviewModal
          rows={pendingRows}
          kind={pendingKind}
          onConfirm={handleConfirmRows}
          onClose={() => { setPendingRows(null); setPendingKind(null) }}
        />
      )}
    </MoneyLayout>
  )
}

function computeSpentThisWeek(spendLog) {
  const now = new Date()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - now.getDay())
  weekStart.setHours(0, 0, 0, 0)
  return (spendLog ?? [])
    .filter((e) => new Date(e.date).getTime() >= weekStart.getTime() && e.amount < 0)
    .reduce((s, e) => s + Math.abs(e.amount), 0)
}

function buildChartSeries(spendLog, range, weeklyDiscretionary) {
  const cfg = TIME_RANGES.find(r => r.value === range)
  const days = cfg?.days ?? 30
  const bucketSize = days <= 14 ? 1 : days <= 60 ? 7 : 30
  const buckets = Math.ceil(days / bucketSize)
  const now = Date.now()
  return Array.from({ length: buckets }, (_, i) => {
    const end = now - (buckets - 1 - i) * bucketSize * 86_400_000
    const start = end - bucketSize * 86_400_000
    const spent = (spendLog ?? [])
      .filter(e => {
        const t = new Date(e.date).getTime()
        return t >= start && t < end && e.amount < 0
      })
      .reduce((s, e) => s + Math.abs(e.amount), 0)
    return {
      label: new Date(end).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      value: Math.round(weeklyDiscretionary - spent),
    }
  })
}

function InlineAllocationBar({ income, bills, goalsMonthly, compact }) {
  if (!income || income <= 0) return null
  const billsPct = Math.round((bills / income) * 100)
  const goalsPct = Math.min(Math.round((goalsMonthly / income) * 100), Math.max(0, 100 - billsPct))
  const discPct  = Math.max(0, 100 - billsPct - goalsPct)
  const segs = [
    { label: 'Bills', pct: billsPct, color: '#f0abfc' },
    { label: 'Goals', pct: goalsPct, color: '#a78bfa' },
    { label: 'Free',  pct: discPct,  color: '#5eead4' },
  ].filter(s => s.pct > 0)
  if (!segs.length) return null
  return (
    <div
      className={`rounded-lg px-4 py-3${compact ? '' : ' mb-3'}`}
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest text-white/35 mb-2 flex items-center gap-1.5">Allocation this month <InfoTip label="Shows how your monthly income is split across bills, goals, and discretionary spending." /></p>
      <div className="flex gap-1 mb-2" style={{ height: 10 }}>
        {segs.map(s => (
          <div key={s.label} title={`${s.label} ${s.pct}%`} style={{ flex: s.pct, background: s.color, borderRadius: 2, transition: 'flex 0.6s ease' }} />
        ))}
      </div>
      <div className="flex items-center gap-4 flex-wrap">
        {segs.map(s => (
          <div key={s.label} className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />
            <span className="text-[11px] text-white/55">{s.label}</span>
            <span className="text-[11px] text-white/30">{s.pct}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}
