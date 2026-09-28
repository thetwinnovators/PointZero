// src/flow-trade/v2/Dashboard.jsx
// §6.1 — Dashboard / AI analysis — multi-symbol triage board (card grid layout)
import { useState, useCallback, useEffect, useMemo } from 'react'
import { ChevronDown, ChevronUp, Zap, CheckCircle2, XCircle, X, AlertTriangle } from 'lucide-react'
import { T, useT, ConvictionMeter, MiniLineChart, FeedHealthBadge, DirectionChip, ModeBadge, AutopilotTierBadge } from './ui.jsx'
import { WatchlistManager } from './WatchlistManager.jsx'
import { bySignalRank, pickTop } from './topPick.js'
import { computeLiveRead, READ_TONE } from './liveRead.js'
import { useV2 } from './FlowTradeV2Context.jsx'
import { ProviderStatusBadge } from '../ProviderStatusBadge.jsx'

// ── Relative time helper (shared across card + filtered chips) ────────────────
function timeAgo(iso) {
  if (!iso) return null
  const diff = (Date.now() - new Date(iso).getTime()) / 1000
  if (diff < 60)    return `${Math.floor(diff)}s ago`
  if (diff < 3600)  return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

// ── Combined status + filter bar ─────────────────────────────────────────────
// The daemon only generates signals 9:45 AM–3:45 PM ET (post-open buffer +
// EOD flatten window, see preTradeFilters.ts). Outside that window the
// Actionable section can never fill — say so instead of "scanning".
function scanWindowOpen() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', weekday: 'short',
  }).formatToParts(new Date())
  const get = t => parts.find(p => p.type === t)?.value
  const wd = get('weekday')
  const hm = `${get('hour')}:${get('minute')}`
  return wd !== 'Sat' && wd !== 'Sun' && hm >= '09:45' && hm < '15:45'
}

// When not scanning, show when the next signal window opens.
function nextSignalOpenLabel() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short',
  }).formatToParts(new Date())
  const wd = parts.find(p => p.type === 'weekday')?.value
  return (wd === 'Sat' || wd === 'Sun') ? 'next open Mon 9:45 AM ET' : 'resumes 9:45 AM ET'
}

// Aggregate feed health across the watchlist: any disagreement wins (it
// pauses trades), then full agreement, then Polygon fallback, else single feed.
function aggregateFeedStatus(watchlist) {
  const s = watchlist.map(w => w.feedAgreement)
  return s.some(x => x === 'disagree' || x === 'disagree_polygon') ? 'disagree' :
         s.some(x => x === 'agree')                                ? 'agree' :
         s.some(x => x === 'agree_polygon')                        ? 'agree_polygon' :
         'unavailable'
}

function StatusBar({ watchlist = [], onSymbolCount = 0, posCount = 0, maxPos = 3 }) {
  const T = useT()
  const { aiMode, marketOpen, lastUpdated } = useV2()
  // Re-render every 5s so the "last scanned" relative time stays current between
  // the 30s data polls.
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick(n => n + 1), 5_000); return () => clearInterval(id) }, [])
  const aggFeedStatus = aggregateFeedStatus(watchlist)
  // Holiday-aware: the daemon's marketOpen is authoritative; scanWindowOpen() only
  // narrows to the 9:45–15:45 signal window. marketOpen===false (e.g. a holiday)
  // must never read as "Scanning".
  const scanning = !!marketOpen && scanWindowOpen()
  return (
    <div
      className="flex items-center gap-3 px-5 flex-shrink-0"
      style={{
        position: 'sticky', top: 0, zIndex: 20,
        // Opaque base (T.bgPrimary) under the subtle white tint so scrolling cards
        // don't bleed through the pinned bar.
        background: `linear-gradient(rgba(255,255,255,0.018), rgba(255,255,255,0.018)), ${T.bgPrimary}`,
        borderBottom: `0.5px solid ${T.borderDefault}`, minHeight: 80,
      }}
    >
      {/* Liveness — reflects the daemon's 9:45–15:45 ET signal window */}
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <Zap size={10} style={{ color: scanning ? T.success : T.fgTertiary }} />
        <span style={{ fontSize: 12, color: scanning ? T.success : T.fgTertiary, fontWeight: 500 }}>
          {scanning ? 'Scanning' : 'Signal window closed'}
        </span>
        <span style={{ fontSize: 11, color: T.fgTertiary }}>
          {scanning
            ? (lastUpdated ? `· last refreshed ${timeAgo(lastUpdated)}` : '· checks every minute')
            : `· ${nextSignalOpenLabel()}`}
        </span>
      </div>

      <span style={{ color: T.borderDefault, fontSize: 12, flexShrink: 0 }}>|</span>

      {/* Positions */}
      <span style={{ fontSize: 12, color: T.fgSecondary, flexShrink: 0 }}>
        Positions <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>{posCount}/{maxPos}</span>
      </span>

      <span style={{ color: T.borderDefault, fontSize: 12, flexShrink: 0 }}>|</span>

      {/* Feed health — aggregated across all watchlist symbols */}
      <FeedHealthBadge status={aggFeedStatus} />

      <span style={{ color: T.borderDefault, fontSize: 12, flexShrink: 0 }}>|</span>

      {/* Provider env (SIM/alpaca) + AI mode — relocated here from the header */}
      <ProviderStatusBadge />
      <ModeBadge mode={aiMode} />

      <span style={{ color: T.borderDefault, fontSize: 12, flexShrink: 0 }}>|</span>

      {/* Symbol count */}
      <span style={{ fontSize: 12, color: T.fgSecondary, flexShrink: 0 }}>{onSymbolCount} symbols</span>
    </div>
  )
}

