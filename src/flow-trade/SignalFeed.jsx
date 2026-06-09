import { useState, useEffect, useCallback, useMemo, memo, useRef } from 'react'
import { Clock, TrendingUp, ListChecks, Zap } from 'lucide-react'
import { flowTradeApi } from './api.js'
import { useFlowTradeEvent } from './FlowTradeSSEContext.jsx'
import { SignalCard } from './SignalCard.jsx'
import { AutoBuyModal } from './AutoBuyModal.jsx'
import { ManualTradeModal } from './ManualTradeModal.jsx'
import { PageProgressBar } from '../components/ui/PageProgressBar.jsx'

const MAX_POSITIONS = 3

// ── Watching card — live price + click-to-trade ───────────────────────────────
function WatchingCard({ symbol, inPosition = false, quote = null }) {
  const [modalOpen, setModalOpen] = useState(false)
  const hasPrice = quote?.price != null
  const pctColor = quote?.changePct >= 0 ? 'text-emerald-400/70' : 'text-red-400/70'

  return (
    <>
      {modalOpen && (
        <ManualTradeModal
          symbol={symbol}
          quote={quote}
          onClose={() => setModalOpen(false)}
        />
      )}
      <article
        onClick={() => setModalOpen(true)}
        className="rounded-lg border border-white/[0.04] p-4 bg-white/[0.008] cursor-pointer hover:bg-white/[0.025] hover:border-white/[0.10] transition-all duration-150"
      >
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[15px] font-bold text-white/30 font-mono tracking-wide">{symbol}</span>
            <div className="flex items-center gap-2 flex-shrink-0">
              {hasPrice && (
                <>
                  <span className="text-[13px] font-mono text-white/55">${quote.price.toFixed(2)}</span>
                  {quote.changePct != null && (
                    <span className={`text-[11px] font-semibold ${pctColor}`}>
                      {quote.changePct >= 0 ? '+' : ''}{quote.changePct.toFixed(2)}%
                    </span>
                  )}
                </>
              )}
              {inPosition ? (
                <span className="text-[9px] font-semibold text-amber-400/50 border border-amber-400/20 px-2 py-0.5 rounded-full uppercase tracking-wider">
                  In Position
                </span>
              ) : (
                <span className="text-[9px] font-semibold text-white/20 border border-white/[0.07] px-2 py-0.5 rounded-full uppercase tracking-wider">
                  Watching
                </span>
              )}
            </div>
          </div>
          <p className="text-[11px] text-white/[0.18] leading-relaxed">
            {inPosition ? 'Position open — no new pattern today.' : 'No pattern has triggered yet today. Click to trade manually.'}
          </p>
          <div className="flex flex-wrap gap-1 mt-0.5">
            {['Momentum', 'VWAP Reclaim', 'ORB'].map((s) => (
              <span key={s} className="text-[9px] text-white/[0.15] border border-white/[0.05] bg-white/[0.015] px-1.5 py-0.5 rounded-full">
                {s}
              </span>
            ))}
          </div>
        </div>
      </article>
    </>
  )
}

// ── Signal card skeleton — mirrors SignalCard layout exactly ──────────────────
function SignalCardSkeleton() {
  return (
    <article className="rounded-lg border border-white/[0.06] p-4 bg-white/[0.015]">
      <div className="flex flex-col gap-2">
        {/* Badge */}
        <div className="fm-skeleton w-20 h-4 rounded-full" />

        <div className="flex-1 min-w-0">
          {/* Title row: ticker + direction + status */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="fm-skeleton w-10 h-5 rounded" />
            <div className="fm-skeleton w-3 h-3 rounded" />
            <div className="fm-skeleton w-8 h-3.5 rounded" />
            <div className="fm-skeleton ml-auto w-12 h-4 rounded-full" />
          </div>

          {/* Rationale text — 2 lines */}
          <div className="mt-2.5 flex flex-col gap-1.5">
            <div className="fm-skeleton w-full h-3 rounded" />
            <div className="fm-skeleton w-4/5 h-3 rounded" />
          </div>

          {/* 2×2 stats grid */}
          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="flex flex-col gap-1">
                <div className="fm-skeleton w-14 h-2.5 rounded" />
                <div className="fm-skeleton w-20 h-4 rounded" />
              </div>
            ))}
          </div>

          {/* AI recommendation block */}
          <div className="mt-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 flex flex-col gap-1.5">
            <div className="fm-skeleton w-full h-2.5 rounded" />
            <div className="fm-skeleton w-3/4 h-2.5 rounded" />
          </div>

          {/* Timestamp */}
          <div className="mt-3 fm-skeleton w-14 h-2.5 rounded" />
        </div>
      </div>
    </article>
  )
}

