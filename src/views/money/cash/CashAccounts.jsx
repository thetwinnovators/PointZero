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

const ACCOUNT_TYPES = [
  { value: 'checking', label: 'Checking',  icon: '🏦' },
  { value: 'savings',  label: 'Savings',   icon: '💰' },
  { value: 'hysa',     label: 'HYSA',      icon: '📈' },
  { value: 'credit',   label: 'Credit',    icon: '💳' },
  { value: 'other',    label: 'Other',     icon: '🏧' },
]

const TYPE_COLORS = {
  checking: { background: 'rgba(96,165,250,0.1)',  color: '#60a5fa' },
  savings:  { background: 'rgba(74,222,128,0.1)',  color: '#4ade80' },
  hysa:     { background: 'rgba(167,139,250,0.1)', color: '#a78bfa' },
  credit:   { background: 'rgba(248,113,113,0.1)', color: '#f87171' },
  other:    { background: 'rgba(45,212,191,0.1)',  color: '#2dd4bf' },
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtFull(n) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n || 0)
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

// ─── Add account form ─────────────────────────────────────────────────────────

function AddAccountForm({ onAdd, onClose }) {
  const [form, setForm] = useState({
    name: '', type: 'checking', institution: '', balance: '', notes: '',
  })
  const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }))

  function handleSubmit(e) {
    e.preventDefault()
    if (!form.name.trim()) return
    onAdd({ ...form, balance: parseFloat(form.balance) || 0 })
    onClose()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl p-5 mb-5"
      style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
    >
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-4">Add Account</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Account Name *</label>
          <input
            type="text"
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="Chase Checking"
            required
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
          />
        </div>
        <div>
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Type</label>
          <select
            value={form.type}
            onChange={e => set('type', e.target.value)}
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
          >
            {ACCOUNT_TYPES.map(t => (
              <option key={t.value} value={t.value}>{t.icon} {t.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Institution</label>
          <input
            type="text"
            value={form.institution}
            onChange={e => set('institution', e.target.value)}
            placeholder="Chase, Ally, etc."
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
          />
        </div>
        <div>
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Current Balance ($)</label>
          <input
            type="number"
            step="0.01"
            value={form.balance}
            onChange={e => set('balance', e.target.value)}
            placeholder="5000.00"
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-xs text-[color:var(--color-text-secondary)] mb-1">Notes (optional)</label>
          <input
            type="text"
            value={form.notes}
            onChange={e => set('notes', e.target.value)}
            placeholder="e.g. 4.5% APY HYSA for emergency fund"
            className="w-full text-sm rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)', outline: 'none' }}
          />
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button
          type="submit"
          className="px-4 py-1.5 text-xs font-medium rounded-lg"
          style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
        >
          Add Account
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 text-xs rounded-lg"
          style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

// ─── Account card ─────────────────────────────────────────────────────────────

function AccountCard({ account, actions }) {
  const [editingBalance, setEditingBalance] = useState(false)
  const [balanceDraft,   setBalanceDraft]   = useState(String(account.balance))
  const [editingNote,    setEditingNote]    = useState(false)
  const [noteDraft,      setNoteDraft]      = useState(account.notes || '')
  const [confirmDelete,  setConfirmDelete]  = useState(false)

  const typeInfo = ACCOUNT_TYPES.find(t => t.value === account.type) || ACCOUNT_TYPES[4]
  const tc       = TYPE_COLORS[account.type] || TYPE_COLORS.other

  function commitBalance() {
    const n = parseFloat(balanceDraft.replace(/[^0-9.\-]/g, ''))
    if (Number.isFinite(n)) actions.updateCashAccount(account.id, { balance: n })
    setEditingBalance(false)
  }

  function commitNote() {
    actions.updateCashAccount(account.id, { notes: noteDraft.trim() })
    setEditingNote(false)
  }

  return (
    <div
      className="rounded-xl p-5"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <span className="text-xl flex-shrink-0">{typeInfo.icon}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[color:var(--color-text-primary)] truncate">{account.name}</p>
            {account.institution && (
              <p className="text-[11px] text-[color:var(--color-text-tertiary)]">{account.institution}</p>
            )}
          </div>
        </div>
        <span
          className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
          style={tc}
        >
          {typeInfo.label}
        </span>
      </div>

      {/* Balance — inline edit */}
      <div className="mb-3">
        {editingBalance ? (
          <div className="flex items-center gap-2">
            <input
              autoFocus
              type="number"
              step="0.01"
              value={balanceDraft}
              onChange={e => setBalanceDraft(e.target.value)}
              onBlur={commitBalance}
              onKeyDown={e => e.key === 'Enter' && commitBalance()}
              className="text-2xl font-bold w-40 bg-transparent rounded px-2 py-0.5"
              style={{ border: '1px solid rgba(45,212,191,0.4)', color: 'var(--color-text-primary)', outline: 'none' }}
            />
            <span className="text-xs text-[color:var(--color-text-tertiary)]">↵ to save</span>
          </div>
        ) : (
          <button
            onClick={() => { setBalanceDraft(String(account.balance)); setEditingBalance(true) }}
            className="text-2xl font-bold hover:opacity-80 transition-opacity text-left"
            style={{ color: (account.balance || 0) >= 0 ? 'var(--color-text-primary)' : '#f87171' }}
            title="Click to update balance"
          >
            {fmtFull(account.balance || 0)}
          </button>
        )}
        <p className="text-[11px] text-[color:var(--color-text-tertiary)] mt-0.5">
          Updated {account.updatedAt ? new Date(account.updatedAt).toLocaleDateString() : 'never'}
          <span className="ml-1.5 opacity-70">(click balance to edit)</span>
        </p>
      </div>

      {/* Note — inline edit */}
      <div className="mb-4">
        {editingNote ? (
          <textarea
            autoFocus
            value={noteDraft}
            onChange={e => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            rows={2}
            className="w-full text-xs rounded-lg px-3 py-2 resize-none"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(45,212,191,0.3)', color: 'var(--color-text-primary)', outline: 'none' }}
          />
        ) : (
          <button
            onClick={() => { setNoteDraft(account.notes || ''); setEditingNote(true) }}
            className="text-xs text-left w-full text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
          >
            {account.notes || '+ Add a note…'}
          </button>
        )}
      </div>

      {/* Actions */}
      {confirmDelete ? (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-[color:var(--color-text-tertiary)]">Delete this account?</span>
          <button
            onClick={() => actions.removeCashAccount(account.id)}
            className="px-2.5 py-1 rounded-lg"
            style={{ background: 'rgba(248,113,113,0.15)', color: '#f87171', border: '1px solid rgba(248,113,113,0.3)' }}
          >
            Yes, delete
          </button>
          <button
            onClick={() => setConfirmDelete(false)}
            className="px-2.5 py-1 rounded-lg"
            style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          onClick={() => setConfirmDelete(true)}
          className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[#f87171] transition-colors"
        >
          Delete account
        </button>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function CashAccounts() {
  const accounts = useStoreSelector(s => s.cashAccounts)
  const actions  = useStoreActions()
  const [showAdd, setShowAdd] = useState(false)

  const list = useMemo(
    () => Object.values(accounts).sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [accounts]
  )

  const total = useMemo(
    () => list.reduce((s, a) => s + (Number(a.balance) || 0), 0),
    [list]
  )

  return (
    <MoneyLayout activeTab="cash">
      <div className="flex gap-6">
        <CashSideNav active="/money/cash/accounts" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-4 gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
                Cash Accounts
              </h2>
              {list.length > 0 && (
                <p className="text-xs text-[color:var(--color-text-tertiary)] mt-0.5">
                  {list.length} account{list.length !== 1 ? 's' : ''} ·{' '}
                  <strong style={{ color: total >= 0 ? '#4ade80' : '#f87171' }}>
                    {fmtFull(total)}
                  </strong>{' '}
                  total
                </p>
              )}
            </div>
            <button
              onClick={() => setShowAdd(v => !v)}
              className="px-3 py-1.5 text-xs rounded-lg"
              style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }}
            >
              + Add Account
            </button>
          </div>

          {showAdd && (
            <AddAccountForm
              onAdd={data => actions.addCashAccount(data)}
              onClose={() => setShowAdd(false)}
            />
          )}

          {list.length === 0 && !showAdd ? (
            <div
              className="rounded-xl p-8 text-center text-sm text-[color:var(--color-text-tertiary)]"
              style={{ background: 'var(--color-bg-glass)', border: '1px dashed var(--color-border-subtle)' }}
            >
              No accounts added yet. Click "+ Add Account" to get started.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {list.map(acct => (
                <AccountCard key={acct.id} account={acct} actions={actions} />
              ))}
            </div>
          )}
        </div>
      </div>
    </MoneyLayout>
  )
}
