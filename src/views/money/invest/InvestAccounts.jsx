import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'
import { currentLimits } from '../../../lib/money/irsLimits.js'

// ─── Sub-nav (shared pattern) ─────────────────────────────────────────────────

const INVEST_SUB_NAV = [
  { label: 'Overview',     path: '/money/invest' },
  { label: 'Accounts',     path: '/money/invest/accounts' },
  { label: 'Allocation',   path: '/money/invest/allocation' },
  { label: 'Concepts',     path: '/money/invest/concepts' },
  { label: 'Calculators',  path: '/money/invest/calculators' },
  { label: 'Earnings',     path: '/money/invest/earnings' },
  { label: '401(k)',        path: '/money/invest/401k' },
]

function InvestSideNav({ active }) {
  const navigate = useNavigate()
  return (
    <aside className="flex-shrink-0 self-start sticky top-6" style={{ width: 148 }}>
      <p className="text-[10px] uppercase tracking-widest px-2 mb-1.5" style={{ color: 'var(--color-text-tertiary)' }}>
        Invest
      </p>
      <div className="flex flex-col gap-0.5">
        {INVEST_SUB_NAV.map(item => (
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

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

const TAX_ADV_TYPES = new Set(['roth', 'traditional', 'hsa', '401k', 'ira', 'roth_ira', 'traditional_ira', '403b', 'sep_ira', 'solo_401k'])

function isTaxAdvantaged(type) {
  return TAX_ADV_TYPES.has((type || '').toLowerCase())
}

function limitKeyForType(type) {
  const t = (type || '').toLowerCase()
  if (t === '401k' || t === '403b') return 'employeeDeferral401k'
  if (t === 'hsa') return 'hsaIndividual'
  return 'iraContribution'
}

const ACCT_TYPE_COLORS = {
  taxable: { bg: 'rgba(45,212,191,0.12)', fg: '#2dd4bf' },
  roth: { bg: 'rgba(74,222,128,0.12)', fg: '#4ade80' },
  roth_ira: { bg: 'rgba(74,222,128,0.12)', fg: '#4ade80' },
  traditional: { bg: 'rgba(96,165,250,0.12)', fg: '#60a5fa' },
  traditional_ira: { bg: 'rgba(96,165,250,0.12)', fg: '#60a5fa' },
  ira: { bg: 'rgba(96,165,250,0.12)', fg: '#60a5fa' },
  hsa: { bg: 'rgba(192,132,252,0.12)', fg: '#c084fc' },
  '401k': { bg: 'rgba(249,115,22,0.12)', fg: '#f97316' },
  '403b': { bg: 'rgba(249,115,22,0.12)', fg: '#f97316' },
  sep_ira: { bg: 'rgba(251,113,133,0.12)', fg: '#fb7185' },
  solo_401k: { bg: 'rgba(232,121,249,0.12)', fg: '#e879f9' },
  other: { bg: 'rgba(148,163,184,0.12)', fg: '#94a3b8' },
}

const ACCT_TYPE_LABELS = {
  taxable: 'Taxable',
  roth: 'Roth IRA',
  roth_ira: 'Roth IRA',
  traditional: 'Traditional IRA',
  traditional_ira: 'Traditional IRA',
  ira: 'IRA',
  hsa: 'HSA',
  '401k': '401(k)',
  '403b': '403(b)',
  sep_ira: 'SEP-IRA',
  solo_401k: 'Solo 401(k)',
  other: 'Other',
}

// ─── Holdings Table ───────────────────────────────────────────────────────────

function HoldingsTable({ holdings, accountId }) {
  const acctHoldings = useMemo(
    () => Object.values(holdings).filter(h => h.accountId === accountId),
    [holdings, accountId]
  )

  if (acctHoldings.length === 0) {
    return (
      <p className="text-xs text-[color:var(--color-text-tertiary)] py-2 pl-1">
        No holdings recorded. Add holdings below to track cost basis and gain/loss.
      </p>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[color:var(--color-text-tertiary)]">
            <th className="text-left py-1.5 font-normal pr-3">Ticker</th>
            <th className="text-right py-1.5 font-normal pr-3">Shares</th>
            <th className="text-right py-1.5 font-normal pr-3">Cost/Share</th>
            <th className="text-right py-1.5 font-normal pr-3">Price</th>
            <th className="text-right py-1.5 font-normal pr-3">Value</th>
            <th className="text-right py-1.5 font-normal pr-3">G/L $</th>
            <th className="text-right py-1.5 font-normal">G/L %</th>
          </tr>
        </thead>
        <tbody>
          {acctHoldings.map(h => {
            const shares = Number(h.shares) || 0
            const cost = Number(h.costBasisPerShare) || 0
            const price = Number(h.currentPrice) || cost
            const totalCost = shares * cost
            const totalVal = shares * price
            const gl = totalVal - totalCost
            const glPct = totalCost > 0 ? (gl / totalCost) * 100 : 0
            const glColor = gl >= 0 ? '#4ade80' : '#f87171'

            return (
              <tr
                key={h.id}
                className="border-t"
                style={{ borderColor: 'var(--color-border-subtle)' }}
              >
                <td className="py-2 pr-3 font-semibold text-[color:var(--color-text-primary)]">
                  {h.ticker || '—'}
                </td>
                <td className="py-2 pr-3 text-right text-[color:var(--color-text-secondary)]">
                  {shares.toLocaleString('en-US', { maximumFractionDigits: 4 })}
                </td>
                <td className="py-2 pr-3 text-right text-[color:var(--color-text-secondary)]">
                  {cost > 0 ? fmtFull(cost) : '—'}
                </td>
                <td className="py-2 pr-3 text-right text-[color:var(--color-text-secondary)]">
                  {price > 0 ? fmtFull(price) : '—'}
                </td>
                <td className="py-2 pr-3 text-right text-[color:var(--color-text-primary)] font-medium">
                  {fmtFull(totalVal)}
                </td>
                <td className="py-2 pr-3 text-right font-medium" style={{ color: glColor }}>
                  {gl >= 0 ? '+' : ''}{fmtFull(gl)}
                </td>
                <td className="py-2 text-right font-medium" style={{ color: glColor }}>
                  {gl >= 0 ? '+' : ''}{glPct.toFixed(1)}%
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ─── Add Account Panel ────────────────────────────────────────────────────────

const ACCOUNT_TYPES = [
  { value: 'taxable',         label: 'Taxable Brokerage' },
  { value: 'roth_ira',        label: 'Roth IRA' },
  { value: 'traditional_ira', label: 'Traditional IRA' },
  { value: '401k',            label: '401(k)' },
  { value: '403b',            label: '403(b)' },
  { value: 'hsa',             label: 'HSA (invested)' },
  { value: 'sep_ira',         label: 'SEP-IRA' },
  { value: 'solo_401k',       label: 'Solo 401(k)' },
  { value: 'other',           label: 'Other' },
]

const EMPTY_FORM = {
  name: '', type: 'taxable', institution: '', balance: '', accountNumber: '',
}

function AddAccountPanel({ onClose, onAdd }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState('')

  function set(field, val) {
    setForm(f => ({ ...f, [field]: val }))
    setError('')
  }

  function submit(e) {
    e.preventDefault()
    if (!form.name.trim()) { setError('Account name is required.'); return }
    if (isNaN(Number(form.balance))) { setError('Balance must be a number.'); return }
    onAdd({ ...form, balance: Number(form.balance) || 0 })
    setForm(EMPTY_FORM)
  }

  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid rgba(45,212,191,0.25)' }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
          Add Investment Account
        </h3>
        <button
          onClick={onClose}
          className="text-xs text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)]"
        >
          Cancel
        </button>
      </div>
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-[color:var(--color-text-secondary)]">Account Name *</label>
          <input
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="e.g. Fidelity Roth IRA"
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-[color:var(--color-text-secondary)]">Account Type *</label>
          <select
            value={form.type}
            onChange={e => set('type', e.target.value)}
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
          >
            {ACCOUNT_TYPES.map(t => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-[color:var(--color-text-secondary)]">Institution</label>
          <input
            value={form.institution}
            onChange={e => set('institution', e.target.value)}
            placeholder="e.g. Fidelity, Vanguard"
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-[color:var(--color-text-secondary)]">Current Balance ($)</label>
          <input
            value={form.balance}
            onChange={e => set('balance', e.target.value)}
            placeholder="0.00"
            type="number"
            step="0.01"
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
          />
        </div>
        <div className="flex flex-col gap-1 sm:col-span-2">
          <label className="text-xs text-[color:var(--color-text-secondary)]">
            Account Number (optional — last 4 digits stored)
          </label>
          <input
            value={form.accountNumber}
            onChange={e => set('accountNumber', e.target.value)}
            placeholder="••••1234"
            className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
            style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
          />
        </div>
        {error && (
          <p className="text-xs sm:col-span-2" style={{ color: '#f87171' }}>{error}</p>
        )}
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg text-sm font-semibold"
            style={{ background: 'rgba(232,121,249,0.14)', color: '#f0abfc', border: '1px solid rgba(232,121,249,0.30)' }}
          >
            Add Account
          </button>
        </div>
      </form>
    </div>
  )
}

// ─── Single Account Card ──────────────────────────────────────────────────────

function AccountCard({ account, holdings, contributions }) {
  const { updateInvestAccount, addInvestHolding } = useStoreActions()
  const [showAddHolding, setShowAddHolding] = useState(false)
  const [holdingForm, setHoldingForm] = useState({
    ticker: '', shares: '', costBasisPerShare: '', currentPrice: '', assetClass: 'stocks',
  })
  const [hError, setHError] = useState('')

  const limits = useMemo(() => currentLimits(), [])
  const year = new Date().getFullYear()
  const typeColors = ACCT_TYPE_COLORS[(account.type || '').toLowerCase()] || ACCT_TYPE_COLORS.other

  const contribKey = `${account.id}_${year}`
  const contributed = Number(contributions[contribKey]) || 0
  const limitKey = limitKeyForType(account.type)
  const limit = limits[limitKey] || 0
  const contribPct = limit > 0 ? Math.min(100, (contributed / limit) * 100) : 0

  function handleRefresh() {
    updateInvestAccount(account.id, { updatedAt: new Date().toISOString() })
  }

  function setHField(f, v) {
    setHoldingForm(prev => ({ ...prev, [f]: v }))
    setHError('')
  }

  function submitHolding(e) {
    e.preventDefault()
    if (!holdingForm.ticker.trim()) { setHError('Ticker is required.'); return }
    if (isNaN(Number(holdingForm.shares)) || Number(holdingForm.shares) <= 0) {
      setHError('Shares must be a positive number.'); return
    }
    addInvestHolding({
      accountId: account.id,
      ticker: holdingForm.ticker,
      shares: Number(holdingForm.shares),
      costBasisPerShare: Number(holdingForm.costBasisPerShare) || 0,
      currentPrice: Number(holdingForm.currentPrice) || 0,
      assetClass: holdingForm.assetClass,
    })
    setHoldingForm({ ticker: '', shares: '', costBasisPerShare: '', currentPrice: '', assetClass: 'stocks' })
    setShowAddHolding(false)
  }

  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] truncate">
              {account.name}
            </h3>
            <span
              className="text-[10px] px-2 py-0.5 rounded-full flex-shrink-0"
              style={{ background: typeColors.bg, color: typeColors.fg }}
            >
              {ACCT_TYPE_LABELS[(account.type || '').toLowerCase()] || account.type}
            </span>
            {account.institution && (
              <span className="text-xs text-[color:var(--color-text-tertiary)] flex-shrink-0">
                {account.institution}
              </span>
            )}
          </div>
          {account.accountNumber && (
            <p className="text-xs text-[color:var(--color-text-tertiary)]">
              ••••{account.accountNumber}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 flex-shrink-0">
          <p className="text-xl font-bold" style={{ color: '#2dd4bf' }}>
            {fmtFull(Number(account.balance) || 0)}
          </p>
          <button
            onClick={handleRefresh}
            className="text-[10px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-secondary)] transition-colors"
          >
            Refresh ↻
          </button>
        </div>
      </div>

      {/* Holdings */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
            Holdings
          </h4>
          <button
            onClick={() => setShowAddHolding(v => !v)}
            className="text-[11px] transition-colors"
            style={{ color: '#2dd4bf' }}
          >
            {showAddHolding ? 'Cancel' : '+ Add holding'}
          </button>
        </div>
        <HoldingsTable holdings={holdings} accountId={account.id} />

        {showAddHolding && (
          <form onSubmit={submitHolding} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <input
              value={holdingForm.ticker}
              onChange={e => setHField('ticker', e.target.value)}
              placeholder="Ticker (e.g. VTI)"
              className="rounded-lg px-3 py-1.5 text-xs text-[color:var(--color-text-primary)] col-span-1"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
            />
            <input
              value={holdingForm.shares}
              onChange={e => setHField('shares', e.target.value)}
              placeholder="Shares"
              type="number" step="0.0001"
              className="rounded-lg px-3 py-1.5 text-xs text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
            />
            <input
              value={holdingForm.costBasisPerShare}
              onChange={e => setHField('costBasisPerShare', e.target.value)}
              placeholder="Cost basis/share"
              type="number" step="0.01"
              className="rounded-lg px-3 py-1.5 text-xs text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
            />
            <input
              value={holdingForm.currentPrice}
              onChange={e => setHField('currentPrice', e.target.value)}
              placeholder="Current price (optional)"
              type="number" step="0.01"
              className="rounded-lg px-3 py-1.5 text-xs text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
            />
            <select
              value={holdingForm.assetClass}
              onChange={e => setHField('assetClass', e.target.value)}
              className="rounded-lg px-3 py-1.5 text-xs text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(30,30,50,0.9))', border: '1px solid var(--color-border-subtle)' }}
            >
              <option value="stocks">Stocks</option>
              <option value="bonds">Bonds</option>
              <option value="cash">Cash</option>
              <option value="alts">Alternatives</option>
            </select>
            <button
              type="submit"
              className="rounded-lg px-3 py-1.5 text-xs font-semibold"
              style={{ background: 'rgba(232,121,249,0.14)', color: '#f0abfc', border: '1px solid rgba(232,121,249,0.30)' }}
            >
              Add
            </button>
            {hError && <p className="col-span-2 text-xs sm:col-span-3" style={{ color: '#f87171' }}>{hError}</p>}
          </form>
        )}
      </div>

      {/* Contribution YTD Progress */}
      {isTaxAdvantaged(account.type) && limit > 0 && (
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-[color:var(--color-text-secondary)]">
              Contribution YTD ({year})
            </span>
            <span className="text-[color:var(--color-text-primary)]">
              {fmtFull(contributed)} / {fmtFull(limit)}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full overflow-hidden"
            style={{ background: 'rgba(255,255,255,0.08)' }}
          >
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${contribPct}%`,
                background: contribPct >= 100 ? '#4ade80' : '#2dd4bf',
              }}
            />
          </div>
          <p className="text-[10px] text-[color:var(--color-text-tertiary)] mt-0.5">
            IRS {year} limit · {fmt(Math.max(0, limit - contributed))} remaining
          </p>
        </div>
      )}

      {/* Updated timestamp */}
      {account.updatedAt && (
        <p className="text-[10px] text-[color:var(--color-text-tertiary)]">
          Last updated: {new Date(account.updatedAt).toLocaleString()}
        </p>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function InvestAccounts() {
  const investAccounts      = useStoreSelector(s => s.investAccounts)
  const investHoldings      = useStoreSelector(s => s.investHoldings)
  const investContributions = useStoreSelector(s => s.investContributions)
  const { addInvestAccount } = useStoreActions()
  const [showAdd, setShowAdd] = useState(false)

  const accountList = useMemo(
    () => Object.values(investAccounts).sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [investAccounts]
  )

  function handleAdd(data) {
    addInvestAccount(data)
    setShowAdd(false)
  }

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/accounts" />
        <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-sm font-semibold text-[color:var(--color-text-primary)]">
          Investment Accounts ({accountList.length})
        </h2>
        {!showAdd && (
          <button
            onClick={() => setShowAdd(true)}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg"
            style={{ background: 'rgba(232,121,249,0.14)', color: '#f0abfc', border: '1px solid rgba(232,121,249,0.30)' }}
          >
            + Add Account
          </button>
        )}
      </div>

      {showAdd && (
        <div className="mb-4">
          <AddAccountPanel onClose={() => setShowAdd(false)} onAdd={handleAdd} />
        </div>
      )}

      {accountList.length === 0 && !showAdd ? (
        <div
          className="rounded-xl p-8 text-center"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)] mb-3">
            No investment accounts yet.
          </p>
          <button
            onClick={() => setShowAdd(true)}
            className="px-4 py-2 text-sm font-semibold rounded-lg"
            style={{ background: 'rgba(232,121,249,0.14)', color: '#f0abfc', border: '1px solid rgba(232,121,249,0.30)' }}
          >
            Add your first account
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {accountList.map(acct => (
            <AccountCard
              key={acct.id}
              account={acct}
              holdings={investHoldings}
              contributions={investContributions}
            />
          ))}
        </div>
      )}
        </div>
      </div>
    </MoneyLayout>
  )
}
