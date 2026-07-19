// src/views/moneyFlow/v2/MoneyTransactions.jsx
//
// Transactions (Redesign Spec §5). Monthly cash-flow summary (in / out / net) up
// top, search + month filter, a "needs a category" review queue for freshly
// extracted rows, a Quick log for manual entry, and the list grouped by month.

import { useState, useEffect, useRef } from 'react'
import { useLocation } from 'react-router-dom'
import { Upload, Plus, Check, X, Search, Pencil, ChevronLeft, ChevronRight } from 'lucide-react'
import MoneyCard from '../../../components/moneyFlow/v2/MoneyCard.jsx'
import MoneyAmount from '../../../components/moneyFlow/v2/MoneyAmount.jsx'
import SectionHeader from '../../../components/moneyFlow/v2/SectionHeader.jsx'
import PillRow from '../../../components/moneyFlow/v2/PillRow.jsx'
import Dropdown from '../../../components/moneyFlow/v2/Dropdown.jsx'
import CoachNote from '../../../components/moneyFlow/v2/CoachNote.jsx'
import RoundGraph from '../../../components/moneyFlow/v2/RoundGraph.jsx'
import DeltaChip from '../../../components/moneyFlow/v2/DeltaChip.jsx'
import AccountActions from '../../../components/moneyFlow/v2/AccountActions.jsx'
import { fmtSignedDollar, fmtDollarFull } from '../../../lib/money/format.js'
import { isPlaidConfigured, getPlaidCache, getPlaidTransactions, getPlaidAccounts, syncPlaid } from '../../../lib/money/plaidClient.js'
import { useStoreActions, useStoreSelector } from '../../../store/useStore.js'
import SampleBadge from '../../../components/moneyFlow/v2/SampleBadge.jsx'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'in', label: 'Income' },
  { value: 'out', label: 'Spending' },
]
const CATEGORY_OPTIONS = [
  'Groceries', 'Dining', 'Transport', 'Shopping', 'Internet', 'Utilities',
  'Health', 'Entertainment', 'Subscriptions', 'Housing', 'Income', 'Transfer', 'Other',
].map((c) => ({ value: c, label: c }))
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const TXNS = [
  { id: 1, date: '2026-05-30', desc: 'Whole Foods', cat: 'Groceries', amount: -87, status: 'verified' },
  { id: 2, date: '2026-05-30', desc: 'Shell', cat: 'Transport', amount: -42, status: 'verified' },
  { id: 3, date: '2026-05-29', desc: 'Direct deposit', cat: 'Income', amount: 2600, status: 'verified' },
  { id: 4, date: '2026-05-28', desc: 'Spectrum Internet', cat: 'Internet', amount: -70, status: 'verified' },
  { id: 5, date: '2026-05-27', desc: 'Amazon', cat: 'Shopping', amount: -34, status: 'verified' },
  { id: 6, date: '2026-05-26', desc: 'Starbucks', cat: 'Dining', amount: -7, status: 'verified' },
  { id: 7, date: '2026-05-25', desc: 'Venmo — Alex', cat: 'Transfer', amount: 40, status: 'verified' },
  { id: 8, date: '2026-05-15', desc: 'Direct deposit', cat: 'Income', amount: 2600, status: 'verified' },
  { id: 9, date: '2026-05-01', desc: 'Rent', cat: 'Housing', amount: -1450, status: 'verified' },
  { id: 10, date: '2026-04-28', desc: 'Costco', cat: 'Groceries', amount: -180, status: 'verified' },
  { id: 11, date: '2026-04-26', desc: 'Direct deposit', cat: 'Income', amount: 2600, status: 'verified' },
  { id: 12, date: '2026-04-15', desc: 'Direct deposit', cat: 'Income', amount: 2600, status: 'verified' },
  { id: 13, date: '2026-04-01', desc: 'Rent', cat: 'Housing', amount: -1450, status: 'verified' },
]

