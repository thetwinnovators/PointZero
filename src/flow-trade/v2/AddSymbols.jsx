// src/flow-trade/v2/AddSymbols.jsx
// §6.4 — Add symbols — watchlist management and discovery
import { useState } from 'react'
import { Plus, X, CheckCircle2, AlertTriangle, Search } from 'lucide-react'
import { T, SectionLabel } from './ui.jsx'
import { MOCK_WATCHLIST } from './mock.js'
import FlowRing from '../../components/moneyFlow/v2/FlowRing.jsx'

// Simulated type-ahead validator
const VALID_TICKERS = new Set(['NVDA','TSLA','AAPL','SPY','IRDM','AMD','META','MSFT','AMZN','GOOG','NFLX','COIN','QQQ'])
const ON_WATCHLIST  = new Set(MOCK_WATCHLIST.map(s => s.ticker))

// MoneyCard-style surfaces (mirrors src/components/moneyFlow/v2/MoneyCard.jsx)
const SURFACE_SHEEN = 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)'
const TONE_WASH = {
  positive: 'radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%)',
  negative: 'radial-gradient(90% 72% at 0% 0%, rgba(248,113,113,0.10), rgba(248,113,113,0) 55%)',
}
const TONE_ACCENT = {
  positive: '#2dd4bf',
  negative: '#fb7185',
}

// Flow Ring card for each watchlist symbol
function SymbolCard({ ticker, onRemove }) {
  const sym     = MOCK_WATCHLIST.find(s => s.ticker === ticker)
  const priceUp = sym?.changePct != null ? sym.changePct >= 0 : true
  const tone    = priceUp ? 'positive' : 'negative'
  const accent  = TONE_ACCENT[tone]

  // Ring value: visual representation of momentum (50% baseline ± change)
  const ringValue = sym?.changePct != null
    ? Math.min(95, Math.max(10, 55 + sym.changePct * 12))
    : 50

  return (
    <div
      className="glass-panel relative overflow-hidden p-4 flex flex-col gap-3 cursor-default transition-[border-color] duration-200 hover:border-[rgba(255,255,255,0.16)]"
      style={{ backgroundImage: `${TONE_WASH[tone]}, ${SURFACE_SHEEN}` }}
    >
      {/* Corner FlowRing — clipped by overflow-hidden */}
      <FlowRing
        value={ringValue}
        color={priceUp ? 'teal' : '#fb7185'}
        variant="corner"
        size="md"
        corner="br"
      />

      {/* Remove button */}
      <button
        onClick={() => onRemove?.(ticker)}
        className="absolute top-2 right-2 p-1 rounded transition-colors duration-120"
        style={{ color: T.fgTertiary, background: 'transparent', border: 'none', cursor: 'pointer', zIndex: 1 }}
        onMouseEnter={e => { e.currentTarget.style.color = T.danger; e.currentTarget.style.background = 'rgba(248,113,113,0.10)' }}
        onMouseLeave={e => { e.currentTarget.style.color = T.fgTertiary; e.currentTarget.style.background = 'transparent' }}
        title={`Remove ${ticker}`}
      >
        <X size={12} />
      </button>

      {/* Accent bar + content */}
      <div className="flex gap-3 flex-1">
        <span className="w-0.5 shrink-0 self-stretch rounded-full" style={{ background: accent }} />
        <div className="min-w-0 flex-1 flex flex-col gap-2.5">

          {/* Ticker + scan toggle inline */}
          <div className="flex items-center gap-2">
            <span style={{ fontSize: 17, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary, lineHeight: 1 }}>
              {ticker}
            </span>
            <div
              className="w-7 h-4 rounded-full relative cursor-pointer flex-shrink-0"
              style={{ background: 'rgba(45,212,191,0.4)', border: `0.5px solid rgba(45,212,191,0.5)`, marginLeft: 'auto', marginRight: 32 }}
            >
              <span className="absolute right-0.5 top-0.5 w-3 h-3 rounded-full bg-white" />
            </div>
          </div>

          {/* Price + change */}
          {sym?.price != null ? (
            <div className="flex items-baseline gap-2">
              <span style={{ fontSize: 14, fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>
                ${sym.price.toFixed(2)}
              </span>
              <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: priceUp ? T.success : T.danger }}>
                {priceUp ? '+' : ''}{sym.changePct?.toFixed(2)}%
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 11, color: T.fgTertiary }}>No price data</span>
          )}

          {/* Scan label */}
          <span style={{ fontSize: 10, color: T.fgTertiary }}>In scan</span>
        </div>
      </div>
    </div>
  )
}

