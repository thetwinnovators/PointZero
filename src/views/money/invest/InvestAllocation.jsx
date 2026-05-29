import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector, useStoreActions } from '../../../store/useStore.js'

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

function fmtFull(n) {
  if (!Number.isFinite(n)) return '$0.00'
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)
}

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

const ALLOC_KEYS = ['stocks', 'bonds', 'cash', 'alts']

// ─── Card ─────────────────────────────────────────────────────────────────────

function Card({ title, children }) {
  return (
    <div
      className="rounded-xl p-5 flex flex-col gap-4"
      style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
    >
      <h3 className="text-xs font-semibold text-[color:var(--color-text-secondary)] uppercase tracking-widest">
        {title}
      </h3>
      {children}
    </div>
  )
}

function Empty({ text }) {
  return <p className="text-xs text-[color:var(--color-text-tertiary)] py-2">{text}</p>
}

// ─── Current vs Target ────────────────────────────────────────────────────────

function computeActualAlloc(accounts, holdings) {
  const total = Object.values(accounts).reduce((s, a) => s + (Number(a.balance) || 0), 0)
  if (total <= 0) return null

  // Sum from actual holdings by assetClass
  const byClass = { stocks: 0, bonds: 0, cash: 0, alts: 0 }
  const accountsWithHoldings = new Set()

  Object.values(holdings).forEach(h => {
    const val = (Number(h.shares) || 0) * (Number(h.currentPrice) || Number(h.costBasisPerShare) || 0)
    const cls = h.assetClass || 'stocks'
    byClass[cls] = (byClass[cls] || 0) + val
    if (h.accountId) accountsWithHoldings.add(h.accountId)
  })

  // For accounts with no holdings, proxy balance → stocks
  Object.values(accounts).forEach(a => {
    if (!accountsWithHoldings.has(a.id)) {
      byClass.stocks += Number(a.balance) || 0
    }
  })

  const result = {}
  ALLOC_KEYS.forEach(k => {
    result[k] = total > 0 ? (byClass[k] / total) * 100 : 0
  })
  return { pcts: result, total }
}

function CurrentVsTargetCard({ accounts, holdings, targetAlloc }) {
  const hasTarget = Object.keys(targetAlloc || {}).length > 0
  const actual = useMemo(() => computeActualAlloc(accounts, holdings), [accounts, holdings])

  return (
    <Card title="Current vs Target Allocation">
      {!actual ? (
        <Empty text="Add accounts to see actual allocation." />
      ) : (
        <div className="flex flex-col gap-3">
          {ALLOC_KEYS.map(key => {
            const actualPct = actual.pcts[key] || 0
            const targetPct = hasTarget ? (Number(targetAlloc[key]) || 0) : null
            return (
              <div key={key} className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full inline-block"
                      style={{ background: ALLOC_COLORS[key] }}
                    />
                    <span className="text-[color:var(--color-text-secondary)]">{ALLOC_LABELS[key]}</span>
                  </span>
                  <span className="text-[color:var(--color-text-primary)]">
                    {actualPct.toFixed(1)}%
                    {targetPct !== null && (
                      <span className="text-[color:var(--color-text-tertiary)]"> / {targetPct.toFixed(0)}% target</span>
                    )}
                  </span>
                </div>
                <div className="relative h-3 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                  {/* Actual */}
                  <div
                    className="absolute top-0 left-0 h-full rounded-full transition-all opacity-80"
                    style={{ width: `${Math.min(100, actualPct)}%`, background: ALLOC_COLORS[key] }}
                  />
                  {/* Target line */}
                  {targetPct !== null && (
                    <div
                      className="absolute top-0 w-0.5 h-full rounded-full"
                      style={{ left: `${Math.min(100, targetPct)}%`, background: 'rgba(255,255,255,0.5)' }}
                    />
                  )}
                </div>
              </div>
            )
          })}
          <p className="text-xs text-[color:var(--color-text-tertiary)]">
            Total: {fmtFull(actual.total)} · White marker = target
          </p>
        </div>
      )}
    </Card>
  )
}