// Freshly extracted from the last statement upload — raw descriptors FlowAI
// couldn't confidently categorize. The user assigns a category manually.
const EXTRACTED = [
  { id: 'x1', date: '2026-05-24', desc: 'SQ *BLUE BOTTLE 0421', amount: -6.5, suggested: 'Dining', cat: '' },
  { id: 'x2', date: '2026-05-23', desc: 'ACH WEB PYMT - TGT', amount: -53.18, suggested: 'Shopping', cat: '' },
  { id: 'x3', date: '2026-05-22', desc: 'POS 4471 ARCO #82', amount: -38.0, suggested: 'Transport', cat: '' },
]
const DOT = { verified: '#2dd4bf', review: '#d946ef', uncategorized: 'rgba(255,255,255,0.3)' }
const todayISO = () => new Date().toISOString().slice(0, 10)
const BLANK_LOG = { type: 'expense', date: todayISO(), desc: '', amount: '', cat: '' }

function humanizeCat(c) {
  return c ? String(c).toLowerCase().split(/[_\s]+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : 'Uncategorized'
}

function monthLabel(key) {
  const [y, m] = key.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
function monthTotals(rows) {
  let inSum = 0
  let outSum = 0
  rows.forEach((r) => {
    if (r.amount > 0) inSum += r.amount
    else outSum += -r.amount
  })
  return { inSum, outSum, net: inSum - outSum }
}
function latestMonth(rows) {
  return rows.reduce((acc, r) => {
    const k = r.date.slice(0, 7)
    return k > acc ? k : acc
  }, '')
}
function spendByCategory(rows) {
  const m = new Map()
  rows.forEach((r) => {
    if (r.amount < 0) m.set(r.cat, (m.get(r.cat) || 0) + -r.amount)
  })
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value)
}

function TxnLine({ t, onEditCat }) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-[rgba(255,255,255,0.02)]">
      <span className="money w-24 shrink-0 text-xs text-[rgba(255,255,255,0.45)]">{t.date}</span>
      <p className="flex-1 truncate text-sm text-white">{t.desc}</p>
      {editing ? (
        <div className="w-40 shrink-0">
          <Dropdown
            options={CATEGORY_OPTIONS}
            value={t.cat}
            defaultOpen
            onChange={(v) => {
              onEditCat(t.id, v)
              setEditing(false)
            }}
            onClose={() => setEditing(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          title="Edit category"
          className="group flex shrink-0 items-center gap-1 rounded-md bg-[rgba(255,255,255,0.05)] px-2 py-0.5 text-xs text-[rgba(255,255,255,0.6)] transition-colors hover:bg-[rgba(255,255,255,0.1)] hover:text-white"
        >
          {t.cat || 'Uncategorized'}
          <Pencil size={10} className="opacity-0 transition-opacity group-hover:opacity-70" />
        </button>
      )}
      <span className="money w-20 shrink-0 text-right text-sm" style={{ color: t.amount > 0 ? '#2dd4bf' : 'rgba(255,255,255,0.9)' }}>
        {fmtSignedDollar(t.amount)}
      </span>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: DOT[t.status] }} />
    </div>
  )
}