// ── Market clock with NYSE holiday support ────────────────────────────────────
const NY = 'America/New_York'

function nyParts(d = new Date()) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: NY, weekday: 'short',
    hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d)
}

function getField(parts, type) { return parts.find((p) => p.type === type)?.value ?? '' }

function getNYDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: NY }).format(d)  // "YYYY-MM-DD"
}

// ── NYSE holiday computation (no hardcoded lists) ─────────────────────────────
function easterUTC(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const mo = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * mo + 114) / 31) - 1
  const day   = ((h + l - 7 * mo + 114) % 31) + 1
  return new Date(Date.UTC(year, month, day))
}

function nthWeekday(year, month, dow, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1))
    const diff  = (dow - first.getUTCDay() + 7) % 7
    return new Date(Date.UTC(year, month, 1 + diff + (n - 1) * 7))
  }
  const last = new Date(Date.UTC(year, month + 1, 0))
  const diff  = (last.getUTCDay() - dow + 7) % 7
  return new Date(Date.UTC(year, month, last.getUTCDate() - diff))
}

function observedUTC(d) {
  const dow = d.getUTCDay(), [y, mo, day] = [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]
  if (dow === 6) return new Date(Date.UTC(y, mo, day - 1))
  if (dow === 0) return new Date(Date.UTC(y, mo, day + 1))
  return d
}

function toYMD(d) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

function holidaySet(year) {
  const easter  = easterUTC(year)
  const goodFri = new Date(Date.UTC(year, easter.getUTCMonth(), easter.getUTCDate() - 2))
  return new Set([
    toYMD(observedUTC(new Date(Date.UTC(year,  0,  1)))),    // New Year's Day
    toYMD(nthWeekday(year, 0, 1, 3)),                         // MLK Day      (3rd Mon Jan)
    toYMD(nthWeekday(year, 1, 1, 3)),                         // Presidents'  (3rd Mon Feb)
    toYMD(goodFri),                                             // Good Friday
    toYMD(nthWeekday(year, 4, 1, -1)),                        // Memorial Day (last Mon May)
    toYMD(observedUTC(new Date(Date.UTC(year,  5, 19)))),     // Juneteenth   Jun 19
    toYMD(observedUTC(new Date(Date.UTC(year,  6,  4)))),     // Independence Day Jul 4
    toYMD(nthWeekday(year, 8, 1, 1)),                         // Labor Day    (1st Mon Sep)
    toYMD(nthWeekday(year, 10, 4, 4)),                        // Thanksgiving (4th Thu Nov)
    toYMD(observedUTC(new Date(Date.UTC(year, 11, 25)))),     // Christmas    Dec 25
  ])
}

// Union current + next year catches Dec 31 observed New Year's edge case
function getHolidays(year) { return new Set([...holidaySet(year), ...holidaySet(year + 1)]) }

