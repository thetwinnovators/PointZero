// src/flow-trade/StockTicker.jsx
// Horizontal scrolling ticker strip — fetches live quotes from Yahoo Finance
// via the Vite proxy at /api/yahoo-finance. Refreshes every 60 s.
import { useState, useEffect } from 'react'

const DEFAULT_SYMBOLS = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'META', 'GOOGL', 'AMD']

async function fetchQuotes(symbols) {
  try {
    const syms = symbols.slice(0, 20).join(',')
    const res  = await fetch(
      `/api/yahoo-finance/v7/finance/quote?symbols=${syms}&fields=regularMarketPrice,regularMarketChange,regularMarketChangePercent,symbol`,
      { headers: { Accept: 'application/json' } }
    )
    if (!res.ok) return null
    const json = await res.json()
    return json?.quoteResponse?.result ?? null
  } catch {
    return null
  }
}

export function StockTicker({ watchlistSymbols }) {
  const [quotes, setQuotes] = useState([])

  // Prefer watchlist; fall back to popular tech names
  const symbols = watchlistSymbols?.size
    ? [...watchlistSymbols].slice(0, 15)
    : DEFAULT_SYMBOLS

  useEffect(() => {
    let cancelled = false
    async function load() {
      const data = await fetchQuotes(symbols)
      if (!cancelled && Array.isArray(data) && data.length > 0) setQuotes(data)
    }
    load()
    const id = setInterval(load, 60_000)
    return () => { cancelled = true; clearInterval(id) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbols.join(',')])

  if (quotes.length === 0) return null

  // Duplicate items so the CSS translate(-50%) loop is seamless
  const items = [...quotes, ...quotes]
  // Speed: ~5 s per symbol so a 10-symbol list takes 50 s to complete one pass
  const duration = `${quotes.length * 5}s`

  return (
    <div
      className="overflow-hidden border-b border-white/[0.04] flex-shrink-0"
      style={{ background: 'rgba(0,0,0,0.22)', height: 26 }}
      aria-hidden="true"
    >
      <div
        className="flex items-center h-full"
        style={{ animation: `tickerScroll ${duration} linear infinite`, whiteSpace: 'nowrap', willChange: 'transform' }}
      >
        {items.map((q, i) => {
          const price = q.regularMarketPrice != null ? q.regularMarketPrice.toFixed(2) : '—'
          const pct   = q.regularMarketChangePercent
          const up    = (q.regularMarketChange ?? 0) >= 0
          const color = up ? 'rgba(52,211,153,0.85)' : 'rgba(248,113,113,0.85)'
          return (
            <span
              key={i}
              className="inline-flex items-center gap-1.5 px-4 h-full border-r border-white/[0.04] numeric-display"
            >
              <span style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.65)' }}>
                {q.symbol}
              </span>
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.38)', fontVariantNumeric: 'tabular-nums' }}>
                ${price}
              </span>
              {pct != null && (
                <span style={{ fontSize: 10, color, fontVariantNumeric: 'tabular-nums' }}>
                  {up ? '+' : ''}{pct.toFixed(2)}%
                </span>
              )}
            </span>
          )
        })}
      </div>
    </div>
  )
}