// ─── Drift Bars ───────────────────────────────────────────────────────────────

function DriftBarsCard({ accounts, holdings, targetAlloc }) {
  const hasTarget = Object.keys(targetAlloc || {}).length > 0
  const actual = useMemo(() => computeActualAlloc(accounts, holdings), [accounts, holdings])

  const rows = useMemo(() => {
    if (!hasTarget || !actual) return []
    return ALLOC_KEYS.map(key => {
      const actualPct = actual.pcts[key] || 0
      const targetPct = Number(targetAlloc[key]) || 0
      const drift = actualPct - targetPct
      const absDrift = Math.abs(drift)
      const color = absDrift < 3 ? '#4ade80' : absDrift < 7 ? '#2dd4bf' : '#f87171'
      return { key, actualPct, targetPct, drift, color }
    })
  }, [hasTarget, actual, targetAlloc])

  return (
    <Card title="Drift from Target">
      {!hasTarget ? (
        <Empty text="Set a target allocation to see drift analysis." />
      ) : rows.length === 0 ? (
        <Empty text="Add accounts to calculate drift." />
      ) : (
        <div className="flex flex-col gap-3">
          {rows.map(r => (
            <div key={r.key} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[color:var(--color-text-secondary)]">{ALLOC_LABELS[r.key]}</span>
                <span className="font-semibold" style={{ color: r.color }}>
                  {r.drift >= 0 ? '+' : ''}{r.drift.toFixed(1)}% drift
                </span>
              </div>
              <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                {/* Centered drift bar */}
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.abs(r.drift) * 3)}%`,
                    marginLeft: r.drift >= 0 ? '50%' : `${50 - Math.min(50, Math.abs(r.drift) * 3)}%`,
                    background: r.color,
                    maxWidth: '50%',
                  }}
                />
              </div>
              <p className="text-[10px] text-[color:var(--color-text-tertiary)]">
                {r.actualPct.toFixed(1)}% actual vs {r.targetPct.toFixed(0)}% target
              </p>
            </div>
          ))}
          <div className="flex gap-4 text-[10px] pt-1">
            <span style={{ color: '#4ade80' }}>Green: &lt;3% drift</span>
            <span style={{ color: '#2dd4bf' }}>Amber: 3–7%</span>
            <span style={{ color: '#f87171' }}>Red: &gt;7%</span>
          </div>
        </div>
      )}
    </Card>
  )
}

// ─── Set Target Allocation ────────────────────────────────────────────────────

function SetTargetCard({ targetAlloc }) {
  const { setInvestTargetAlloc } = useStoreActions()
  const existing = targetAlloc || {}
  const [form, setForm] = useState({
    stocks: String(existing.stocks ?? 60),
    bonds:  String(existing.bonds ?? 30),
    cash:   String(existing.cash ?? 5),
    alts:   String(existing.alts ?? 5),
  })
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const total = ALLOC_KEYS.reduce((s, k) => s + (Number(form[k]) || 0), 0)

  function set(key, val) {
    setForm(f => ({ ...f, [key]: val }))
    setError('')
    setSaved(false)
  }

  function save() {
    if (Math.abs(total - 100) > 0.5) {
      setError(`Allocations must sum to 100%. Currently: ${total.toFixed(1)}%`)
      return
    }
    setInvestTargetAlloc({
      stocks: Number(form.stocks) || 0,
      bonds:  Number(form.bonds) || 0,
      cash:   Number(form.cash) || 0,
      alts:   Number(form.alts) || 0,
    })
    setSaved(true)
  }

  return (
    <Card title="Set Target Allocation">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {ALLOC_KEYS.map(key => (
          <div key={key} className="flex flex-col gap-1">
            <label
              className="text-xs font-medium"
              style={{ color: ALLOC_COLORS[key] }}
            >
              {ALLOC_LABELS[key]} %
            </label>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              value={form[key]}
              onChange={e => set(key, e.target.value)}
              className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: `1px solid ${ALLOC_COLORS[key]}44` }}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-xs" style={{ color: Math.abs(total - 100) > 0.5 ? '#f87171' : '#4ade80' }}>
          Total: {total.toFixed(1)}% {Math.abs(total - 100) <= 0.5 ? '✓' : '(must equal 100%)'}
        </span>
        <button
          onClick={save}
          className="px-4 py-2 text-sm font-semibold rounded-lg transition-colors"
          style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
        >
          Save Target
        </button>
      </div>
      {error && <p className="text-xs" style={{ color: '#f87171' }}>{error}</p>}
      {saved && !error && <p className="text-xs" style={{ color: '#4ade80' }}>Target allocation saved.</p>}
    </Card>
  )
}

// ─── Geographic Breakdown ─────────────────────────────────────────────────────

const GEO_KEYS = ['domestic', 'international', 'emerging']
const GEO_LABELS = { domestic: 'Domestic', international: 'International', emerging: 'Emerging Markets' }
const GEO_COLORS = { domestic: '#2dd4bf', international: '#60a5fa', emerging: '#4ade80' }

function GeographicCard() {
  const [form, setForm] = useState({ domestic: '70', international: '20', emerging: '10' })
  const total = GEO_KEYS.reduce((s, k) => s + (Number(form[k]) || 0), 0)

  return (
    <Card title="Geographic Breakdown (Manual)">
      <div className="grid grid-cols-3 gap-3">
        {GEO_KEYS.map(key => (
          <div key={key} className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: GEO_COLORS[key] }}>
              {GEO_LABELS[key]} %
            </label>
            <input
              type="number" min="0" max="100" step="1"
              value={form[key]}
              onChange={e => setForm(f => ({ ...f, [key]: e.target.value }))}
              className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: `1px solid ${GEO_COLORS[key]}44` }}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-[color:var(--color-text-tertiary)]">
        Total: {total.toFixed(1)}% — for planning reference only. Not persisted.
      </p>
    </Card>
  )
}

// ─── Sector Breakdown ─────────────────────────────────────────────────────────

const DEFAULT_SECTORS = [
  'Technology', 'Healthcare', 'Financials', 'Consumer Discretionary',
  'Industrials', 'Communication', 'Energy', 'Other',
]

function SectorCard() {
  const [sectors, setSectors] = useState(
    DEFAULT_SECTORS.map(s => ({ name: s, pct: '' }))
  )
  const total = sectors.reduce((s, r) => s + (Number(r.pct) || 0), 0)

  function setPct(i, val) {
    setSectors(prev => prev.map((r, idx) => idx === i ? { ...r, pct: val } : r))
  }

  return (
    <Card title="Sector Breakdown (Manual)">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {sectors.map((s, i) => (
          <div key={s.name} className="flex flex-col gap-1">
            <label className="text-[10px] text-[color:var(--color-text-tertiary)]">{s.name} %</label>
            <input
              type="number" min="0" max="100" step="1"
              value={s.pct}
              onChange={e => setPct(i, e.target.value)}
              placeholder="0"
              className="rounded-lg px-2 py-1.5 text-xs text-[color:var(--color-text-primary)]"
              style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-[color:var(--color-text-tertiary)]">
        Total: {total.toFixed(1)}% — for planning reference only. Not persisted.
      </p>
    </Card>
  )
}

// ─── Rebalancing Calculator ───────────────────────────────────────────────────

function RebalancingCalcCard({ accounts, holdings, targetAlloc }) {
  const actual = useMemo(() => computeActualAlloc(accounts, holdings), [accounts, holdings])
  const hasTarget = Object.keys(targetAlloc || {}).length > 0

  // Hypothetical trades state: { stocks, bonds, cash, alts } — positive = buy, negative = sell
  const [trades, setTrades] = useState({ stocks: '', bonds: '', cash: '', alts: '' })

  const projected = useMemo(() => {
    if (!actual) return null
    const total = actual.total || 0
    if (total <= 0) return null

    const tradeVals = {}
    ALLOC_KEYS.forEach(k => { tradeVals[k] = Number(trades[k]) || 0 })
    const totalTraded = Object.values(tradeVals).reduce((s, v) => s + v, 0)
    const newTotal = total + totalTraded

    const pcts = {}
    ALLOC_KEYS.forEach(k => {
      const classVal = (actual.pcts[k] / 100) * total + tradeVals[k]
      pcts[k] = newTotal > 0 ? (classVal / newTotal) * 100 : 0
    })
    return { pcts, total: newTotal }
  }, [actual, trades])

  function setTrade(key, val) {
    setTrades(f => ({ ...f, [key]: val }))
  }

  return (
    <Card title="Rebalancing Calculator">
      <div
        className="rounded-lg px-3 py-2 text-xs mb-1"
        style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)', color: '#2dd4bf' }}
      >
        No trades are executed — this is for planning only.
      </div>

      {!actual ? (
        <p className="text-xs text-[color:var(--color-text-tertiary)]">
          Add accounts to use the rebalancing calculator.
        </p>
      ) : (
        <>
          <p className="text-xs text-[color:var(--color-text-secondary)]">
            Enter hypothetical trades (+ buy / – sell) to see the resulting allocation:
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {ALLOC_KEYS.map(key => (
              <div key={key} className="flex flex-col gap-1">
                <label className="text-xs font-medium" style={{ color: ALLOC_COLORS[key] }}>
                  {ALLOC_LABELS[key]} ($)
                </label>
                <input
                  type="number"
                  step="100"
                  value={trades[key]}
                  onChange={e => setTrade(key, e.target.value)}
                  placeholder="0"
                  className="rounded-lg px-3 py-2 text-sm text-[color:var(--color-text-primary)]"
                  style={{ background: 'var(--color-bg-input, rgba(255,255,255,0.05))', border: '1px solid var(--color-border-subtle)' }}
                />
              </div>
            ))}
          </div>

          {projected && (
            <div className="flex flex-col gap-2 mt-1">
              <p className="text-xs font-semibold text-[color:var(--color-text-secondary)]">Projected allocation:</p>
              {ALLOC_KEYS.map(key => {
                const projPct = projected.pcts[key] || 0
                const targetPct = hasTarget ? (Number(targetAlloc[key]) || 0) : null
                const drift = targetPct !== null ? projPct - targetPct : null
                const driftColor = drift === null ? undefined : Math.abs(drift) < 3 ? '#4ade80' : Math.abs(drift) < 7 ? '#2dd4bf' : '#f87171'
                return (
                  <div key={key} className="flex items-center justify-between text-xs">
                    <span className="text-[color:var(--color-text-secondary)] w-24">{ALLOC_LABELS[key]}</span>
                    <span className="font-semibold" style={{ color: ALLOC_COLORS[key] }}>
                      {projPct.toFixed(1)}%
                    </span>
                    {drift !== null && (
                      <span className="text-[10px]" style={{ color: driftColor }}>
                        {drift >= 0 ? '+' : ''}{drift.toFixed(1)}% vs target
                      </span>
                    )}
                  </div>
                )
              })}
              <p className="text-xs text-[color:var(--color-text-tertiary)]">
                Projected total: {fmtFull(projected.total)} (after hypothetical trades)
              </p>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function InvestAllocation() {
  const investAccounts    = useStoreSelector(s => s.investAccounts)
  const investHoldings    = useStoreSelector(s => s.investHoldings)
  const investTargetAlloc = useStoreSelector(s => s.investTargetAlloc)

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/allocation" />
        <div className="flex-1 min-w-0 flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <CurrentVsTargetCard accounts={investAccounts} holdings={investHoldings} targetAlloc={investTargetAlloc} />
          <DriftBarsCard accounts={investAccounts} holdings={investHoldings} targetAlloc={investTargetAlloc} />
        </div>
        <SetTargetCard targetAlloc={investTargetAlloc} />
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <GeographicCard />
          <SectorCard />
        </div>
        <RebalancingCalcCard accounts={investAccounts} holdings={investHoldings} targetAlloc={investTargetAlloc} />
        </div>
      </div>
    </MoneyLayout>
  )
}