// ── marketStatus ──────────────────────────────────────────────────────────────
function marketStatus(now = new Date()) {
  const nyDate    = getNYDate(now)
  const [nyYear, nyMonth, nyDay] = nyDate.split('-').map(Number)
  const parts     = nyParts(now)
  const day       = getField(parts, 'weekday')
  const h         = parseInt(getField(parts, 'hour'),   10)
  const m         = parseInt(getField(parts, 'minute'), 10)
  const s         = parseInt(getField(parts, 'second'), 10)
  const totalSec  = h * 3600 + m * 60 + s
  const openSec   = (9 * 60 + 30) * 60   // 9:30 AM in seconds from midnight ET
  const isWeekday = day !== 'Sat' && day !== 'Sun'
  const holidays  = getHolidays(nyYear)
  const isHoliday = holidays.has(nyDate)
  const isOpen    = isWeekday && !isHoliday && totalSec >= openSec && totalSec < 16 * 3600

  function fmtCountdown(sec) {
    const hh = Math.floor(sec / 3600)
    const mm = Math.floor((sec % 3600) / 60)
    const ss = sec % 60
    if (hh > 0) return `${hh}h ${String(mm).padStart(2, '0')}m ${String(ss).padStart(2, '0')}s`
    if (mm > 0) return `${mm}m ${String(ss).padStart(2, '0')}s`
    return `${ss}s`
  }

  let nextLabel = ''
  if (!isOpen) {
    if (isWeekday && !isHoliday && totalSec < openSec) {
      // Before open today
      nextLabel = fmtCountdown(openSec - totalSec)
    } else {
      // After close, weekend, or holiday → find next trading day and count down
      for (let ahead = 1; ahead <= 14; ahead++) {
        const cand    = new Date(Date.UTC(nyYear, nyMonth - 1, nyDay + ahead, 12))
        const candStr = getNYDate(cand)
        const candDay = getField(nyParts(cand), 'weekday')
        const candYr  = parseInt(candStr.slice(0, 4), 10)
        if (candDay !== 'Sat' && candDay !== 'Sun' && !getHolidays(candYr).has(candStr)) {
          nextLabel = fmtCountdown(ahead * 86400 - totalSec + openSec)
          break
        }
      }
    }
  }

  return { isOpen, isHoliday, nextLabel }
}

function useMarketClock() {
  const [clock, setClock] = useState(() => marketStatus())
  useEffect(() => {
    const id = setInterval(() => setClock(marketStatus()), 1_000)
    return () => clearInterval(id)
  }, [])
  return clock
}

