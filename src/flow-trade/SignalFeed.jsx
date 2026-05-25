import { useState, useEffect, useCallback } from 'react'
import { Clock } from 'lucide-react'
import { flowTradeApi } from './api.js'
import { useFlowTradeSSE } from './useFlowTradeSSE.js'
import { SignalCard } from './SignalCard.jsx'

// ── Market clock (all times in America/New_York) ──────────────────────────────
const NY = 'America/New_York'
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function nyParts(d = new Date()) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NY, weekday: 'short',
    hour: 'numeric', minute: '2-digit', hour12: false,
  }).formatToParts(d)
}

function getField(parts, type) {
  return parts.find((p) => p.type === type)?.value ?? ''
}

function marketStatus(now = new Date()) {
  const parts   = nyParts(now)
  const day     = getField(parts, 'weekday')   // 'Mon' … 'Sun'
  const h       = parseInt(getField(parts, 'hour'),   10)
  const m       = parseInt(getField(parts, 'minute'), 10)
  const totalMin = h * 60 + m
  const isWeekday = day !== 'Sat' && day !== 'Sun'
  const isOpen  = isWeekday && totalMin >= 9 * 60 + 30 && totalMin < 16 * 60

  let nextLabel = ''
  if (!isOpen) {
    // figure out when the next 9:30 AM ET open is
    const todayIdx = DAYS.indexOf(day)  // 0 = Sun
    if (isWeekday && totalMin < 9 * 60 + 30) {
      // before open today
      const minsLeft = (9 * 60 + 30) - totalMin
      const hLeft = Math.floor(minsLeft / 60)
      const mLeft = minsLeft % 60
      nextLabel = hLeft > 0
        ? `Opens in ${hLeft}h ${mLeft}m`
        : `Opens in ${mLeft}m`
    } else {
      // after close or weekend — find next weekday
      let daysAhead = 1
      while (true) {
        const nextDay = DAYS[(todayIdx + daysAhead) % 7]
        if (nextDay !== 'Sat' && nextDay !== 'Sun') break
        daysAhead++
      }
      const nextDayName = DAYS[(todayIdx + daysAhead) % 7]
      nextLabel = daysAhead === 1
        ? `Opens tomorrow · 9:30 AM ET`
        : `Opens ${nextDayName} · 9:30 AM ET`
    }
  }

  return { isOpen, day, nextLabel }
}

function useMarketClock() {
  const [clock, setClock] = useState(() => marketStatus())
  useEffect(() => {
    // refresh every 30 s — precise enough for a status label
    const id = setInterval(() => setClock(marketStatus()), 30_000)
    return () => clearInterval(id)
  }, [])
  return clock
}

export function SignalFeed({ isBlocked, refreshTick = 0, watchlistSymbols = null }) {
  const { isOpen, nextLabel } = useMarketClock()
  const [signals,         setSignals]         = useState([])
  const [positionSymbols, setPositionSymbols] = useState(new Set())
  const [pendingSymbols,  setPendingSymbols]  = useState(new Set())

  useEffect(() => { flowTradeApi.getSignals().then(setSignals).catch(() => {}) }, [refreshTick])

  const refreshPositions = useCallback(() => {
    Promise.allSettled([
      flowTradeApi.getAlpacaPositions(),
      flowTradeApi.getAlpacaOrders(),
    ]).then(([pos, orders]) => {
      if (pos.status    === 'fulfilled') setPositionSymbols(new Set((pos.value    ?? []).map((p) => p.symbol)))
      if (orders.status === 'fulfilled') setPendingSymbols( new Set((orders.value ?? []).map((o) => o.symbol)))
    })
  }, [])

  useEffect(() => {
    refreshPositions()
    const id = setInterval(refreshPositions, 30_000)
    return () => clearInterval(id)
  }, [refreshPositions, refreshTick])

  const handleSSE = useCallback((event) => {
    if (event.type === 'signal' || event.type === 'signal_blocked') {
      setSignals((prev) => [event.data, ...prev].slice(0, 50))
    } else if (event.type === 'signal_expired') {
      setSignals((prev) => prev.map((s) => s.id === event.data?.id ? { ...s, status: 'expired' } : s))
    }
  }, [])

  useFlowTradeSSE(handleSSE)

  // Keep only the most recent signal per symbol+setup — daemon restarts clear
  // in-memory cooldowns so the same setup can fire again before expiry, producing
  // near-identical cards. Latest always wins; older ones are still stored in the DB.
  const deduped = signals.reduce((acc, s) => {
    const key = `${s.symbol}::${s.setup_type}`
    const existing = acc.get(key)
    if (!existing || s.fired_at > existing.fired_at) acc.set(key, s)
    return acc
  }, new Map())
  const visibleSignals = Array.from(deduped.values())
    .filter((s) => !watchlistSymbols || watchlistSymbols.has(s.symbol))
    .sort((a, b) => b.fired_at.localeCompare(a.fired_at))

  return (
    <div className="flex flex-col gap-3 h-full overflow-y-auto">
      {isBlocked && (
        <div className="sticky top-0 z-10 rounded-lg border border-red-500/30 bg-red-500/15 px-4 py-3 text-[13px] font-medium text-red-300">
          Risk limit reached — no new entries today
        </div>
      )}

      {signals.length === 0 ? (
        <div className="flex flex-col items-center justify-center flex-1 py-16 text-center gap-4">

          {/* Market status */}
          <div className="flex flex-col items-center gap-2">
            <div
              className="flex items-center gap-2 px-3 py-1.5 rounded-full"
              style={{
                background: isOpen ? 'rgba(16,185,129,0.10)' : 'rgba(255,255,255,0.04)',
                border: isOpen ? '1px solid rgba(16,185,129,0.22)' : '1px solid rgba(255,255,255,0.08)',
              }}
            >
              <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-white/20'}`} />
              <span className={`text-[11px] font-medium ${isOpen ? 'text-emerald-400/85' : 'text-white/35'}`}>
                {isOpen ? 'Market open' : 'Market closed'}
              </span>
            </div>

            {/* Hours row */}
            <div className="flex items-center gap-1.5 text-[10px] text-white/20">
              <Clock size={9} className="flex-shrink-0" />
              <span>9:30 AM – 4:00 PM ET · Mon–Fri</span>
            </div>

            {/* Next open countdown */}
            {!isOpen && nextLabel && (
              <div className="text-[10px] text-white/18">{nextLabel}</div>
            )}
          </div>

          {/* Divider */}
          <div className="w-16 h-px bg-white/[0.06]" />

          {/* No signals copy */}
          <div className="flex flex-col items-center gap-1.5">
            <div className="text-white/25 text-[13px]">No signals yet today</div>
            <div className="text-white/15 text-[11px]">Detecting: Momentum Breakout · VWAP Reclaim · ORB</div>
          </div>

        </div>
      ) : (
        <div className="grid gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {visibleSignals.map((s) => (
            <SignalCard
              key={s.id}
              signal={s}
              inPosition={positionSymbols.has(s.symbol)}
              hasPendingOrder={!positionSymbols.has(s.symbol) && pendingSymbols.has(s.symbol)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
