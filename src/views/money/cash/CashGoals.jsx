import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'

// ─── Constants ────────────────────────────────────────────────────────────────

const CASH_SUB_NAV = [
  { label: 'Overview',      path: '/money/cash' },
  { label: 'Transactions',  path: '/money/cash/transactions' },
  { label: 'Budgets',       path: '/money/cash/budgets' },
  { label: 'Subscriptions', path: '/money/cash/subscriptions' },
  { label: 'Goals',         path: '/money/cash/goals' },
  { label: 'Accounts',      path: '/money/cash/accounts' },
]

const GOAL_PRESETS = [
  { type: 'emergency',  label: 'Emergency Fund', icon: '🛡', description: '3–6 months of expenses' },
  { type: 'vacation',   label: 'Vacation Fund',  icon: '✈', description: 'Save for a trip' },
  { type: 'purchase',   label: 'Major Purchase', icon: '🛒', description: 'Car, appliance, etc.' },
  { type: 'debt',       label: 'Debt Payoff',    icon: '💳', description: 'Eliminate a debt' },
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n)
}

function projectDoneDate(currentAmount, targetAmount, monthlyIncome, monthlyExpenses) {
  const savings = monthlyIncome - monthlyExpenses
  if (savings <= 0 || targetAmount <= currentAmount) return null
  const remaining = targetAmount - currentAmount
  const months = Math.ceil(remaining / savings)
  const date = new Date()
  date.setMonth(date.getMonth() + months)
  return { months, date: date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }
}

function getTrackStatus(goal) {
  if (!goal.targetDate || !goal.targetAmount) return null
  const total = goal.targetAmount
  const current = Number(goal.currentAmount) || 0
  const pct = total > 0 ? current / total : 0
  const now = Date.now()
  const created = new Date(goal.createdAt || now).getTime()
  const due = new Date(goal.targetDate).getTime()
  const elapsed = due > created ? (now - created) / (due - created) : 1
  if (pct >= elapsed + 0.05) return 'ahead'
  if (pct >= elapsed - 0.1)  return 'on_track'
  return 'behind'
}

const TRACK_LABELS = {
  ahead:    { label: 'Ahead',    color: '#4ade80' },
  on_track: { label: 'On Track', color: '#facc15' },
  behind:   { label: 'Behind',   color: '#f87171' },
}

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

