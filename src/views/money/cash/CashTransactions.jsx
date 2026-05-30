import React, { useState, useMemo, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'
import { importTransactions } from '../../../lib/money/cashImport.js'

// ─── Constants ────────────────────────────────────────────────────────────────

const CASH_CATEGORIES = [
  'Uncategorized', 'Housing', 'Food & Dining', 'Transportation', 'Utilities',
  'Healthcare', 'Entertainment', 'Shopping', 'Subscriptions', 'Travel',
  'Personal Care', 'Education', 'Savings', 'Income', 'Other',
]

const DATE_RANGES = [
  { label: 'This month',     value: 'this_month' },
  { label: 'Last 3 months',  value: '3mo' },
  { label: 'All time',       value: 'all' },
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

function fmtDate(d) {
  if (!d) return ''
  const [y, m, day] = d.split('-')
  return `${m}/${day}/${y}`
}

function fmtAmt(n) {
  const abs = Math.abs(n)
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(abs)
}

function getDateBound(range) {
  const now = new Date()
  if (range === 'this_month') {
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  }
  if (range === '3mo') {
    return new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  }
  return null
}

function downloadCSV(transactions) {
  const headers = ['Date', 'Merchant', 'Category', 'Amount', 'Tags', 'Notes', 'Account ID']
  const rows = transactions.map(t => [
    t.date, t.merchant, t.category,
    t.amount, (t.tags || []).join(';'), t.notes || '', t.accountId || '',
  ])
  const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'cash-transactions.csv'
  a.click()
  URL.revokeObjectURL(url)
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

// ─── Import panel ─────────────────────────────────────────────────────────────

function ImportPanel({ onClose, onImport }) {
  const [text, setText] = useState('')
  const [status, setStatus] = useState(null)
  const fileRef = useRef(null)

  function handleFile(e) {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = ev => setText(ev.target.result || '')
    reader.readAsText(file)
  }

  function handleImport() {
    if (!text.trim()) { setStatus('Paste or upload a file first.'); return }
    const result = importTransactions(text)
    if (result.count === 0) {
      setStatus('No transactions found. Check the format and try again.')
      return
    }
    onImport(result.transactions, result.format)
    setStatus(null)
    onClose()
  }

  return (
    <div
      className="rounded-xl p-5 mb-4"
      style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}
    >
      <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-3">
        Import Transactions
      </h3>
      <p className="text-xs text-[color:var(--color-text-secondary)] mb-3">
        Supported: OFX/QFX, Mint CSV, YNAB CSV, or any generic CSV with date/amount/description columns.
      </p>
      <div className="flex gap-2 mb-3">
        <button
          onClick={() => fileRef.current?.click()}
          className="px-3 py-1.5 text-xs rounded-lg"
          style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }}
        >
          Choose file
        </button>
        <input ref={fileRef} type="file" accept=".csv,.ofx,.qfx,.txt" className="hidden" onChange={handleFile} />
        <span className="text-xs text-[color:var(--color-text-tertiary)] self-center">or paste below</span>
      </div>
      <textarea
        value={text}
        onChange={e => setText(e.target.value)}
        placeholder="Paste CSV or OFX content here…"
        rows={5}
        className="w-full text-xs rounded-lg px-3 py-2 resize-y mb-3"
        style={{
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid var(--color-border-subtle)',
          color: 'var(--color-text-primary)',
          outline: 'none',
        }}
      />
      {status && <p className="text-xs text-[color:var(--color-text-tertiary)] mb-2">{status}</p>}
      <div className="flex gap-2">
        <button
          onClick={handleImport}
          className="px-4 py-1.5 text-xs font-medium rounded-lg"
          style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
        >
          Import
        </button>
        <button
          onClick={onClose}
          className="px-3 py-1.5 text-xs rounded-lg"
          style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// ─── Tag editor (inline) ──────────────────────────────────────────────────────

function TagEditor({ tags, onChange }) {
  const [input, setInput] = useState('')
  function add() {
    const t = input.trim()
    if (!t) return
    if (!tags.includes(t)) onChange([...tags, t])
    setInput('')
  }
  return (
    <div className="flex flex-wrap gap-1 items-center">
      {tags.map(tag => (
        <span
          key={tag}
          className="text-[10px] px-1.5 py-0.5 rounded-full flex items-center gap-1"
          style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf' }}
        >
          {tag}
          <button onClick={() => onChange(tags.filter(t => t !== tag))} className="opacity-70 hover:opacity-100">×</button>
        </span>
      ))}
      <input
        value={input}
        onChange={e => setInput(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && add()}
        placeholder="+ tag"
        className="text-[10px] bg-transparent outline-none w-14"
        style={{ color: 'var(--color-text-secondary)' }}
      />
    </div>
  )
}

// ─── Bulk category modal ──────────────────────────────────────────────────────

function BulkCategoryModal({ onApply, onClose }) {
  const [cat, setCat] = useState('Uncategorized')
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }}>
      <div className="rounded-xl p-6 w-80" style={{ background: 'var(--color-bg-glass-strong)', border: '1px solid var(--color-border-subtle)' }}>
        <h3 className="text-sm font-semibold text-[color:var(--color-text-primary)] mb-4">Set Category</h3>
        <select
          value={cat}
          onChange={e => setCat(e.target.value)}
          className="w-full text-sm rounded-lg px-3 py-2 mb-4"
          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
        >
          {CASH_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <div className="flex gap-2">
          <button onClick={() => onApply(cat)} className="px-4 py-1.5 text-xs font-medium rounded-lg"
            style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}>
            Apply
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

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function CashTransactions() {
  const txns    = useStoreSelector(s => s.cashTransactions)
  const actions = useStoreActions()

  const [search,     setSearch]    = useState('')
  const [catFilter,  setCatFilter] = useState('All')
  const [dateRange,  setDateRange] = useState('this_month')
  const [selected,   setSelected]  = useState(new Set())
  const [showImport, setShowImport] = useState(false)
  const [showBulkCat, setShowBulkCat] = useState(false)
  const [expandedSplits, setExpandedSplits] = useState(new Set())

  const dateBound = useMemo(() => getDateBound(dateRange), [dateRange])

  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    return Object.values(txns)
      .filter(t => {
        if (dateBound && t.date < dateBound) return false
        if (catFilter !== 'All' && t.category !== catFilter) return false
        if (q && !t.merchant.toLowerCase().includes(q) && !t.notes.toLowerCase().includes(q)) return false
        return true
      })
      .sort((a, b) => b.date.localeCompare(a.date))
  }, [txns, search, catFilter, dateRange, dateBound])

  const handleImport = useCallback((transactions, _format) => {
    transactions.forEach(t => actions.addCashTransaction(t))
  }, [actions])

  function toggleSelect(id) {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function toggleAll() {
    if (selected.size === filtered.length) setSelected(new Set())
    else setSelected(new Set(filtered.map(t => t.id)))
  }

  function handleBulkDelete() {
    if (!window.confirm(`Delete ${selected.size} transaction${selected.size !== 1 ? 's' : ''}?`)) return
    selected.forEach(id => actions.removeCashTransaction(id))
    setSelected(new Set())
  }

  function handleBulkCategory(cat) {
    selected.forEach(id => actions.updateCashTransaction(id, { category: cat }))
    setSelected(new Set())
    setShowBulkCat(false)
  }

  function handleBulkTag() {
    const tag = window.prompt('Tag to add to selected transactions:')
    if (!tag?.trim()) return
    selected.forEach(id => {
      const t = txns[id]
      if (!t) return
      const tags = [...new Set([...(t.tags || []), tag.trim()])]
      actions.updateCashTransaction(id, { tags })
    })
    setSelected(new Set())
  }

  function toggleSplits(id) {
    setExpandedSplits(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  return (
    <MoneyLayout activeTab="cash">
      <div className="flex gap-6">
        <CashSideNav active="/money/cash/transactions" />
        <div className="flex-1 min-w-0">
          {showImport && (
            <ImportPanel onClose={() => setShowImport(false)} onImport={handleImport} />
          )}

          {/* Filter bar */}
          <div className="flex flex-wrap gap-2 mb-4 items-center">
            <input
              type="text"
              placeholder="Search merchant or notes…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="flex-1 min-w-48 text-sm rounded-lg px-3 py-1.5"
              style={{
                background: 'var(--color-bg-glass)',
                border: '1px solid var(--color-border-subtle)',
                color: 'var(--color-text-primary)',
                outline: 'none',
              }}
            />
            <select
              value={catFilter}
              onChange={e => setCatFilter(e.target.value)}
              className="text-sm rounded-lg px-3 py-1.5"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
            >
              <option value="All">All categories</option>
              {CASH_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              value={dateRange}
              onChange={e => setDateRange(e.target.value)}
              className="text-sm rounded-lg px-3 py-1.5"
              style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
            >
              {DATE_RANGES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <button
              onClick={() => setShowImport(v => !v)}
              className="px-3 py-1.5 text-sm rounded-lg"
              style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.3)' }}
            >
              Import
            </button>
            {filtered.length > 0 && (
              <button
                onClick={() => downloadCSV(filtered)}
                className="px-3 py-1.5 text-sm rounded-lg"
                style={{ background: 'var(--color-bg-glass)', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border-subtle)' }}
              >
                Export CSV
              </button>
            )}
          </div>

          {/* Bulk action bar */}
          {selected.size > 0 && (
            <div
              className="flex items-center gap-3 px-4 py-2.5 rounded-xl mb-4 text-xs"
              style={{ background: 'rgba(45,212,191,0.08)', border: '1px solid rgba(45,212,191,0.2)' }}
            >
              <span className="text-[color:var(--color-text-secondary)]">{selected.size} selected</span>
              <button onClick={() => setShowBulkCat(true)} className="font-medium" style={{ color: '#2dd4bf' }}>
                Set category
              </button>
              <button onClick={handleBulkTag} className="font-medium" style={{ color: '#2dd4bf' }}>
                Add tag
              </button>
              <button onClick={handleBulkDelete} className="font-medium" style={{ color: '#f87171' }}>
                Delete
              </button>
              <button onClick={() => setSelected(new Set())} className="ml-auto text-[color:var(--color-text-tertiary)]">
                Clear
              </button>
            </div>
          )}

          {/* Table */}
          <div
            className="rounded-xl overflow-hidden"
            style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
          >
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-sm text-[color:var(--color-text-tertiary)]">
                {Object.keys(txns).length === 0
                  ? 'No transactions yet. Use Import to add your bank history.'
                  : 'No transactions match your filters.'}
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr
                    className="text-[10px] text-[color:var(--color-text-tertiary)] uppercase tracking-wide border-b"
                    style={{ borderColor: 'var(--color-border-subtle)' }}
                  >
                    <th className="px-3 py-2 text-left w-8">
                      <input
                        type="checkbox"
                        checked={selected.size === filtered.length && filtered.length > 0}
                        onChange={toggleAll}
                        className="cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Merchant</th>
                    <th className="px-3 py-2 text-left">Category</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2 text-left">Tags</th>
                    <th className="px-3 py-2 text-left w-20">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(t => {
                    const isExpanded = expandedSplits.has(t.id)
                    return (
                      <React.Fragment key={t.id}>
                        <tr
                          className="border-t hover:bg-white/[0.02] transition-colors"
                          style={{ borderColor: 'var(--color-border-subtle)' }}
                        >
                          <td className="px-3 py-2.5">
                            <input
                              type="checkbox"
                              checked={selected.has(t.id)}
                              onChange={() => toggleSelect(t.id)}
                              className="cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-[color:var(--color-text-tertiary)] whitespace-nowrap">
                            {fmtDate(t.date)}
                          </td>
                          <td className="px-3 py-2.5 text-[color:var(--color-text-primary)] max-w-[200px] truncate">
                            {t.merchant}
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={t.category}
                              onChange={e => actions.updateCashTransaction(t.id, { category: e.target.value })}
                              className="text-xs rounded px-1.5 py-1"
                              style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid var(--color-border-subtle)', color: 'var(--color-text-primary)' }}
                            >
                              {CASH_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </td>
                          <td
                            className="px-3 py-2.5 text-right font-mono font-medium"
                            style={{ color: t.amount >= 0 ? '#4ade80' : '#f87171' }}
                          >
                            {t.amount >= 0 ? '+' : '-'}{fmtAmt(t.amount)}
                          </td>
                          <td className="px-3 py-2.5 max-w-[150px]">
                            <TagEditor
                              tags={t.tags || []}
                              onChange={tags => actions.updateCashTransaction(t.id, { tags })}
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => toggleSplits(t.id)}
                                className="text-[11px] text-[color:var(--color-text-tertiary)] hover:text-[color:var(--color-text-primary)]"
                                title="Toggle splits"
                              >
                                {isExpanded ? '▲' : '⊞'}
                              </button>
                              <button
                                onClick={() => actions.removeCashTransaction(t.id)}
                                className="text-[11px] hover:text-[#f87171] text-[color:var(--color-text-tertiary)]"
                                title="Delete"
                              >
                                ✕
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr
                            key={`${t.id}-splits`}
                            className="border-t"
                            style={{ borderColor: 'var(--color-border-subtle)' }}
                          >
                            <td />
                            <td colSpan={6} className="px-4 pb-3 pt-2">
                              <p className="text-xs text-[color:var(--color-text-tertiary)] mb-2">Split transactions</p>
                              {(t.splits || []).length === 0 ? (
                                <p className="text-xs text-[color:var(--color-text-tertiary)] italic">No splits defined.</p>
                              ) : (
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="text-[color:var(--color-text-tertiary)]">
                                      <th className="text-left py-1 font-normal">Category</th>
                                      <th className="text-right py-1 font-normal">Amount</th>
                                      <th className="text-left py-1 font-normal">Notes</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {t.splits.map((s, i) => (
                                      <tr key={i}>
                                        <td className="py-1">{s.category}</td>
                                        <td className="py-1 text-right">{fmtAmt(s.amount)}</td>
                                        <td className="py-1">{s.notes || ''}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>

          {showBulkCat && (
            <BulkCategoryModal onApply={handleBulkCategory} onClose={() => setShowBulkCat(false)} />
          )}
        </div>
      </div>
    </MoneyLayout>
  )
}
