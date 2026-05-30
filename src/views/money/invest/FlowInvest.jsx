import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Wallet, PieChart, Layers, TrendingUp, Activity, BarChart2, Target } from 'lucide-react'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'
import { currentLimits } from '../../../lib/money/irsLimits.js'

// ─── Sub-nav ──────────────────────────────────────────────────────────────────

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

function fmt(n) {
  if (!Number.isFinite(n)) return '$0'
  const abs = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000)    return `${sign}$${(abs / 1_000).toFixed(1)}K`
  if (abs >= 1_000)     return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(abs)}`
}

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

function fmtPct(n) {
  if (!Number.isFinite(n)) return '0%'
  return `${n.toFixed(1)}%`
}

// ─── Card ─────────────────────────────────────────────────────────────────────

function Card({ title, children, action, span, icon }) {
  return (
    <div
      className={['rounded-xl p-5 flex flex-col gap-3', span].filter(Boolean).join(' ')}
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

// ─── TAX-ADVANTAGED ACCOUNT TYPES ─────────────────────────────────────────────

const TAX_ADV_TYPES = new Set(['roth', 'traditional', 'hsa', '401k', 'ira', 'roth_ira', 'traditional_ira', '403b', 'sep_ira', 'solo_401k'])

function isTaxAdvantaged(type) {
  return TAX_ADV_TYPES.has((type || '').toLowerCase())
}

// Map account type to the relevant IRS limit key for YTD tracking
function limitKeyForType(type) {
  const t = (type || '').toLowerCase()
  if (t === '401k' || t === '403b') return 'employeeDeferral401k'
  if (t === 'hsa') return 'hsaIndividual'
  // IRA family
  return 'iraContribution'
}

// ─── 1. Total Portfolio Value ─────────────────────────────────────────────────

function TotalPortfolioCard({ accounts }) {
  const navigate = useNavigate()
  const total = useMemo(
    () => Object.values(accounts).reduce((s, a) => s + (Number(a.balance) || 0), 0),
    [accounts]
  )
  const count = Object.keys(accounts).length

  return (
    <Card
      title="Total Portfolio Value"
      icon={<Wallet size={13} />}
      action={
        <button
          className="text-[11px] transition-colors"
          style={{ color: '#2dd4bf' }}
          onClick={() => navigate('/money/invest/accounts')}
        >
          Manage →
        </button>
      }
    >
      {count === 0 ? (
        <Empty
          icon={<Wallet size={28} />}
          text="Add investment accounts to see your total portfolio value."
          hint="Tracks market value across all your investment accounts in one number."
        />
      ) : (
        <>
          <p className="text-4xl font-bold tracking-tight" style={{ color: '#2dd4bf' }}>
            {fmt(total)}
          </p>
          <p className="text-xs text-[color:var(--color-text-tertiary)]">
            {count} account{count !== 1 ? 's' : ''} · {fmtFull(total)} exact
          </p>
        </>
      )}
    </Card>
  )
}

// ─── 2. Asset Allocation Donut ────────────────────────────────────────────────

const ALLOC_COLORS = {
  stocks: '#2dd4bf',
  bonds:  '#60a5fa',
  cash:   '#4ade80',
  alts:   '#c084fc',
}

const ALLOC_LABELS = {
  stocks: 'Stocks',
  bonds:  'Bonds',
  cash:   'Cash',
  alts:   'Alternatives',
}

function AssetAllocationCard({ targetAlloc }) {
  const navigate = useNavigate()
  const hasAlloc = Object.keys(targetAlloc || {}).length > 0

  // Build conic-gradient segments
  const gradient = useMemo(() => {
    if (!hasAlloc) return null
    const order = ['stocks', 'bonds', 'cash', 'alts']
    let cumulative = 0
    const stops = []
    order.forEach(key => {
      const pct = Number(targetAlloc[key]) || 0
      if (pct <= 0) return
      const color = ALLOC_COLORS[key]
      stops.push(`${color} ${cumulative}% ${cumulative + pct}%`)
      cumulative += pct
    })
    return `conic-gradient(${stops.join(', ')})`
  }, [targetAlloc, hasAlloc])

  return (
    <Card
      title="Asset Allocation"
      icon={<PieChart size={13} />}
      action={
        <button
          className="text-[11px]"
          style={{ color: '#2dd4bf' }}
          onClick={() => navigate('/money/invest/allocation')}
        >
          Edit target →
        </button>
      }
    >
      {!hasAlloc ? (
        <Empty
          icon={<PieChart size={28} />}
          text="Set target allocation to see donut."
          hint="Define target weights for Stocks, Bonds, Cash, and Alternatives to visualize your portfolio balance."
        />
      ) : (
        <div className="flex items-center gap-5">
          {/* Donut */}
          <div
            className="flex-shrink-0 rounded-full"
            style={{
              width: 80,
              height: 80,
              background: gradient,
              WebkitMask: 'radial-gradient(circle, transparent 30px, black 31px)',
              mask: 'radial-gradient(circle, transparent 30px, black 31px)',
            }}
          />
          {/* Legend */}
          <div className="flex flex-col gap-1.5 flex-1">
            {['stocks', 'bonds', 'cash', 'alts'].map(key => {
              const pct = Number(targetAlloc[key]) || 0
              if (pct <= 0) return null
              return (
                <div key={key} className="flex items-center gap-2">
                  <span
                    className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                    style={{ background: ALLOC_COLORS[key] }}
                  />
                  <span className="text-xs text-[color:var(--color-text-secondary)] flex-1">
                    {ALLOC_LABELS[key]}
                  </span>
                  <span className="text-xs font-semibold text-[color:var(--color-text-primary)]">
                    {pct}%
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </Card>
  )
}

// ─── 3. Account Type Mix ──────────────────────────────────────────────────────

const ACCT_TYPE_COLORS = {
  taxable:        '#2dd4bf',
  roth:           '#4ade80',
  roth_ira:       '#4ade80',
  traditional:    '#60a5fa',
  traditional_ira:'#60a5fa',
  ira:            '#60a5fa',
  hsa:            '#c084fc',
  '401k':         '#f97316',
  '403b':         '#f97316',
  sep_ira:        '#fb7185',
  solo_401k:      '#e879f9',
}

const ACCT_TYPE_LABELS = {
  taxable:        'Taxable',
  roth:           'Roth IRA',
  roth_ira:       'Roth IRA',
  traditional:    'Traditional IRA',
  traditional_ira:'Traditional IRA',
  ira:            'IRA',
  hsa:            'HSA',
  '401k':         '401(k)',
  '403b':         '403(b)',
  sep_ira:        'SEP-IRA',
  solo_401k:      'Solo 401(k)',
  other:          'Other',
}

function AccountTypeMixCard({ accounts }) {
  const rows = useMemo(() => {
    const totals = {}
    Object.values(accounts).forEach(a => {
      const t = (a.type || 'other').toLowerCase()
      totals[t] = (totals[t] || 0) + (Number(a.balance) || 0)
    })
    const grandTotal = Object.values(totals).reduce((s, v) => s + v, 0)
    if (grandTotal <= 0) return []
    return Object.entries(totals)
      .map(([type, val]) => ({ type, val, pct: (val / grandTotal) * 100 }))
      .sort((a, b) => b.val - a.val)
  }, [accounts])

  return (
    <Card title="Account Type Mix" icon={<Layers size={13} />}>
      {rows.length === 0 ? (
        <Empty
          icon={<Layers size={28} />}
          text="Add accounts to see type mix."
          hint="Shows how your assets split across tax-advantaged (401k, IRA, HSA) vs taxable accounts."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map(r => (
            <div key={r.type} className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[color:var(--color-text-secondary)]">
                  {ACCT_TYPE_LABELS[r.type] || r.type}
                </span>
                <span className="text-[color:var(--color-text-primary)] font-medium">
                  {fmt(r.val)} · {r.pct.toFixed(0)}%
                </span>
              </div>
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: 'rgba(255,255,255,0.08)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, r.pct)}%`,
                    background: ACCT_TYPE_COLORS[r.type] || '#94a3b8',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ─── 4. Contribution YTD Tracker ──────────────────────────────────────────────

