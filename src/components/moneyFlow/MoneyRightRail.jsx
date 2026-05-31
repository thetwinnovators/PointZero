// src/components/moneyFlow/MoneyRightRail.jsx
// Persistent right-rail shown on every Money Flow page.
// Self-contained: reads its own store data, manages LogSpend modal, seed mode.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSeedMode } from '../../lib/moneyFlow/seedContext.js'
import { SEED_DATA } from '../../lib/moneyFlow/seedData.js'
import { useStoreSelector, useStoreActions } from '../../store/useStore.js'
import { annualizeIncome } from '../../lib/money/onboardingDefaults.js'
import { openChatWithMessage } from '../../lib/chatPanelState.js'
import { evaluateCheckIn } from '../../lib/moneyFlow/replanEngine.js'
import { detectHabits } from '../../lib/moneyFlow/habitDetect.js'
import WalletRail from './WalletRail.jsx'
import QuickActions from './QuickActions.jsx'
import AskFlowAIPill from './AskFlowAIPill.jsx'
import { Modal } from '../ui/Modal.jsx'
import Button from '../ui/Button.jsx'
import { ListChecks, ChevronRight, CalendarDays, AlertTriangle, Zap as ZapIcon } from 'lucide-react'

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmtDollar(n) {
  if (n == null) return '$—'
  const abs = Math.abs(n)
  if (abs >= 1000) return `$${(n / 1000).toFixed(1)}k`
  return `$${Math.round(n)}`
}

function computeSpentThisWeek(spendLog) {
  const now = new Date()
  const weekStart = new Date(now)
  weekStart.setDate(now.getDate() - now.getDay())
  weekStart.setHours(0, 0, 0, 0)
  return (spendLog ?? [])
    .filter(e => new Date(e.date).getTime() >= weekStart.getTime() && e.amount < 0)
    .reduce((s, e) => s + Math.abs(e.amount), 0)
}

// ── LogSpendModal ──────────────────────────────────────────────────────────────

const SEED_MERCHANTS    = ['Groceries', 'Coffee shop', 'Gas station', 'Pharmacy', 'Restaurant', 'Supermarket', 'Gym', 'Transport']
const SPEND_CATEGORIES  = ['Groceries', 'Bills', 'Fun', 'Transport', 'Health', 'Dining', 'Shopping', 'Other']
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Gift', 'Refund', 'Tax', 'Side hustle', 'Other']

