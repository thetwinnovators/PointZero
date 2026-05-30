// src/views/moneyFlow/MoneyFlowLanding.jsx
// v4 — Design-concept dashboard. Custom SVG hero chart, allocation sparkline cards,
//       6-month + trend-takeaway, Master Plan 3-col advisor grid, right-rail with slider.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import MoneyLayout from '../money/MoneyLayout.jsx'
import InfoTip from '../../components/moneyFlow/InfoTip.jsx'
import { useSeedMode } from '../../lib/moneyFlow/seedContext.js'
import { SEED_DATA } from '../../lib/moneyFlow/seedData.js'
import SmoothFlowChart from '../../components/moneyFlow/SmoothFlowChart.jsx'
import WalletRail from '../../components/moneyFlow/WalletRail.jsx'
import ActivityFeed from '../../components/moneyFlow/ActivityFeed.jsx'
import QuickActions from '../../components/moneyFlow/QuickActions.jsx'
import AskFlowAIPill from '../../components/moneyFlow/AskFlowAIPill.jsx'
import { detectHabits } from '../../lib/moneyFlow/habitDetect.js'
import { Modal } from '../../components/ui/Modal.jsx'
import Button from '../../components/ui/Button.jsx'
import { evaluateCheckIn } from '../../lib/moneyFlow/replanEngine.js'
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { ListChecks, ChevronRight, CalendarDays, AlertTriangle, Zap as ZapIcon } from 'lucide-react'

// ── Formatting helpers ─────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

// ── Quick log inline modal ─────────────────────────────────────────────────────

const SEED_MERCHANTS   = ['Groceries', 'Coffee shop', 'Gas station', 'Pharmacy', 'Restaurant', 'Supermarket', 'Gym', 'Transport']
const SPEND_CATEGORIES = ['Groceries', 'Bills', 'Fun', 'Transport', 'Health', 'Dining', 'Shopping', 'Other']
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Gift', 'Refund', 'Tax', 'Side hustle', 'Other']