function ContributionTrackerCard({ accounts, contributions }) {
  const limits = useMemo(() => currentLimits(), [])
  const year = new Date().getFullYear()

  const rows = useMemo(() => {
    const taxAdv = Object.values(accounts).filter(a => isTaxAdvantaged(a.type))
    return taxAdv.map(a => {
      const key = `${a.id}_${year}`
      const contributed = Number(contributions[key]) || 0
      const limitKey = limitKeyForType(a.type)
      const limit = limits[limitKey] || 0
      const pct = limit > 0 ? Math.min(100, (contributed / limit) * 100) : 0
      return { ...a, contributed, limit, pct }
    })
  }, [accounts, contributions, limits, year])

  return (
    <Card title="Contribution YTD Tracker" icon={<TrendingUp size={13} />}>
      {rows.length === 0 ? (
        <Empty
          icon={<TrendingUp size={28} />}
          text="Add tax-advantaged accounts (IRA, 401k, HSA) to track contributions."
          hint="Tracks how close you are to the IRS annual limits across all your tax-advantaged accounts."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map(r => (
            <div key={r.id} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[color:var(--color-text-primary)] font-medium truncate flex-1">
                  {r.name}
                  <span
                    className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full"
                    style={{ background: 'rgba(45,212,191,0.1)', color: '#2dd4bf' }}
                  >
                    {ACCT_TYPE_LABELS[r.type] || r.type}
                  </span>
                </span>
                <span className="text-[color:var(--color-text-secondary)] flex-shrink-0 ml-2">
                  {fmtFull(r.contributed)} / {fmt(r.limit)}
                </span>
              </div>
              <div
                className="h-1.5 rounded-full overflow-hidden"
                style={{ background: 'rgba(255,255,255,0.08)' }}
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${r.pct}%`,
                    background: r.pct >= 100 ? '#4ade80' : '#2dd4bf',
                  }}
                />
              </div>
              {r.limit > 0 && (
                <p className="text-[10px] text-[color:var(--color-text-tertiary)]">
                  {fmt(Math.max(0, r.limit - r.contributed))} remaining · IRS {year} limit
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

// ─── 5. Performance vs Benchmark ─────────────────────────────────────────────

function PerformanceBenchmarkCard() {
  return (
    <Card title="Performance vs Benchmark" icon={<Activity size={13} />}>
      <div className="flex flex-col gap-2">
        <p className="text-xs text-[color:var(--color-text-secondary)]">
          Link an Alpaca account to see performance vs VTI / VOO.
        </p>
        <div
          className="rounded-lg p-3 text-xs"
          style={{ background: 'rgba(45,212,191,0.05)', border: '1px solid rgba(45,212,191,0.15)' }}
        >
          <p className="text-[color:var(--color-text-tertiary)]">
            When connected, this card will show:
          </p>
          <ul className="mt-1.5 flex flex-col gap-1 text-[color:var(--color-text-secondary)] list-none pl-0">
            <li>· Your portfolio return YTD vs VTI / VOO</li>
            <li>· 1-year vs 3-year annualized comparison</li>
            <li>· Alpha &amp; tracking error</li>
          </ul>
        </div>
      </div>
    </Card>
  )
}

// ─── 6. Cost Basis Overview ───────────────────────────────────────────────────

function CostBasisCard({ holdings, accounts }) {
  const data = useMemo(() => {
    let totalCost = 0
    let totalValue = 0
    Object.values(holdings).forEach(h => {
      const shares = Number(h.shares) || 0
      const costBasis = shares * (Number(h.costBasisPerShare) || 0)
      const currentPrice = Number(h.currentPrice) || 0
      const currentVal = currentPrice > 0 ? shares * currentPrice : costBasis  // fall back to cost
      totalCost += costBasis
      totalValue += currentVal
    })
    // Supplement with account balances where no holdings are tracked
    const accountsWithHoldings = new Set(Object.values(holdings).map(h => h.accountId))
    Object.values(accounts).forEach(a => {
      if (!accountsWithHoldings.has(a.id)) {
        totalValue += Number(a.balance) || 0
      }
    })
    const gain = totalValue - totalCost
    const gainPct = totalCost > 0 ? (gain / totalCost) * 100 : null
    return { totalCost, totalValue, gain, gainPct }
  }, [holdings, accounts])

  const hasHoldings = Object.keys(holdings).length > 0

  return (
    <Card title="Cost Basis Overview" icon={<BarChart2 size={13} />}>
      {!hasHoldings ? (
        <Empty
          icon={<BarChart2 size={28} />}
          text="Add holdings to your accounts to see cost basis and unrealized gains."
          hint="Add holdings with a cost basis per share to see your total unrealized gain or loss across all positions."
        />
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y" style={{ borderColor: 'var(--color-border-subtle)' }}>
            <tr>
              <td className="py-1.5 text-[color:var(--color-text-secondary)]">Total Cost Basis</td>
              <td className="py-1.5 text-right">{fmtFull(data.totalCost)}</td>
            </tr>
            <tr>
              <td className="py-1.5 text-[color:var(--color-text-secondary)]">Current Value</td>
              <td className="py-1.5 text-right">{fmtFull(data.totalValue)}</td>
            </tr>
            <tr>
              <td className="py-1.5 font-semibold text-[color:var(--color-text-primary)]">Unrealized G/L</td>
              <td
                className="py-1.5 text-right font-bold"
                style={{ color: data.gain >= 0 ? '#4ade80' : '#f87171' }}
              >
                {data.gain >= 0 ? '+' : ''}{fmtFull(data.gain)}
                {data.gainPct !== null && (
                  <span className="ml-1 text-xs font-normal">
                    ({data.gain >= 0 ? '+' : ''}{data.gainPct.toFixed(1)}%)
                  </span>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </Card>
  )
}

// ─── 7. Drift Indicator ───────────────────────────────────────────────────────

function DriftIndicatorCard({ accounts, targetAlloc }) {
  const hasTarget = Object.keys(targetAlloc || {}).length > 0

  const driftRows = useMemo(() => {
    if (!hasTarget) return []
    const total = Object.values(accounts).reduce((s, a) => s + (Number(a.balance) || 0), 0)
    if (total <= 0) return []

    // Compute actual allocation by asset class from account types
    // For accounts without tracked holdings, use a proxy: 401k/taxable → stocks, etc.
    const actual = { stocks: 0, bonds: 0, cash: 0, alts: 0 }
    Object.values(accounts).forEach(a => {
      const bal = Number(a.balance) || 0
      const t = (a.type || '').toLowerCase()
      if (t === 'hsa' || t === 'cash') actual.cash += bal
      else actual.stocks += bal  // default all account balance to stocks proxy
    })

    const keys = ['stocks', 'bonds', 'cash', 'alts']
    return keys.map(key => {
      const actualPct = total > 0 ? (actual[key] / total) * 100 : 0
      const targetPct = Number((targetAlloc || {})[key]) || 0
      const drift = actualPct - targetPct
      return { key, actualPct, targetPct, drift }
    }).filter(r => r.targetPct > 0 || r.actualPct > 0)
  }, [accounts, targetAlloc, hasTarget])

  return (
    <Card title="Drift Indicator" icon={<Target size={13} />}>
      {!hasTarget ? (
        <Empty
          icon={<Target size={28} />}
          text="No target set. Go to Allocation to set a target portfolio mix."
          hint="Set a target allocation in the Allocation tab to start monitoring how far your portfolio has drifted."
        />
      ) : driftRows.length === 0 ? (
        <Empty
          icon={<Target size={28} />}
          text="Add accounts to compare against your target allocation."
          hint="Drift is measured per asset class. Green <3%, amber 3–7%, red >7% from your target."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {driftRows.map(r => {
            const abs = Math.abs(r.drift)
            const color = abs < 3 ? '#4ade80' : abs < 7 ? '#2dd4bf' : '#f87171'
            return (
              <div key={r.key} className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[color:var(--color-text-secondary)] w-20 flex-shrink-0">
                  {ALLOC_LABELS[r.key] || r.key}
                </span>
                <span className="text-[color:var(--color-text-primary)]">
                  {fmtPct(r.actualPct)} actual
                </span>
                <span className="text-[color:var(--color-text-tertiary)]">
                  vs {fmtPct(r.targetPct)} target
                </span>
                <span className="font-semibold flex-shrink-0" style={{ color }}>
                  {r.drift >= 0 ? '+' : ''}{fmtPct(r.drift)}
                </span>
              </div>
            )
          })}
          <p className="text-[10px] text-[color:var(--color-text-tertiary)] mt-1">
            Green &lt;3% · Amber 3-7% · Red &gt;7% drift from target
          </p>
        </div>
      )}
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function FlowInvest() {
  const investAccounts      = useStoreSelector(s => s.investAccounts)
  const investHoldings      = useStoreSelector(s => s.investHoldings)
  const investTargetAlloc   = useStoreSelector(s => s.investTargetAlloc)
  const investContributions = useStoreSelector(s => s.investContributions)

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest" />
        <div className="flex-1 min-w-0">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <TotalPortfolioCard accounts={investAccounts} />
            <AssetAllocationCard targetAlloc={investTargetAlloc} />
            <AccountTypeMixCard accounts={investAccounts} />
            <ContributionTrackerCard accounts={investAccounts} contributions={investContributions} />
            <PerformanceBenchmarkCard />
            <CostBasisCard holdings={investHoldings} accounts={investAccounts} />
            <DriftIndicatorCard accounts={investAccounts} targetAlloc={investTargetAlloc} />
          </div>
        </div>
      </div>
    </MoneyLayout>
  )
}