export function AddSymbols() {
  const [input,     setInput]     = useState('')
  const [watchlist, setWatchlist] = useState(MOCK_WATCHLIST.map(s => s.ticker))
  const [feedback,  setFeedback]  = useState(null) // null | 'added' | 'invalid' | 'duplicate' | 'full'

  const trimmed = input.trim().toUpperCase()
  const valid   = VALID_TICKERS.has(trimmed)
  const dup     = watchlist.includes(trimmed)

  function handleAdd() {
    if (!trimmed) return
    if (watchlist.length >= 10) { setFeedback('full'); return }
    if (dup)                    { setFeedback('duplicate'); return }
    if (!valid)                 { setFeedback('invalid'); return }
    setWatchlist(w => [...w, trimmed])
    setInput('')
    setFeedback('added')
    setTimeout(() => setFeedback(null), 2000)
  }

  function handleRemove(ticker) {
    setWatchlist(w => w.filter(t => t !== ticker))
  }

  const FEEDBACK_MSG = {
    added:     { text: `${trimmed || 'Symbol'} added to watchlist`,     color: T.success },
    invalid:   { text: `"${trimmed}" not found or not tradable`,         color: T.danger  },
    duplicate: { text: `${trimmed} is already in your watchlist`,        color: T.warning },
    full:      { text: 'Watchlist at capacity (10). Remove a symbol first.', color: T.warning },
  }

  return (
    <div className="flex flex-col p-5 gap-5">
      {/* Header */}
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Add symbols</h2>
        <p style={{ fontSize: 12, color: T.fgTertiary }}>Manage your watchlist. Added symbols appear in the Dashboard on the next scan.</p>
      </div>

      {/* Search / add field */}
      <div>
        <SectionLabel>Add symbol</SectionLabel>
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.fgTertiary }} />
            <input
              value={input}
              onChange={e => { setInput(e.target.value); setFeedback(null) }}
              onKeyDown={e => e.key === 'Enter' && handleAdd()}
              placeholder="Ticker symbol (e.g. MSFT)"
              className="w-full rounded-lg outline-none"
              style={{
                paddingLeft: 34, paddingRight: 12, paddingTop: 10, paddingBottom: 10,
                fontSize: 13, color: T.fgPrimary,
                background: T.bgSecondary,
                border: `0.5px solid ${trimmed && !valid ? T.danger : dup ? T.warning : T.borderDefault}`,
              }}
              onFocus={e  => !trimmed && (e.target.style.borderColor = T.borderStrong)}
              onBlur={e   => !trimmed && !dup && valid && (e.target.style.borderColor = T.borderDefault)}
            />
          </div>
          <button
            onClick={handleAdd}
            disabled={!trimmed}
            className="flex items-center gap-1.5 rounded-lg px-4 py-2.5 transition-all duration-120 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{
              fontSize: 13, fontWeight: 500, color: T.long,
              background: 'rgba(45,212,191,0.12)', border: `0.5px solid rgba(45,212,191,0.30)`,
            }}
          >
            <Plus size={14} /> Add
          </button>
        </div>

        {/* Inline validation feedback */}
        {trimmed && (
          <div className="mt-2 flex items-center gap-1.5">
            {valid && !dup && <CheckCircle2 size={11} style={{ color: T.success }} />}
            {((!valid) || dup) && <AlertTriangle size={11} style={{ color: dup ? T.warning : T.danger }} />}
            <span style={{ fontSize: 11, color: valid && !dup ? T.success : dup ? T.warning : T.danger }}>
              {dup ? 'Already in watchlist' : valid ? `${trimmed} · tradable on broker · data available` : 'Symbol not found or not tradable'}
            </span>
          </div>
        )}

        {/* Action feedback toast */}
        {feedback && FEEDBACK_MSG[feedback] && (
          <div
            className="mt-2 flex items-center gap-2 rounded-lg px-3 py-2"
            style={{ background: 'rgba(255,255,255,0.04)', border: `0.5px solid ${FEEDBACK_MSG[feedback].color}40` }}
          >
            <span style={{ fontSize: 12, color: FEEDBACK_MSG[feedback].color }}>{FEEDBACK_MSG[feedback].text}</span>
          </div>
        )}
      </div>

      {/* Watchlist manager */}
      <div>
        <SectionLabel>Watchlist — {watchlist.length}/10 symbols</SectionLabel>
        {watchlist.length === 0 ? (
          <div className="rounded-lg p-6 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
            <p style={{ fontSize: 13, color: T.fgTertiary }}>Your watchlist is empty. Add a few liquid symbols to start scanning.</p>
          </div>
        ) : (
          <div className="grid gap-3 grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {watchlist.map(ticker => <SymbolCard key={ticker} ticker={ticker} onRemove={handleRemove} />)}
          </div>
        )}
      </div>

      {/* Suggested liquid symbols */}
      <div>
        <SectionLabel>Suggested — liquid & broad-data available</SectionLabel>
        <div className="flex flex-wrap gap-2">
          {['MSFT','AMZN','GOOG','NFLX','COIN','QQQ'].map(ticker => {
            const inList = watchlist.includes(ticker)
            return (
              <button
                key={ticker}
                disabled={inList || watchlist.length >= 10}
                onClick={() => {
                  if (!inList && watchlist.length < 10) setWatchlist(w => [...w, ticker])
                }}
                className="rounded-lg px-3 py-1.5 transition-all duration-120 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  fontSize: 12, fontWeight: 500, fontFamily: 'monospace',
                  color: inList ? T.success : T.fgSecondary,
                  background: inList ? 'rgba(45,212,191,0.08)' : T.bgSecondary,
                  border: `0.5px solid ${inList ? 'rgba(45,212,191,0.25)' : T.borderDefault}`,
                }}
              >
                {inList && <CheckCircle2 size={10} className="inline mr-1" />}{ticker}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