// ── Triage card (8-row structured layout) ────────────────────────────────────
function TriageCard({ sym, onSelect, isTopPick = false, isShadowLeader = false, isDisabledLeader = false, placeOrder, inPosition = false, feedBaseline = null, risk = null }) {
  const T = useT()
  const { aiMode } = useV2()
  const showTier   = (aiMode === 'autopilot' || aiMode === 'approval') && !!sym.autopilotTier
  const isLong     = sym.direction === 'long'
  // Same computation the detail page shows — one source, so the card and the
  // detail view can never recommend different things.
  const liveRead   = computeLiveRead(sym)
  const readTone   = READ_TONE[liveRead?.verdict] ?? READ_TONE.wait
  const priceUp    = sym.changePct != null ? sym.changePct >= 0 : isLong
  // Signal is only live if it exists and hasn't passed its 30-min expiry window
  const signalLive = !!(sym.signalId && sym.expiresAt && new Date(sym.expiresAt).getTime() > Date.now())
  // 'idle' | 'qty' | 'placing' | 'done'
  const [orderState, setOrderState] = useState('idle')
  const [qty, setQty] = useState(1)

  const handleBuyClick = useCallback(e => {
    e.stopPropagation()
    if (!sym.signalId || !placeOrder || !signalLive) return
    if (orderState === 'idle') {
      setOrderState('qty')
      setTimeout(() => setOrderState(s => s === 'qty' ? 'idle' : s), 10_000)
    }
  }, [orderState, placeOrder, sym.signalId])

  const handleConfirm = useCallback(async e => {
    e.stopPropagation()
    setOrderState('placing')
    try {
      await placeOrder(sym.signalId, qty)
      setOrderState('done')
      setTimeout(() => { setOrderState('idle'); setQty(1) }, 2500)
    } catch {
      setOrderState('idle')
    }
  }, [placeOrder, sym.signalId, qty])

  const handleCancel = useCallback(e => {
    e.stopPropagation()
    setOrderState('idle')
    setQty(1)
  }, [])

  const baseBorder  = isTopPick ? '0.5px solid rgba(251,191,36,0.40)' : '0.5px solid rgba(255,255,255,0.11)'
  const baseBg      = isTopPick
    ? 'linear-gradient(135deg, rgba(251,191,36,0.07) 0%, rgba(9,10,13,0.78) 100%)'
    : 'linear-gradient(135deg, rgba(255,255,255,0.08) 0%, rgba(9,10,13,0.70) 100%)'
  const hoverBorder = isTopPick ? '0.5px solid rgba(251,191,36,0.65)' : '0.5px solid rgba(255,255,255,0.20)'
  const hoverBg     = isTopPick
    ? 'linear-gradient(135deg, rgba(251,191,36,0.11) 0%, rgba(9,10,13,0.84) 100%)'
    : 'linear-gradient(135deg, rgba(255,255,255,0.13) 0%, rgba(9,10,13,0.78) 100%)'

  // Setup type badge config — extend as new setup types are added
  const SETUP_BADGES = {
    momentum_breakout: { label: '⚡ Momentum',    color: '#fb923c', bg: 'rgba(251,146,60,0.12)',  border: 'rgba(251,146,60,0.35)'  },
    vwap_reclaim:      { label: '↑ VWAP reclaim', color: '#38bdf8', bg: 'rgba(56,189,248,0.12)',  border: 'rgba(56,189,248,0.35)'  },
  }
  const setupBadge = sym.setupType
    ? (SETUP_BADGES[sym.setupType] ?? {
        label:  sym.protocolLabel ?? sym.setupType.replace(/_/g, ' '),
        color:  T.fgSecondary,
        bg:     'rgba(255,255,255,0.06)',
        border: 'rgba(255,255,255,0.14)',
      })
    : null

  return (
    <div
      className="rounded-lg flex flex-col cursor-pointer transition-all duration-150 overflow-hidden"
      style={{
        border: baseBorder,
        background: baseBg,
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        boxShadow: isTopPick ? '0 0 18px rgba(251,191,36,0.14)' : 'none',
      }}
      onClick={() => onSelect?.(sym.ticker)}
      onMouseEnter={e => {
        e.currentTarget.style.border = hoverBorder
        e.currentTarget.style.background = hoverBg
      }}
      onMouseLeave={e => {
        e.currentTarget.style.border = baseBorder
        e.currentTarget.style.background = baseBg
      }}
    >
      {/* ── Row 1: Setup type + autopilot tier (left) / Top pick (right) ── */}
      <div className="flex items-center justify-between gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {setupBadge && (
            <span
              className="inline-flex items-center rounded flex-shrink-0"
              style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', color: setupBadge.color, background: setupBadge.bg }}
            >
              {setupBadge.label}
            </span>
          )}
          {showTier && <AutopilotTierBadge tier={sym.autopilotTier} />}
        </div>
        {isTopPick && (
          <span
            className="inline-flex items-center rounded flex-shrink-0"
            title="Best actionable setup from a lane that EARNED capital (Limited/Full tier) — the engine itself would fund this trade. Ranked by validation tier, then confirmation × R/R."
            style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', color: '#fbbf24', background: 'rgba(251,191,36,0.12)' }}
          >
            ★ Top pick
          </span>
        )}
        {isShadowLeader && (
          <span
            className="inline-flex items-center rounded flex-shrink-0"
            title="Ranked #1 by confirmation × R/R, but this strategy hasn't earned capital yet — the engine records it as a shadow trade and buys nothing. The star only appears when a proven lane would take the trade."
            style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', color: 'rgba(255,255,255,0.55)', background: 'rgba(255,255,255,0.06)' }}
          >
            Best setup · unproven
          </span>
        )}
        {isDisabledLeader && (
          <span
            className="inline-flex items-center rounded flex-shrink-0"
            title="Ranked #1 by confirmation × R/R, but this strategy-symbol-regime is disabled after a losing record — capital is gated while shadow-tracking keeps scoring it. Chart quality isn't edge."
            style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', color: 'rgba(255,255,255,0.55)', background: 'rgba(255,255,255,0.06)' }}
          >
            Best chart · disabled
          </span>
        )}
      </div>

      {/* ── Row 2: Ticker + direction (left) / Price & % (right) ── */}
      <div className="flex items-center justify-between gap-2 px-3 pb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span style={{ fontSize: 20, fontWeight: 700, fontFamily: 'monospace', color: T.fgPrimary, lineHeight: 1 }}>
            {sym.ticker}
          </span>
          <DirectionChip direction={sym.direction} />
        </div>
        {sym.price != null && (
          <div className="text-right flex-shrink-0">
            <div style={{ fontSize: 14, fontFamily: 'monospace', fontWeight: 600, color: T.fgPrimary, lineHeight: 1.2 }}>
              ${sym.price.toFixed(2)}
            </div>
            <div style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, lineHeight: 1.4, color: priceUp ? T.success : T.danger }}>
              {priceUp ? '+' : ''}{sym.changePct?.toFixed(2)}%
            </div>
          </div>
        )}
      </div>

      {/* ── Row 3: Company name (left) / In position (right) ── */}
      <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
        <span style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
          {sym.name ?? ''}
        </span>
        {inPosition && (
          <span
            className="inline-flex items-center rounded flex-shrink-0"
            style={{ fontSize: 10, fontWeight: 600, padding: '2px 7px', color: '#a78bfa', background: 'rgba(167,139,250,0.12)' }}
          >
            ● In position
          </span>
        )}
      </div>

      {/* ── Row 4: what to do now — live read against the current price ──
           Replaces the rule's raw trigger string, which restated numbers the
           card already shows and never changed as price moved. */}
      {(liveRead || sym.structure) && (
        <div
          className="px-3 pb-2.5 pt-2"
          style={{ borderTop: `0.5px solid ${T.borderDefault}` }}
        >
          {liveRead ? (
            <>
              <div style={{ fontSize: 12, fontWeight: 600, color: readTone.fg, lineHeight: 1.45 }}>
                {readTone.icon} {liveRead.headline}
              </div>
              <div
                style={{
                  fontSize: 11, color: T.fgTertiary, lineHeight: 1.5, marginTop: 2,
                  display: '-webkit-box', overflow: 'hidden',
                  WebkitBoxOrient: 'vertical', WebkitLineClamp: 2,
                }}
              >
                {liveRead.brief}
              </div>
            </>
          ) : (
            <span
              style={{
                fontSize: 12, color: T.fgSecondary, lineHeight: 1.5,
                display: '-webkit-box', overflow: 'hidden',
                WebkitBoxOrient: 'vertical', WebkitLineClamp: 2,
              }}
            >
              {sym.structure}
            </span>
          )}
        </div>
      )}

      {/* ── Row 5: Chart ── */}
      <div style={{ lineHeight: 0, borderTop: `0.5px solid ${T.borderDefault}`, borderBottom: `0.5px solid ${T.borderDefault}` }}>
        <MiniLineChart candles={sym.candles} direction={isLong ? 'up' : 'down'} id={sym.ticker} height={68} entry={sym.entry} stop={sym.stop} target={sym.target} />
      </div>

      {/* ── Row 6: E / SL / TP / R:R ── */}
      {(sym.entry != null || sym.stop != null || sym.target != null) && (
        <div
          className="flex items-center gap-3 px-3 py-2.5 flex-wrap"
          style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
        >
          {sym.entry  != null && (
            <span style={{ fontSize: 12, color: T.fgTertiary }}>
              E <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.fgSecondary }}>{sym.entry.toFixed(2)}</span>
            </span>
          )}
          {sym.stop   != null && (
            <span style={{ fontSize: 12, color: T.fgTertiary }}>
              SL <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.danger }}>{sym.stop.toFixed(2)}</span>
            </span>
          )}
          {sym.target != null && (
            <span style={{ fontSize: 12, color: T.fgTertiary }}>
              TP <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.success }}>{sym.target.toFixed(2)}</span>
            </span>
          )}
          {sym.rr     != null && (
            <span style={{ fontSize: 12, color: T.fgTertiary }}>
              R/R <span style={{ fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>{sym.rr.toFixed(1)}×</span>
            </span>
          )}
        </div>
      )}

      {/* ── Row 6b: Lane record — the evidence behind the verdict, on the
             card face so it's as loud as the order button. Red for a
             disabled (gated) lane; neutral for the unproven leader. ── */}
      {sym.lane && (sym.autopilotTier === 'disabled' || isShadowLeader) && (() => {
        const gated = sym.autopilotTier === 'disabled'
        return (
          <div
            className="flex items-center gap-2 px-3 py-2"
            style={{ borderBottom: `0.5px solid ${T.borderDefault}`, background: gated ? 'rgba(248,113,113,0.06)' : 'rgba(255,255,255,0.03)' }}
          >
            <AlertTriangle size={11} style={{ color: gated ? T.danger : T.fgTertiary, flexShrink: 0 }} />
            <span style={{ fontSize: 11, color: T.fgPrimary, lineHeight: 1.45 }}>
              {gated ? 'Lane record ' : 'Unproven lane — record '}
              <strong style={{ fontFamily: 'monospace' }}>{sym.lane.expectancy_r >= 0 ? '+' : ''}{sym.lane.expectancy_r.toFixed(2)}R</strong>/trade
              over <strong style={{ fontFamily: 'monospace' }}>{sym.lane.samples}</strong> trade{sym.lane.samples === 1 ? '' : 's'}
              {gated
                ? <> — capital gated, shadows still scoring{sym.lane.locked ? '; re-enable is manual' : ''}.</>
                : <> — the engine scores it, no capital until promoted.</>}
            </span>
          </div>
        )
      })()}

      {/* ── Row 7: Confirmation-score dots + feed badge ── */}
      {/* Null = no score at all (no live signal / legacy row) — hide the meter
          rather than render a fabricated 0/5. */}
      {sym.conviction != null && !(inPosition && sym.conviction === 0) && (
        <div
          className="flex items-center gap-2 px-3 py-2"
          style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
        >
          <ConvictionMeter value={sym.conviction} />
          {sym.feedAgreement !== feedBaseline && <FeedHealthBadge status={sym.feedAgreement} />}
        </div>
      )}

      {/* ── Row 8: Last scanned / BUY or SELL (qty picker + $-risk preview when active) ── */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        {orderState === 'qty' ? (
          /* ── Qty picker (with $-risk preview) ── */
          <div className="flex flex-col gap-1.5 w-full" onClick={e => e.stopPropagation()}>
            {(() => {
              const riskDollars = (sym.entry != null && sym.stop != null) ? qty * Math.abs(sym.entry - sym.stop) : null
              const notional    = sym.entry != null ? qty * sym.entry : null
              const overBudget  = risk?.dailyLossLimit && riskDollars != null && riskDollars > risk.dailyLossLimit
              const overBuying  = risk?.equity && notional != null && notional > risk.equity
              if (riskDollars == null && notional == null) return null
              return (
                <div style={{ fontSize: 10, fontFamily: 'monospace', color: T.fgTertiary, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {riskDollars != null && (
                    <span>risk <span style={{ color: overBudget ? T.short : T.fgSecondary, fontWeight: 600 }}>${riskDollars.toFixed(2)}</span></span>
                  )}
                  {notional != null && (
                    <span>· notional <span style={{ color: overBuying ? T.short : T.fgSecondary, fontWeight: 600 }}>${notional.toFixed(0)}</span></span>
                  )}
                  {(overBudget || overBuying) && (
                    <span style={{ color: T.short }}>⚠ {overBudget ? 'exceeds daily loss limit' : 'exceeds buying power'}</span>
                  )}
                </div>
              )
            })()}
          <div className="flex items-center gap-1.5 w-full">
            <button
              onClick={handleCancel}
              style={{ fontSize: 14, lineHeight: 1, padding: '3px 6px', color: T.fgTertiary, background: 'transparent', border: 'none', cursor: 'pointer', flexShrink: 0 }}
            >
              ×
            </button>
            <div
              className="flex items-center rounded overflow-hidden flex-shrink-0"
              style={{ border: `0.5px solid ${T.borderDefault}` }}
            >
              <button
                onClick={e => { e.stopPropagation(); setQty(q => Math.max(1, q - 1)) }}
                style={{ width: 24, height: 26, fontSize: 14, lineHeight: 1, color: T.fgSecondary, background: T.bgTertiary, border: 'none', cursor: 'pointer', borderRight: `0.5px solid ${T.borderDefault}` }}
              >−</button>
              <input
                type="number"
                value={qty}
                min={1}
                max={9999}
                onClick={e => e.stopPropagation()}
                onChange={e => setQty(Math.max(1, parseInt(e.target.value) || 1))}
                style={{ width: 42, height: 26, textAlign: 'center', fontSize: 13, fontFamily: 'monospace', fontWeight: 600, color: T.fgPrimary, background: T.bgSecondary, border: 'none', outline: 'none' }}
              />
              <button
                onClick={e => { e.stopPropagation(); setQty(q => q + 1) }}
                style={{ width: 24, height: 26, fontSize: 14, lineHeight: 1, color: T.fgSecondary, background: T.bgTertiary, border: 'none', cursor: 'pointer', borderLeft: `0.5px solid ${T.borderDefault}` }}
              >+</button>
            </div>
            <button
              onClick={handleConfirm}
              className="flex-1 rounded"
              style={{
                fontSize: 12, fontWeight: 700, fontFamily: 'monospace', padding: '5px 10px',
                color: isLong ? T.long : T.short,
                background: isLong ? 'rgba(45,212,191,0.20)' : 'rgba(251,113,133,0.20)',
                border: `0.5px solid ${isLong ? 'rgba(45,212,191,0.55)' : 'rgba(251,113,133,0.55)'}`,
                cursor: 'pointer',
              }}
            >
              ✓ {qty} share{qty !== 1 ? 's' : ''}
            </button>
          </div>
          </div>
        ) : (
          /* ── Normal: last scanned timestamp + action button (only when signal is live) ── */
          <>
            <span style={{ fontSize: 11, color: T.fgTertiary }}>
              {timeAgo(sym.firedAt)
                ? signalLive
                  ? `Signal fired ${timeAgo(sym.firedAt)}`
                  : `Last signal ${timeAgo(sym.firedAt)} · waiting for new signal`
                : ''}
            </span>
            {/* Engine already acted on this signal — show the outcome, not an
                order button. A rejected attempt is not an open opportunity. */}
            {signalLive && sym.attemptStatus && (() => {
              const cfg = {
                rejected: { label: '✕ Order rejected — not retried', color: T.short,      bg: 'rgba(251,113,133,0.08)',
                            tip: sym.attemptReason ? `Autopilot attempted this signal and the order was rejected: ${sym.attemptReason}` : 'Autopilot attempted this signal and the order was rejected.' },
                filled:   { label: '✓ Taken by autopilot',           color: T.long,       bg: 'rgba(45,212,191,0.08)',
                            tip: 'Autopilot placed a real (paper) order from this signal.' },
                unknown:  { label: '… Submitted — verifying',        color: '#fbbf24',    bg: 'rgba(251,191,36,0.08)',
                            tip: 'The order was submitted but its state is unconfirmed — reconciliation will resolve it against broker truth.' },
              }[sym.attemptStatus]
              if (!cfg) return null
              return (
                <span
                  className="flex-shrink-0 rounded"
                  title={cfg.tip}
                  style={{ fontSize: 11, fontWeight: 600, fontFamily: 'monospace', padding: '4px 10px', color: cfg.color, background: cfg.bg }}
                >
                  {cfg.label}
                </span>
              )
            })()}
            {signalLive && placeOrder && !sym.attemptStatus && (() => {
              const btnColor = isLong ? T.long : T.short
              const cfg = {
                idle:    { label: isLong ? '↑ BUY' : '↓ SELL', bg: isLong ? 'rgba(45,212,191,0.12)' : 'rgba(251,113,133,0.12)', border: isLong ? 'rgba(45,212,191,0.38)' : 'rgba(251,113,133,0.38)' },
                placing: { label: '…',        bg: 'rgba(255,255,255,0.06)', border: 'rgba(255,255,255,0.14)' },
                done:    { label: '✓ Placed', bg: 'rgba(45,212,191,0.18)', border: 'rgba(45,212,191,0.50)' },
              }[orderState] ?? { label: '↑', bg: 'transparent', border: 'transparent' }
              return (
                <button
                  className="flex-shrink-0 rounded transition-all duration-150"
                  onClick={handleBuyClick}
                  disabled={orderState === 'placing' || orderState === 'done'}
                  style={{
                    fontSize: 12, fontWeight: 700, fontFamily: 'monospace',
                    padding: '5px 14px', cursor: orderState === 'placing' || orderState === 'done' ? 'default' : 'pointer',
                    color: orderState === 'done' ? T.success : orderState === 'placing' ? T.fgTertiary : btnColor,
                    background: cfg.bg,
                    border: `0.5px solid ${cfg.border}`,
                  }}
                >
                  {cfg.label}
                </button>
              )
            })()}
            {/* No live window — show the engine's stance as a label, not an order button */}
            {!signalLive && sym.direction && (
              <span
                className="flex-shrink-0 rounded"
                title="The last signal's recommendation — a fresh signal re-opens the trade button"
                style={{
                  fontSize: 11, fontWeight: 700, fontFamily: 'monospace',
                  padding: '3px 10px',
                  color: isLong ? T.long : T.short,
                  background: isLong ? 'rgba(45,212,191,0.08)' : 'rgba(251,113,133,0.08)',
                }}
              >
                Engine: {isLong ? '↑ BUY' : '↓ SELL'}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  )
}

// ── Section header ────────────────────────────────────────────────────────────
function SectionHead({ label, count, dotColor, collapsible, collapsed, onToggle }) {
  const T = useT()
  return (
    <div
      className={`flex items-center gap-2 mb-3 ${collapsible ? 'cursor-pointer select-none' : ''}`}
      onClick={collapsible ? onToggle : undefined}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: dotColor }} />
      <span style={{ fontSize: 11, fontWeight: 500, color: T.fgSecondary }}>{label}</span>
      <span
        className="rounded-full px-1.5"
        style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, background: 'rgba(255,255,255,0.06)' }}
      >
        {count}
      </span>
      {collapsible && (
        <span className="ml-1" style={{ color: T.fgTertiary }}>
          {collapsed ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
        </span>
      )}
    </div>
  )
}

// ── Approval queue panel ──────────────────────────────────────────────────────
function ApprovalQueue({ items, onApprove, onReject }) {
  const T = useT()
  return (
    <div
      className="mx-4 mt-4 rounded-lg overflow-hidden flex-shrink-0"
      style={{ border: '0.5px solid rgba(167,139,250,0.35)', background: 'rgba(167,139,250,0.06)' }}
    >
      {/* Header */}
      <div
        className="flex items-center gap-2 px-4 py-2.5"
        style={{ borderBottom: '0.5px solid rgba(167,139,250,0.20)', background: 'rgba(167,139,250,0.06)' }}
      >
        <span className="w-1.5 h-1.5 rounded-full animate-pulse flex-shrink-0" style={{ background: '#a78bfa' }} />
        <span style={{ fontSize: 12, fontWeight: 500, color: '#a78bfa' }}>
          Awaiting your approval — {items.length} signal{items.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Items */}
      <div className="flex flex-col divide-y" style={{ borderColor: 'rgba(167,139,250,0.12)' }}>
        {items.map(item => {
          const isLong = item.direction === 'long'
          const dirColor = isLong ? T.long : T.short
          return (
            <div key={item.id} className="flex items-center gap-4 px-4 py-3 flex-wrap">
              {/* Symbol + direction */}
              <div className="flex items-center gap-2 min-w-0">
                <span style={{ fontSize: 14, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary }}>{item.symbol}</span>
                <span
                  className="rounded-full px-2 py-0.5"
                  style={{ fontSize: 10, fontWeight: 500, color: dirColor, background: isLong ? 'rgba(45,212,191,0.10)' : 'rgba(251,113,133,0.10)', border: `0.5px solid ${dirColor}44` }}
                >
                  {isLong ? '↑ LONG' : '↓ SHORT'}
                </span>
                <span style={{ fontSize: 11, color: T.fgTertiary, fontFamily: 'monospace' }}>
                  R/R {(item.risk_reward ?? 0).toFixed(1)}
                </span>
              </div>

              {/* Levels */}
              <div className="flex items-center gap-3 flex-wrap">
                {[
                  { label: 'Entry', value: ((item.entry_zone_low + item.entry_zone_high) / 2).toFixed(2) },
                  { label: 'Stop',  value: item.stop_level?.toFixed(2) },
                  { label: 'Target', value: item.target_level?.toFixed(2) },
                ].map(({ label, value }) => (
                  <span key={label} style={{ fontSize: 11, color: T.fgTertiary }}>
                    <span style={{ color: T.fgTertiary }}>{label} </span>
                    <span style={{ fontFamily: 'monospace', color: T.fgSecondary }}>${value}</span>
                  </span>
                ))}
              </div>

              {/* CTA buttons */}
              <div className="flex items-center gap-2 ml-auto flex-shrink-0">
                <button
                  onClick={() => onReject(item.id)}
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 transition-all duration-120"
                  style={{ fontSize: 12, fontWeight: 500, color: T.fgTertiary, background: 'rgba(255,255,255,0.05)', border: `0.5px solid ${T.borderDefault}` }}
                  onMouseEnter={e => { e.currentTarget.style.color = T.danger; e.currentTarget.style.borderColor = 'rgba(248,113,113,0.40)' }}
                  onMouseLeave={e => { e.currentTarget.style.color = T.fgTertiary; e.currentTarget.style.borderColor = T.borderDefault }}
                >
                  <XCircle size={12} /> Skip
                </button>
                <button aria-label="Approve"
                  onClick={() => onApprove(item.id, 1)}
                  className="flex items-center gap-1 rounded-lg px-3 py-1.5 transition-all duration-120"
                  style={{ fontSize: 12, fontWeight: 500, color: dirColor, background: isLong ? 'rgba(45,212,191,0.10)' : 'rgba(251,113,133,0.10)', border: `0.5px solid ${dirColor}55` }}
                  onMouseEnter={e => { e.currentTarget.style.opacity = '0.8' }}
                  onMouseLeave={e => { e.currentTarget.style.opacity = '1' }}
                >
                  <CheckCircle2 size={12} /> {isLong ? 'Buy' : 'Sell'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
export function Dashboard({ onSelectSymbol }) {
  const T = useT()
  const { watchlist, positions = [], risk, placeOrder, removeSymbol, approvalQueue = [], approveQueueItem, rejectQueueItem, aiMode, autopilot, signals = [] } = useV2()

  // Today's engine activity — the scanner's work is otherwise invisible when
  // gates (correctly) reject everything, which reads as "nothing is happening".
  const todayStats = useMemo(() => {
    const now = new Date()
    const y = now.getFullYear(), m = now.getMonth(), d = now.getDate()
    const isToday = (iso) => {
      if (!iso) return false
      const t = new Date(iso)
      return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d
    }
    const today = (Array.isArray(signals) ? signals : []).filter(s => isToday(s.fired_at))
    return {
      fired:       today.length,
      below:       today.filter(s => s.status === 'below_threshold').length,
      expired:     today.filter(s => s.status === 'expired').length,
      active:      today.filter(s => s.status === 'active').length,
      riskBlocked: today.filter(s => s.status === 'risk_blocked').length,
    }
  }, [signals])

  // Rank best → least: validation tier first (Full > Limited > Shadow >
  // Disabled), then setup quality (confirmation × R/R). Evidence outranks
  // looks — see topPick.js.
  const byScore = bySignalRank
  const held    = s => positions.some(p => p.symbol === s.ticker)

  // Held symbols are pulled into their own section at the top; the rest stay in
  // their status sections, each sorted best-first.
  const openPositions = watchlist.filter(held).sort(byScore)
  const actionable = watchlist.filter(s => s.status === 'actionable' && !held(s)).sort(byScore)
  const forming    = watchlist.filter(s => s.status === 'forming'    && !held(s)).sort(byScore)
  const expired    = watchlist.filter(s => s.status === 'expired'    && !held(s)).sort(byScore)

  // Cards suppress their feed badge when it matches this strip-level aggregate
  const feedBaseline = aggregateFeedStatus(watchlist)

  // Top pick — the star is an endorsement: only a signal the engine would
  // actually fund (Limited/Full lane) wears it. The best unproven-lane signal
  // gets "Best setup · unproven"; when every actionable signal is from a
  // disabled bucket, the leader gets "best chart, disabled strategy".
  const { topPick, shadowLeader, disabledLeader } = pickTop(actionable)

  return (
    <div className="flex flex-col flex-1 min-w-0">
      <StatusBar
        watchlist={watchlist}
        posCount={risk?.openPositions ?? 0}
        maxPos={risk?.maxPositions ?? 3}
        onSymbolCount={watchlist.length}
      />

      {/* Approval queue — only visible in approval-gated mode when items are pending */}
      {approvalQueue.length > 0 && (
        <ApprovalQueue items={approvalQueue} onApprove={approveQueueItem} onReject={rejectQueueItem} />
      )}

      {/* Card grid — scrollable */}
      <div className="flex-1 overflow-y-auto min-h-0 p-4 flex flex-col gap-6">

        {/* Autopilot banners */}
        {aiMode === 'autopilot' && autopilot?.environment === 'sim' && autopilot?.eligibleBuckets > 0 && (
          <div className="rounded-lg px-4 py-3 flex items-start gap-2.5" style={{ background: 'rgba(45,212,191,0.06)', border: '0.5px solid rgba(45,212,191,0.2)' }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#2dd4bf', flexShrink: 0, marginTop: 4 }} />
            <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>
              <span style={{ fontWeight: 600, color: '#2dd4bf' }}>Autopilot active — paper trading.</span>{' '}
              Signals fire and fill automatically on the next bar close.
              {autopilot.shadowOpen > 0 && (
                <> Tracking <span style={{ fontFamily: 'monospace', color: '#2dd4bf' }}>{autopilot.shadowOpen}</span> shadow {autopilot.shadowOpen === 1 ? 'trade' : 'trades'} on paper right now.</>
              )}
              {/* Today's engine activity — makes gate rejections visible instead
                  of reading as a dead system. */}
              <div style={{ marginTop: 4 }}>
                {todayStats.fired > 0 ? (
                  <>
                    Today: <span style={{ fontFamily: 'monospace', color: T.fgSecondary }}>{todayStats.fired}</span> signal{todayStats.fired === 1 ? '' : 's'} fired
                    {todayStats.below       > 0 && <> · <span style={{ fontFamily: 'monospace' }}>{todayStats.below}</span> below confirmation</>}
                    {todayStats.expired     > 0 && <> · <span style={{ fontFamily: 'monospace' }}>{todayStats.expired}</span> expired untaken (bucket unpromoted)</>}
                    {todayStats.riskBlocked > 0 && <> · <span style={{ fontFamily: 'monospace' }}>{todayStats.riskBlocked}</span> risk-blocked</>}
                    {todayStats.active      > 0 && <> · <span style={{ fontFamily: 'monospace', color: '#2dd4bf' }}>{todayStats.active}</span> active now</>}
                    {' '}— details in the Activity log.
                  </>
                ) : (
                  <>No signals yet today — the current regime hasn't produced a qualifying setup. The scanner keeps evaluating every bar close.</>
                )}
              </div>
            </div>
          </div>
        )}
        {aiMode === 'autopilot' && autopilot?.environment === 'live' && autopilot?.eligibleBuckets === 0 && (
          <div className="rounded-lg px-4 py-3 flex items-start gap-2.5" style={{ background: 'rgba(251,191,36,0.08)', border: '0.5px solid rgba(251,191,36,0.25)' }}>
            <AlertTriangle size={15} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 1 }} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#fbbf24', marginBottom: 2 }}>
                Live autopilot is validating — no strategy proven yet
              </div>
              <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>
                Each strategy-symbol-regime must earn a paper track record before autopilot risks real capital
                (best bucket: <span style={{ fontFamily: 'monospace', color: T.fgSecondary }}>{autopilot.bestSample}/{autopilot.promoteThreshold}</span> validated trades).
                {autopilot.shadowOpen > 0 && (
                  <> Tracking <span style={{ fontFamily: 'monospace', color: '#2dd4bf' }}>{autopilot.shadowOpen}</span> shadow {autopilot.shadowOpen === 1 ? 'trade' : 'trades'} on paper right now.</>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Open positions — held symbols pulled to the top in their own section */}
        {openPositions.length > 0 && (
          <div>
            <SectionHead label="Open positions" count={openPositions.length} dotColor="#2dd4bf" />
            <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
              {openPositions.map(sym => (
                <TriageCard key={sym.ticker} sym={sym} onSelect={onSelectSymbol} placeOrder={placeOrder} inPosition={true} feedBaseline={feedBaseline} risk={risk} />
              ))}
            </div>
          </div>
        )}

        {/* Actionable now — in autopilot the AI consumes signals within seconds,
            so an empty section is permanent noise; hide it until something is live */}
        {(aiMode !== 'autopilot' || actionable.length > 0) && (
          <div>
            <SectionHead label="Actionable now" count={actionable.length} dotColor={T.success} />
            {actionable.length === 0 ? (
              <div className="rounded-lg p-4 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
                <span style={{ fontSize: 12, color: T.fgTertiary }}>
                  {scanWindowOpen()
                    ? `No live setups right now — scanning ${watchlist.length} symbols every minute. New signals appear here the moment one triggers.`
                    : 'The signal window (9:45 AM – 3:45 PM ET) is closed — scanning resumes at the next market open.'}
                </span>
              </div>
            ) : (
              <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
                {actionable.map(sym => (
                  <TriageCard key={sym.ticker} sym={sym} onSelect={onSelectSymbol} isTopPick={sym.ticker === topPick?.ticker} isShadowLeader={sym.ticker === shadowLeader?.ticker} isDisabledLeader={sym.ticker === disabledLeader?.ticker} placeOrder={placeOrder} inPosition={positions.some(p => p.symbol === sym.ticker)} feedBaseline={feedBaseline} risk={risk} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Forming / watching */}
        {forming.length > 0 && (
          <div>
            <SectionHead label="Forming / watching" count={forming.length} dotColor={T.warning} />
            <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
              {forming.map(sym => (
                <TriageCard key={sym.ticker} sym={sym} onSelect={onSelectSymbol} isTopPick={sym.ticker === topPick?.ticker} placeOrder={placeOrder} inPosition={positions.some(p => p.symbol === sym.ticker)} feedBaseline={feedBaseline} risk={risk} />
              ))}
            </div>
          </div>
        )}

        {/* Recent — expired signals kept for research; never actionable, never Top pick */}
        {expired.length > 0 && (
          <div>
            <SectionHead label="Waiting for new signal" count={expired.length} dotColor={T.fgTertiary} />
            <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', opacity: 0.6 }}>
              {expired.map(sym => (
                <TriageCard key={sym.ticker} sym={sym} onSelect={onSelectSymbol} placeOrder={placeOrder} inPosition={positions.some(p => p.symbol === sym.ticker)} feedBaseline={feedBaseline} risk={risk} />
              ))}
            </div>
          </div>
        )}

        {/* Watchlist — full management embedded here (the separate Add Symbols
            page was folded into the Dashboard): add input, symbol cards with
            live status badges, and the bench with tape-scan recommendations. */}
        <WatchlistManager onSelectSymbol={onSelectSymbol} />
      </div>
    </div>
  )
}