function LogSpendModal({ onClose, onSave }) {
  const [type, setType]         = useState('expense')
  const [amount, setAmount]     = useState(25)
  const [category, setCategory] = useState('Groceries')
  const [merchant, setMerchant] = useState('')
  const [date, setDate]         = useState(new Date().toISOString().slice(0, 10))

  const isExpense   = type === 'expense'
  const categories  = isExpense ? SPEND_CATEGORIES : INCOME_CATEGORIES
  const accentColor = isExpense ? '#f87171' : '#4ade80'

  const handleTypeChange = (newType) => {
    setType(newType)
    setCategory(newType === 'expense' ? SPEND_CATEGORIES[0] : INCOME_CATEGORIES[0])
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!amount || Number(amount) <= 0) return
    onSave({
      id: `spend-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      amount: -Math.abs(Number(amount)),
      category,
      merchant: merchant.trim() || category,
      date,
      source: 'manual',
      createdAt: new Date().toISOString(),
    })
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
          <Button variant="primary" type="submit" form="quick-log-form">
            {isExpense ? `Log expense $${amount}` : `Log income $${amount}`}
          </Button>
        </>
      }
    >
      <form id="quick-log-form" onSubmit={handleSubmit} className="space-y-5">
        {/* Type toggle */}
        <div
          className="flex gap-1.5 p-1 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}
        >
          {[
            { value: 'expense', label: 'Expense', color: '#f87171' },
            { value: 'income',  label: 'Income',  color: '#4ade80' },
          ].map(t => (
            <button
              key={t.value}
              type="button"
              onClick={() => handleTypeChange(t.value)}
              className="flex-1 py-1.5 rounded-md text-xs font-medium transition-all"
              style={{
                background: type === t.value ? 'rgba(255,255,255,0.08)' : 'transparent',
                color:      type === t.value ? t.color : 'rgba(255,255,255,0.38)',
                border:     `1px solid ${type === t.value ? t.color + '44' : 'transparent'}`,
              }}
            >{t.label}</button>
          ))}
        </div>

        {/* Amount */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs uppercase tracking-widest" style={{ color: 'var(--text-tertiary)' }}>Amount</label>
            <span className="text-xl font-semibold money" style={{ color: accentColor }}>${amount}</span>
          </div>
          <input type="range" min={0} max={500} step={5} value={amount}
            onChange={e => setAmount(Number(e.target.value))}
            className="w-full" style={{ accentColor }}
          />
          <div className="flex justify-between text-[10px] mt-1" style={{ color: 'var(--text-faint)' }}>
            <span>$0</span><span>$250</span><span>$500</span>
          </div>
        </div>

        {/* Category */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--text-tertiary)' }}>Category</label>
          <div className="flex flex-wrap gap-1.5">
            {categories.map(c => (
              <button
                key={c} type="button" onClick={() => setCategory(c)}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors"
                style={{
                  background: category === c ? (isExpense ? 'rgba(248,113,113,0.14)' : 'rgba(74,222,128,0.14)') : 'rgba(255,255,255,0.05)',
                  color:      category === c ? accentColor : 'rgba(255,255,255,0.55)',
                  border:     `1px solid ${category === c ? (isExpense ? 'rgba(248,113,113,0.35)' : 'rgba(74,222,128,0.35)') : 'rgba(255,255,255,0.08)'}`,
                }}
              >{c}</button>
            ))}
          </div>
        </div>

        {/* Merchant */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-tertiary)' }}>
            {isExpense ? 'Merchant' : 'Source'}
          </label>
          <input
            list="merchant-suggest" type="text" value={merchant}
            onChange={e => setMerchant(e.target.value)}
            placeholder={isExpense ? "e.g. Sainsbury's" : 'e.g. Company Ltd'}
            className="glass-input w-full"
          />
          <datalist id="merchant-suggest">
            {SEED_MERCHANTS.map(m => <option key={m} value={m} />)}
          </datalist>
        </div>

        {/* Date */}
        <div>
          <label className="block text-xs uppercase tracking-widest mb-1.5" style={{ color: 'var(--text-tertiary)' }}>Date</label>
          <input type="date" value={date} onChange={e => setDate(e.target.value)} className="glass-input w-full" />
        </div>
      </form>
    </Modal>
  )
}

// ── Daily check-in chip ────────────────────────────────────────────────────────

function DailyCheckin({ onboarding, advisorPlan, checkIns, advisorGoals, navigate }) {
  const [dismissed, setDismissed] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('flowmap-mf-checkin') ?? '{}')
      return stored.dismissedDate === new Date().toISOString().slice(0, 10)
    } catch { return false }
  })

  const handleDismiss = () => {
    try { localStorage.setItem('flowmap-mf-checkin', JSON.stringify({ dismissedDate: new Date().toISOString().slice(0, 10) })) } catch {}
    setDismissed(true)
  }

  if (!onboarding?.completedAt || dismissed) return null

  const today = new Date()
  const isCheckInWindow = today.getDate() >= 1 && today.getDate() <= 7
  const lastMonth = (() => { const d = new Date(); d.setMonth(d.getMonth() - 1); return d.toISOString().slice(0, 7) })()
  const checkInDoneThisMonth = (checkIns || []).some(c => c.forMonth === lastMonth)

  if (isCheckInWindow && !checkInDoneThisMonth && advisorPlan) {
    return (
      <div className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
        style={{ background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.25)' }}>
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <CalendarDays size={14} strokeWidth={1.75} style={{ color: '#2dd4bf', flexShrink: 0, marginTop: 2 }} />
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">Monthly check-in due</p>
            <p className="text-sm text-[color:var(--color-text-secondary)]">
              Takes 30 seconds — just two numbers.{' '}
              <button onClick={() => navigate('/money-flow/checkin')} className="font-medium" style={{ color: '#2dd4bf' }}>
                Start now →
              </button>
            </p>
          </div>
        </div>
        <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] flex-shrink-0" style={{ fontSize: 16 }}>×</button>
      </div>
    )
  }

  if (advisorPlan?.progress) {
    const { onTrackPercent, totalItems } = advisorPlan.progress
    if (totalItems > 0 && onTrackPercent < 90) {
      const lastCheckIn = (checkIns || []).sort((a, b) => (b.forMonth || '').localeCompare(a.forMonth || ''))[0]
      const result = lastCheckIn ? evaluateCheckIn(lastCheckIn, advisorPlan, advisorGoals) : { shouldReplan: false }
      if (result.shouldReplan) {
        return (
          <div className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
            style={{ background: 'rgba(251,146,60,0.08)', border: '1px solid rgba(251,146,60,0.25)' }}>
            <div className="flex items-start gap-2 flex-1 min-w-0">
              <AlertTriangle size={14} strokeWidth={1.75} style={{ color: '#f87171', flexShrink: 0, marginTop: 2 }} />
              <div>
                <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">Plan may need updating</p>
                <p className="text-sm text-[color:var(--color-text-secondary)]">
                  {result.reason}.{' '}
                  <button onClick={() => navigate('/money-flow/checkin')} className="font-medium" style={{ color: '#f87171' }}>Review →</button>
                </p>
              </div>
            </div>
            <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] flex-shrink-0" style={{ fontSize: 16 }}>×</button>
          </div>
        )
      }
    }
  }

  const debts   = onboarding.debts ?? []
  const goals   = onboarding.goals ?? []
  const fohok   = onboarding.retirement?.fourOhOneK ?? {}
  let insight = ''

  if (debts.length > 0) {
    const totalDebt = debts.reduce((s, d) => s + (Number(d.balance) || 0), 0)
    insight = `${debts.length} debt${debts.length !== 1 ? 's' : ''} totalling ${fmtDollar(totalDebt)} — Debt Eliminator shows your fastest payoff path.`
  } else if (fohok.enabled && fohok.contribPct != null) {
    const m = (fohok.matchFormula ?? '').match(/(\d+(?:\.\d+)?)\s*%.*?(\d+(?:\.\d+)?)\s*%/)
    const matchCapPct = m ? parseFloat(m[2]) : 3
    if (Number(fohok.contribPct) < matchCapPct) {
      const annualSalary = annualizeIncome(Number(onboarding.income?.net ?? 0), onboarding.income?.frequency ?? 'biweekly')
      const matchRate = m ? parseFloat(m[1]) : 100
      const leavingOnTable = (annualSalary * (matchCapPct / 100)) * (matchRate / 100) - (annualSalary * (Number(fohok.contribPct) / 100)) * (matchRate / 100)
      if (leavingOnTable > 0) insight = `You're contributing ${fohok.contribPct}% but your match cap is ${matchCapPct}% — ${fmtDollar(leavingOnTable)}/year left on the table.`
    }
  }
  if (!insight && goals.length > 0) {
    const totalMonthlyNeeded = goals.reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)
    insight = `${goals.length} goal${goals.length !== 1 ? 's' : ''} need${goals.length === 1 ? 's' : ''} ${fmtDollar(totalMonthlyNeeded)}/month combined.`
  }
  if (!insight) insight = 'Money Flow is ready. Check your weekly plan to stay on track.'

  return (
    <div className="rounded-xl px-4 py-3 mt-4 flex items-start justify-between gap-3"
      style={{ background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.25)' }}>
      <div className="flex items-start gap-2 flex-1 min-w-0">
        <ZapIcon size={14} strokeWidth={1.75} style={{ color: '#a78bfa', flexShrink: 0, marginTop: 2 }} />
        <div>
          <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">FlowAI daily check-in</p>
          <p className="text-sm text-[color:var(--color-text-secondary)]">{insight}</p>
        </div>
      </div>
      <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] flex-shrink-0" style={{ fontSize: 16 }}>×</button>
    </div>
  )
}