// ── F2-F1: isolated clock component — only this subtree re-renders every second ──
// SignalFeed itself is no longer re-rendered by the 1s tick.
const MarketStatusDisplay = memo(function MarketStatusDisplay() {
  const { isOpen, isHoliday, nextLabel } = useMarketClock()
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="flex items-center gap-2 px-3 py-1.5 rounded-full"
        style={{
          background: isOpen
            ? 'rgba(16,185,129,0.10)'
            : isHoliday
            ? 'rgba(245,158,11,0.10)'
            : 'rgba(255,255,255,0.04)',
          border: isOpen
            ? '1px solid rgba(16,185,129,0.22)'
            : isHoliday
            ? '1px solid rgba(245,158,11,0.22)'
            : '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
          isOpen ? 'bg-teal-400 animate-pulse' : isHoliday ? 'bg-amber-400' : 'bg-white/20'
        }`} />
        <span className={`text-[11px] font-medium ${
          isOpen ? 'text-teal-400/85' : isHoliday ? 'text-amber-400/85' : 'text-white/35'
        }`}>
          {isOpen ? 'Market open' : isHoliday ? 'Market holiday' : 'Market closed'}
        </span>
      </div>

      {/* Hours row */}
      <div className="flex items-center gap-1.5 text-[10px] text-white/45">
        <Clock size={9} className="flex-shrink-0" />
        <span>9:30 AM – 4:00 PM ET · Mon–Fri</span>
      </div>

      {/* Next open countdown clock */}
      {!isOpen && nextLabel && (
        <span className="font-mono text-[18px] font-semibold text-white/65 tabular-nums tracking-tight leading-none mt-0.5">
          {nextLabel}
        </span>
      )}
    </div>
  )
})

export function SignalFeed({ isBlocked, refreshTick = 0, watchlistSymbols = null }) {
  const [signals,         setSignals]         = useState([])
  const [positionSymbols, setPositionSymbols] = useState(new Set())
  const [pendingSymbols,  setPendingSymbols]  = useState(new Set())
  const [loading,         setLoading]         = useState(true)
  const [positionsReady,  setPositionsReady]  = useState(false)  // true once first fetch lands
  const [quotes,          setQuotes]          = useState({})   // { ASTS: { price, changePct }, ... }
  const firstLoad = useRef(true)

  useEffect(() => {
    flowTradeApi.getSignals()
      .then(setSignals)
      .catch(() => {})
      .finally(() => {
        if (firstLoad.current) {
          firstLoad.current = false
          setLoading(false)
        }
      })
  }, [refreshTick])

  const refreshPositions = useCallback(() => {
    Promise.allSettled([
      flowTradeApi.getAlpacaPositions(),
      flowTradeApi.getAlpacaOrders(),
    ]).then(([pos, orders]) => {
      if (pos.status    === 'fulfilled') setPositionSymbols(new Set((pos.value    ?? []).map((p) => p.symbol)))
      if (orders.status === 'fulfilled') setPendingSymbols( new Set((orders.value ?? []).map((o) => o.symbol)))
      setPositionsReady(true)  // guard: auto-buy won't fire until this is true
    })
  }, [])

  useEffect(() => {
    refreshPositions()
    const id = setInterval(refreshPositions, 30_000)
    return () => clearInterval(id)
  }, [refreshPositions, refreshTick])

  // ── Live quotes for watching-card symbols (refreshed every 15 s) ──────────
  const refreshQuotes = useCallback((symbols) => {
    const syms = [...symbols]
    if (!syms.length) return
    flowTradeApi.getQuoteSnapshots(syms).then((data) => {
      if (data && typeof data === 'object') setQuotes((prev) => ({ ...prev, ...data }))
    }).catch(() => {})
  }, [])

  // Keep a ref to the latest watchlistNoSignal so the interval can see it
  const watchlistNoSignalRef = useRef([])
  useEffect(() => {
    // Refresh immediately when the symbol list changes, then every 15 s
    if (watchlistNoSignalRef.current.length) refreshQuotes(watchlistNoSignalRef.current)
    const id = setInterval(() => {
      if (watchlistNoSignalRef.current.length) refreshQuotes(watchlistNoSignalRef.current)
    }, 15_000)
    return () => clearInterval(id)
  }, [refreshQuotes])

  const handleSSE = useCallback((event) => {
    // F2-F3: handle batched events from the coalesced SSE reader
    if (event.type === 'batch') {
      setSignals((prev) => {
        let next = prev
        for (const e of event.events) {
          if (e.type === 'signal' || e.type === 'signal_blocked') {
            next = [e.data, ...next]
          } else if (e.type === 'signal_expired') {
            next = next.map((s) => s.id === e.data?.id ? { ...s, status: 'expired' } : s)
          }
        }
        return next.slice(0, 50)
      })
      return
    }
    if (event.type === 'signal' || event.type === 'signal_blocked') {
      setSignals((prev) => [event.data, ...prev].slice(0, 50))
    } else if (event.type === 'signal_expired') {
      setSignals((prev) => prev.map((s) => s.id === event.data?.id ? { ...s, status: 'expired' } : s))
    }
  }, [])

  useFlowTradeEvent(handleSSE)

  // Signal with the highest R/R among active visible signals → gets the star badge.
  // Recomputed only when visibleSignals changes (inside the same memo below).

  // F2-F1: dedup + sort are now only recomputed when signals/watchlist change,
  // NOT every second (useMarketClock was removed from SignalFeed).
  const visibleSignals = useMemo(() => {
    // Keep only the most recent signal per symbol+setup — daemon restarts clear
    // in-memory cooldowns so the same setup can fire again before expiry, producing
    // near-identical cards. Latest always wins; older ones are still stored in the DB.
    const deduped = signals.reduce((acc, s) => {
      const key = `${s.symbol}::${s.setup_type}`
      const existing = acc.get(key)
      if (!existing || s.fired_at > existing.fired_at) acc.set(key, s)
      return acc
    }, new Map())
    const all = Array.from(deduped.values()).sort((a, b) => b.fired_at.localeCompare(a.fired_at))
    // Show signals for watchlist symbols + any open position symbols
    // (positions may fire signals even if not on watchlist, e.g. QQQ, SPY).
    return (watchlistSymbols || positionSymbols.size > 0)
      ? all.filter((s) => watchlistSymbols?.has(s.symbol) || positionSymbols.has(s.symbol))
      : all
  }, [signals, watchlistSymbols, positionSymbols])

  // Best-potential signal: highest R/R among active signals only
  const bestSignalId = useMemo(() => {
    const active = visibleSignals.filter((s) => s.status === 'active')
    if (!active.length) return null
    return active.reduce((best, s) =>
      (s.risk_reward ?? 0) > (best.risk_reward ?? 0) ? s : best
    ).id
  }, [visibleSignals])

  // ── Auto-buy ──────────────────────────────────────────────────────────────────
  // When the starred signal changes (new best R/R fires) AND a position slot is
  // free AND we haven't already dismissed this signal, show the confirmation modal.
  // The user still has the final say — we never place silently.
  //
  // Two guards prevent false triggers:
  //  1. positionsReady — don't fire until the first Alpaca fetch lands, so
  //     positionSymbols is populated and "already in position" checks are accurate.
  //  2. dismissedIds (sessionStorage) — survives page refreshes so a skipped signal
  //     doesn't re-appear every time the user navigates back to this page.
  const [autoBuySignal, setAutoBuySignal] = useState(null)
  const DISMISSED_KEY = 'ft:autoBuyDismissed'
  const dismissedIds  = useRef(
    new Set(JSON.parse(sessionStorage.getItem(DISMISSED_KEY) ?? '[]'))
  )
  const dismissSignal = useCallback((id) => {
    dismissedIds.current.add(id)
    sessionStorage.setItem(DISMISSED_KEY, JSON.stringify([...dismissedIds.current]))
  }, [])

  useEffect(() => {
    if (!positionsReady) return              // wait until positions are actually loaded
    if (!bestSignalId) return
    if (isBlocked) return
    if (dismissedIds.current.has(bestSignalId)) return
    if (positionSymbols.size >= MAX_POSITIONS) return

    const signal = visibleSignals.find((s) => s.id === bestSignalId)
    if (!signal || signal.status !== 'active') return
    if (positionSymbols.has(signal.symbol)) return   // already in position
    if (pendingSymbols.has(signal.symbol)) return    // order already pending

    setAutoBuySignal(signal)
  }, [bestSignalId, isBlocked, positionSymbols, pendingSymbols, visibleSignals, positionsReady])

  // Watchlist symbols (and open-position symbols) that haven't triggered a signal yet today.
  const watchlistNoSignal = useMemo(() => {
    const withSignal = new Set(visibleSignals.map((s) => s.symbol))
    // Watchlist symbols without a signal
    const wlNoSig = watchlistSymbols ? [...watchlistSymbols].filter((sym) => !withSignal.has(sym)) : []
    // Open-position symbols not already covered by the watchlist or a signal
    const posNoSig = [...positionSymbols].filter(
      (sym) => !withSignal.has(sym) && !(watchlistSymbols?.has(sym))
    )
    const result = [...wlNoSig, ...posNoSig].sort()
    // Keep the ref in sync so the quote-refresh interval can see the latest list
    watchlistNoSignalRef.current = result
    return result
  }, [visibleSignals, watchlistSymbols, positionSymbols])

  // Trigger a quote fetch whenever the symbol list changes
  useEffect(() => {
    if (watchlistNoSignal.length) refreshQuotes(watchlistNoSignal)
  }, [watchlistNoSignal, refreshQuotes])

  return (
    <div className="relative h-full flex flex-col">
      {autoBuySignal && (
        <AutoBuyModal
          signal={autoBuySignal}
          onConfirm={() => {
            dismissSignal(autoBuySignal.id)
            setAutoBuySignal(null)
            refreshPositions()
          }}
          onSkip={() => {
            dismissSignal(autoBuySignal.id)
            setAutoBuySignal(null)
          }}
        />
      )}
      <PageProgressBar loading={loading} />
    <div className="flex flex-col gap-3 flex-1 overflow-y-auto">
      {isBlocked && (
        <div className="sticky top-0 z-10 rounded-lg border border-red-500/30 bg-red-500/15 px-4 py-3 text-[13px] font-medium text-red-300">
          Risk limit reached — no new entries today
        </div>
      )}

      {loading ? (
        <div className="grid gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          {Array.from({ length: 6 }).map((_, i) => <SignalCardSkeleton key={i} />)}
        </div>
      ) : (
        <>
          {/* ── Main signal cards ───────────────────────────────────────── */}
          {signals.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center gap-5">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl"
                style={{ background: 'radial-gradient(circle, rgba(99,102,241,0.15) 0%, rgba(99,102,241,0.05) 70%)', border: '1px solid rgba(99,102,241,0.20)' }}
              >
                <Zap size={22} className="text-indigo-400/70" />
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <div className="text-[15px] font-semibold text-white/70">No signals fired yet today</div>
                <div className="text-[12px] text-white/40 max-w-[280px] leading-relaxed">
                  The scanner runs every candle close and posts here when a pattern triggers.
                </div>
              </div>
              <MarketStatusDisplay />
              <div className="flex flex-col items-center gap-2 mt-1">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-white/25">Strategies active</div>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {['Momentum Breakout', 'VWAP Reclaim', 'ORB'].map((s) => (
                    <span key={s} className="px-2 py-0.5 rounded-full text-[10px] text-white/40 border border-white/[0.08] bg-white/[0.03]">{s}</span>
                  ))}
                </div>
              </div>
            </div>
          ) : visibleSignals.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center gap-5">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl"
                style={{ background: 'radial-gradient(circle, rgba(52,211,153,0.12) 0%, rgba(52,211,153,0.04) 70%)', border: '1px solid rgba(52,211,153,0.18)' }}
              >
                <ListChecks size={22} className="text-emerald-400/70" />
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <div className="text-[15px] font-semibold text-white/70">Watching your symbols</div>
                <div className="text-[12px] text-white/40 max-w-[300px] leading-relaxed">
                  No patterns have triggered yet for your watchlist symbols today.
                  The scanner checks every candle close.
                </div>
              </div>
              <MarketStatusDisplay />
            </div>
          ) : (
            <div className="grid gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
              {visibleSignals.map((s, i) => (
                <SignalCard
                  key={s.id}
                  signal={s}
                  index={i}
                  inPosition={positionSymbols.has(s.symbol)}
                  hasPendingOrder={!positionSymbols.has(s.symbol) && pendingSymbols.has(s.symbol)}
                  isBestRR={s.id === bestSignalId}
                />
              ))}
            </div>
          )}

          {/* ── Watching: watchlist symbols with no signal yet ──────────── */}
          {watchlistNoSignal.length > 0 && (
            <div className="mt-2 pt-4 border-t border-white/[0.05]">
              <div className="text-[10px] font-semibold uppercase tracking-widest text-white/20 mb-3 px-0.5">
                Watching · no signal today
              </div>
              <div className="grid gap-3 content-start" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                {watchlistNoSignal.map((sym) => (
                  <WatchingCard
                    key={sym}
                    symbol={sym}
                    quote={quotes[sym] ?? null}
                    inPosition={positionSymbols.has(sym) && !(watchlistSymbols?.has(sym))}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
    </div>
  )
}
