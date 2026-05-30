import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'

// ─── Constants ────────────────────────────────────────────────────────────────

export const CASH_CATEGORIES = [
  'Housing', 'Food & Dining', 'Transportation', 'Utilities',
  'Healthcare', 'Entertainment', 'Shopping', 'Subscriptions',
  'Travel', 'Personal Care', 'Education', 'Savings', 'Other',
]

const CASH_SUB_NAV = [
  { label: 'Overview',      path: '/money/cash' },
  { label: 'Transactions',  path: '/money/cash/transactions' },
  { label: 'Budgets',       path: '/money/cash/budgets' },
  { label: 'Subscriptions', path: '/money/cash/subscriptions' },
  { label: 'Goals',         path: '/money/cash/goals' },
  { label: 'Accounts',      path: '/money/cash/accounts' },
]

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n || 0)
}

function getMonthBounds() {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  return { start, end: now.toISOString().slice(0, 10) }
}

function progressColor(pct) {
  if (pct >= 100) return '#f87171'
  if (pct >= 75)  return '#2dd4bf'
  return '#4ade80'
}

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

function CashSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Cash
      </p>
      <div className="flex flex-col gap-0.5">
        {CASH_SUB_NAV.map(item => (
          <button
            key={item.path}
            onClick={() => navigate(item.path)}
            className="px-3 py-2 text-xs font-medium rounded-lg text-left transition-all"
            style={
              active === item.path
                ? { background: 'rgba(45,212,191,0.15)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }
                : { background: 'transparent', color: 'var(--color-text-secondary)', border: '1px solid transparent' }
            }
          >
            {item.label}
          </button>
        ))}
      </div>
    </aside>
  )
}

// ─── Cap editor (inline) ──────────────────────────────────────────────────────

function CapEditor({ value, onSave }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(String(value || ''))

  function commit() {
    const n = parseFloat(draft.replace(/[^0-9.]/g, ''))
    if (Number.isFinite(n) && n >= 0) onSave(n)
    setEditing(false)
  }

  if (editing) {
    return (
      <span className="flex items-center gap-1">
        <input
          autoFocus
          type="text"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => e.key === 'Enter' && commit()}
          className="w-24 text-sm rounded px-2 py-0.5"
          style={{
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(45,212,191,0.4)',
            color: 'var(--color-text-primary)',
            outline: 'none',
          }}
        />
      </span>
    )
  }
  return (
    <button
      className="text-sm font-medium hover:opacity-80 transition-opacity"
      style={{ color: value ? 'var(--color-text-primary)' : '#2dd4bf' }}
      onClick={() => { setDraft(String(value || '')); setEditing(true) }}
    >
      {value ? fmt(value) : '+ Set cap'}
    </button>
  )
}

// ─── Category budget row ──────────────────────────────────────────────────────

function BudgetRow({ category, budget, spent }) {
  const actions = useStoreActions()
  const cap     = Number(budget?.cap) || 0
  const rollover = Boolean(budget?.rollover)
  const pct     = cap > 0 ? Math.min(Math.round((spent / cap) * 100), 200) : 0
  const color   = cap > 0 ? progressColor(pct) : 'rgba(255,255,255,0.15)'

  function handleSaveCap(n) {
    actions.setCashBudget(category, { ...(budget || {}), cap: n })
  }

  function handleToggleRollover() {
    actions.setCashBudget(category, { ...(budget || {}), rollover: !rollover })
  }

  return (
    <div
      className="rounded-xl p-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <p className="text-sm font-medium text-[color:var(--color-text-primary)]">{category}</p>
          <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
            {cap > 0 ? `${fmt(spent)} of ${fmt(cap)} spent` : `${fmt(spent)} spent · no cap set`}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <CapEditor value={cap || null} onSave={handleSaveCap} />
          {cap > 0 && (
            <p className="text-[11px] mt-0.5" style={{ color }}>
              {pct}%{pct >= 100 ? ' — over budget!' : ''}
            </p>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 rounded-full overflow-hidden mb-3" style={{ background: 'rgba(255,255,255,0.07)' }}>
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${Math.min(pct, 100)}%`, background: color }}
        />
      </div>

      {/* Rollover toggle */}
      <label className="flex items-center gap-2 cursor-pointer w-fit">
        <span
          className="relative inline-flex h-4 w-7 items-center rounded-full transition-colors"
          style={{ background: rollover ? 'rgba(45,212,191,0.4)' : 'rgba(255,255,255,0.12)' }}
        >
          <span
            className="inline-block h-3 w-3 rounded-full bg-white transition-transform"
            style={{ transform: `translateX(${rollover ? 12 : 2}px)` }}
          />
        </span>
        <input type="checkbox" checked={rollover} onChange={handleToggleRollover} className="sr-only" />
        <span className="text-[11px] text-[color:var(--color-text-tertiary)]">Rollover unused</span>
      </label>

      {/* Yearly trend placeholder */}
      <div
        className="mt-3 rounded-lg px-3 py-2 text-[11px] text-[color:var(--color-text-tertiary)] flex items-center justify-center"
        style={{ background: 'rgba(255,255,255,0.025)', border: '1px dashed rgba(255,255,255,0.08)', minHeight: '36px' }}
      >
        12-month trend · add 3+ months of data to see chart
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function CashBudgets() {
  const txns    = useStoreSelector(s => s.cashTransactions)
  const budgets = useStoreSelector(s => s.cashBudgets)

  const { start, end } = useMemo(getMonthBounds, [])

  const spentByCategory = useMemo(() => {
    const map = {}
    Object.values(txns).forEach(t => {
      if (t.date < start || t.date > end) return
      const a = Number(t.amount) || 0
      if (a >= 0) return
      map[t.category] = (map[t.category] || 0) + Math.abs(a)
    })
    return map
  }, [txns, start, end])

  return (
    <MoneyLayout activeTab="cash">
      <div className="flex gap-6">
        <CashSideNav active="/money/cash/budgets" />
        <div className="flex-1 min-w-0">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest mb-1">
              Monthly Budgets
            </h2>
            <p className="text-xs text-[color:var(--color-text-tertiary)]">
              Set a monthly spending cap per category. Click any cap amount to edit it inline.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {CASH_CATEGORIES.map(cat => (
              <BudgetRow
                key={cat}
                category={cat}
                budget={budgets[cat] || null}
                spent={spentByCategory[cat] || 0}
              />
            ))}
          </div>
        </div>
      </div>
    </MoneyLayout>
  )
}