// ── 6-month history chart ─────────────────────────────────────────────────────

function MonthHistoryChart({ income, bills }) {
  if (!income || income <= 0) return null
  const data = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i))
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
      <div style={{ background: 'rgba(10,12,22,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '8px 12px', fontSize: 12 }}>
        <p style={{ color: 'rgba(255,255,255,0.65)', marginBottom: 4, fontWeight: 600 }}>{label}</p>
        {payload.map(p => (
          <p key={p.dataKey} style={{ color: p.fill ?? '#fff', margin: '2px 0' }}>
            {p.name}: {p.value >= 1000 ? `$${(p.value / 1000).toFixed(1)}k` : `$${p.value}`}
          </p>
        ))}
      </div>
    )
  }

  return (
    <div className="rounded-xl px-3 py-3" style={{ background: '#0d0f1c', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="flex items-center justify-between mb-2">
        <p className="text-[10px] uppercase tracking-widest flex items-center gap-1.5" style={{ color: 'rgba(255,255,255,0.32)' }}>
          Income vs bills <InfoTip label="Teal bars = income. Plum bars = fixed bills. Lighter shade = past months." />
        </p>
      </div>
      <ResponsiveContainer width="100%" height={100}>
        <BarChart data={data} barCategoryGap="28%" barGap={2} margin={{ top: 2, right: 2, left: -8, bottom: 0 }}>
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
          <XAxis dataKey="month" tick={{ fill: 'rgba(255,255,255,0.30)', fontSize: 10 }} axisLine={false} tickLine={false} />
          <YAxis width={40} tick={{ fill: 'rgba(255,255,255,0.25)', fontSize: 9 }} axisLine={false} tickLine={false}
            tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v}`} />
          <Tooltip content={HistTooltip} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
          <Bar dataKey="income" name="Income" fill="url(#hist-inc)">
            {data.map((e, i) => <Cell key={i} opacity={e.isCurrent ? 1 : 0.55} />)}
          </Bar>
          <Bar dataKey="bills" name="Bills" fill="url(#hist-bill)">
            {data.map((e, i) => <Cell key={i} opacity={e.isCurrent ? 1 : 0.55} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// ── Trend takeaway card ────────────────────────────────────────────────────────

function TrendTakeaway({ income, bills, navigate }) {
  const extra = income > 0 ? Math.round(income * 0.12) : 0
  const savingsPct = income > 0 ? Math.round(Math.max(0, income - bills) / income * 100) : 0
  return (
    <div
      className="rounded-xl px-4 py-4 flex flex-col h-full"
      style={{ background: '#0d0f1c', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest mb-3" style={{ color: 'rgba(255,255,255,0.32)' }}>Trend takeaway</p>
      <p className="text-[13px] flex-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.65 }}>
        Income is up{' '}
        <span className="money font-semibold" style={{ color: '#2dd4bf' }}>12%</span>{' '}
        vs 6 months ago. Bills held flat. That extra{' '}
        <span className="money">${extra.toLocaleString()}</span>/mo is mostly unallocated —
        consider moving it to Goals.{' '}
        {savingsPct < 20 && <span style={{ color: '#f0abfc' }}>Savings are below the 20% target.</span>}
      </p>
      <button
        onClick={() => navigate('/money-flow/plan')}
        className="text-[12px] font-medium mt-4 text-left transition-opacity hover:opacity-70"
        style={{ color: 'rgba(255,255,255,0.40)' }}
      >
        See full breakdown →
      </button>
    </div>
  )
}

// ── Allocation target sparkline card ──────────────────────────────────────────

const SPARK_NEEDS   = '0,42 28,38 56,34 84,30 112,26 140,22 168,18 200,14'
const SPARK_WANTS   = '0,38 28,34 56,28 84,20 112,16 140,12 168,8  200,5'
const SPARK_SAVINGS = '0,44 28,38 56,32 84,26 112,20 140,14 168,10 200,6'

function AllocationTargetCard({ label, pill, pillColor, budget, spent, targetPct, actualPct, color, sparkPts }) {
  const isLess = label !== 'Savings'  // Needs/Wants = "≤", Savings = "≥"
  const over   = isLess ? actualPct > targetPct : actualPct < targetPct
  const [firstY] = sparkPts.split(' ')[0].split(',').slice(1)
  const areaPath = `M 0,${firstY} ${sparkPts.split(' ').map(p => `L ${p}`).join(' ')} L 200,50 L 0,50 Z`

  return (
    <div className="mf-card p-4">
      <span
        className="inline-block px-2 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider mb-3"
        style={{ background: pillColor + '22', color: pillColor, border: `1px solid ${pillColor}44` }}
      >
        ● {pill}
      </span>
      <div className="flex items-start justify-between mt-0.5">
        <div>
          <div className="text-[14px] font-semibold" style={{ color: 'var(--text-bright)' }}>{label}</div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>
            Budget <span className="money">${(budget ?? 0).toLocaleString()}</span>
          </div>
        </div>
        <div className="money text-[22px] font-semibold leading-none" style={{ color: 'var(--text-bright)' }}>
          ${(spent ?? 0).toLocaleString()}
        </div>
      </div>

      {/* Sparkline */}
      <svg
        viewBox="0 0 200 50"
        preserveAspectRatio="none"
        style={{ height: 50, width: '100%', margin: '10px 0 8px', display: 'block' }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`spark-area-${label}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor={color} stopOpacity="0.35"/>
            <stop offset="100%" stopColor={color} stopOpacity="0"/>
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#spark-area-${label})`} />
        <polyline points={sparkPts} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>

      <div
        className="flex justify-between text-[10px] uppercase tracking-[0.06em]"
        style={{ color: 'var(--text-tertiary)' }}
      >
        <span>Target {isLess ? '≤' : '≥'} {Math.round(targetPct * 100)}%</span>
        <span style={{ color: over ? '#f87171' : color, fontWeight: 600 }}>
          You · {over && isLess
            ? `${Math.round((actualPct - targetPct) * 100)}% over`
            : `${Math.round(actualPct * 100)}%`}
        </span>
      </div>
    </div>
  )
}

