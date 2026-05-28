// src/flow-trade/Ticker.jsx
import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown } from 'lucide-react'

const REFRESH_MS = 15_000

export function Ticker({ symbols }) {
  const [quotes, setQuotes] = useState({})
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    if (!symbols?.length) return
    let cancelled = false
    const fetchOnce = async () => {
      try {
        const res = await fetch(`/flow-trade/quotes/snapshots?symbols=${symbols.join(',')}`)
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setQuotes(data)
      } catch { /* network blip – keep last quotes */ }
    }
    fetchOnce()
    const id = setInterval(fetchOnce, REFRESH_MS)
    return () => { cancelled = true; clearInterval(id) }
  }, [symbols?.join(',')])

  if (!symbols?.length) return null

  return (
    <div
      className="overflow-hidden border-b border-white/[0.05] relative"
      style={{ height: 32, background: 'rgba(0,0,0,0.35)' }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="absolute inset-y-0 flex items-center gap-6 whitespace-nowrap will-change-transform"
        style={{
          animation: `tickerScroll ${Math.max(20, symbols.length * 4)}s linear infinite`,
          animationPlayState: paused ? 'paused' : 'running',
          paddingLeft: '100%',
        }}
      >
        {[...symbols, ...symbols].map((sym, i) => {
          const q   = quotes[sym]
          const pct = q?.changePct ?? null
          const up  = pct != null && pct >= 0
          return (
            <span key={`${sym}-${i}`} className="flex items-center gap-1.5 text-[12px]">
              <span className="font-semibold text-white/85">{sym}</span>
              <span className="text-white/55">{q?.price != null ? `$${q.price.toFixed(2)}` : '—'}</span>
              {pct != null && (
                <span className={`flex items-center gap-0.5 ${up ? 'text-emerald-400' : 'text-red-400'}`}>
                  {up ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                  {up ? '+' : ''}{pct.toFixed(2)}%
                </span>
              )}
            </span>
          )
        })}
      </div>
      <style>{`@keyframes tickerScroll { from { transform: translateX(0); } to { transform: translateX(-50%); } }`}</style>
    </div>
  )
}
