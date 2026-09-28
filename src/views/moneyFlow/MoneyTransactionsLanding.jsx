// src/views/moneyFlow/MoneyTransactionsLanding.jsx
// T3 — Transactions page at /money-flow/transactions
// Shows stats strip, TxnToolbar (search + filters), TxnList (grouped rows), right rail.

import { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, Calendar, Clock, Landmark, ShoppingCart,
  Coffee, Utensils, Fuel, Home, Briefcase,
  ChevronUp, ChevronDown, ChevronsUpDown,
  ArrowDownCircle, ArrowUpCircle, AlertCircle, TrendingUp,
  Upload, Plus, Lock, Zap
} from 'lucide-react'
import MoneyLayout from '../money/MoneyLayout.jsx'
import PageHeader from '../../components/moneyFlow/PageHeader.jsx'
import { useStoreSelector } from '../../store/useStore.js'

// ─── Sample data ──────────────────────────────────────────────────────────────

const SAMPLE_TRANSACTIONS = [
  {
    id: 'txn_01', merchant: 'Direct Deposit — Employer',
    category: 'Salary', date: '2026-05-01', amount: 3200.00,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'briefcase', confirmedRecurring: true, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_02', merchant: 'ASOS',
    category: 'Shopping', date: '2026-05-03', amount: -47.99,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'cart', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_03', merchant: 'Costa Coffee',
    category: 'Coffee', date: '2026-05-05', amount: -4.75,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'coffee', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_04', merchant: 'Tesco Superstore',
    category: 'Groceries', date: '2026-05-07', amount: -63.12,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'cart', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_05', merchant: 'Monthly Rent — Landlord',
    category: 'Rent', date: '2026-05-08', amount: -950.00,
    source: 'scheduled', sourceFile: null,
    iconKey: 'home', confirmedRecurring: true, autoTagged: false, needsReview: false,
  },
  {
    id: 'txn_06', merchant: 'Netflix UK',
    category: 'Subscriptions', date: '2026-05-10', amount: -17.99,
    source: 'scheduled', sourceFile: null,
    iconKey: 'briefcase', confirmedRecurring: true, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_07', merchant: 'Honest Burgers',
    category: 'Dining', date: '2026-05-12', amount: -28.50,
    source: 'receipt', sourceFile: 'receipt_honest_burgers.jpg',
    iconKey: 'utensils', confirmedRecurring: false, autoTagged: false, needsReview: true,
  },
  {
    id: 'txn_08', merchant: 'BP Fuel',
    category: 'Fuel', date: '2026-05-15', amount: -72.40,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'fuel', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_09', merchant: 'HMRC Tax Refund',
    category: 'Tax', date: '2026-05-16', amount: 420.00,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'landmark', confirmedRecurring: false, autoTagged: false, needsReview: true,
  },
  {
    id: 'txn_10', merchant: 'Waitrose',
    category: 'Groceries', date: '2026-05-20', amount: -44.61,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'cart', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_11', merchant: 'Pret A Manger',
    category: 'Coffee', date: '2026-05-22', amount: -6.85,
    source: 'bank', sourceFile: 'barclays_may.csv',
    iconKey: 'coffee', confirmedRecurring: false, autoTagged: true, needsReview: false,
  },
  {
    id: 'txn_12', merchant: 'Amazon Marketplace',
    category: 'Shopping', date: '2026-05-25', amount: -31.99,
    source: 'receipt', sourceFile: 'amazon_receipt_may25.pdf',
    iconKey: 'cart', confirmedRecurring: false, autoTagged: false, needsReview: true,
  },
]

// ─── Icon map ─────────────────────────────────────────────────────────────────

const ICONS = {
  briefcase: Briefcase,
  cart: ShoppingCart,
  coffee: Coffee,
  utensils: Utensils,
  fuel: Fuel,
  home: Home,
  landmark: Landmark,
}

function TxnIcon({ iconKey }) {
  const Icon = ICONS[iconKey] ?? Briefcase
  return <Icon size={16} />
}

// ─── Formatting helpers ────────────────────────────────────────────────────────

function formatAmount(amount) {
  const abs = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (amount > 0) return `+$${abs}`
  return `−$${abs}`
}