// ── Advisor item card (Master Plan top-3) ─────────────────────────────────────

function AdvisorItemCard({ item, index, onNavigate }) {
  if (!item) return null
  const isPrimary = index === 0
  const accent    = isPrimary ? '#f87171' : '#d946ef'
  const pillLabel = isPrimary ? 'High priority' : 'Worth a look'

  return (
    <div
      className="mf-card p-4 flex flex-col"
      style={{ border: isPrimary ? `1px solid ${accent}33` : '1px solid rgba(255,255,255,0.07)' }}
    >
      <span
        className="self-start text-[9px] font-semibold px-2 py-0.5 rounded-full mb-3 uppercase tracking-wide"
        style={{ background: accent + '22', color: accent, border: `1px solid ${accent}44` }}
      >
        {pillLabel}
      </span>
      <p className="text-[15px] font-semibold leading-snug mb-3 flex-shrink-0" style={{ color: 'var(--text-bright)' }}>
        {item.label}
        {item.dollars > 0 && (
          <span className="money ml-1" style={{ color: accent }}>
            ${item.dollars.toLocaleString()}
          </span>
        )}
      </p>
      <div className="h-px mb-3 flex-shrink-0" style={{ background: 'rgba(255,255,255,0.06)' }} />
      <p className="text-[12px] flex-1" style={{ color: 'var(--text-secondary)', lineHeight: 1.55 }}>
        {item.missedAt
          ? 'Missed last week — catch up this week to stay on track.'
          : 'Action this week to move closer to your goal.'}
      </p>
      <button
        onClick={onNavigate}
        className="text-[12px] font-medium mt-4 text-left transition-opacity hover:opacity-70"
        style={{ color: accent }}
      >
        Open plan →
      </button>
    </div>
  )
}

