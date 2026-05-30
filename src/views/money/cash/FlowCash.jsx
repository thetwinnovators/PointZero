import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Wallet, ArrowUpDown, Target, RefreshCw, LayoutGrid, CreditCard, Gauge } from 'lucide-react'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector } from '../../../store/useStore.js'

// ─── Constants ────────────────────────────────────────────────────────────────

const CASH_SUB_NAV = [
  { label: 'Overview',      path: '/money/cash' },
  { label: 'Transactions',  path: '/money/cash/transactions' },
  { label: 'Budgets',       path: '/money/cash/budgets' },
  { label: 'Subscriptions', path: '/money/cash/subscriptions' },
  { label: 'Goals',         path: '/money/cash/goals' },
  { label: 'Accounts',      path: '/money/cash/accounts' },
]

const ACCOUNT_TYPE_LABELS = {
  checking: 'Checking',
  savings: 'Savings',
  hysa: 'HYSA',
  credit: 'Credit',
  other: 'Other',
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(0)}K`
  if (abs >= 1_000)     return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function getMonthBounds() {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10)
  const end = now.toISOString().slice(0, 10)
  return { start, end }
}

function get90DayBounds() {
  const now = new Date()
  const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return { start, end: now.toISOString().slice(0, 10) }
}

function cadenceMultiplier(cadence) {
  const map = { daily: 365, weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, annual: 1 }
  return map[cadence] ?? 12
}

// ─── Sub-nav bar ─────────────────────────────────────────────────────────────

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

// ─── Card wrapper ─────────────────────────────────────────────────────────────

function Card({ title, children, action, icon }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-3"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {icon && <span style={{ color: 'var(--color-text-secondary)', opacity: 0.45 }}>{icon}</span>}
          <h3 className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
            {title}
          </h3>
        </div>
        {action}
      </div>
      {children}
    </div>
  )
}

function Empty({ text, icon, hint }) {
  return (
    <div className="flex flex-col items-center gap-2 py-5 text-center">
      {icon && <span style={{ color: 'var(--color-text-secondary)', opacity: 0.35 }}>{icon}</span>}
      <p className="text-xs text-[color:var(--color-text-tertiary)]">{text}</p>
      {hint && <p className="text-[11px] text-[color:var(--color-text-tertiary)] leading-relaxed" style={{ opacity: 0.75, maxWidth: 220 }}>{hint}</p>}
    </div>
  )
}

// ─── Net Cash Position ────────────────────────────────────────────────────────

function NetCashCard({ accounts }) {
  const navigate = useNavigate()
  const total = useMemo(
    () => Object.values(accounts).reduce((s, a) => s + (Number(a.balance) || 0), 0),
    [accounts]
  )
  const count = Object.keys(accounts).length

  return (
    <Card
      title="Net Cash Position"
      icon={<Wallet size={13} />}
      action={
        <button
          className="text-[11px] transition-colors"
          style={{ color: '#2dd4bf' }}
          onClick={() => navigate('/money/cash/accounts')}
        >
          Manage accounts →
        </button>
      }
    >
      {count === 0 ? (
        <Empty
          icon={<Wallet size={28} />}
          text="Add accounts to start tracking your cash position."
          hint="Total net cash across checking, savings, and HYSA — minus any credit card balances."
        />
      ) : (
        <>
          <p className="text-3xl font-bold numeric-display" style={{ color: '#2dd4bf' }}>{fmtFull(total)}</p>
          <p className="text-xs text-[color:var(--color-text-tertiary)]">
            {count} account{count !== 1 ? 's' : ''} linked
          </p>
        </>
      )}
    </Card>
  )
}

// ─── Monthly Cash Flow Waterfall ──────────────────────────────────────────────

function CashFlowCard({ transactions }) {
  const { start, end } = useMemo(getMonthBounds, [])
  const { income, expenses } = useMemo(() => {
    let inc = 0, exp = 0
    Object.values(transactions).forEach(t => {
      if (t.date < start || t.date > end) return
      const a = Number(t.amount) || 0
      if (a > 0) inc += a
      else exp += Math.abs(a)
    })
    return { income: inc, expenses: exp }
  }, [transactions, start, end])

  const net = income - expenses
  const hasData = Object.keys(transactions).length > 0

  return (
    <Card title="Monthly Cash Flow" icon={<ArrowUpDown size={13} />}>
      {!hasData ? (
        <Empty
          icon={<ArrowUpDown size={28} />}
          text="Import transactions or add manually to see cash flow."
          hint="Income vs expenses for the current calendar month. Log transactions to track where your cash goes."
        />
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y" style={{ borderColor: 'var(--color-border-subtle)' }}>
            <tr>
              <td className="py-1.5 text-[color:var(--color-text-secondary)]">Income</td>
              <td className="py-1.5 text-right font-medium numeric-display" style={{ color: '#4ade80' }}>
                {fmtFull(income)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 text-[color:var(--color-text-secondary)]">Expenses</td>
              <td className="py-1.5 text-right font-medium numeric-display" style={{ color: '#f87171' }}>
                {fmtFull(expenses)}
              </td>
            </tr>
            <tr>
              <td className="py-1.5 font-semibold text-[color:var(--color-text-primary)]">Net</td>
              <td
                className="py-1.5 text-right font-bold numeric-display"
                style={{ color: net >= 0 ? '#4ade80' : '#f87171' }}
              >
                {fmtFull(net)}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </Card>
  )
}

// ─── Savings Rate Ring ────────────────────────────────────────────────────────

function SavingsRingCard({ transactions }) {
  const { start, end } = useMemo(getMonthBounds, [])
  const bounds90 = useMemo(get90DayBounds, [])

  function computeRate(txns, from, to) {
    let inc = 0, exp = 0
    txns.forEach(t => {
      if (t.date < from || t.date > to) return
      const a = Number(t.amount) || 0
      if (a > 0) inc += a
      else exp += Math.abs(a)
    })
    if (inc <= 0) return null
    return Math.round(((inc - exp) / inc) * 100)
  }

  const txnArr = useMemo(() => Object.values(transactions), [transactions])
  const thisMonth = computeRate(txnArr, start, end)
  const avg90 = computeRate(txnArr, bounds90.start, bounds90.end)

  const rate = thisMonth ?? 0
  const clamped = Math.max(0, Math.min(100, rate))
  const circumference = 2 * Math.PI * 40
  const dash = (clamped / 100) * circumference
  const hasData = txnArr.length > 0

  return (
    <Card title="Savings Rate" icon={<Target size={13} />}>
      {!hasData ? (
        <Empty
          icon={<Target size={28} />}
          text="Add transactions to compute your savings rate."
          hint="How much of your income you're keeping each month. Calculated from this month's transactions."
        />
      ) : (
        <div className="flex items-center gap-5">
          <svg width="96" height="96" className="flex-shrink-0">
            <circle cx="48" cy="48" r="40" fill="none" strokeWidth="8" stroke="rgba(255,255,255,0.08)" />
            <circle
              cx="48" cy="48" r="40" fill="none" strokeWidth="8"
              stroke={rate >= 0 ? '#2dd4bf' : '#f87171'}
              strokeDasharray={`${Math.abs(dash)} ${circumference}`}
              strokeDashoffset={circumference / 4}
              strokeLinecap="round"
              style={{ transition: 'stroke-dasharray 0.5s ease' }}
            />
            <text x="48" y="48" textAnchor="middle" dominantBaseline="middle"
              fill={rate >= 0 ? '#2dd4bf' : '#f87171'} fontSize="18" fontWeight="700">
              {rate}%
            </text>
          </svg>
          <div className="flex-1">
            <p className="text-sm text-[color:var(--color-text-primary)] font-medium mb-0.5">
              This month: <span className="numeric-display" style={{ color: rate >= 0 ? '#2dd4bf' : '#f87171' }}>{rate}%</span>
            </p>
            {avg90 !== null && (
              <p className="text-xs text-[color:var(--color-text-tertiary)]">
                90-day avg: {avg90}%
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  )
}

// ─── Subscription Radar ───────────────────────────────────────────────────────

const CADENCE_LABELS = {
  daily: 'Daily', weekly: 'Weekly', biweekly: 'Bi-weekly',
  monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual',
}

function SubscriptionRadarCard({ subscriptions }) {
  const navigate = useNavigate()
  const top5 = useMemo(() => {
    return Object.values(subscriptions)
      .filter(s => s.status !== 'cancelled')
      .map(s => ({
        ...s,
        annualCost: (Number(s.amount) || 0) * cadenceMultiplier(s.cadence),
      }))
      .sort((a, b) => b.annualCost - a.annualCost)
      .slice(0, 5)
  }, [subscriptions])

  return (
    <Card
      title="Subscription Radar"
      icon={<RefreshCw size={13} />}
      action={
        <button
          className="text-[11px]"
          style={{ color: '#2dd4bf' }}
          onClick={() => navigate('/money/cash/subscriptions')}
        >
          All →
        </button>
      }
    >
      {top5.length === 0 ? (
        <Empty
          icon={<RefreshCw size={28} />}
          text="No subscriptions detected. Go to Subscriptions to scan transactions."
          hint="Recurring charges ranked by annual cost — the subscriptions eating the most of your budget."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {top5.map(sub => (
            <div key={sub.id} className="flex items-center justify-between gap-2">
              <span className="text-sm text-[color:var(--color-text-primary)] truncate flex-1">
                {sub.merchant}
              </span>
              <span
                className="text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0"
                style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf' }}
              >
                {CADENCE_LABELS[sub.cadence] || sub.cadence}
              </span>
              <span className="text-sm font-medium text-right flex-shrink-0 w-20 numeric-display"
                style={{ color: '#f87171' }}>
                {fmt(sub.annualCost)}/yr
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ─── Spending Category Heatmap ────────────────────────────────────────────────

function CategoryHeatmapCard({ transactions }) {
  const { start, end } = useMemo(getMonthBounds, [])
  const bounds90 = useMemo(get90DayBounds, [])
  const txnArr = useMemo(() => Object.values(transactions), [transactions])

  const rows = useMemo(() => {
    const thisMo = {}, days90 = {}
    txnArr.forEach(t => {
      if (!t.category) return
      const a = Number(t.amount) || 0
      if (a >= 0) return
      const abs = Math.abs(a)
      if (t.date >= start && t.date <= end) thisMo[t.category] = (thisMo[t.category] || 0) + abs
      if (t.date >= bounds90.start && t.date <= bounds90.end)
        days90[t.category] = (days90[t.category] || 0) + abs
    })
    const cats = new Set([...Object.keys(thisMo), ...Object.keys(days90)])
    return [...cats].map(cat => {
      const cur = thisMo[cat] || 0
      const avg = (days90[cat] || 0) / 3 // 90 days / 3 months
      const drift = avg > 0 ? Math.round(((cur - avg) / avg) * 100) : null
      return { cat, cur, avg, drift }
    }).sort((a, b) => b.cur - a.cur).slice(0, 8)
  }, [txnArr, start, end, bounds90])

  return (
    <Card title="Spending by Category" icon={<LayoutGrid size={13} />}>
      {rows.length === 0 ? (
        <Empty
          icon={<LayoutGrid size={28} />}
          text="Import transactions to see spending breakdown."
          hint="Spending by category this month vs your 90-day average. Spot categories drifting above trend."
        />
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[color:var(--color-text-tertiary)]">
              <th className="text-left py-1 font-normal">Category</th>
              <th className="text-right py-1 font-normal">This Month</th>
              <th className="text-right py-1 font-normal">90d Avg</th>
              <th className="text-right py-1 font-normal">Drift</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.cat} className="border-t" style={{ borderColor: 'var(--color-border-subtle)' }}>
                <td className="py-1.5 text-[color:var(--color-text-primary)]">{r.cat}</td>
                <td className="py-1.5 text-right numeric-display">{fmt(r.cur)}</td>
                <td className="py-1.5 text-right text-[color:var(--color-text-secondary)] numeric-display">
                  {r.avg > 0 ? fmt(r.avg) : '—'}
                </td>
                <td className="py-1.5 text-right">
                  {r.drift !== null ? (
                    <span className="numeric-display" style={{ color: r.drift > 25 ? '#f87171' : r.drift > 0 ? '#2dd4bf' : '#4ade80' }}>
                      {r.drift > 0 ? '+' : ''}{r.drift}%
                    </span>
                  ) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

// ─── Account Balances ─────────────────────────────────────────────────────────

function AccountBalancesCard({ accounts }) {
  const navigate = useNavigate()
  const list = useMemo(
    () => Object.values(accounts).sort((a, b) => (b.balance || 0) - (a.balance || 0)),
    [accounts]
  )

  return (
    <Card
      title="Account Balances"
      icon={<CreditCard size={13} />}
      action={
        <button
          className="text-[11px]"
          style={{ color: '#2dd4bf' }}
          onClick={() => navigate('/money/cash/accounts')}
        >
          + Add account
        </button>
      }
    >
      {list.length === 0 ? (
        <Empty
          icon={<CreditCard size={28} />}
          text="No accounts added yet."
          hint="Add checking, savings, HYSA, and credit card accounts to see all balances in one place."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {list.map(acct => (
            <div key={acct.id} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span
                  className="text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0"
                  style={{ background: 'rgba(96,165,250,0.12)', color: '#60a5fa' }}
                >
                  {ACCOUNT_TYPE_LABELS[acct.type] || acct.type}
                </span>
                <span className="text-sm text-[color:var(--color-text-primary)] truncate">
                  {acct.name}
                </span>
              </div>
              <span className="text-sm font-semibold flex-shrink-0 numeric-display"
                style={{ color: (acct.balance || 0) >= 0 ? 'var(--color-text-primary)' : '#f87171' }}>
                {fmtFull(acct.balance || 0)}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ─── Cash Runway ─────────────────────────────────────────────────────────────

function CashRunwayCard({ accounts, transactions }) {
  const data = useMemo(() => {
    const liquid = Object.values(accounts).reduce((s, a) => {
      if (a.type === 'credit') return s
      return s + (Number(a.balance) || 0)
    }, 0)
    const txnArr = Object.values(transactions)
    const bounds = get90DayBounds()
    let totalExp = 0
    const expTxns = []
    txnArr.forEach(t => {
      if (t.date < bounds.start || t.date > bounds.end) return
      const a = Number(t.amount) || 0
      if (a < 0) {
        totalExp += Math.abs(a)
        expTxns.push(t)
      }
    })
    // Compute months as the actual calendar span of the transaction window
    const now = new Date()
    const ninetyDaysAgo = new Date(now - 90 * 86400_000)
    const oldestTxn = expTxns.length > 0
      ? new Date(expTxns.reduce((min, t) => t.date < min ? t.date : min, expTxns[0].date))
      : null
    const windowStart = oldestTxn && oldestTxn > ninetyDaysAgo ? oldestTxn : ninetyDaysAgo
    const msPerMonth = 30.44 * 86400_000
    const months = Math.max(1, (now - windowStart) / msPerMonth)
    const avgMonthly = months > 0 ? totalExp / months : 0
    const runway = avgMonthly > 0 ? liquid / avgMonthly : null
    return { liquid, avgMonthly, runway }
  }, [accounts, transactions])

  return (
    <Card title="Cash Runway" icon={<Gauge size={13} />}>
      {data.runway === null ? (
        <Empty
          icon={<Gauge size={28} />}
          text="Add accounts and transactions to compute runway."
          hint="Liquid cash ÷ average monthly spend. A healthy emergency fund covers 3–6 months of expenses."
        />
      ) : (
        <div className="flex flex-col gap-1">
          <p className="text-3xl font-bold numeric-display" style={{ color: '#2dd4bf' }}>
            {data.runway < 999 ? `${data.runway.toFixed(1)} mo` : '999+ mo'}
          </p>
          <p className="text-xs text-[color:var(--color-text-tertiary)]">
            Liquid: {fmtFull(data.liquid)} · Avg spend: {fmtFull(data.avgMonthly)}/mo
          </p>
        </div>
      )}
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function FlowCash() {
  const cashAccounts      = useStoreSelector(s => s.cashAccounts)
  const cashTransactions  = useStoreSelector(s => s.cashTransactions)
  const cashSubscriptions = useStoreSelector(s => s.cashSubscriptions)

  return (
    <MoneyLayout activeTab="cash">
      <div className="flex gap-6">
        <CashSideNav active="/money/cash" />
        <div className="flex-1 min-w-0">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <NetCashCard accounts={cashAccounts} />
            <CashFlowCard transactions={cashTransactions} />
            <SavingsRingCard transactions={cashTransactions} />
            <SubscriptionRadarCard subscriptions={cashSubscriptions} />
            <CategoryHeatmapCard transactions={cashTransactions} />
            <AccountBalancesCard accounts={cashAccounts} />
            <CashRunwayCard accounts={cashAccounts} transactions={cashTransactions} />
          </div>
        </div>
      </div>
    </MoneyLayout>
  )
}