function formatDate(isoDate) {
  if (!isoDate) return '—'
  const d = new Date(isoDate + 'T00:00:00')
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function formatDateGroupHeader(isoDate) {
  if (!isoDate) return '—'
  const d = new Date(isoDate + 'T00:00:00')
  const date = d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' })
  return `${date} · ${weekday}`
}

function currentMonthRange() {
  const now = new Date()
  const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const to = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
  return { from, to }
}

function rangeLabel(range) {
  const d = new Date(range.from + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

// ─── Combined ring — single donut with Out + Net arcs on one shared track ─────
//
// The 270° arc is split into two back-to-back segments:
//   [rose] Money Out  →  starts at 135° (rotate origin)
//   [teal] Net Kept   →  starts right after Out (strokeDashoffset = -outLen)
// Together they fill exactly the Money In total.

const CR_R    = 38
const CR_CX   = 44
const CR_CY   = 44
const CR_CIRC = 2 * Math.PI * CR_R   // 238.761
const CR_ARC  = CR_CIRC * 0.75       // 270° ≈ 179.071
const CR_GAP  = CR_CIRC - CR_ARC     // ≈ 59.690

function CombinedRing({ outRatio, keepRatio, savingsRate, size = 88 }) {
  const outLen  = Math.min(Math.max(outRatio,  0), 1) * CR_ARC
  const keepLen = Math.min(Math.max(keepRatio, 0), 1) * CR_ARC

  return (
    <svg
      width={size} height={size} viewBox="0 0 88 88"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient id="cr-out" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f87171" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#f87171" stopOpacity="1" />
        </linearGradient>
        <linearGradient id="cr-keep" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5eead4" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#5eead4" stopOpacity="1" />
        </linearGradient>
      </defs>

      {/* Track — full 270° arc */}
      <circle
        cx={CR_CX} cy={CR_CY} r={CR_R} fill="none"
        stroke="rgba(255,255,255,0.07)" strokeWidth="5" strokeLinecap="round"
        strokeDasharray={`${CR_ARC} ${CR_GAP}`}
        transform={`rotate(135 ${CR_CX} ${CR_CY})`}
      />

      {/* Segment 1 — Money Out (rose), starts at the 135° origin */}
      {outLen > 0.5 && (
        <circle
          cx={CR_CX} cy={CR_CY} r={CR_R} fill="none"
          stroke="url(#cr-out)" strokeWidth="5.5" strokeLinecap="round"
          strokeDasharray={`${outLen} ${CR_CIRC - outLen}`}
          transform={`rotate(135 ${CR_CX} ${CR_CY})`}
        >
          <animate
            attributeName="stroke-dasharray"
            from={`0 ${CR_CIRC}`}
            to={`${outLen} ${CR_CIRC - outLen}`}
            dur="0.75s" begin="0s" fill="freeze"
            calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1"
          />
        </circle>
      )}

      {/* Segment 2 — Net Kept (teal), offset to start right after Out */}
      {keepLen > 0.5 && (
        <circle
          cx={CR_CX} cy={CR_CY} r={CR_R} fill="none"
          stroke="url(#cr-keep)" strokeWidth="5.5" strokeLinecap="round"
          strokeDasharray={`${keepLen} ${CR_CIRC - keepLen}`}
          strokeDashoffset={`${-outLen}`}
          transform={`rotate(135 ${CR_CX} ${CR_CY})`}
        >
          <animate
            attributeName="stroke-dasharray"
            from={`0 ${CR_CIRC}`}
            to={`${keepLen} ${CR_CIRC - keepLen}`}
            dur="0.75s" begin="0.08s" fill="freeze"
            calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1"
          />
        </circle>
      )}

      {/* Center label — savings rate */}
      <text
        x={CR_CX} y={CR_CY - 5}
        textAnchor="middle"
        fill="rgba(255,255,255,0.88)"
        fontSize="15" fontWeight="700" fontFamily="ui-monospace,monospace"
      >
        {savingsRate}%
      </text>
      <text
        x={CR_CX} y={CR_CY + 10}
        textAnchor="middle"
        fill="rgba(255,255,255,0.30)"
        fontSize="8.5"
      >
        saved
      </text>
    </svg>
  )
}

// ─── Stats strip — one card, one ring ─────────────────────────────────────────

function StatsStrip({ transactions }) {
  const moneyIn  = transactions.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const moneyOut = transactions.filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0)
  const netKept  = moneyIn - moneyOut
  const needsReviewCount = transactions.filter(t => t.needsReview).length

  const outRatio   = moneyIn > 0 ? Math.min(moneyOut / moneyIn, 1) : 0
  const keepRatio  = moneyIn > 0 ? Math.max(0, netKept) / moneyIn : 0
  const savingsRate = Math.round(keepRatio * 100)
  const netColor   = netKept >= 0 ? '#5eead4' : '#f87171'

  const rows = [
    { label: 'Money In',  value: formatAmount(moneyIn),   sub: 'Total credits',                              color: '#5eead4' },
    { label: 'Money Out', value: formatAmount(-moneyOut),  sub: `${Math.round(outRatio * 100)}% of income`,   color: '#f87171' },
    { label: 'Net Kept',  value: formatAmount(netKept),    sub: `${savingsRate}% savings rate`,               color: netColor  },
  ]

  return (
    <div
      className="mb-5 rounded-xl overflow-hidden"
      style={{ border: '1px solid rgba(255,255,255,0.08)' }}
    >
      <div
        className="flex items-center gap-6 px-5 py-4"
        style={{ background: '#0d0f1c' }}
      >
        <CombinedRing outRatio={outRatio} keepRatio={keepRatio} savingsRate={savingsRate} />

        {/* Divider */}
        <div style={{ width: 1, alignSelf: 'stretch', background: 'rgba(255,255,255,0.07)', flexShrink: 0 }} />

        {/* Three stat columns */}
        <div className="flex-1 grid grid-cols-3 gap-4">
          {rows.map(row => (
            <div key={row.label}>
              <div style={{ fontSize: '10px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.12em', color: 'rgba(255,255,255,0.38)', marginBottom: 5 }}>
                {row.label}
              </div>
              <div className="font-mono font-bold money" style={{ fontSize: '19px', color: row.color, marginBottom: 3 }}>
                {row.value}
              </div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.36)' }}>
                {row.sub}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Needs Review — slim bottom strip, only when flagged txns exist */}
      {needsReviewCount > 0 && (
        <div
          className="px-5 py-2.5 flex items-center gap-2"
          style={{ borderTop: '1px solid rgba(255,255,255,0.06)', background: 'rgba(251,191,36,0.04)' }}
        >
          <AlertCircle size={13} style={{ color: '#fbbf24', flexShrink: 0 }} />
          <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.55)' }}>
            <span style={{ color: '#fbbf24', fontWeight: 600 }}>{needsReviewCount}</span>
            {' '}transaction{needsReviewCount !== 1 ? 's' : ''} need your attention
          </span>
        </div>
      )}
    </div>
  )
}

// ─── TxnToolbar ───────────────────────────────────────────────────────────────

function SegBtn({ active, onClick, children, variant }) {
  return (
    <button
      className={`seg-btn${active ? ` active${variant === 'plum' ? ' plum' : ''}` : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function TxnToolbar({ filters, setFilters, totalCount, filteredCount }) {
  const searchRef = useRef(null)
  const [rawQuery, setRawQuery] = useState(filters.query)

  // ⌘K / Ctrl+K focuses search
  useEffect(() => {
    function onKeydown(e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeydown)
    return () => window.removeEventListener('keydown', onKeydown)
  }, [])

  // Debounce search 200ms
  useEffect(() => {
    const t = setTimeout(() => setFilters(f => ({ ...f, query: rawQuery })), 200)
    return () => clearTimeout(t)
  }, [rawQuery, setFilters])

  const typeOptions = [
    { key: 'all',     label: 'All' },
    { key: 'credits', label: 'Credits', dot: 'pos' },
    { key: 'debits',  label: 'Debits',  dot: 'neg' },
  ]

  const groupOptions = [
    { key: 'date', label: 'By date' },
    { key: 'type', label: 'By type', variant: 'plum' },
  ]

  const sortMeta = filters.sort.dir === 'desc' ? 'newest first' : 'oldest first'

  return (
    <div className="txn-toolbar">
      {/* Row 1: search */}
      <div className="txn-search-wrap">
        <Search size={15} />
        <input
          ref={searchRef}
          className="txn-search"
          placeholder="Search merchants, categories, files…"
          value={rawQuery}
          onChange={e => setRawQuery(e.target.value)}
        />
        <kbd className="txn-kbd">⌘K</kbd>
      </div>

      {/* Row 2: filters + meta */}
      <div className="txn-filter-row">
        {/* Show segmented */}
        <div className="txn-filter-group">
          <span className="txn-filter-label">Show</span>
          <div className="seg">
            {typeOptions.map(opt => (
              <SegBtn
                key={opt.key}
                active={filters.type === opt.key}
                onClick={() => setFilters(f => ({ ...f, type: opt.key }))}
              >
                {opt.dot && <span className={`dot ${opt.dot}`} />}
                {opt.label}
              </SegBtn>
            ))}
          </div>
        </div>

        {/* Group by */}
        <div className="txn-filter-group">
          <span className="txn-filter-label">Group</span>
          <div className="seg">
            {groupOptions.map(opt => (
              <SegBtn
                key={opt.key}
                active={filters.groupBy === opt.key}
                onClick={() => setFilters(f => ({ ...f, groupBy: opt.key }))}
                variant={filters.groupBy === opt.key ? opt.variant : undefined}
              >
                {opt.label}
              </SegBtn>
            ))}
          </div>
        </div>

        {/* Range pill */}
        <button aria-label="Choose a date range"
          className="seg-btn"
          style={{
            background: 'rgba(0,0,0,0.22)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '8px',
            padding: '6px 12px',
          }}
        >
          <Calendar size={13} style={{ marginRight: 4 }} />
          {rangeLabel(filters.range)}
        </button>

        {/* Category pill */}
        <button
          className="seg-btn"
          style={{
            background: 'rgba(0,0,0,0.22)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '8px',
            padding: '6px 12px',
          }}
        >
          {filters.category === 'all' ? 'All categories' : filters.category}
        </button>

        {/* Result meta */}
        <span className="txn-result-meta">
          Showing {filteredCount} of {totalCount} · sorted {sortMeta}
        </span>
      </div>
    </div>
  )
}

// ─── TxnList ──────────────────────────────────────────────────────────────────

function SortIcon({ colKey, sort }) {
  if (sort.key !== colKey) return <ChevronsUpDown size={11} style={{ opacity: 0.4 }} />
  return sort.dir === 'asc'
    ? <ChevronUp size={11} />
    : <ChevronDown size={11} />
}

function GroupHeader({ label, total, variant }) {
  return (
    <div className={`txn-group-header${variant ? ` ${variant}` : ''}`}>
      <span className="left">
        {variant === 'scheduled' && <Clock size={13} />}
        {variant === 'bank' && <Landmark size={13} />}
        {!variant && <Calendar size={13} />}
        {label}
      </span>
      <span className="right">{total !== undefined ? formatAmount(total) : ''}</span>
    </div>
  )
}

function TxnRow({ txn }) {
  return (
    <div className="txn-row-trad">
      {/* Avatar */}
      <div className="av">
        <TxnIcon iconKey={txn.iconKey} />
      </div>

      {/* Merchant + meta */}
      <div>
        <div className="merchant">{txn.merchant}</div>
        <div className="meta">
          <span className={`source-pill ${txn.source}`}>{txn.source}</span>
          {txn.sourceFile && (
            <>
              <span className="sep">·</span>
              <span>{txn.sourceFile}</span>
            </>
          )}
          {txn.confirmedRecurring && (
            <>
              <span className="sep">·</span>
              <span>Recurring</span>
            </>
          )}
          {txn.needsReview && (
            <>
              <span className="sep">·</span>
              <span style={{ color: '#fbbf24' }}>Needs review</span>
            </>
          )}
        </div>
      </div>

      {/* Category */}
      <div style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.55)' }}>
        {txn.category}
      </div>

      {/* Date */}
      <div className="date">{formatDate(txn.date)}</div>

      {/* Amount */}
      <div className={`amount money ${txn.amount > 0 ? 'pos' : 'neg'}`}>
        {formatAmount(txn.amount)}
      </div>
    </div>
  )
}

function TxnList({ groups, sort, onSort }) {
  if (groups.length === 0) {
    return (
      <div
        className="txn-list"
        style={{ padding: '48px 24px', textAlign: 'center', color: 'rgba(255,255,255,0.35)', fontSize: '14px' }}
      >
        No transactions match your filters.
      </div>
    )
  }

  return (
    <div className="txn-list">
      {/* Column headers */}
      <div className="txn-list-head">
        <span />
        <span
          className={`sortable${sort.key === 'merchant' ? ' sort-active' : ''}`}
          onClick={() => onSort('merchant')}
        >
          Merchant <SortIcon colKey="merchant" sort={sort} />
        </span>
        <span
          className={`sortable${sort.key === 'category' ? ' sort-active' : ''}`}
          onClick={() => onSort('category')}
        >
          Category <SortIcon colKey="category" sort={sort} />
        </span>
        <span
          className={`sortable${sort.key === 'date' ? ' sort-active' : ''}`}
          onClick={() => onSort('date')}
        >
          Date <SortIcon colKey="date" sort={sort} />
        </span>
        <span
          className={`sortable${sort.key === 'amount' ? ' sort-active' : ''}`}
          onClick={() => onSort('amount')}
          style={{ textAlign: 'right', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}
        >
          Amount <SortIcon colKey="amount" sort={sort} />
        </span>
      </div>

      {/* Groups */}
      {groups.map(group => (
        <div key={group.key}>
          <GroupHeader label={group.label} total={group.total} variant={group.variant} />
          {group.transactions.map(txn => (
            <TxnRow key={txn.id} txn={txn} />
          ))}
        </div>
      ))}
    </div>
  )
}

// ─── Right rail cards ─────────────────────────────────────────────────────────

function RightRail() {
  const navigate = useNavigate()

  return (
    <div className="space-y-4">
      {/* Pattern detected */}
      <div
        className="rounded-xl p-4"
        style={{
          background: 'rgba(45,212,191,0.05)',
          border: '1px solid rgba(45,212,191,0.15)',
        }}
      >
        <div className="flex items-center gap-2 mb-2">
          <Zap size={14} style={{ color: '#5eead4' }} />
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#5eead4', textTransform: 'uppercase', letterSpacing: '0.10em' }}>
            Patterns
          </span>
        </div>
        <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
          No patterns detected yet. Import your first statement to get started.
        </p>
      </div>

      {/* Quick actions */}
      <div
        className="rounded-xl p-4"
        style={{
          background: '#0d0f1c',
          border: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <div style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.10em', color: 'rgba(255,255,255,0.35)', marginBottom: 10 }}>
          Quick actions
        </div>
        <div className="space-y-2">
          <button
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors"
            style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.70)', fontSize: '13px' }}
            onClick={() => {}}
          >
            <Plus size={14} style={{ color: '#5eead4', flexShrink: 0 }} />
            Log a spend
          </button>
          <button
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors"
            style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.70)', fontSize: '13px' }}
            onClick={() => {}}
          >
            <Upload size={14} style={{ color: '#a78bfa', flexShrink: 0 }} />
            Import statement
          </button>
        </div>
      </div>

      {/* Privacy reminder */}
      <div
        className="rounded-xl p-4"
        style={{
          background: '#0d0f1c',
          border: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        <div className="flex items-center gap-2 mb-2">
          <Lock size={13} style={{ color: 'rgba(255,255,255,0.35)' }} />
          <span style={{ fontSize: '11px', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.10em', color: 'rgba(255,255,255,0.30)' }}>
            Privacy
          </span>
        </div>
        <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.38)', lineHeight: 1.5 }}>
          All transactions stay on your device. Nothing is sent to any server.
        </p>
      </div>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────

function makeDefaultFilters() {
  return {
    query: '',
    type: 'all',
    groupBy: 'date',
    range: currentMonthRange(),   // evaluated at mount time, not module load
    category: 'all',
    sort: { key: 'date', dir: 'desc' },
  }
}

export default function MoneyTransactionsLanding() {
  const [filters, setFilters] = useState(makeDefaultFilters)

  // ── Store data ────────────────────────────────────────────────────────────
  const spendLog = useStoreSelector(s => s.moneyFlowSpendLog) || []

  // Normalize logged entries to the transaction row shape.
  const userTxns = spendLog.map(s => ({
    id: s.id,
    date: s.date,
    merchant: s.merchant ?? s.category ?? 'Unknown',
    category: s.category ?? 'Other',
    amount: s.amount,
    source: s.source ?? 'manual',
    sourceFile: null,
    iconKey: null,
    confirmedRecurring: false,
    autoTagged: false,
    needsReview: false,
  }))

  // First-run: show sample data until the user logs anything real.
  const allTxns = userTxns.length ? userTxns : SAMPLE_TRANSACTIONS

  // Sort toggle
  const handleSort = useCallback((key) => {
    setFilters(f => ({
      ...f,
      sort: {
        key,
        dir: f.sort.key === key && f.sort.dir === 'desc' ? 'asc' : 'desc',
      },
    }))
  }, [])

  // Filtering + grouping pipeline
  const { filteredCount, groups } = useMemo(() => {
    let txns = [...allTxns]

    // 1. Range filter
    txns = txns.filter(t => t.date >= filters.range.from && t.date <= filters.range.to)

    // 2. Type filter
    if (filters.type === 'credits') txns = txns.filter(t => t.amount > 0)
    if (filters.type === 'debits')  txns = txns.filter(t => t.amount < 0)

    // 3. Category filter
    if (filters.category !== 'all') txns = txns.filter(t => t.category === filters.category)

    // 4. Fuzzy search
    if (filters.query) {
      const q = filters.query.toLowerCase()
      txns = txns.filter(t =>
        t.merchant.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.sourceFile && t.sourceFile.toLowerCase().includes(q))
      )
    }

    // 5. Sort
    txns.sort((a, b) => {
      const { key, dir } = filters.sort
      let av, bv
      if (key === 'date')     { av = a.date;     bv = b.date }
      else if (key === 'amount')   { av = a.amount;   bv = b.amount }
      else if (key === 'merchant') { av = a.merchant.toLowerCase(); bv = b.merchant.toLowerCase() }
      else if (key === 'category') { av = a.category.toLowerCase(); bv = b.category.toLowerCase() }
      else                         { av = a.date;     bv = b.date }

      if (av < bv) return dir === 'asc' ? -1 : 1
      if (av > bv) return dir === 'asc' ? 1 : -1
      return 0
    })

    // 6. Group
    let grouped = []

    if (filters.groupBy === 'date') {
      const byDate = {}
      txns.forEach(t => {
        if (!byDate[t.date]) byDate[t.date] = []
        byDate[t.date].push(t)
      })
      grouped = Object.entries(byDate)
        .sort(([a], [b]) => filters.sort.dir === 'asc' ? a.localeCompare(b) : b.localeCompare(a))
        .map(([date, rows]) => ({
          key: date,
          label: formatDateGroupHeader(date),
          variant: null,
          transactions: rows,
          total: rows.reduce((s, r) => s + r.amount, 0),
        }))
    } else {
      // group by type: scheduled | bank | receipt
      const buckets = { scheduled: [], bank: [], receipt: [] }
      txns.forEach(t => {
        const bucket = buckets[t.source] ?? buckets.receipt
        bucket.push(t)
      })
      grouped = [
        {
          key: 'scheduled',
          label: 'Scheduled',
          variant: 'scheduled',
          transactions: buckets.scheduled,
          total: buckets.scheduled.reduce((s, r) => s + r.amount, 0),
        },
        {
          key: 'bank',
          label: 'Bank transactions',
          variant: 'bank',
          transactions: buckets.bank,
          total: buckets.bank.reduce((s, r) => s + r.amount, 0),
        },
        {
          key: 'receipt',
          label: 'Receipts and bills',
          variant: null,
          transactions: buckets.receipt,
          total: buckets.receipt.reduce((s, r) => s + r.amount, 0),
        },
      ].filter(g => g.transactions.length > 0)
    }

    return { filteredCount: txns.length, groups: grouped }
  }, [filters])

  return (
    <MoneyLayout
      rightRail={<RightRail />}
    >
      <PageHeader title="Transactions" subtitle="All credits and debits across your accounts." />

      {/* Stats strip */}
      <StatsStrip transactions={allTxns} />

      {/* Section header */}
      <div className="flex items-center justify-between mb-4">
        <h2 style={{ fontSize: '16px', fontWeight: 600, color: 'rgba(255,255,255,0.88)' }}>
          All transactions
        </h2>
        <button
          className="flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors"
          style={{
            background: 'rgba(167,139,250,0.10)',
            border: '1px solid rgba(167,139,250,0.28)',
            color: '#c4b5d8',
            fontSize: '13px',
          }}
        >
          <Upload size={14} />
          + Import statement or receipt
        </button>
      </div>

      {/* Toolbar */}
      <TxnToolbar
        filters={filters}
        setFilters={setFilters}
        totalCount={allTxns.length}
        filteredCount={filteredCount}
      />

      {/* Transaction list */}
      <TxnList
        groups={groups}
        sort={filters.sort}
        onSort={handleSort}
      />
    </MoneyLayout>
  )
}