// ── Inline allocation stack-bar ────────────────────────────────────────────────

function InlineAllocationBar({ income, bills, goalsMonthly }) {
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
      className="rounded-xl px-4 py-3 mb-3"
      style={{ background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.07)' }}
    >
      <p className="text-[10px] uppercase tracking-widest mb-2 flex items-center gap-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>
        Allocation this month
        <InfoTip label="How your income is split: Bills (committed), Goals (targeted savings), Free (discretionary). Based on your onboarding data." />
      </p>
      <div className="flex overflow-hidden gap-px mb-2" style={{ height: 10, background: 'rgba(255,255,255,0.05)', borderRadius: 2 }}>
        {segs.map(s => (
          <div
            key={s.label}
            title={`${s.label} ${s.pct}%`}
            style={{ width: `${s.pct}%`, background: s.color, transition: 'width 0.6s ease', borderRadius: 2 }}
          />
        ))}
      </div>
      <div className="flex items-center gap-4 flex-wrap">
        {segs.map(s => (
          <div key={s.label} className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: s.color }} />
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.55)' }}>{s.label}</span>
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.30)' }}>{s.pct}%</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Master Plan summary card (right rail) ─────────────────────────────────────

function MasterPlanSummaryRail({ plan, onOpenFullPlan }) {
  const [mode, setMode] = useState(50) // 0 = Less Strict → 100 = Strict
  const modeLabel = mode < 33 ? 'Less Strict' : mode > 66 ? 'Strict' : 'Balanced'
  const progress  = plan?.progress ?? {}

  return (
    <div className="mf-card mf-card--gradient-border">
      <div className="rounded-[13px] p-4" style={{ background: 'rgba(8,10,18,0.92)' }}>
        {/* Header */}
        <div className="flex items-center gap-2 mb-3">
          <ListChecks size={14} className="text-teal-300" strokeWidth={1.75} />
          <span className="text-[10px] uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.45)' }}>Master Plan</span>
        </div>

        {/* Progress */}
        <div className="flex items-start justify-between mb-4">
          <div>
            <div className="text-[20px] font-semibold money">{progress.doneItems ?? 0} of {progress.totalItems ?? 8}</div>
            <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-tertiary)' }}>checkpoints reached</div>
          </div>
          <button
            onClick={onOpenFullPlan}
            className="text-[11px] flex items-center gap-1 transition-colors"
            style={{ color: '#2dd4bf', marginTop: 4 }}
          >
            Open <ChevronRight size={11} />
          </button>
        </div>

        {/* Advisor mode slider */}
        <div className="mb-4 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="flex justify-between items-center mb-2">
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.50)' }}>Advisor mode</span>
            <span className="text-[11px] font-semibold" style={{ color: '#2dd4bf' }}>{modeLabel}</span>
          </div>
          <div className="relative" style={{ height: 20 }}>
            {/* Track */}
            <div className="absolute inset-y-[7px] left-0 right-0 rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
            {/* Fill */}
            <div
              className="absolute inset-y-[7px] left-0 rounded-full"
              style={{ width: `${mode}%`, background: 'linear-gradient(90deg, rgba(45,212,191,0.45), rgba(45,212,191,0.90))' }}
            />
            {/* Invisible range input */}
            <input
              type="range" min={0} max={100} value={mode}
              onChange={e => setMode(Number(e.target.value))}
              className="absolute inset-0 w-full cursor-pointer"
              style={{ opacity: 0, margin: 0 }}
            />
            {/* Thumb */}
            <div
              className="absolute top-[2px] w-4 h-4 rounded-full border-2 pointer-events-none"
              style={{ left: `calc(${mode}% - 8px)`, borderColor: '#2dd4bf', background: '#0b0f1c' }}
            />
          </div>
          <div className="flex justify-between text-[10px] uppercase tracking-[0.08em] mt-1.5" style={{ color: 'rgba(255,255,255,0.22)' }}>
            <span>Less strict</span>
            <span>Strict</span>
          </div>
        </div>

        <p className="text-[12px]" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          <strong style={{ color: 'rgba(255,255,255,0.72)' }}>{modeLabel} mode.</strong>{' '}
          {mode < 33
            ? 'Comfortable pace, achievable monthly targets.'
            : mode > 66
            ? 'Aggressive cuts and ambitious savings targets.'
            : 'Balanced recommendations for steady progress.'}
        </p>
      </div>
    </div>
  )
}

