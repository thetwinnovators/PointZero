// src/flow-trade/v2/AddSymbols.jsx
// §6.4 — Add symbols — watchlist management and discovery
import { useState } from 'react'
import { Plus, X, CheckCircle2, AlertTriangle, Search } from 'lucide-react'
import { T, useT, SectionLabel, MiniLineChart } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'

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
function SymbolCard({ ticker, name, price, changePct, candles, onRemove }) {
  const T = useT()
  const [active, setActive] = useState(true)

  const priceUp = changePct != null ? changePct >= 0 : true
  const accent  = active ? TONE_ACCENT[priceUp ? 'positive' : 'negative'] : 'rgba(255,255,255,0.12)'
  const direction = priceUp ? 'up' : 'down'

  return (
    <div
      className="glass-panel relative overflow-hidden p-4 flex flex-col gap-3 cursor-default transition-[border-color,opacity] duration-200 hover:border-[rgba(255,255,255,0.16)]"
      style={{
        backgroundImage: active ? `${TONE_WASH[priceUp ? 'positive' : 'negative']}, ${SURFACE_SHEEN}` : SURFACE_SHEEN,
        opacity: active ? 1 : 0.55,
      }}
    >
      {/* Corner mini chart — clipped by overflow-hidden */}
      {active && (
        <div style={{ position: 'absolute', right: 0, bottom: 0, width: 80, height: 44, pointerEvents: 'none', opacity: 0.55 }}>
          <MiniLineChart candles={candles} direction={direction} id={`sc-${ticker}`} height={44} />
        </div>
      )}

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
        <span
          className="w-0.5 shrink-0 self-stretch rounded-full transition-colors duration-200"
          style={{ background: accent }}
        />
        <div className="min-w-0 flex-1 flex flex-col gap-2.5">

          {/* Ticker + scan toggle inline */}
          <div className="flex items-center gap-2">
            <div className="flex flex-col gap-0.5 min-w-0">
              <span style={{ fontSize: 17, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary, lineHeight: 1 }}>
                {ticker}
              </span>
              {name && (
                <span style={{ fontSize: 10, color: T.fgTertiary, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>
                  {name}
                </span>
              )}
            </div>

            {/* Functional scan toggle */}
            <div
              className="w-7 h-4 rounded-full relative cursor-pointer flex-shrink-0"
              onClick={() => setActive(v => !v)}
              title={active ? 'Pause scan' : 'Resume scan'}
              style={{
                marginLeft: 'auto',
                marginRight: 32,
                transition: 'background 0.2s, border-color 0.2s',
                background: active ? 'rgba(45,212,191,0.45)' : 'rgba(255,255,255,0.12)',
                border: `0.5px solid ${active ? 'rgba(45,212,191,0.55)' : 'rgba(255,255,255,0.18)'}`,
              }}
            >
              <span
                className="absolute top-0.5 w-3 h-3 rounded-full bg-white"
                style={{ left: active ? 14 : 2, transition: 'left 0.18s ease' }}
              />
            </div>
          </div>

          {/* Price + change */}
          {price != null ? (
            <div className="flex items-baseline gap-2">
              <span style={{ fontSize: 14, fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>
                ${price.toFixed(2)}
              </span>
              <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: priceUp ? T.success : T.danger }}>
                {priceUp ? '+' : ''}{changePct?.toFixed(2)}%
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 11, color: T.fgTertiary }}>No price data</span>
          )}

          {/* Status label */}
          <span style={{ fontSize: 10, color: active ? T.fgTertiary : 'rgba(255,255,255,0.25)', transition: 'color 0.2s' }}>
            {active ? 'In scan' : 'Paused'}
          </span>
        </div>
      </div>
    </div>
  )
}

export function AddSymbols() {
  const T = useT()
  const { rawWatchlist, watchlist: enriched, addSymbol, removeSymbol, signals = [] } = useV2()
  const [input,    setInput]    = useState('')
  const [feedback, setFeedback] = useState(null) // null | 'added' | 'invalid' | 'duplicate' | 'full'

  // Active symbols from API
  const symbols = rawWatchlist.filter(w => w.active !== false).map(w => w.symbol)

  const trimmed = input.trim().toUpperCase()
  const valid   = trimmed.length >= 1 && trimmed.length <= 10 && /^[A-Z]+$/.test(trimmed)
  const dup     = symbols.includes(trimmed)

  // Signal-based suggestions: active signals not yet in watchlist, sorted by R/R
  const suggested = [...new Set(
    signals
      .filter(s => s.status === 'active' && !symbols.includes(s.symbol))
      .sort((a, b) => (b.risk_reward ?? 0) - (a.risk_reward ?? 0))
      .map(s => s.symbol)
  )].slice(0, 8)

  async function handleAdd() {
    if (!trimmed) return
    if (symbols.length >= 10) { setFeedback('full');      return }
    if (dup)                  { setFeedback('duplicate'); return }
    if (!valid)               { setFeedback('invalid');   return }
    try {
      await addSymbol(trimmed)
      setInput('')
      setFeedback('added')
      setTimeout(() => setFeedback(null), 2000)
    } catch {
      setFeedback('invalid')
    }
  }

  function handleRemove(ticker) {
    removeSymbol(ticker).catch(() => {})
  }

  function getEnriched(ticker) {
    return enriched.find(e => e.ticker === ticker) ?? {}
  }

  const FEEDBACK_MSG = {
    added:     { text: `${trimmed || 'Symbol'} added to watchlist`,          color: T.success },
    invalid:   { text: `"${trimmed}" not found or rejected by broker`,        color: T.danger  },
    duplicate: { text: `${trimmed} is already in your watchlist`,             color: T.warning },
    full:      { text: 'Watchlist at capacity (10). Remove a symbol first.',  color: T.warning },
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
              onBlur={e   => !trimmed && !dup && (e.target.style.borderColor = T.borderDefault)}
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
              {dup ? 'Already in watchlist' : valid ? `${trimmed} · press Enter to add` : 'Invalid ticker — letters only'}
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
        <SectionLabel>Watchlist — {symbols.length}/10 symbols</SectionLabel>
        {symbols.length === 0 ? (
          <div className="rounded-lg p-6 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
            <p style={{ fontSize: 13, color: T.fgTertiary }}>Your watchlist is empty. Add a few liquid symbols to start scanning.</p>
          </div>
        ) : (
          <div className="grid gap-3 grid-cols-4">
            {symbols.map(ticker => {
              const e = getEnriched(ticker)
              return (
                <SymbolCard
                  key={ticker}
                  ticker={ticker}
                  name={e.name ?? null}
                  price={e.price ?? null}
                  changePct={e.changePct ?? null}
                  candles={e.candles ?? []}
                  onRemove={handleRemove}
                />
              )
            })}
          </div>
        )}
      </div>

      {/* Signal-based suggestions — active signals not yet in watchlist */}
      {suggested.length > 0 && (
        <div>
          <SectionLabel>Suggested — active signals, not yet scanning</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {suggested.map(ticker => (
              <button
                key={ticker}
                disabled={symbols.length >= 10}
                onClick={() => { if (symbols.length < 10) addSymbol(ticker).catch(() => {}) }}
                className="rounded-lg px-3 py-1.5 transition-all duration-120 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{
                  fontSize: 12, fontWeight: 500, fontFamily: 'monospace',
                  color: T.fgSecondary,
                  background: T.bgSecondary,
                  border: `0.5px solid ${T.borderDefault}`,
                }}
              >
                {ticker}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
