import { useState, useEffect, useCallback, useRef } from 'react'
import { X, LogOut } from 'lucide-react'
import FlowRing from '../components/moneyFlow/v2/FlowRing.jsx'
import { flowTradeApi } from './api.js'
import { useFlowTradeEvent } from './FlowTradeSSEContext.jsx'
import { AutoCloseModal } from './AutoCloseModal.jsx'
import { TargetHitModal, hasHitTarget } from './TargetHitModal.jsx'

const DISMISSED_TARGET_KEY = 'ft:targetHitDismissed'

const LOCAL_BALANCE       = 100_000
const LOSS_LIMIT_PCT      = 0.02
// Auto-close threshold: suggest closing when a position drops more than this %
// from entry. Fires before the hard bracket stop, giving the user an early exit.
const AUTO_CLOSE_THRESHOLD_PCT = -0.8
const DISMISSED_CLOSE_KEY = 'ft:autoCloseDismissed'

function formatMarketTime(hour, min) {
  const period = hour >= 12 ? 'PM' : 'AM'
  const h12    = hour % 12 || 12
  return `${h12}:${String(min).padStart(2, '0')} ${period} ET`
}

export function RiskDashboard({ refreshTick = 0 }) {
  const [dailyRisk,       setDailyRisk]       = useState(null)
  const [alpacaPositions, setAlpacaPositions] = useState(null)
  const [alpacaAccount,   setAlpacaAccount]   = useState(null)
  const [pendingOrders,   setPendingOrders]   = useState([])
  const [cancellingId,    setCancellingId]    = useState(null)
  const [cancelErrorId,   setCancelErrorId]   = useState(null)
  const [signals,         setSignals]         = useState([])

  // Target-hit modal state
  const [targetHit, setTargetHit] = useState(null)  // { position, signal }
  const dismissedTargets = useRef(
    new Set(JSON.parse(sessionStorage.getItem(DISMISSED_TARGET_KEY) ?? '[]'))
  )

  const refresh = useCallback(async () => {
    try {
      const [risk, apPositions, apAccount, apOrders, sigs] = await Promise.allSettled([
        flowTradeApi.getDailyRisk(),
        flowTradeApi.getAlpacaPositions(),
        flowTradeApi.getAlpacaAccount(),
        flowTradeApi.getAlpacaOrders(),
        flowTradeApi.getSignals(),
      ])
      if (risk.status        === 'fulfilled') setDailyRisk(risk.value)
      if (apPositions.status === 'fulfilled') setAlpacaPositions(apPositions.value ?? [])
      if (apAccount.status   === 'fulfilled') setAlpacaAccount(apAccount.value)
      if (apOrders.status    === 'fulfilled') setPendingOrders(apOrders.value ?? [])
      if (sigs.status        === 'fulfilled') setSignals(sigs.value ?? [])
    } catch { /* daemon offline */ }
  }, [])

  useEffect(() => { refresh() }, [refresh, refreshTick])

  // Poll Alpaca every 30s for live updates
  useEffect(() => {
    const id = setInterval(() => {
      Promise.allSettled([
        flowTradeApi.getAlpacaPositions(),
        flowTradeApi.getAlpacaAccount(),
        flowTradeApi.getAlpacaOrders(),
      ]).then(([apPositions, apAccount, apOrders]) => {
        if (apPositions.status === 'fulfilled') setAlpacaPositions(apPositions.value ?? [])
        if (apAccount.status   === 'fulfilled') setAlpacaAccount(apAccount.value)
        if (apOrders.status    === 'fulfilled') setPendingOrders(apOrders.value ?? [])
      })
    }, 30_000)
    return () => clearInterval(id)
  }, [])

  const handleSSE = useCallback((event) => {
    const refreshEvents = ['position_opened','position_closed','risk_blocked','risk_unblocked','market_close_sweep','positions_reset']
    if (refreshEvents.includes(event.type)) refresh()
  }, [refresh])

  useFlowTradeEvent(handleSSE)

  const handleCancelOrder = useCallback(async (orderId) => {
    setCancellingId(orderId)
    setCancelErrorId(null)
    try {
      await flowTradeApi.cancelAlpacaOrder(orderId)
      setPendingOrders(prev => prev.filter(o => o.id !== orderId))
    } catch {
      setCancelErrorId(orderId)
      setTimeout(() => setCancelErrorId(null), 3000)
    }
    setCancellingId(null)
  }, [])

  // ── Close-position state ──────────────────────────────────────────────────────
  const [closeCandidate,  setCloseCandidate]  = useState(null) // { position, reason, pnlPct }
  const [closingSymbol,   setClosingSymbol]   = useState(null) // button loading state
  const [closeErrorSym,   setCloseErrorSym]   = useState(null)
  const dismissedClose = useRef(
    new Set(JSON.parse(sessionStorage.getItem(DISMISSED_CLOSE_KEY) ?? '[]'))
  )
  const dismissClose = useCallback((symbol) => {
    dismissedClose.current.add(symbol)
    sessionStorage.setItem(DISMISSED_CLOSE_KEY, JSON.stringify([...dismissedClose.current]))
  }, [])

  const handleClosePosition = useCallback(async (symbol) => {
    setClosingSymbol(symbol)
    setCloseErrorSym(null)
    try {
      await flowTradeApi.closeAlpacaPosition(symbol)
      setCloseCandidate(null)
      refresh()
    } catch {
      setCloseErrorSym(symbol)
      setTimeout(() => setCloseErrorSym(null), 3000)
    }
    setClosingSymbol(null)
  }, [refresh])

  // Auto-close monitor: fires every time positions refresh.
  // If any active position drops past AUTO_CLOSE_THRESHOLD_PCT and hasn't been
  // dismissed this session, show the confirmation modal for that position.
  useEffect(() => {
    if (!alpacaPositions) return
    for (const pos of alpacaPositions) {
      if (dismissedClose.current.has(pos.symbol)) continue
      const upl  = parseFloat(pos.unrealized_pl ?? 0)
      const cost = parseFloat(pos.avg_entry_price ?? 0) * Math.abs(parseFloat(pos.qty ?? 1))
      const pct  = cost > 0 ? (upl / cost) * 100 : 0
      if (pct <= AUTO_CLOSE_THRESHOLD_PCT) {
        setCloseCandidate({ position: pos, reason: 'threshold', pnlPct: pct })
        break  // one modal at a time
      }
    }
  }, [alpacaPositions])

  // Target-hit monitor: fires every time positions or signals refresh.
  // When a position's current_price crosses the signal's target_level and the
  // symbol hasn't been acknowledged this session, show the celebration modal.
  useEffect(() => {
    if (!alpacaPositions?.length || !signals.length) return
    if (targetHit) return  // already showing one — don't stack

    const sigBySymbol = Object.fromEntries(signals.map(s => [s.symbol, s]))
    const dismissed   = new Set(JSON.parse(sessionStorage.getItem(DISMISSED_TARGET_KEY) ?? '[]'))

    for (const pos of alpacaPositions) {
      if (dismissed.has(pos.symbol)) continue
      const sig = sigBySymbol[pos.symbol]
      if (!sig) continue
      if (hasHitTarget(pos, sig)) {
        setTargetHit({ position: pos, signal: sig })
        break  // one at a time
      }
    }
  }, [alpacaPositions, signals, targetHit])

  const closeTime = formatMarketTime(16, 0)   // 4:00 PM
  const resetTime = formatMarketTime(9, 30)   // 9:30 AM

  const isBlocked = dailyRisk?.blocked === 1

  // P&L: prefer live Alpaca account data, fall back to local realized_pnl
  const accountBalance = alpacaAccount ? parseFloat(alpacaAccount.last_equity) : LOCAL_BALANCE
  const currentEquity  = alpacaAccount ? parseFloat(alpacaAccount.equity)       : accountBalance
  const pnl = alpacaAccount
    ? currentEquity - accountBalance
    : (dailyRisk?.realized_pnl ?? 0)
  const pnlPct    = accountBalance > 0 ? (pnl / accountBalance) * 100 : 0
  const lossLimit = accountBalance * LOSS_LIMIT_PCT
  const barPct    = Math.min(Math.abs(pnlPct) / LOSS_LIMIT_PCT / 100 * 100, 100)

  // Overall P&L since paper account inception (started at LOCAL_BALANCE = $100k)
  const overallPnl    = currentEquity - LOCAL_BALANCE
  const overallPnlPct = (overallPnl / LOCAL_BALANCE) * 100

  // Positions: prefer live Alpaca data, fall back to local DB
  const openPositions = alpacaPositions ?? []

  return (
    <div className="flex flex-col gap-5 p-4">
      {/* Target-hit celebration modal */}
      {targetHit && (
        <TargetHitModal
          position={targetHit.position}
          signal={targetHit.signal}
          onClose={() => {
            // Mark dismissed so the modal doesn't re-fire this session
            const dismissed = new Set(JSON.parse(sessionStorage.getItem(DISMISSED_TARGET_KEY) ?? '[]'))
            dismissed.add(targetHit.position.symbol)
            sessionStorage.setItem(DISMISSED_TARGET_KEY, JSON.stringify([...dismissed]))
            setTargetHit(null)
          }}
          onExit={() => {
            setTargetHit(null)
            refresh()
          }}
        />
      )}

      {closeCandidate && (
        <AutoCloseModal
          position={closeCandidate.position}
          reason={closeCandidate.reason}
          pnlPct={closeCandidate.pnlPct ?? 0}
          onConfirm={() => {
            dismissClose(closeCandidate.position.symbol)
            setCloseCandidate(null)
            refresh()
          }}
          onSkip={() => {
            dismissClose(closeCandidate.position.symbol)
            setCloseCandidate(null)
          }}
        />
      )}

      <div className="text-[11px] font-semibold uppercase tracking-widest text-white/30">
        Risk Dashboard
      </div>

      {/* Open positions */}
      <div>
        <div className="flex justify-between text-[13px] text-white/40 mb-2">
          <span>Open Positions</span>
          <span>{openPositions.length} / 3</span>
        </div>
        {openPositions.length === 0 ? (
          <div className="text-[13px] text-white/20">None</div>
        ) : (
          <div className="flex flex-col gap-1.5">
            {openPositions.map((pos) => {
              const upl     = parseFloat(pos.unrealized_pl ?? 0)
              const qty     = parseFloat(pos.qty ?? 1)
              const entry   = parseFloat(pos.avg_entry_price ?? 0)
              const current = parseFloat(pos.current_price ?? entry)
              const cost    = entry * Math.abs(qty)
              const pnlPct  = cost > 0 ? (upl / cost) * 100 : 0
              const ringVal = Math.min(100, Math.abs(pnlPct) * 10) // 10% move fills the ring
              return (
                <div key={pos.asset_id ?? pos.symbol} className="relative flex items-center gap-3 rounded-lg bg-white/[0.02] border border-white/[0.05] px-3 py-2.5 pr-8">
                  {/* Close position — top-right corner */}
                  <button
                    onClick={() => setCloseCandidate({ position: pos, reason: 'manual', pnlPct })}
                    disabled={closingSymbol === pos.symbol}
                    title={closeErrorSym === pos.symbol ? 'Close failed — restart daemon?' : 'Close position'}
                    className={`absolute top-2 right-2 transition-colors disabled:opacity-40 ${
                      closeErrorSym === pos.symbol
                        ? 'text-red-400 animate-pulse'
                        : 'text-white/15 hover:text-red-400'
                    }`}
                  >
                    <LogOut size={11} />
                  </button>

                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2 text-[13px]">
                      <span className="text-white/80 font-semibold">{pos.symbol}</span>
                      <span className={`text-[11px] font-semibold ${pos.side === 'long' ? 'text-teal-400' : 'text-red-400'}`}>
                        {(pos.side ?? 'long').toUpperCase()}
                      </span>
                      <span className="text-white/30 text-[11px] ml-auto">{+qty.toFixed(4)} share{qty !== 1 ? 's' : ''}</span>
                    </div>
                    <div className="flex justify-between text-[11px]">
                      <span className="text-white/30 numeric-display">
                        ${entry.toFixed(2)} → <span className="text-white/50">${current.toFixed(2)}</span>
                      </span>
                      <span className={`numeric-display ${upl >= 0 ? 'text-teal-400' : 'text-red-400'}`}>
                        {upl >= 0 ? '+' : ''}${upl.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="relative grid shrink-0 place-items-center">
                    <FlowRing value={ringVal} color={upl >= 0 ? 'teal' : 'rose'} size="sm" variant="full" ariaLabel={`${pos.symbol} P&L ${pnlPct.toFixed(1)}%`} />
                    <span className={`absolute font-mono text-[10px] ${upl >= 0 ? 'text-teal-400' : 'text-red-400'}`}>
                      {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Pending orders */}
      {pendingOrders.length > 0 && (
        <div>
          <div className="flex justify-between text-[13px] text-white/40 mb-2">
            <span>Pending Orders</span>
            <span>{pendingOrders.length}</span>
          </div>
          <div className="flex flex-col gap-1.5">
            {pendingOrders.map((order) => (
              <div key={order.id} className="rounded-lg border border-teal-500/15 px-2.5 py-2 flex flex-col gap-1"
                style={{ background: 'rgba(20,184,166,0.04)' }}>
                <div className="flex items-center gap-2 text-[13px]">
                  <span className="text-white/80 font-semibold">{order.symbol}</span>
                  <span className={`text-[11px] font-semibold ${order.side === 'buy' ? 'text-emerald-400' : 'text-red-400'}`}>
                    {order.side?.toUpperCase()}
                  </span>
                  <span className="text-white/30 text-[11px] ml-auto">{+parseFloat(order.qty ?? 0).toFixed(4)} sh</span>
                  <button
                    onClick={() => handleCancelOrder(order.id)}
                    disabled={cancellingId === order.id}
                    title={cancelErrorId === order.id ? 'Cancel failed — restart daemon?' : 'Cancel order'}
                    className={`ml-1 transition-colors disabled:opacity-40 ${
                      cancelErrorId === order.id
                        ? 'text-red-400 animate-pulse'
                        : 'text-white/20 hover:text-red-400'
                    }`}
                  >
                    <X size={11} />
                  </button>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-teal-400/60 capitalize">{order.order_class === 'bracket' ? 'bracket limit' : order.type}</span>
                  <span className="font-mono text-white/40">${parseFloat(order.limit_price ?? 0).toFixed(2)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Daily P&L */}
      <div className="space-y-2">
        <div className="flex justify-between text-[13px]">
          <span className="text-white/40">Daily P&L</span>
          <span className={`numeric-display ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}{' '}
            <span className="numeric-display text-white/30">({pnl >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%)</span>
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${pnl >= 0 ? 'bg-emerald-500' : 'bg-red-500'}`}
            style={{ width: `${barPct}%` }}
          />
        </div>
        <div className="text-[11px] text-white/20 numeric-display">Limit: −${lossLimit.toFixed(0)} (−2%)</div>
      </div>

      {/* Overall P&L since inception */}
      <div className="flex justify-between text-[13px] border-t border-white/[0.06] pt-3">
        <span className="text-white/40">Overall P&L</span>
        <span className={`numeric-display font-medium ${overallPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
          {overallPnl >= 0 ? '+' : ''}${overallPnl.toFixed(2)}{' '}
          <span className="numeric-display text-white/30">({overallPnlPct >= 0 ? '+' : ''}{overallPnlPct.toFixed(2)}%)</span>
        </span>
      </div>

      {isBlocked && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px] text-red-300">
          Daily loss limit hit — trading blocked
        </div>
      )}

      {/* Account */}
      <div className="text-[13px] text-white/30 border-t border-white/[0.06] pt-3">
        Paper account:{' '}
        <span className="text-white/55 numeric-display">
          ${currentEquity.toLocaleString('en-US', { maximumFractionDigits: 2 })}
        </span>
      </div>

      {/* Timers — single row at bottom */}
      <div className="flex items-center justify-between text-[11px] text-white/25 border-t border-white/[0.04] pt-2">
        <span>Closes <span className="font-mono text-white/40">{closeTime}</span></span>
        <span className="text-white/15 px-1">·</span>
        <span>Resets <span className="font-mono text-white/40">{resetTime}</span></span>
      </div>
    </div>
  )
}