function LogSpendModal({ onClose, onSave }) {
  const [type,     setType]     = useState('expense')
  const [amount,   setAmount]   = useState(25)
  const [category, setCategory] = useState('Groceries')
  const [merchant, setMerchant] = useState('')
  const [date,     setDate]     = useState(new Date().toISOString().slice(0, 10))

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
      id:        `spend-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      amount:    -Math.abs(Number(amount)),
      category,
      merchant:  merchant.trim() || category,
      date,
      source:    'manual',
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
          <input
            type="range" min={0} max={500} step={5} value={amount}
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
            type="text" value={merchant}
            onChange={e => setMerchant(e.target.value)}
            placeholder={isExpense ? "e.g. Sainsbury's" : 'e.g. Company Ltd'}
            className="glass-input w-full"
          />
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

// ── DailyCheckin ───────────────────────────────────────────────────────────────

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
      <div className="rounded-xl px-4 py-3 flex items-start justify-between gap-3"
        style={{ background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.25)' }}>
        <div className="flex items-start gap-2 flex-1 min-w-0">
          <CalendarDays size={14} strokeWidth={1.75} style={{ color: '#2dd4bf', flexShrink: 0, marginTop: 2 }} />
          <div>
            <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">Monthly check-in due</p>
            <p className="text-sm text-[color:var(--color-text-secondary)]">
              Takes 30 seconds.{' '}
              <button onClick={() => navigate('/money-flow/checkin')} className="font-medium" style={{ color: '#2dd4bf' }}>
                Start →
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
          <div className="rounded-xl px-4 py-3 flex items-start justify-between gap-3"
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

  const debts  = onboarding.debts ?? []
  const goals  = onboarding.goals ?? []
  const fohok  = onboarding.retirement?.fourOhOneK ?? {}
  let insight  = ''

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
      if (leavingOnTable > 0) insight = `Contributing ${fohok.contribPct}% but match cap is ${matchCapPct}% — ${fmtDollar(leavingOnTable)}/yr left on the table.`
    }
  }
  if (!insight && goals.length > 0) {
    const total = goals.reduce((s, g) => s + (Number(g.monthlyNeeded) || 0), 0)
    insight = `${goals.length} goal${goals.length !== 1 ? 's' : ''} need ${fmtDollar(total)}/month combined.`
  }
  if (!insight) insight = 'Money Flow is ready. Check your plan to stay on track.'

  return (
    <div className="rounded-xl px-4 py-3 flex items-start justify-between gap-3"
      style={{ background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.25)' }}>
      <div className="flex items-start gap-2 flex-1 min-w-0">
        <ZapIcon size={14} strokeWidth={1.75} style={{ color: '#a78bfa', flexShrink: 0, marginTop: 2 }} />
        <div>
          <p className="text-xs font-semibold text-[color:var(--color-text-primary)] mb-0.5">FlowAI insight</p>
          <p className="text-sm text-[color:var(--color-text-secondary)]">{insight}</p>
        </div>
      </div>
      <button onClick={handleDismiss} aria-label="Dismiss" className="text-[color:var(--color-text-tertiary)] flex-shrink-0" style={{ fontSize: 16 }}>×</button>
    </div>
  )
}

// ── MasterPlanSummaryRail ──────────────────────────────────────────────────────

function MasterPlanSummaryRail({ plan, onOpenFullPlan }) {
  const [mode, setMode] = useState(50)
  const modeLabel = mode < 33 ? 'Less Strict' : mode > 66 ? 'Strict' : 'Balanced'
  const progress  = plan?.progress ?? {}

  return (
    <div className="mf-card mf-card--gradient-border">
      <div className="rounded-[13px] p-4" style={{ background: 'rgba(8,10,18,0.92)' }}>
        <div className="flex items-center gap-2 mb-3">
          <ListChecks size={14} className="text-teal-300" strokeWidth={1.75} />
          <span className="text-[10px] uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.45)' }}>Master Plan</span>
        </div>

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

        <div className="mb-4 pb-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="flex justify-between items-center mb-2">
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.50)' }}>Advisor mode</span>
            <span className="text-[11px] font-semibold" style={{ color: '#2dd4bf' }}>{modeLabel}</span>
          </div>
          <div className="relative" style={{ height: 20 }}>
            <div className="absolute inset-y-[7px] left-0 right-0 rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }} />
            <div className="absolute inset-y-[7px] left-0 rounded-full"
              style={{ width: `${mode}%`, background: 'linear-gradient(90deg, rgba(45,212,191,0.45), rgba(45,212,191,0.90))' }}
            />
            <input
              type="range" min={0} max={100} value={mode}
              onChange={e => setMode(Number(e.target.value))}
              className="absolute inset-0 w-full cursor-pointer"
              style={{ opacity: 0, margin: 0 }}
            />
            <div
              className="absolute top-[2px] w-4 h-4 rounded-full border-2 pointer-events-none"
              style={{ left: `calc(${mode}% - 8px)`, borderColor: '#2dd4bf', background: '#0b0f1c' }}
            />
          </div>
          <div className="flex justify-between text-[10px] uppercase tracking-[0.08em] mt-1.5" style={{ color: 'rgba(255,255,255,0.22)' }}>
            <span>Less strict</span><span>Strict</span>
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

// ── Main export ────────────────────────────────────────────────────────────────

export default function MoneyRightRail() {
  const navigate = useNavigate()
  const { addSpendEntry } = useStoreActions()
  const { seedMode } = useSeedMode()

  // Store
  const onboarding          = useStoreSelector(s => s.moneyFlowOnboarding)
  const advisorPlan         = useStoreSelector(s => s.moneyFlowAdvisorPlan)
  const checkIns            = useStoreSelector(s => s.moneyFlowCheckIns)    || []
  const advisorGoals        = useStoreSelector(s => s.moneyFlowGoals)
  const cashAccountsMap     = useStoreSelector(s => s.cashAccounts)         || {}
  const investAccountsMap   = useStoreSelector(s => s.investAccounts)       || {}
  const propertyMortgagesMap = useStoreSelector(s => s.propertyMortgages)   || {}
  const spendLog            = useStoreSelector(s => s.moneyFlowSpendLog)    || []

  const cashAccounts      = Object.values(cashAccountsMap)
  const investAccounts    = Object.values(investAccountsMap)
  const propertyMortgages = Object.values(propertyMortgagesMap)

  // Computed
  const debtsTotal    = (onboarding?.debts ?? []).reduce((s, d) => s + (Number(d.balance) || 0), 0)
  const cashTotal     = cashAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const investTotal   = investAccounts.reduce((s, a) => s + (Number(a.balance) || 0), 0)
  const propertyTotal = propertyMortgages.reduce((s, a) => s + (Number(a.equity ?? a.value) || 0), 0)
  const netWorth      = cashTotal + investTotal + propertyTotal - debtsTotal

  const walletAccounts = [
    ...cashAccounts.slice(0, 2).map(a => ({ id: a.id,  label: a.name ?? a.label ?? 'Cash',   kind: 'cash',   balance: a.balance,              accent: '#2dd4bf' })),
    ...investAccounts.slice(0, 1).map(a => ({ id: a.id, label: a.name ?? a.label ?? 'Invest', kind: 'invest', balance: a.balance,              accent: '#a78bfa' })),
    ...(onboarding?.debts ?? []).slice(0, 1).map(d => ({ id: d.id, label: d.type,             kind: 'debt',   balance: -(Number(d.balance)||0), accent: '#f87171' })),
  ].slice(0, 4)

  // Income/bills for AskFlowAI prompt
  const monthlyNetIncome = (() => {
    const v1 = annualizeIncome(Number(onboarding?.income?.net ?? 0), onboarding?.income?.frequency ?? 'monthly') / 12
    if (v1 > 0) return v1
    const src = onboarding?.incomeSource
    if (Number(src?.takeHomePerPaycheck ?? 0) > 0) return annualizeIncome(src.takeHomePerPaycheck, src.cadence ?? 'biweekly') / 12
    return 0
  })()
  const totalFixedBills = (() => {
    const v1 = (onboarding?.bills ?? []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
    if (v1 > 0) return v1
    return (onboarding?.recurringBills ?? []).reduce((s, b) => s + (Number(b.amount) || 0), 0)
  })()
  const weeklyDisc    = ((monthlyNetIncome - totalFixedBills) * 12) / 52
  const spentThisWeek = computeSpentThisWeek(spendLog)
  const leftToSpend   = weeklyDisc - spentThisWeek
  const habits        = detectHabits(spendLog, weeklyDisc)

  // Seed overrides
  const _netWorth    = seedMode ? SEED_DATA.netWorth        : netWorth
  const _walletAccts = seedMode ? SEED_DATA.walletAccounts  : walletAccounts
  const _plan        = seedMode ? SEED_DATA.plan            : advisorPlan
  const _weeklyDisc  = seedMode ? (SEED_DATA.monthlyNetIncome - SEED_DATA.totalFixedBills) * 12 / 52 : weeklyDisc
  const _leftToSpend = seedMode ? _weeklyDisc - SEED_DATA.spentThisWeek : leftToSpend

  const [showLogSpend, setShowLogSpend] = useState(false)

  const handleAskFlowAI = () => {
    const prompt = `My Money Flow this week. Left to spend $${_leftToSpend.toFixed(0)} of $${_weeklyDisc.toFixed(0)}. Top habits: ${habits.map(h => h.title).join(', ') || 'none yet'}. What is your top suggestion?`
    openChatWithMessage(prompt)
  }

  return (
    <div className="space-y-4">
      <WalletRail
        netWorth={_netWorth}
        accounts={_walletAccts}
        onOpenAccount={(a) => navigate(
          a.kind === 'cash'   ? '/money/cash'   :
          a.kind === 'invest' ? '/money/invest' :
          '/money-flow/debt'
        )}
        onUploadStatement={() => navigate('/money-flow/transactions')}
        onAddAccounts={() => {
          navigate('/money-flow/transactions')
          setTimeout(() => window.dispatchEvent(new CustomEvent('mf:open-accounts')), 120)
        }}
      />

      <MasterPlanSummaryRail
        plan={_plan}
        onOpenFullPlan={() => navigate('/money-flow/plan')}
      />

      <QuickActions onLogSpend={() => setShowLogSpend(true)} />

      <DailyCheckin
        onboarding={onboarding}
        advisorPlan={advisorPlan}
        checkIns={checkIns}
        advisorGoals={advisorGoals}
        navigate={navigate}
      />

      {showLogSpend && (
        <LogSpendModal
          onClose={() => setShowLogSpend(false)}
          onSave={addSpendEntry}
        />
      )}
    </div>
  )
}
