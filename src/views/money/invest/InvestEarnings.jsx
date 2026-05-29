import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import MoneyLayout from '../MoneyLayout.jsx'
import { useStoreSelector } from '../../../store/useStore.js'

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

const TABS = [
  { id: '30',   label: 'Upcoming 30 days' },
  { id: '60',   label: 'Upcoming 60 days' },
  { id: '90',   label: 'Upcoming 90 days' },
  { id: 'past', label: 'Past results' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt2(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return n >= 0 ? `+$${n.toFixed(2)}` : `-$${Math.abs(n).toFixed(2)}`
}

function fmtPct(n) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—'
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`
}

function formatDate(dateStr) {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  if (isNaN(d)) return dateStr
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const today = new Date()
function addDays(d, n) {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

// Sample/placeholder earnings data — shown when the user has holdings but no live data
// In a real app this would come from Alpaca, yfinance, or a scraper.
const SAMPLE_EARNINGS = [
  { ticker: 'AAPL', company: 'Apple Inc.', date: addDays(today, 12).toISOString().slice(0, 10), epsEstimate: 1.56, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  { ticker: 'MSFT', company: 'Microsoft Corp.', date: addDays(today, 18).toISOString().slice(0, 10), epsEstimate: 2.82, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  { ticker: 'NVDA', company: 'NVIDIA Corp.', date: addDays(today, 25).toISOString().slice(0, 10), epsEstimate: 5.55, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  { ticker: 'GOOGL', company: 'Alphabet Inc.', date: addDays(today, 45).toISOString().slice(0, 10), epsEstimate: 1.83, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  { ticker: 'AMZN', company: 'Amazon.com Inc.', date: addDays(today, 52).toISOString().slice(0, 10), epsEstimate: 1.01, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  { ticker: 'META', company: 'Meta Platforms', date: addDays(today, 80).toISOString().slice(0, 10), epsEstimate: 4.22, actualEPS: null, surprise: null, priceMovePrePct: null, timing: 'AMC' },
  // Past results
  { ticker: 'AAPL', company: 'Apple Inc.', date: addDays(today, -10).toISOString().slice(0, 10), epsEstimate: 1.43, actualEPS: 1.53, surprise: 7.0, priceMovePrePct: 3.2, timing: 'AMC' },
  { ticker: 'MSFT', company: 'Microsoft Corp.', date: addDays(today, -20).toISOString().slice(0, 10), epsEstimate: 2.65, actualEPS: 2.69, surprise: 1.5, priceMovePrePct: 1.8, timing: 'AMC' },
  { ticker: 'NVDA', company: 'NVIDIA Corp.', date: addDays(today, -35).toISOString().slice(0, 10), epsEstimate: 4.98, actualEPS: 5.16, surprise: 3.6, priceMovePrePct: 6.4, timing: 'AMC' },
]

// ─── Earnings Table ───────────────────────────────────────────────────────────

function EarningsTable({ rows, showActuals }) {
  if (rows.length === 0) {
    return (
      <div className="text-center py-8 text-sm text-[color:var(--color-text-tertiary)]">
        No earnings events in this window.
      </div>
    )
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-[color:var(--color-text-tertiary)]">
            <th className="text-left py-2 pr-4 font-normal">Ticker</th>
            <th className="text-left py-2 pr-4 font-normal">Company</th>
            <th className="text-right py-2 pr-4 font-normal">Date</th>
            <th className="text-right py-2 pr-4 font-normal">EPS Est.</th>
            {showActuals && <>
              <th className="text-right py-2 pr-4 font-normal">Actual EPS</th>
              <th className="text-right py-2 pr-4 font-normal">Surprise</th>
              <th className="text-right py-2 font-normal">Price Move</th>
            </>}
            {!showActuals && <th className="text-right py-2 font-normal">Timing</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const surpriseColor = r.surprise === null ? undefined : r.surprise > 0 ? '#4ade80' : '#f87171'
            const priceColor = r.priceMovePrePct === null ? undefined : r.priceMovePrePct > 0 ? '#4ade80' : '#f87171'
            return (
              <tr
                key={`${r.ticker}-${r.date}-${i}`}
                className="border-t transition-colors"
                style={{ borderColor: 'var(--color-border-subtle)' }}
              >
                <td className="py-2 pr-4 font-semibold text-[color:var(--color-text-primary)]">
                  {r.ticker}
                </td>
                <td className="py-2 pr-4 text-[color:var(--color-text-secondary)] truncate max-w-[140px]">
                  {r.company}
                </td>
                <td className="py-2 pr-4 text-right text-[color:var(--color-text-secondary)]">
                  {formatDate(r.date)}
                </td>
                <td className="py-2 pr-4 text-right text-[color:var(--color-text-primary)]">
                  {r.epsEstimate !== null ? `$${r.epsEstimate.toFixed(2)}` : '—'}
                </td>
                {showActuals && <>
                  <td className="py-2 pr-4 text-right text-[color:var(--color-text-primary)]">
                    {r.actualEPS !== null ? `$${r.actualEPS.toFixed(2)}` : '—'}
                  </td>
                  <td className="py-2 pr-4 text-right" style={{ color: surpriseColor }}>
                    {r.surprise !== null ? fmtPct(r.surprise) : '—'}
                  </td>
                  <td className="py-2 text-right" style={{ color: priceColor }}>
                    {r.priceMovePrePct !== null ? fmtPct(r.priceMovePrePct) : '—'}
                  </td>
                </>}
                {!showActuals && (
                  <td className="py-2 text-right text-[color:var(--color-text-tertiary)]">
                    {r.timing || '—'}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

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

export default function InvestEarnings() {
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState('30')

  const investHoldings = useStoreSelector(s => s.investHoldings)
  const hasHoldings = Object.keys(investHoldings).length > 0

  // Tickers in the user's portfolio
  const portfolioTickers = useMemo(
    () => new Set(Object.values(investHoldings).map(h => h.ticker).filter(Boolean)),
    [investHoldings]
  )

  const now = today.toISOString().slice(0, 10)

  const filteredRows = useMemo(() => {
    if (activeTab === 'past') {
      return SAMPLE_EARNINGS
        .filter(r => r.date < now)
        .sort((a, b) => b.date.localeCompare(a.date))
    }
    const days = Number(activeTab)
    const cutoff = addDays(today, days).toISOString().slice(0, 10)
    return SAMPLE_EARNINGS
      .filter(r => r.date >= now && r.date <= cutoff)
      .sort((a, b) => a.date.localeCompare(b.date))
  }, [activeTab, now])

  return (
    <MoneyLayout activeTab="invest">
      <div className="flex gap-6">
        <InvestSideNav active="/money/invest/earnings" />
        <div className="flex-1 min-w-0">
      {/* Notice banner */}
      <div
        className="rounded-xl px-4 py-3 mb-5 text-xs"
        style={{ background: 'rgba(45,212,191,0.06)', border: '1px solid rgba(45,212,191,0.15)', color: 'var(--color-text-secondary)' }}
      >
        <span style={{ color: '#2dd4bf' }} className="font-medium">Placeholder data — </span>
        Earnings dates and EPS estimates shown here are sample data for UI purposes.
        Live earnings data will be populated via Alpaca or yfinance when connected.
      </div>

      {!hasHoldings && (
        <div
          className="rounded-xl px-4 py-6 mb-5 text-center"
          style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
        >
          <p className="text-sm text-[color:var(--color-text-secondary)] mb-2">
            Add holdings to your accounts to track earnings for your portfolio.
          </p>
          <button
            onClick={() => navigate('/money/invest/accounts')}
            className="px-4 py-2 text-xs font-semibold rounded-lg"
            style={{ background: 'rgba(45,212,191,0.18)', color: '#2dd4bf', border: '1px solid rgba(45,212,191,0.35)' }}
          >
            Add holdings →
          </button>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex gap-1 mb-4 border-b" style={{ borderColor: 'var(--color-border-subtle)' }}>
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className="px-4 py-2.5 text-xs font-medium transition-colors relative"
            style={{
              color: activeTab === t.id ? '#2dd4bf' : 'var(--color-text-secondary)',
            }}
          >
            {t.label}
            {activeTab === t.id && (
              <span
                className="absolute bottom-0 left-0 right-0 h-[2px] rounded-t-full"
                style={{ background: '#2dd4bf' }}
              />
            )}
          </button>
        ))}
      </div>

      {/* Portfolio filter note */}
      {hasHoldings && portfolioTickers.size > 0 && (
        <p className="text-xs text-[color:var(--color-text-tertiary)] mb-3">
          Your portfolio: {[...portfolioTickers].join(', ')} · Highlighted rows = holdings you own
        </p>
      )}

      {/* Table */}
      <div
        className="rounded-xl p-5"
        style={{ background: 'var(--color-bg-glass)', border: '1px solid var(--color-border-subtle)' }}
      >
        <EarningsTable rows={filteredRows} showActuals={activeTab === 'past'} />
      </div>
        </div>
      </div>
    </MoneyLayout>
  )
}