function CashSubNav({ active }) {
  const navigate = useNavigate()
  return (
    <div className="flex gap-1 mb-6 overflow-x-auto">
      {CASH_SUB_NAV.map(item => (
        <button
          key={item.path}
          onClick={() => navigate(item.path)}
          className="px-3 py-1.5 text-xs font-medium rounded-full whitespace-nowrap transition-all"
          style={
            active === item.path
              ? { background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }
              : { background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }
          }
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

// ─── Progress ring ────────────────────────────────────────────────────────────

function ProgressRing({ pct, color = '#facc15', size = 72, stroke = 7 }) {
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(100, pct))
  const dash = (clamped / 100) * circ
  return (
    <svg width={size} height={size} className="flex-shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} stroke="rgba(255,255,255,0.08)" />
      <circle
        cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke}
        stroke={color}
        strokeDasharray={`${dash} ${circ}`}
        strokeDashoffset={circ / 4}
        strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 0.5s ease' }}
      />
      <text x={size / 2} y={size / 2} textAnchor="middle" dominantBaseline="middle"
        fill={color} fontSize="13" fontWeight="700">
        {clamped}%
      </text>
    </svg>
  )
}

// ─── Add goal modal ───────────────────────────────────────────────────────────

function AddGoalModal({ accounts, onAdd, onClose }) {
  const [form, setForm] = useState({
    type: 'savings', name: '', targetAmount: '', targetDate: '',
    currentAmount: '', accountId: '', notes: '',
  })
  const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }))
  const preset = GOAL_PRESETS.find(p => p.type === form.type)

  function handleSubmit() {
    if (!form.name.trim() || !form.targetAmount) return
    onAdd({
      ...form,
      targetAmount: parseFloat(form.targetAmount) || 0,
      currentAmount: parseFloat(form.currentAmount) || 0,
    })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)' }}>
      <div
        className="rounded-xl p-6 max-w-sm w-full"
        style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
      >
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-4">Add Goal</h3>

        <div className="mb-3">
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-2">Goal Type</label>
          <div className="grid grid-cols-2 gap-2">
            {GOAL_PRESETS.map(p => (
              <button
                key={p.type}
                onClick={() => set('type', p.type)}
                className="rounded-lg px-3 py-2 text-xs text-left transition-all"
                style={form.type === p.type
                  ? { background: 'rgba(250,204,21,0.15)', border: '1px solid rgba(250,204,21,0.4)', color: '#facc15' }
                  : { background: 'rgba(255,255,255,0.04)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-secondary)' }}
              >
                <span className="mr-1">{p.icon}</span> {p.label}
              </button>
            ))}
          </div>
          {preset && (
            <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-1.5">{preset.description}</p>
          )}
        </div>

        {[
          { label: 'Goal Name',         key: 'name',          type: 'text',   placeholder: 'e.g. 3-Month Emergency Fund' },
          { label: 'Target Amount ($)', key: 'targetAmount',  type: 'number', placeholder: '10000' },
          { label: 'Current Amount ($)', key: 'currentAmount', type: 'number', placeholder: '0' },
          { label: 'Target Date',        key: 'targetDate',    type: 'date',   placeholder: '' },
        ].map(f => (
          <div key={f.key} className="mb-3">
            <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">{f.label}</label>
            <input
              type={f.type}
              value={form[f.key]}
              onChange={e => set(f.key, e.target.value)}
              placeholder={f.placeholder}
              className="w-full text-sm rounded-lg px-3 py-2"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
            />
          </div>
        ))}

        {Object.keys(accounts).length > 0 && (
          <div className="mb-4">
            <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Linked Account (optional)</label>
            <select value={form.accountId} onChange={e => set('accountId', e.target.value)}
              className="w-full text-sm rounded-lg px-3 py-2"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}>
              <option value="">None</option>
              {Object.values(accounts).map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>
        )}

        <div className="flex gap-2">
          <button onClick={handleSubmit}
            className="px-4 py-1.5 text-xs font-medium rounded-lg"
            style={{ background: 'rgba(250,204,21,0.18)', color: '#facc15', border: '1px solid rgba(250,204,21,0.35)' }}>
            Add Goal
          </button>
          <button onClick={onClose} className="px-3 py-1.5 text-xs rounded-lg"
            style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Goal card ────────────────────────────────────────────────────────────────

function GoalCard({ goal, accounts, avgMonthlyIncome, avgMonthlyExpenses, actions }) {
  const pct = goal.targetAmount > 0
    ? Math.min(Math.round((Number(goal.currentAmount) / goal.targetAmount) * 100), 100)
    : 0
  const track = getTrackStatus(goal)
  const ts = track ? TRACK_LABELS[track] : null
  const projection = useMemo(() => projectDoneDate(
    Number(goal.currentAmount) || 0,
    goal.targetAmount,
    avgMonthlyIncome,
    avgMonthlyExpenses
  ), [goal.currentAmount, goal.targetAmount, avgMonthlyIncome, avgMonthlyExpenses])
  const preset = GOAL_PRESETS.find(p => p.type === goal.type)

  function updateCurrent() {
    const val = window.prompt('Update current amount ($):', String(goal.currentAmount || 0))
    if (val === null) return
    const n = parseFloat(val)
    if (Number.isFinite(n) && n >= 0) actions.updateCashGoal(goal.id, { currentAmount: n })
  }

  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-start gap-4">
        <ProgressRing pct={pct} color={ts?.color ?? '#facc15'} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <p className="text-sm font-semibold text-[color:var(--color-text-primary)] truncate">
              {preset?.icon} {goal.name}
            </p>
            {ts && (
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0"
                style={{ background: `${ts.color}18`, color: ts.color }}
              >
                {ts.label}
              </span>
            )}
          </div>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mb-2">
            {fmt(Number(goal.currentAmount) || 0)} / {fmt(goal.targetAmount)}
            {goal.targetDate && ` · target ${goal.targetDate}`}
          </p>
          {projection && (
            <p className="text-[11px] text-[color:var(--color-text-tertiary)]">
              At current rate: done ~{projection.date}
            </p>
          )}

          {/* Emergency fund helper */}
          {goal.type === 'emergency' && avgMonthlyExpenses > 0 && (
            <div className="mt-2 text-[11px] text-[color:var(--color-text-tertiary)]">
              <span>3-mo: {fmt(avgMonthlyExpenses * 3)}</span>
              <span className="mx-1.5 opacity-40">·</span>
              <span>6-mo: {fmt(avgMonthlyExpenses * 6)}</span>
            </div>
          )}

          {/* Debt payoff calculator */}
          {goal.type === 'debt' && goal.targetAmount > 0 && (
            <DebtPayoffCalc goal={goal} />
          )}

          {goal.accountId && accounts[goal.accountId] && (
            <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-1">
              Linked: {accounts[goal.accountId].name}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          onClick={updateCurrent}
          className="text-xs px-3 py-1.5 rounded-lg"
          style={{ background: 'rgba(250,204,21,0.1)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' }}
        >
          Update progress
        </button>
        <button
          onClick={() => actions.removeCashGoal(goal.id)}
          className="text-xs px-2.5 py-1.5 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.04)', color: 'var(--color-text-tertiary)', border: '1px solid var(--color-border-subtle)' }}
        >
          Delete
        </button>
      </div>
    </div>
  )
}

// ─── Debt payoff calculator ───────────────────────────────────────────────────

function DebtPayoffCalc({ goal }) {
  const [rate, setRate] = useState('18')
  const [extra, setExtra] = useState('0')

  const balance = Number(goal.currentAmount) || 0
  const r = parseFloat(rate) / 100 / 12
  const extraPayment = parseFloat(extra) || 0

  // Basic minimum payment estimate: 2% of balance or $25, whichever is higher
  const minPayment = Math.max(25, balance * 0.02)
  const totalPayment = minPayment + extraPayment

  function monthsToPayoff(bal, payment, monthlyRate) {
    if (payment <= 0 || monthlyRate <= 0) return null
    if (payment <= bal * monthlyRate) return null  // never pays off
    return Math.ceil(-Math.log(1 - (bal * monthlyRate) / payment) / Math.log(1 + monthlyRate))
  }

  const moBase  = monthsToPayoff(balance, minPayment, r)
  const moExtra = monthsToPayoff(balance, totalPayment, r)
  const savedMonths = moBase !== null && moExtra !== null ? moBase - moExtra : null

  const interestBase  = moBase  !== null ? minPayment  * moBase  - balance : null
  const interestExtra = moExtra !== null ? totalPayment * moExtra - balance : null
  const interestSaved = interestBase !== null && interestExtra !== null
    ? Math.max(0, interestBase - interestExtra) : null

  if (balance <= 0) return null

  return (
    <div
      className="mt-3 rounded-lg p-3 text-xs"
      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid var(--color-border-subtle)' }}
    >
      <p className="font-medium text-[color:var(--color-text-secondary)] mb-2">Payoff Calculator</p>
      <div className="flex gap-3 mb-2">
        <label className="flex flex-col gap-0.5">
          <span className="text-[color:var(--color-text-tertiary)]">APR %</span>
          <input type="number" value={rate} onChange={e => setRate(e.target.value)}
            className="w-16 rounded px-1.5 py-1 text-xs"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }} />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-[color:var(--color-text-tertiary)]">Extra $/mo</span>
          <input type="number" value={extra} onChange={e => setExtra(e.target.value)}
            className="w-20 rounded px-1.5 py-1 text-xs"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }} />
        </label>
      </div>
      <div className="text-[color:var(--color-text-tertiary)] space-y-0.5">
        {moBase !== null && <p>Min payment payoff: {moBase} mo · {fmt(interestBase || 0)} interest</p>}
        {moExtra !== null && extraPayment > 0 && <p>With extra: {moExtra} mo · {fmt(interestExtra || 0)} interest</p>}
        {interestSaved !== null && interestSaved > 0 && extraPayment > 0 && (
          <p style={{ color: '#4ade80' }}>Save {savedMonths} months · {fmt(interestSaved)} interest</p>
        )}
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function CashGoals() {
  const goals    = useStoreSelector(s => s.cashGoals)
  const accounts = useStoreSelector(s => s.cashAccounts)
  const txns     = useStoreSelector(s => s.cashTransactions)
  const actions  = useStoreActions()

  const [showAdd, setShowAdd] = useState(false)

  const { avgMonthlyIncome, avgMonthlyExpenses } = useMemo(() => {
    const bounds = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    let inc = 0, exp = 0
    Object.values(txns).forEach(t => {
      if (t.date < bounds) return
      const a = Number(t.amount) || 0
      if (a > 0) inc += a
      else exp += Math.abs(a)
    })
    return { avgMonthlyIncome: inc / 3, avgMonthlyExpenses: exp / 3 }
  }, [txns])

  const goalList = useMemo(() => Object.values(goals).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')), [goals])

  return (
    <MoneyLayout activeTab="cash">
      <CashSubNav active="/money/cash/goals" />

      <div className="flex items-center justify-between mb-4 gap-4">
        <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
          Savings Goals
        </h2>
        <button
          onClick={() => setShowAdd(true)}
          className="px-3 py-1.5 text-xs rounded-lg"
          style={{ background: 'rgba(250,204,21,0.1)', color: '#facc15', border: '1px solid rgba(250,204,21,0.3)' }}
        >
          + Add Goal
        </button>
      </div>

      {goalList.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-6">
          {GOAL_PRESETS.map(p => (
            <button
              key={p.type}
              onClick={() => setShowAdd(true)}
              className="rounded-xl p-4 text-left transition-all hover:border-amber-400/30"
              style={{ background: 'var(--color-bg-glass)', border: '1px dashed var(--color-border-subtle)' }}
            >
              <p className="text-xl mb-1">{p.icon}</p>
              <p className="text-xs font-medium text-[color:var(--color-text-primary)]">{p.label}</p>
              <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">{p.description}</p>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {goalList.map(goal => (
            <GoalCard
              key={goal.id}
              goal={goal}
              accounts={accounts}
              avgMonthlyIncome={avgMonthlyIncome}
              avgMonthlyExpenses={avgMonthlyExpenses}
              actions={actions}
            />
          ))}
        </div>
      )}

      {showAdd && (
        <AddGoalModal
          accounts={accounts}
          onAdd={data => actions.addCashGoal(data)}
          onClose={() => setShowAdd(false)}
        />
      )}
    </MoneyLayout>
  )
}