export default function MoneyTransactions() {
  const location = useLocation()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [month, setMonth] = useState(() => latestMonth(TXNS))
  const [manual, setManual] = useState([])
  const [catOverrides, setCatOverrides] = useState({}) // local re-categorization of synced/seed rows
  const [accountFilter, setAccountFilter] = useState('all')
  const [reviewState, setReviewState] = useState(EXTRACTED) // demo extraction queue (no bank linked)
  const [logOpen, setLogOpen] = useState(location.state?.action === 'quicklog')
  const [log, setLog] = useState(BLANK_LOG)
  const importIntent = location.state?.action === 'import'
  const [importOpen, setImportOpen] = useState(importIntent)
  const [, bump] = useState(0)
  const didDefaultAcct = useRef(false)

  // Pull live bank transactions on mount when a bank is linked.
  useEffect(() => {
    if (isPlaidConfigured()) {
      syncPlaid().then(() => bump((n) => n + 1)).catch(() => {})
    }
  }, [])

  // Persisted quick-log entries (redesign fix #3): the spend log is the store of
  // record — component state was ephemeral and every logged transaction vanished
  // on unmount. Log convention: + = money out; view convention: + = money in.
  const { addSpendEntry } = useStoreActions()
  const spendLog = useStoreSelector((s) => s.moneyFlowSpendLog) || []
  const storeRows = spendLog
    .filter((e) => e._source !== 'plaid')
    .map((e) => {
      const amt = Number(e.amount) || 0
      const date = String(e.date || (e.createdAt ? new Date(e.createdAt).toISOString() : '')).slice(0, 10)
      return {
        id: e.id,
        date: date || todayISO(),
        desc: e.merchant || e.label || 'Entry',
        cat: e.category || 'Uncategorized',
        amount: -amt,
        status: 'verified',
      }
    })

  // Live (Plaid) transactions are the source when a bank is linked; otherwise the
  // demo set — but only until the user has logged real entries of their own.
  // Plaid amount is +outflow / −inflow, so negate to the app's convention
  // (+ money in, − money out). Local category edits apply on top.
  const plaidAccts = getPlaidAccounts()
  const isLivePlaid = plaidAccts.length > 0
  const showDemo = !isLivePlaid && storeRows.length === 0

  // Default the account filter to the checking account once accounts load (once;
  // never overrides a later choice).
  useEffect(() => {
    if (didDefaultAcct.current || !plaidAccts.length) return
    didDefaultAcct.current = true
    const checking = plaidAccts.find((a) => a.subtype === 'checking' || /checking/i.test(a.name || ''))
    if (checking) setAccountFilter(checking.account_id)
  }, [plaidAccts.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const sourceTxns = (isLivePlaid
    ? getPlaidTransactions().map((t) => ({
        id: t.id,
        date: t.date,
        desc: t.name || 'Transaction',
        cat: humanizeCat(t.category),
        amount: -(Number(t.amount) || 0),
        status: 'verified',
        account_id: t.account_id,
      }))
    : (showDemo ? TXNS : [])
  ).map((r) => (catOverrides[r.id] ? { ...r, cat: catOverrides[r.id] } : r))

  // "Needs a category": live = real bank txns that came through uncategorized;
  // demo = the sample extraction set (only while everything else is sample too).
  // Picking a category re-files them in place.
  const review = isLivePlaid ? sourceTxns.filter((t) => t.cat === 'Uncategorized').slice(0, 8) : (showDemo ? reviewState : [])

  const all = [...manual, ...storeRows, ...sourceTxns]
  const allMonths = [...new Set(all.map((r) => r.date.slice(0, 7)))].sort().reverse()
  // Default the selected month to the latest one that actually has data.
  useEffect(() => {
    if (allMonths.length && !allMonths.includes(month)) setMonth(allMonths[0])
  }, [allMonths.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const monthOptions = allMonths.map((m) => ({ value: m, label: monthLabel(m) }))
  const summaryMonth = month || allMonths[0]
  const summary = monthTotals(all.filter((r) => r.date.startsWith(summaryMonth)))
  // Prior (older) month — drives the % change chips on the cash-flow cards.
  const prevMonthKey = (() => {
    const idx = allMonths.indexOf(summaryMonth)
    return idx >= 0 && idx < allMonths.length - 1 ? allMonths[idx + 1] : null
  })()
  const prevSummary = prevMonthKey ? monthTotals(all.filter((r) => r.date.startsWith(prevMonthKey))) : null
  const pctChange = (cur, prev) => (prevSummary && Number(prev) ? ((cur - prev) / Math.abs(prev)) * 100 : null)
  const inDelta = pctChange(summary.inSum, prevSummary?.inSum)
  const outDelta = pctChange(summary.outSum, prevSummary?.outSum)
  const netDelta = pctChange(summary.net, prevSummary?.net)
  const savedPct = summary.inSum > 0 ? Math.round((summary.net / summary.inSum) * 100) : 0
  const spendSegments = spendByCategory(all.filter((r) => r.date.startsWith(summaryMonth)))

  const q = query.trim().toLowerCase()
  const filtered = all.filter((t) => {
    if (filter !== 'all' && (filter === 'in' ? t.amount <= 0 : t.amount >= 0)) return false
    if (month && !t.date.startsWith(month)) return false
    if (accountFilter !== 'all' && t.account_id !== accountFilter) return false
    if (q && !`${t.desc} ${t.cat}`.toLowerCase().includes(q)) return false
    return true
  })
  const monthRows = [...filtered].sort((a, b) => (a.date < b.date ? 1 : -1))
  const monthIdx = allMonths.indexOf(month)
  const olderMonth = monthIdx >= 0 && monthIdx < allMonths.length - 1 ? allMonths[monthIdx + 1] : null
  const newerMonth = monthIdx > 0 ? allMonths[monthIdx - 1] : null

  const setReviewCat = (id, cat) => {
    if (isLivePlaid) editCat(id, cat) // re-file the live txn in place (drops it from the queue)
    else setReviewState((list) => list.map((r) => (r.id === id ? { ...r, cat } : r)))
  }
  const confirmReview = (item) => {
    if (!item.cat) return
    if (isLivePlaid) {
      editCat(item.id, item.cat)
      return
    }
    setReviewState((list) => list.filter((r) => r.id !== item.id))
    setManual((list) => [{ ...item, status: 'verified' }, ...list])
  }
  // Re-categorize any transaction in the list below (manual entries, confirmed
  // review rows, or the seed set). Only the matching list updates.
  const editCat = (id, cat) => {
    setManual((list) => list.map((r) => (r.id === id ? { ...r, cat } : r)))
    setCatOverrides((o) => ({ ...o, [id]: cat }))
  }

  const canAdd = log.desc.trim() && Number(String(log.amount).replace(/[^0-9.]/g, '')) > 0 && log.cat
  const addLog = () => {
    if (!canAdd) return
    const amt = Number(String(log.amount).replace(/[^0-9.]/g, ''))
    // Persist to the store spend log (survives unmount; feeds the dashboard +
    // Flow.AI tools). Log convention: + = money out, income entries are typed
    // and negative so spend aggregations skip them.
    addSpendEntry({
      date: log.date,
      merchant: log.desc.trim(),
      category: log.cat,
      amount: log.type === 'income' ? -amt : amt,
      type: log.type,
      _source: 'quicklog',
    })
    setLog(BLANK_LOG)
    setLogOpen(false)
  }

  return (
    <div className="space-y-6">
      <SectionHeader
        overline="Transactions"
        title="Every transaction"
        subtitle="Upload a statement, review what FlowAI extracted, or log one yourself."
        action={<AccountActions />}
      />

      {/* Month selector (left) + Import (far right) — one month at a time */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => olderMonth && setMonth(olderMonth)}
            disabled={!olderMonth}
            aria-label="Previous month"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[rgba(255,255,255,0.12)] text-[rgba(255,255,255,0.7)] transition-colors hover:border-[rgba(255,255,255,0.2)] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="w-44">
            <Dropdown options={monthOptions} value={month} onChange={setMonth} />
          </div>
          <button
            type="button"
            onClick={() => newerMonth && setMonth(newerMonth)}
            disabled={!newerMonth}
            aria-label="Next month"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[rgba(255,255,255,0.12)] text-[rgba(255,255,255,0.7)] transition-colors hover:border-[rgba(255,255,255,0.2)] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
          >
            <ChevronRight size={16} />
          </button>
          {isLivePlaid ? (
            <div className="w-48">
              <Dropdown
                options={[{ value: 'all', label: 'All accounts' }, ...plaidAccts.map((a) => ({ value: a.account_id, label: a.name }))]}
                value={accountFilter}
                onChange={setAccountFilter}
              />
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLogOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgba(168,85,247,0.4)] bg-[rgba(168,85,247,0.15)] px-3 py-2 text-sm text-white transition-colors hover:bg-[rgba(168,85,247,0.24)]"
          >
            <Plus size={14} /> Quick log
          </button>
          <button
            type="button"
            onClick={() => setImportOpen((v) => !v)}
            aria-expanded={importOpen}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors ${
              importOpen
                ? 'btn-magenta'
                : 'border border-[rgba(255,255,255,0.12)] bg-[rgba(255,255,255,0.04)] text-white hover:border-[rgba(255,255,255,0.2)]'
            }`}
          >
            <Upload size={14} /> Import statement
          </button>
        </div>
      </div>

      {importOpen ? (
        <div className="rounded-xl border border-dashed border-[rgba(217,70,239,0.45)] bg-[rgba(217,70,239,0.08)] px-6 py-8 text-center">
          <p className="text-sm text-[rgba(255,255,255,0.85)]">Drop a statement or receipt here, paste from clipboard, or click to import</p>
          <p className="meta-text mt-1">PDF · JPG · PNG · CSV · processed on-device, nothing is saved to the cloud</p>
        </div>
      ) : null}

      {logOpen ? (
        <MoneyCard>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-semibold text-white">Log income or expense</p>
            <button type="button" onClick={() => setLogOpen(false)} aria-label="Close" className="text-[rgba(255,255,255,0.4)] hover:text-white">
              <X size={16} />
            </button>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-1">
              <p className="meta-text mb-1.5">Type</p>
              <PillRow
                options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]}
                value={log.type}
                onChange={(v) => setLog((l) => ({ ...l, type: v }))}
              />
            </div>
            <div>
              <p className="meta-text mb-1.5">Date</p>
              <input type="date" value={log.date} onChange={(e) => setLog((l) => ({ ...l, date: e.target.value }))} className="glass-input w-full text-sm" />
            </div>
            <div>
              <p className="meta-text mb-1.5">Description</p>
              <input type="text" placeholder="e.g. Trader Joe's" value={log.desc} onChange={(e) => setLog((l) => ({ ...l, desc: e.target.value }))} className="glass-input w-full text-sm" />
            </div>
            <div>
              <p className="meta-text mb-1.5">Amount</p>
              <input inputMode="decimal" placeholder="$0" value={log.amount} onChange={(e) => setLog((l) => ({ ...l, amount: e.target.value }))} className="glass-input money w-full text-sm" />
            </div>
            <div>
              <p className="meta-text mb-1.5">Category</p>
              <Dropdown options={CATEGORY_OPTIONS} value={log.cat} onChange={(v) => setLog((l) => ({ ...l, cat: v }))} placeholder="Pick…" />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={addLog}
              disabled={!canAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#a855f7] px-4 py-1.5 text-sm font-medium text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus size={14} /> Add transaction
            </button>
          </div>
        </MoneyCard>
      ) : null}

      <div className="space-y-4">
        <p className="meta-text flex items-center gap-2">
          {summaryMonth ? monthLabel(summaryMonth) : 'This month'} · cash flow
          {showDemo ? <SampleBadge /> : null}
        </p>
        <div className="grid gap-4 sm:grid-cols-3">
          <MoneyCard tone="positive">
            <p className="meta-text">Money in</p>
            <div className="mt-1"><MoneyAmount value={summary.inSum} full size="lg" /></div>
            {inDelta != null ? <DeltaChip value={inDelta} format="percent" goodDirection="up" label="vs last month" className="mt-2" /> : null}
          </MoneyCard>
          <MoneyCard tone="negative">
            <p className="meta-text">Money out</p>
            <div className="mt-1"><MoneyAmount value={summary.outSum} full size="lg" /></div>
            {outDelta != null ? <DeltaChip value={outDelta} format="percent" goodDirection="down" label="vs last month" className="mt-2" /> : null}
          </MoneyCard>
          <MoneyCard tone="magenta">
            <p className="meta-text">Net</p>
            <p className="money mt-1 text-4xl font-medium text-white">{fmtSignedDollar(summary.net)}</p>
            {netDelta != null ? <DeltaChip value={netDelta} format="percent" goodDirection="up" label="vs last month" className="mt-2" /> : null}
          </MoneyCard>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <PillRow options={FILTERS} value={filter} onChange={setFilter} />
        <div className="relative min-w-[200px] flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[rgba(255,255,255,0.4)]" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search description or category" className="glass-input w-full pl-9 text-sm" />
        </div>
      </div>

      {review.length > 0 ? (
        <MoneyCard padding="p-0">
          <div className="flex items-center justify-between px-5 pt-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-white">
              Needs a category
              {!isLivePlaid ? <SampleBadge /> : null}
            </p>
            <span className="rounded-full bg-[rgba(217,70,239,0.16)] px-2 py-0.5 text-xs text-[#e9a6f5]">
              {review.length} {isLivePlaid ? 'uncategorized' : 'sample rows'}
            </span>
          </div>
          <div className="px-5 pt-2">
            <CoachNote>
              {isLivePlaid
                ? "These came through from your bank without a category. Pick one and I'll remember it next time."
                : 'Sample rows showing how statement review works — imported transactions that need a category will land here.'}
            </CoachNote>
          </div>
          <div className="mt-2 divide-y divide-[rgba(255,255,255,0.06)]">
            {review.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <span className="money w-24 shrink-0 text-xs text-[rgba(255,255,255,0.45)]">{t.date}</span>
                <p className="min-w-0 flex-1 truncate text-sm text-white">{t.desc}</p>
                {!t.cat && t.suggested ? (
                  <button
                    type="button"
                    onClick={() => setReviewCat(t.id, t.suggested)}
                    className="shrink-0 rounded-full border border-[rgba(217,70,239,0.35)] px-2.5 py-0.5 text-xs text-[#e9a6f5] transition-colors hover:bg-[rgba(217,70,239,0.14)]"
                  >
                    ≈ {t.suggested}?
                  </button>
                ) : null}
                <div className="w-40 shrink-0">
                  <Dropdown options={CATEGORY_OPTIONS} value={t.cat} onChange={(v) => setReviewCat(t.id, v)} placeholder="Pick category" />
                </div>
                <span className="money w-20 shrink-0 text-right text-sm text-[rgba(255,255,255,0.9)]">{fmtSignedDollar(t.amount)}</span>
                <button
                  type="button"
                  onClick={() => confirmReview(t)}
                  disabled={!t.cat}
                  aria-label="Confirm category"
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-md border transition-colors disabled:cursor-not-allowed disabled:opacity-30"
                  style={{ borderColor: t.cat ? 'rgba(45,212,191,0.5)' : 'rgba(255,255,255,0.14)', color: t.cat ? '#2dd4bf' : 'rgba(255,255,255,0.5)' }}
                >
                  <Check size={15} />
                </button>
              </div>
            ))}
          </div>
        </MoneyCard>
      ) : null}

      <div className="flex items-center justify-between px-1">
        <p className="flex items-center gap-2 text-sm font-semibold text-white">
          {monthLabel(summaryMonth)}
          {showDemo ? <SampleBadge /> : null}
        </p>
        <p className="text-xs">
          <span className="money text-[#2dd4bf]">+{fmtDollarFull(summary.inSum)}</span>
          <span className="px-1.5 text-[rgba(255,255,255,0.3)]">in</span>
          <span className="money text-[#c14a5c]">−{fmtDollarFull(summary.outSum)}</span>
          <span className="pl-1.5 text-[rgba(255,255,255,0.3)]">out</span>
        </p>
      </div>
      {monthRows.length === 0 ? (
        <MoneyCard>
          <p className="meta-text text-center">
            No transactions in {monthLabel(summaryMonth)}
            {q || filter !== 'all' ? ' match your filters' : ''}.
          </p>
        </MoneyCard>
      ) : (
        <MoneyCard padding="p-0">
          <div className="divide-y divide-[rgba(255,255,255,0.06)]">
            {monthRows.map((r) => (
              <TxnLine key={r.id} t={r} onEditCat={editCat} />
            ))}
          </div>
        </MoneyCard>
      )}
    </div>
  )
}