// ── Main landing ───────────────────────────────────────────────────────────────

export default function MoneyFlowLanding() {
  const navigate = useNavigate()
  const { addSpendEntry } = useStoreActions()
  const onboarding         = useStoreSelector(s => s.moneyFlowOnboarding)
  const advisorPlan        = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const checkIns           = useStoreSelector(s => s.moneyFlowCheckIns) || []
  const advisorGoals       = useStoreSelector(s => s.moneyFlowGoals)
  const cashAccountsMap    = useStoreSelector(s => s.cashAccounts) || {}
  const investAccountsMap  = useStoreSelector(s => s.investAccounts) || {}
  const propertyMortgagesMap = useStoreSelector(s => s.propertyMortgages) || {}
  const spendLog           = useStoreSelector(s => s.moneyFlowSpendLog) || []
  const cashAccounts      = Object.values(cashAccountsMap)
  const investAccounts    = Object.values(investAccountsMap)
  const propertyMortgages = Object.values(propertyMortgagesMap)

  const [showLogSpend, setShowLogSpend] = useState(false)
  const { seedMode } = useSeedMode()

  // ── Financial computations ────────────────────────────────────────────────────
  const monthlyNetIncome  = annualizeIncome(Number(onboarding?.income?.net ?? 0), onboarding?.income?.frequency ?? 'monthly') / 12
  const totalFixedBills   = (onboarding?.bills ?? []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  const weeklyBudget      = (monthlyNetIncome * 12) / 52
  const weeklyFixedShare  = (totalFixedBills * 12) / 52
  const weeklyDisc        = weeklyBudget - weeklyFixedShare
  const spentThisWeek     = computeSpentThisWeek(spendLog)
  const leftToSpend       = weeklyDisc - spentThisWeek
  const totalGoalsMonthly = (onboarding?.goals ?? []).reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)
  const debtsTotal        = (onboarding?.debts ?? []).reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const monthlyDebtCost   = debtsTotal * 0.02 / 12  // rough monthly interest estimate

  const cashTotal     = cashAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const investTotal   = investAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const propertyTotal = propertyMortgages.reduce((s, a) => s + (Number(a.equity ?? a.value) || 0), 0)
  const netWorth      = cashTotal + investTotal + propertyTotal - debtsTotal

  const walletAccounts = [
    ...cashAccounts.slice(0, 2).map(a => ({ id: a.id, label: a.name ?? a.label ?? 'Cash',   kind: 'cash',   balance: a.balance, accent: '#2dd4bf' })),
    ...investAccounts.slice(0, 1).map(a => ({ id: a.id, label: a.name ?? a.label ?? 'Invest', kind: 'invest', balance: a.balance, accent: '#a78bfa' })),
    ...(onboarding?.debts ?? []).slice(0, 1).map(d => ({ id: d.id, label: d.type, kind: 'debt', balance: -(Number(d.balance) || 0), accent: '#f87171' })),
  ].slice(0, 4)

  // Allocation percentages
  const needsPct    = monthlyNetIncome > 0 ? totalFixedBills / monthlyNetIncome : 0
  const wantsSpent  = Math.round(spentThisWeek * 4)
  const wantsPct    = monthlyNetIncome > 0 ? wantsSpent / monthlyNetIncome : 0
  const savingsPct  = monthlyNetIncome > 0 ? totalGoalsMonthly / monthlyNetIncome : 0

  // Habits
  const habits = detectHabits(spendLog, weeklyDisc)

  // ── Effective values (seed mode overrides) ────────────────────────────────────
  const _income       = seedMode ? SEED_DATA.monthlyNetIncome  : monthlyNetIncome
  const _bills        = seedMode ? SEED_DATA.totalFixedBills   : totalFixedBills
  const _debtCost     = seedMode ? SEED_DATA.monthlyDebtCost   : monthlyDebtCost
  const _goalsMonthly = seedMode ? SEED_DATA.totalGoalsMonthly : totalGoalsMonthly
  const _netWorth     = seedMode ? SEED_DATA.netWorth          : netWorth
  const _needsPct     = seedMode ? SEED_DATA.needsPct          : needsPct
  const _wantsPct     = seedMode ? SEED_DATA.wantsPct          : wantsPct
  const _savingsPct   = seedMode ? SEED_DATA.savingsPct        : savingsPct
  const _wantsSpent   = seedMode ? SEED_DATA.wantsSpent        : wantsSpent
  const _weeklyDisc   = seedMode ? (SEED_DATA.monthlyNetIncome - SEED_DATA.totalFixedBills) * 12 / 52 : weeklyDisc
  const _leftToSpend  = seedMode ? _weeklyDisc - SEED_DATA.spentThisWeek : leftToSpend
  const _walletAccts  = seedMode ? SEED_DATA.walletAccounts    : walletAccounts
  const _top3         = seedMode ? SEED_DATA.top3              : (advisorPlan?.items ?? []).filter(i => i.status !== 'done' && i.status !== 'replanned').slice(0, 3)
  const _activity     = seedMode ? SEED_DATA.activityEntries   : spendLog.slice().sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 5)

  const handleAskFlowAI = () => {
    const prompt = `My Money Flow this week. Left to spend $${_leftToSpend.toFixed(0)} of $${_weeklyDisc.toFixed(0)}. Top habits: ${habits.map(h => h.title).join(', ') || 'none yet'}. What is your top suggestion?`
    openChatWithMessage(prompt)
  }

  // ── Right rail ────────────────────────────────────────────────────────────────
  const rightRail = (
    <>
      <WalletRail
        netWorth={_netWorth}
        accounts={_walletAccts}
        onOpenAccount={(a) => navigate(
          a.kind === 'cash' ? '/money/cash' :
          a.kind === 'invest' ? '/money/invest' :
          '/money-flow/debt'
        )}
      />

      <MasterPlanSummaryRail
        plan={advisorPlan}
        onOpenFullPlan={() => navigate('/money-flow/plan')}
      />

      <QuickActions
        onLogSpend={() => setShowLogSpend(true)}
        onPlanWeek={() => navigate('/money-flow/plan-week')}
      />

      <ActivityFeed entries={_activity} />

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

  // ── Render ────────────────────────────────────────────────────────────────────
  return (
    <MoneyLayout activeTab="overview" rightRail={rightRail}>
      {/* ── Hero chart ── */}
      <SmoothFlowChart
        monthlyIncome={_income}
        monthlyBills={_bills}
        monthlyDebtCost={_debtCost}
        anchor={{
          label:         'Net kept · since Dec 1, 2025',
          value:         _netWorth,
          subline:       `+${Math.round(((_netWorth / Math.max(1, _netWorth - _leftToSpend)) - 1) * 100)}% vs last month`,
          valuePositive: _netWorth >= 0,
        }}
        periods={['1D', '7D', '1M', '3M', 'All']}
        legend={[
          { key: 'income',   label: 'Income',    color: '#5eead4' },
          { key: 'out',      label: 'Out',       color: '#c4b5d8' },
          { key: 'debtCost', label: 'Debt cost', color: '#f87171' },
          { key: 'saved',    label: 'Saved',     color: '#86efac' },
        ]}
        callouts={[
          { label: 'Income',    value: _income,                color: '#5eead4', delta:  _income * 0.124   },
          { label: 'Out',       value: _bills,                 color: '#c4b5d8', delta: -_bills * 0.05     },
          { label: 'Debt cost', value: _debtCost,              color: '#f87171', delta: -88                },
          { label: 'Saved',     value: Math.max(0, _netWorth), color: '#86efac', delta:  _leftToSpend * 4  },
        ]}
      />

      {/* ── 6-month overview ── */}
      <p
        className="text-[10px] uppercase tracking-widest mb-3 mt-1 flex items-center gap-1.5"
        style={{ color: 'rgba(255,255,255,0.30)' }}
      >
        6-month overview
        <InfoTip label="Teal = income. Plum = fixed bills. Lighter shade = past months. Current month highlighted at full opacity." />
      </p>
      <div className="grid gap-3 mb-6" style={{ gridTemplateColumns: '1fr 280px' }}>
        <MonthHistoryChart income={_income} bills={_bills} />
        <TrendTakeaway income={_income} bills={_bills} navigate={navigate} />
      </div>

      {/* ── Allocation bar ── */}
      <InlineAllocationBar income={_income} bills={_bills} goalsMonthly={_goalsMonthly} />

      {/* ── Allocation targets ── */}
      <p
        className="text-[10px] uppercase tracking-widest mb-3"
        style={{ color: 'rgba(255,255,255,0.30)' }}
      >
        Allocation breakdown
      </p>
      <div className="grid grid-cols-3 gap-3 mb-6">
        <AllocationTargetCard
          label="Needs"
          pill="Primary living"
          pillColor="#d946ef"
          budget={Math.round(_income * 0.50)}
          spent={Math.round(_bills)}
          targetPct={0.50}
          actualPct={_needsPct}
          color="rgba(255,255,255,0.65)"
          sparkPts={SPARK_NEEDS}
        />
        <AllocationTargetCard
          label="Wants"
          pill="Lifestyle & fun"
          pillColor="#5eead4"
          budget={Math.round(_income * 0.30)}
          spent={_wantsSpent}
          targetPct={0.30}
          actualPct={_wantsPct}
          color="rgba(255,255,255,0.75)"
          sparkPts={SPARK_WANTS}
        />
        <AllocationTargetCard
          label="Savings"
          pill="Future growth"
          pillColor="#2dd4bf"
          budget={Math.round(_income * 0.20)}
          spent={Math.round(_goalsMonthly)}
          targetPct={0.20}
          actualPct={_savingsPct}
          color="#2dd4bf"
          sparkPts={SPARK_SAVINGS}
        />
      </div>

      {/* ── Master Plan top 3 ── */}
      {_top3.length > 0 ? (
        <>
          <div className="flex items-center gap-2 mb-3">
            <span className="text-[10px] uppercase tracking-widest font-semibold" style={{ color: '#d946ef' }}>
              From your Master Plan
            </span>
            <span className="text-[10px]" style={{ color: 'rgba(255,255,255,0.22)' }}>
              · this week's top 3 items
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-6">
            {_top3.map((item, i) => (
              <AdvisorItemCard
                key={item.id}
                item={item}
                index={i}
                onNavigate={() => navigate('/money-flow/plan')}
              />
            ))}
          </div>
        </>
      ) : (
        /* Empty state: prompt to build plan */
        <div
          className="rounded-lg p-5 mb-6"
          style={{ background: 'linear-gradient(135deg, rgba(45,212,191,0.08), rgba(167,139,250,0.06))', border: '1px solid rgba(45,212,191,0.18)' }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ListChecks size={16} style={{ color: '#2dd4bf' }} strokeWidth={1.75} />
              <span className="text-sm font-medium">Master Plan</span>
            </div>
            <button
              onClick={() => navigate('/money-flow/plan')}
              className="text-xs flex items-center gap-1 transition-opacity hover:opacity-70"
              style={{ color: '#2dd4bf' }}
            >
              Build your plan <ChevronRight size={12} />
            </button>
          </div>
          <p className="text-xs mt-2" style={{ color: 'rgba(255,255,255,0.50)' }}>
            Generate your personalised checklist. Takes about 2 minutes.
          </p>
        </div>
      )}

      {/* ── Modals ── */}
      {showLogSpend && <LogSpendModal onClose={() => setShowLogSpend(false)} onSave={addSpendEntry} />}
    </MoneyLayout>
  )
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function computeSpentThisWeek(spendLog) {
  const now = new Date()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - now.getDay())
  weekStart.setHours(0, 0, 0, 0)
  return (spendLog ?? [])
    .filter(e => new Date(e.date).getTime() >= weekStart.getTime() && e.amount < 0)
    .reduce((s, e) => s + Math.abs(e.amount), 0)
}
