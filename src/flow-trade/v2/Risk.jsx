// src/flow-trade/v2/Risk.jsx
// §6.3 — Risk — account-level exposure, limits, open positions, P&L
import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, TrendingUp, TrendingDown, X } from 'lucide-react'
import { T, useT, MetricCard, SectionLabel } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'
import { useFlowTradeEvent } from '../FlowTradeSSEContext.jsx'
import { flowTradeApi } from '../api.js'
import FlowRing from '../../components/moneyFlow/v2/FlowRing.jsx'

// ── Alerts feed (UX spec §5): AI/risk events with contextual actions ─────────
// Streams from the daemon SSE hub: take-profit opportunities carry a Take
// Profit action wired to the same serialized human close as the card button;
// risk blocks carry the reason. Closed-position notices auto-expire.
function AlertsFeed({ armedTp, closing, onTakeProfit, openSymbols }) {
  const [alerts, setAlerts]   = useState([])
  const [leaving, setLeaving] = useState(() => new Set())

  const push = (a) => setAlerts(prev =>
    prev.some(x => x.id === a.id) ? prev : [a, ...prev].slice(0, 6))

  useFlowTradeEvent((ev) => {
    const d = ev?.data ?? {}
    if (ev?.type === 'tp_opportunity') {
      push({
        // A take-profit offer is perishable: TTL'd so it can never linger as
        // a live-looking action after its moment passed (missed close events,
        // reconnect replays). The close event + openSymbols filter below
        // retire it sooner when the position actually closes.
        id: `tp-${d.positionId}-${d.tier}`, kind: 'tp', symbol: d.symbol, at: Date.now(),
        expiresAt: Date.now() + 30 * 60_000,
        source: 'Engine',
        title: `${d.strong ? 'Strong take-profit' : 'Take-profit'} — ${d.symbol} +${d.r}R`,
        body:  (d.strong
          ? 'Deep in the profit zone. Bank at least part, or hold for the 2R bracket.'
          : 'Crossed +1R net of costs — a solid win is on the table.')
          + (d.evidence ? ` ${d.evidence}` : ''),
      })
    } else if (ev?.type === 'autopilot_blocked') {
      push({
        id: `rb-${d.symbol}-${String(d.reason).slice(0, 40)}`, kind: 'risk', at: Date.now(),
        source: 'Risk Engine',
        title: `Blocked — ${d.symbol ?? 'account'}`,
        body:  String(d.reason ?? ''),
      })
    } else if (ev?.type === 'position_closed') {
      // The offer dies with the position — drop any tp alerts for this symbol
      // (the Closed notice below explains the disappearance).
      if (d.symbol) setAlerts(prev => prev.filter(a => !(a.kind === 'tp' && a.symbol === d.symbol)))
      if (d.pnl != null) push({
        id: `pc-${d.positionId}`, kind: 'closed', at: Date.now(), expiresAt: Date.now() + 10_000,
        source: 'System',
        title: `Closed ${d.symbol} ${d.pnl >= 0 ? '+' : ''}$${Number(d.pnl).toFixed(2)}`,
        body:  d.reason === 'user_closed' ? 'Human close — booked.' : `Booked (${String(d.reason).replace(/_/g, ' ')}).`,
      })
    }
  })

  // Auto-expire informational notices.
  useEffect(() => {
    const t = setInterval(() =>
      setAlerts(prev => prev.filter(a => !a.expiresAt || a.expiresAt > Date.now())), 2_000)
    return () => clearInterval(t)
  }, [])

  const dismiss = (id) => {
    setLeaving(prev => new Set([...prev, id]))
    setTimeout(() => {
      setAlerts(prev => prev.filter(a => a.id !== id))
      setLeaving(prev => { const n = new Set(prev); n.delete(id); return n })
    }, 200)
  }

  // Truth filter: a take-profit action only renders while its position is
  // actually open — covers every staleness path (missed events, replays)
  // regardless of how the alert got here.
  const visible = alerts.filter(a =>
    a.kind !== 'tp' || !openSymbols || openSymbols.has(a.symbol))

  if (visible.length === 0) return null
  const tone = { tp: '#2dd4bf', risk: '#fbbf24', closed: 'rgba(255,255,255,0.45)' }
  return (
    <div className="flex flex-col gap-1.5">
      <div style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.10em' }}>
        Alerts
      </div>
      {visible.map(a => (
        <div
          key={a.id}
          className="rounded-lg p-2.5 ft-motion"
          style={{
            background: 'rgba(255,255,255,0.02)',
            border: `0.5px solid ${a.kind === 'tp' ? 'rgba(45,212,191,0.30)' : a.kind === 'risk' ? 'rgba(251,191,36,0.30)' : 'rgba(255,255,255,0.08)'}`,
            animation: 'ftAlertIn 180ms ease-out',
            opacity: leaving.has(a.id) ? 0 : 1,
            transform: leaving.has(a.id) ? 'translateX(-12px)' : 'none',
            transition: 'opacity 200ms, transform 200ms',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <span style={{ fontSize: 11, fontWeight: 600, color: tone[a.kind] ?? T.fgSecondary }}>{a.title}</span>
            <button
              onClick={() => dismiss(a.id)}
              title="Dismiss"
              style={{ background: 'transparent', border: 'none', color: T.fgTertiary, cursor: 'pointer', lineHeight: 0, padding: 2 }}
            >
              <X size={10} />
            </button>
          </div>
          <div style={{ fontSize: 10.5, color: T.fgTertiary, lineHeight: 1.5, marginTop: 2 }}>{a.body}</div>
          <div className="flex items-center justify-between" style={{ marginTop: 5 }}>
            <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.28)' }}>
              {a.source} · {new Date(a.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
            </span>
            {a.kind === 'tp' && (
              <button
                className="ft-press"
                onClick={() => onTakeProfit(a.symbol)}
                disabled={!!closing}
                style={{
                  fontSize: 9.5, fontWeight: 700,
                  color: armedTp === a.symbol ? '#0f172a' : '#2dd4bf',
                  background: armedTp === a.symbol ? '#2dd4bf' : 'rgba(45,212,191,0.10)',
                  border: '0.5px solid rgba(45,212,191,0.45)', borderRadius: 4, padding: '2px 7px',
                  cursor: closing ? 'default' : 'pointer',
                }}
              >
                {closing === a.symbol ? '…' : armedTp === a.symbol ? 'Confirm?' : 'Take profit'}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── Daily scoreboard (PRD §7.2.4) — W/L, realized, best & worst pattern ──────
// Pattern lines come from the evidence loop's rolling window (recent record),
// labeled as such — a single day rarely has enough resolutions to rank alone.
function DailyScoreboard({ risk }) {
  const [loop, setLoop] = useState(null)
  useEffect(() => {
    let alive = true
    const load = () => flowTradeApi.getStrategyLoop()
      .then(r => { if (alive) setLoop(r) })
      .catch(() => { if (alive) setLoop(null) })
    load()
    const t = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  const withData = (loop?.patterns ?? []).filter(p => p.n > 0)
  const byRecent = [...withData].sort((a, b) => (b.recentNetR ?? b.netR) - (a.recentNetR ?? a.netR))
  const best = byRecent[0], worst = byRecent.at(-1)
  const realized = risk.breakerRealizedPL ?? 0
  const patLine = (p) => `${p.pattern.replace(/_/g, ' ')} ${(p.recentNetR ?? p.netR) >= 0 ? '+' : ''}${(p.recentNetR ?? p.netR).toFixed(2)}R`

  return (
    <div className="rounded-lg p-3" style={{ background: 'rgba(255,255,255,0.02)', border: '0.5px solid rgba(255,255,255,0.07)' }}>
      <div style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.10em', marginBottom: 7 }}>
        Daily scoreboard
      </div>
      <div className="flex items-center justify-between" style={{ fontSize: 11 }}>
        <span style={{ color: T.fgTertiary }}>Closed trades</span>
        <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>
          <span style={{ color: '#2dd4bf' }}>{risk.winsToday ?? 0}W</span>
          <span style={{ color: T.fgTertiary }}> / </span>
          <span style={{ color: '#f87171' }}>{risk.lossesToday ?? 0}L</span>
        </span>
      </div>
      <div className="flex items-center justify-between" style={{ fontSize: 11, marginTop: 4 }}>
        <span style={{ color: T.fgTertiary }}>Realized</span>
        <span style={{ fontFamily: 'monospace', fontWeight: 600, color: realized > 0 ? '#2dd4bf' : realized < 0 ? '#f87171' : T.fgTertiary }}>
          {realized >= 0 ? '+' : ''}${realized.toFixed(2)}
        </span>
      </div>
      {best && worst && (
        <>
          <div style={{ height: 0.5, background: 'rgba(255,255,255,0.08)', margin: '7px 0' }} />
          <div className="flex items-center justify-between" style={{ fontSize: 10.5 }} title="From the pattern ledger's rolling recent window — see Strategies → Evidence loop">
            <span style={{ color: T.fgTertiary }}>Best pattern</span>
            <span style={{ fontFamily: 'monospace', color: '#2dd4bf' }}>{patLine(best)}</span>
          </div>
          <div className="flex items-center justify-between" style={{ fontSize: 10.5, marginTop: 3 }}>
            <span style={{ color: T.fgTertiary }}>Worst pattern</span>
            <span style={{ fontFamily: 'monospace', color: '#f87171' }}>{patLine(worst)}</span>
          </div>
        </>
      )}
    </div>
  )
}

// MoneyCard-style surfaces (mirrors AddSymbols.jsx / MoneyCard.jsx)
const SURFACE_SHEEN = 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)'
const TONE_WASH = {
  teal:  'radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%)',
  coral: 'radial-gradient(90% 72% at 0% 0%, rgba(248,113,113,0.10), rgba(248,113,113,0) 55%)',
}
const TONE_ACCENT = { teal: '#2dd4bf', coral: '#fb7185' }

// ── Position row in the DataTable ─────────────────────────────────────────────
function PositionRow({ pos }) {
  const T = useT()
  const isLong      = pos.direction === 'long'
  const dirColor    = isLong ? T.long : T.short
  const Icon        = isLong ? TrendingUp : TrendingDown
  const plPositive  = pos.pl >= 0
  const distToStop  = pos.stopLevel != null ? Math.abs(pos.current - pos.stopLevel).toFixed(2) : null
  const pastStop    = pos.stopLevel != null && (isLong ? pos.current < pos.stopLevel : pos.current > pos.stopLevel)
  return (
    <tr
      style={{
        borderBottom: `0.5px solid ${T.borderDefault}`,
        background: pastStop ? 'rgba(248,113,113,0.06)' : 'transparent',
      }}
    >
      {/* Symbol + direction */}
      <td className="py-3 px-4">
        <div className="flex items-center gap-2">
          <span style={{ fontSize: 14, fontWeight: 500, color: T.fgPrimary, fontFamily: 'monospace' }}>{pos.symbol}</span>
          <Icon size={11} style={{ color: dirColor, flexShrink: 0 }} />
          <span style={{ fontSize: 10, fontWeight: 500, color: dirColor }}>{pos.direction}</span>
          {pastStop && <AlertTriangle size={11} style={{ color: T.danger }} />}
        </div>
      </td>

      {/* Entry → Current */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: T.fgTertiary }}>${pos.entry.toFixed(2)}</span>
        <span style={{ fontSize: 11, color: T.fgTertiary, margin: '0 4px' }}>→</span>
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: T.fgPrimary }}>${pos.current.toFixed(2)}</span>
      </td>

      {/* Unrealized P&L */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: plPositive ? T.success : T.danger }}>
          {plPositive ? '+' : ''}${pos.pl.toFixed(2)}
        </span>
        <span style={{ fontSize: 10, color: plPositive ? T.success : T.danger, marginLeft: 4 }}>
          ({plPositive ? '+' : ''}{pos.plPct.toFixed(2)}%)
        </span>
      </td>

      {/* Distance to stop */}
      <td className="py-3 px-4">
        <span style={{ fontSize: 12, fontFamily: 'monospace', color: pastStop ? T.danger : T.fgSecondary }}>
          {distToStop != null ? `$${distToStop}` : '—'}
        </span>
        {pastStop && (
          <span style={{ fontSize: 9, color: T.danger, marginLeft: 5, fontWeight: 600, textTransform: 'uppercase' }}>PAST STOP</span>
        )}
      </td>

      {/* Bracket status */}
      <td className="py-3 px-4">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.success, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>Entry filled</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.warning, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>{pos.stopLevel != null ? `Stop @ $${pos.stopLevel.toFixed(2)}` : 'Stop not set'}</span>
          </div>
          <div className="flex items-center gap-1">
            <span className="w-1 h-1 rounded-full" style={{ background: T.warning, flexShrink: 0 }} />
            <span style={{ fontSize: 10, color: T.fgTertiary }}>{pos.targetLevel != null ? `Target @ $${pos.targetLevel.toFixed(2)}` : 'Target not set'}</span>
          </div>
        </div>
      </td>
    </tr>
  )
}

// ── Per-trade risk model — computed from live equity + settings, never mocked ─
function RiskModel() {
  const T = useT()
  const { risk: r, ftSettings } = useV2()

  const equityLoaded = !!r?.accountLoaded
  const riskPct      = ftSettings?.riskPerTradePct ?? null            // percent units (e.g. 0.5)
  const perTrade     = equityLoaded && riskPct != null ? r.equity * riskPct / 100 : null
  // The daemon computes the actual breaker line (equity at open × configured %).
  const lossLimit    = equityLoaded && r.dailyLossLimit ? r.dailyLossLimit : null
  const toBreaker    = perTrade && lossLimit ? Math.max(1, Math.floor(lossLimit / perTrade)) : null

  const fmtUsd = v => `$${v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`

  return (
    <div
      className="rounded-lg p-4 space-y-2"
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <SectionLabel>Per-trade risk model</SectionLabel>
      <div style={{ fontSize: 12, color: T.fgTertiary, lineHeight: 1.65 }}>
        Size = <span style={{ fontFamily: 'monospace', color: T.fgSecondary }}>risk$ ÷ stop-distance</span>{' '}
        where risk$ = equity × {riskPct != null ? `${riskPct}%` : 'the risk-per-trade setting'}.{' '}
        A wider stop means fewer shares — every trade risks the same dollar amount.
        A single position is additionally capped at 20% of equity in notional.
      </div>
      <div className="grid grid-cols-2 gap-3 pt-1">
        {[
          {
            label: 'Equity at risk / trade',
            value: perTrade != null ? fmtUsd(perTrade) : '—',
            sub:   perTrade != null ? `${riskPct}% of ${fmtUsd(r.equity)}` : 'awaiting account + settings',
          },
          {
            label: 'Max positions',
            value: r?.maxPositions ?? '—',
            sub:   r ? `currently ${r.openPositions} open` : 'awaiting daemon',
          },
          {
            label: 'Daily loss limit',
            value: lossLimit != null ? fmtUsd(lossLimit) : '—',
            sub:   lossLimit != null
              ? `${ftSettings?.dailyLossLimitPct ?? '—'}% of equity at open (daemon's breaker line)`
              : 'awaiting daily-risk data',
          },
          {
            label: 'Losing trades to breaker',
            value: toBreaker ?? '—',
            sub:   toBreaker != null ? 'daily limit ÷ per-trade risk' : 'awaiting live data',
          },
        ].map(({ label, value, sub }) => (
          <div key={label} className="rounded-lg p-3" style={{ background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}>
            <div style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>{label}</div>
            <div style={{ fontSize: 16, fontWeight: 500, fontFamily: 'monospace', color: T.fgPrimary }}>{value}</div>
            <div style={{ fontSize: 10, color: T.fgTertiary }}>{sub}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Risk sidebar — condensed panel for Dashboard right column ────────────────
export function RiskSidebar() {
  const T = useT()
  const { risk: r, positions: MOCK_POSITIONS, orders, refresh } = useV2()
  const [closing, setClosing] = useState(null)           // symbol being exited
  const [armedExit, setArmedExit] = useState(null)       // symbol armed (first click) for confirm
  const [armedTp, setArmedTp] = useState(null)           // symbol armed for Take Profit confirm
  const [exitError, setExitError] = useState(null)       // symbol that failed
  const [optimisticClosed, setOptimisticClosed] = useState(new Set()) // hide immediately after exit
  const [breakerArmed, setBreakerArmed] = useState(false)
  const [breakerResetting, setBreakerResetting] = useState(false)
  const [breakerError, setBreakerError] = useState(false)

  const handleResetBreaker = async () => {
    if (!breakerArmed) {
      setBreakerArmed(true)
      setTimeout(() => setBreakerArmed(false), 4_000)
      return
    }
    setBreakerArmed(false)
    setBreakerResetting(true)
    try {
      await flowTradeApi.resetBreaker()
      setTimeout(() => refresh(), 300)
    } catch (e) {
      console.error('[FlowTrade] Breaker reset failed:', e.message)
      setBreakerError(true)
      setTimeout(() => setBreakerError(false), 3_000)
    } finally {
      setBreakerResetting(false)
    }
  }

  const handleExit = async (symbol) => {
    if (closing) return
    // First click arms; second click closes. Auto-disarms so a stray click later
    // can't market-close a live position.
    if (armedExit !== symbol) {
      setArmedExit(symbol)
      setTimeout(() => setArmedExit(a => (a === symbol ? null : a)), 4_000)
      return
    }
    setArmedExit(null)
    setClosing(symbol)
    setExitError(null)
    try {
      await flowTradeApi.closeAlpacaPosition(symbol)
      // Optimistically hide the card right away so the UI feels instant.
      // refresh() re-confirms once Alpaca processes the market order (~1 s).
      setOptimisticClosed(prev => new Set([...prev, symbol]))
      setTimeout(() => refresh(), 900)
    } catch (e) {
      console.error('[FlowTrade] Exit failed:', e.message)
      setExitError(symbol)
      setTimeout(() => setExitError(null), 3_000)
    } finally {
      setClosing(null)
    }
  }

  // Take Profit (PRD §7.3): same serialized human close as ×, but only offered
  // when the position has earned it — ≥1R and net-positive after costs.
  const handleTakeProfit = async (symbol) => {
    if (closing) return
    if (armedTp !== symbol) {
      setArmedTp(symbol)
      setTimeout(() => setArmedTp(a => (a === symbol ? null : a)), 4_000)
      return
    }
    setArmedTp(null)
    setClosing(symbol)
    setExitError(null)
    try {
      await flowTradeApi.closeAlpacaPosition(symbol)
      setOptimisticClosed(prev => new Set([...prev, symbol]))
      setTimeout(() => refresh(), 900)
    } catch (e) {
      console.error('[FlowTrade] Take profit failed:', e.message)
      setExitError(symbol)
      setTimeout(() => setExitError(null), 3_000)
    } finally {
      setClosing(null)
    }
  }

  if (!r) return <div className="flex flex-col gap-4 p-4" style={{ borderLeft: `0.5px solid ${T.borderDefault}` }} />
  // Use the daemon's trade-by-trade ledger (same source as the circuit breaker)
  // for the limit bar so the percentage matches when the breaker trips.
  const plLimitUsed = r.dailyLossLimit ? Math.abs(r.breakerRealizedPL) / r.dailyLossLimit : 0
  const dayPos = r.dailyPL >= 0

  return (
    <div className="flex flex-col gap-4 p-4" style={{ borderLeft: `0.5px solid ${T.borderDefault}` }}>
      {/* Header — RISK label left, circuit breaker status right */}
      <div className="flex items-center justify-between">
        <div style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.10em' }}>
          Risk
        </div>
        <div className="flex items-center gap-1.5">
          {!r.riskLoaded
            ? <AlertTriangle size={10} style={{ color: T.fgTertiary, flexShrink: 0 }} />
            : r.circuitBreakerTripped
              ? <AlertTriangle size={10} style={{ color: T.danger, flexShrink: 0 }} />
              : <CheckCircle2  size={10} style={{ color: 'rgba(45,212,191,0.55)', flexShrink: 0 }} />
          }
          <span style={{
            fontSize: 10,
            fontWeight: 500,
            color: !r.riskLoaded ? T.fgTertiary : r.circuitBreakerTripped ? T.danger : 'rgba(45,212,191,0.55)',
          }}>
            {!r.riskLoaded ? 'Risk status unavailable' : r.circuitBreakerTripped ? 'Breaker tripped' : 'Circuit armed'}
          </span>
          {r.riskLoaded && r.circuitBreakerTripped && (
            <button
              onClick={handleResetBreaker}
              disabled={breakerResetting}
              style={{
                fontSize: 9,
                fontWeight: 600,
                color: (breakerArmed || breakerError) ? '#f87171' : 'rgba(248,113,113,0.6)',
                background: (breakerArmed || breakerError) ? 'rgba(248,113,113,0.12)' : 'transparent',
                border: `0.5px solid ${(breakerArmed || breakerError) ? 'rgba(248,113,113,0.45)' : 'rgba(248,113,113,0.25)'}`,
                borderRadius: 3,
                padding: '1px 5px',
                cursor: breakerResetting ? 'default' : 'pointer',
                letterSpacing: '0.03em',
              }}
            >
              {breakerResetting ? '…' : breakerError ? 'Failed — restart daemon' : breakerArmed ? 'Confirm?' : 'Reset'}
            </button>
          )}
        </div>
      </div>

      {/* Paper Balance */}
      <div className="flex items-baseline justify-between">
        <span style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.10em' }}>
          Paper Balance
        </span>
        <span style={{ fontSize: 20, fontFamily: 'monospace', fontWeight: 600, color: r.accountLoaded ? T.fgPrimary : T.fgTertiary, letterSpacing: '-0.02em' }}>
          {r.accountLoaded ? `$${r.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}
        </span>
      </div>

      {/* Daily P&L — MoneyCard glass treatment */}
      <div
        className="glass-panel relative overflow-hidden p-4"
        style={{ backgroundImage: `${dayPos ? TONE_WASH.teal : TONE_WASH.coral}, ${SURFACE_SHEEN}` }}
      >
        <div className="flex gap-3">
          <span className="w-0.5 shrink-0 self-stretch rounded-full" style={{ background: dayPos ? TONE_ACCENT.teal : TONE_ACCENT.coral }} />
          <div className="flex-1 min-w-0">
            <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 5 }}>
              Today's P&amp;L
            </div>
            <div style={{ fontSize: 22, fontWeight: 600, fontFamily: 'monospace', color: r.accountLoaded ? T.fgPrimary : T.fgTertiary, lineHeight: 1.1 }}>
              {r.accountLoaded ? `${dayPos ? '+' : ''}$${r.dailyPL.toFixed(2)}` : '—'}
            </div>
            <div style={{ fontSize: 11, color: T.fgTertiary, marginTop: 4 }}>
              {r.accountLoaded
                ? `${dayPos ? '+' : ''}${r.dailyPLPct.toFixed(2)}% · ${(plLimitUsed * 100).toFixed(0)}% of breaker limit`
                : 'Account data unavailable'}
            </div>
            <div className="mt-3 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
              <div className="h-full rounded-full" style={{
                width: r.accountLoaded ? `${Math.min(100, plLimitUsed * 100).toFixed(1)}%` : '0%',
                background: plLimitUsed > 0.8 ? T.danger : plLimitUsed > 0.5 ? T.warning : T.success,
              }} />
            </div>
            {/* Overall P&L divider + row */}
            <div style={{ height: '0.5px', background: 'rgba(255,255,255,0.08)', margin: '10px 0 8px' }} />
            <div className="flex items-center justify-between">
              <span style={{ fontSize: 10, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 500 }}>All-time</span>
              <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 600, color: r.accountLoaded ? T.fgPrimary : T.fgTertiary }}>
                {r.accountLoaded
                  ? <>{r.overallPL >= 0 ? '+' : ''}${r.overallPL.toFixed(2)}&nbsp;<span style={{ fontSize: 10, fontWeight: 400, color: T.fgSecondary }}>({r.overallPL >= 0 ? '+' : ''}{r.overallPLPct.toFixed(2)}%)</span></>
                  : '—'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-2 gap-1.5">
        {[
          { label: 'Max Loss',  value: r.accountLoaded ? `$${r.dailyLossLimit.toFixed(0)}` : '—' },
          { label: 'Exposure',  value: r.accountLoaded ? `${r.totalExposure.toFixed(1)}%` : '—' },
          { label: 'Positions', value: `${r.openPositions}/${r.maxPositions}` },
          { label: 'Free slot', value: `${r.maxPositions - r.openPositions}` },
        ].map(({ label, value }) => (
          <div key={label} className="rounded p-2" style={{ background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}>
            <div style={{ fontSize: 8, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
              {label}
            </div>
            <div style={{ fontSize: 14, fontWeight: 500, fontFamily: 'monospace', color: T.fgPrimary }}>{value}</div>
          </div>
        ))}
      </div>

      {/* Divider */}
      <div style={{ height: '0.5px', background: T.borderDefault, marginLeft: -16, marginRight: -16 }} />

      {/* Pending orders — limit orders awaiting fill */}
      {orders && orders.length > 0 && (
        <div>
          <div style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
            Pending orders
          </div>
          <div className="flex flex-col gap-1.5">
            {orders.map(ord => (
              <div
                key={ord.id}
                className="flex items-center justify-between rounded-lg px-3 py-2"
                style={{ background: 'rgba(251,191,36,0.04)', border: '0.5px solid rgba(251,191,36,0.18)' }}
              >
                <div className="flex items-center gap-2">
                  {/* Pulsing amber dot */}
                  <span
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ background: '#fbbf24', animation: 'pulse 2s ease-in-out infinite' }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary }}>{ord.symbol}</span>
                  <span style={{ fontSize: 10, fontWeight: 600, color: ord.side === 'buy' ? T.long : T.short }}>
                    {ord.side === 'buy' ? 'BUY' : 'SELL'}
                  </span>
                </div>
                <div className="text-right">
                  {ord.limitPrice != null && (
                    <div style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgSecondary }}>
                      lmt ${ord.limitPrice.toFixed(2)}
                    </div>
                  )}
                  <div style={{ fontSize: 10, color: T.fgTertiary }}>{ord.qty} sh · bracket</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Alerts feed (UX spec §5) — TP opportunities, risk blocks, closes */}
      <AlertsFeed armedTp={armedTp} closing={closing} onTakeProfit={handleTakeProfit} openSymbols={new Set(MOCK_POSITIONS.map(p => p.symbol))} />

      {/* Daily scoreboard (PRD §7.2.4) */}
      <DailyScoreboard risk={r} />

      {/* Open positions */}
      <div>
        <div style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>
          Open positions
        </div>
        <div className="flex flex-col gap-2">
          {MOCK_POSITIONS.filter(pos => !optimisticClosed.has(pos.symbol)).length === 0 && (
            <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>
              None open. Each position shows its live R (profit ÷ risk taken at entry, net of costs)
              and a <span style={{ color: '#2dd4bf', fontWeight: 600 }}>Take profit</span> button once it reaches +1R.
            </div>
          )}
          {MOCK_POSITIONS.filter(pos => !optimisticClosed.has(pos.symbol)).map((pos) => {
            const isLong   = pos.direction === 'long'
            const plPos    = pos.pl >= 0
            const distStop = pos.stopLevel != null
              ? Math.abs(pos.current - pos.stopLevel).toFixed(2)
              : null
            // Scale: 10% P&L = full ring, so 1.6% shows ~16% fill
            const ringValue = Math.min(95, Math.max(2, Math.abs(pos.plPct) * 10))
            return (
              <div
                key={pos.symbol}
                className="relative flex items-center gap-3 rounded-lg px-3 py-2.5 ft-motion"
                style={{ background: 'rgba(255,255,255,0.02)', border: `0.5px solid rgba(255,255,255,0.07)`, animation: 'ftCardIn 220ms ease-out' }}
              >
                {/* Exit icon — top-right corner */}
                <button
                  onClick={() => handleExit(pos.symbol)}
                  disabled={!!closing}
                  title={closing === pos.symbol ? 'Closing…' : exitError === pos.symbol ? 'Failed' : armedExit === pos.symbol ? `Click again to close ${pos.symbol} at market` : 'Exit position'}
                  className="absolute"
                  style={{
                    top: 6, right: 6, lineHeight: 0,
                    background: armedExit === pos.symbol ? 'rgba(248,113,113,0.15)' : 'transparent',
                    border: armedExit === pos.symbol ? '0.5px solid rgba(248,113,113,0.5)' : 'none',
                    borderRadius: 4, padding: armedExit === pos.symbol ? '2px 5px' : 2,
                    color: (exitError === pos.symbol || armedExit === pos.symbol) ? T.danger : 'rgba(248,113,113,0.30)',
                    cursor: closing ? 'default' : 'pointer',
                    opacity: closing && closing !== pos.symbol ? 0.2 : 1,
                    transition: 'color 120ms',
                  }}
                  onMouseEnter={e => { if (!closing && armedExit !== pos.symbol) e.currentTarget.style.color = T.danger }}
                  onMouseLeave={e => { if (!closing && armedExit !== pos.symbol) e.currentTarget.style.color = exitError === pos.symbol ? T.danger : 'rgba(248,113,113,0.30)' }}
                >
                  {closing === pos.symbol
                    ? <span style={{ fontSize: 9, color: T.fgTertiary }}>…</span>
                    : armedExit === pos.symbol
                      ? <span style={{ fontSize: 9, fontWeight: 700 }}>Close?</span>
                      : <X size={12} />
                  }
                </button>

                {/* Text content */}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  {/* Row 1: Symbol + direction + origin badge (UX spec §8.2) */}
                  <div className="flex items-center gap-2">
                    <span style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary }}>{pos.symbol}</span>
                    <span style={{ fontSize: 10, fontWeight: 600, color: isLong ? T.long : T.short }}>
                      {isLong ? 'LONG' : 'SHORT'}
                    </span>
                    {pos.originMode && pos.originMode !== 'external' && (
                      <span
                        title={pos.originMode === 'autopilot' ? 'Opened by the engine from a strategy signal' : 'Opened manually'}
                        style={{
                          fontSize: 8.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase',
                          padding: '1px 5px', borderRadius: 3,
                          color:      pos.originMode === 'autopilot' ? '#c4b5fd' : 'rgba(255,255,255,0.55)',
                          background: pos.originMode === 'autopilot' ? 'rgba(139,92,246,0.15)' : 'rgba(255,255,255,0.07)',
                        }}
                      >
                        {pos.originMode}
                      </span>
                    )}
                  </div>
                  {/* Row 2: Entry → Current + P&L */}
                  <div className="flex justify-between">
                    <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgTertiary }}>
                      ${pos.entry.toFixed(2)} → <span style={{ color: T.fgSecondary }}>${pos.current.toFixed(2)}</span>
                    </span>
                    <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 600, color: plPos ? T.success : T.danger }}>
                      {plPos ? '+' : ''}${pos.pl.toFixed(2)}
                    </span>
                  </div>
                  {/* Row 3: Qty + stop distance */}
                  <div className="flex items-center gap-2">
                    {pos.qty != null && (
                      <span style={{ fontSize: 11, fontFamily: 'monospace', color: T.fgTertiary }}>{pos.qty} sh</span>
                    )}
                    {distStop != null
                      ? <span style={{ fontSize: 11, color: T.fgTertiary }}>· stop ${distStop} away</span>
                      : <span style={{ fontSize: 11, color: 'rgba(251,191,36,0.6)' }}>· stop not recorded</span>
                    }
                  </div>
                  {/* Row 4: current R + zone badge + Take Profit (PRD §7.2/§7.3, UX §4.3) */}
                  {pos.currentR != null && (() => {
                    const zone = pos.currentR >= 1.5 ? 'strong' : pos.currentR >= 1 ? 'tp' : pos.currentR <= -0.6 ? 'nearstop' : null
                    return (
                    <div className="flex items-center justify-between gap-2" style={{ marginTop: 2 }}>
                      <span className="flex items-center gap-1.5">
                        <span
                          title={`Net of costs: ${pos.netPl >= 0 ? '+' : ''}$${pos.netPl.toFixed(2)} over $${pos.rDollars.toFixed(2)} risked at entry. Thresholds: 1R take-profit zone, 1.5R strong, 2R bracket exits automatically.`}
                          style={{
                            fontSize: 11, fontFamily: 'monospace', fontWeight: 600,
                            color: pos.currentR >= 1 ? '#2dd4bf' : pos.currentR >= 0.6 ? '#fbbf24' : pos.currentR <= -0.6 ? T.danger : T.fgTertiary,
                          }}
                        >
                          {pos.currentR >= 0 ? '+' : ''}{pos.currentR.toFixed(2)}R
                        </span>
                        {zone && (
                          <span
                            key={zone}
                            style={{
                              fontSize: 8.5, fontWeight: 700, letterSpacing: '0.05em',
                              padding: '1px 5px', borderRadius: 3,
                              color:      zone === 'strong' ? '#0f172a' : zone === 'tp' ? '#2dd4bf' : '#f87171',
                              background: zone === 'strong' ? '#2dd4bf' : zone === 'tp' ? 'rgba(45,212,191,0.12)' : 'rgba(248,113,113,0.12)',
                              animation:  zone === 'strong' ? 'ftBadgeIn 250ms ease-out, ftStrongPop 300ms ease-out 250ms' : 'ftBadgeIn 250ms ease-out',
                            }}
                          >
                            {zone === 'strong' ? 'STRONG TP' : zone === 'tp' ? 'TP ZONE' : 'NEAR STOP'}
                          </span>
                        )}
                      </span>
                      {pos.tpEligible && (
                        <button
                          className="ft-press"
                          onClick={() => handleTakeProfit(pos.symbol)}
                          disabled={!!closing}
                          title={`Close ${pos.symbol} at market and bank ${pos.netPl >= 0 ? '+' : ''}$${pos.netPl.toFixed(2)} (${pos.currentR.toFixed(2)}R net of costs)`}
                          style={{
                            fontSize: 10, fontWeight: 700, letterSpacing: '0.02em',
                            color: armedTp === pos.symbol ? '#0f172a' : '#2dd4bf',
                            background: armedTp === pos.symbol ? '#2dd4bf' : 'rgba(45,212,191,0.10)',
                            border: '0.5px solid rgba(45,212,191,0.45)',
                            borderRadius: 4, padding: '2px 8px',
                            cursor: closing ? 'default' : 'pointer',
                            opacity: closing && closing !== pos.symbol ? 0.3 : 1,
                          }}
                        >
                          {closing === pos.symbol ? '…' : armedTp === pos.symbol ? `Bank +${pos.currentR.toFixed(1)}R?` : 'Take profit'}
                        </button>
                      )}
                    </div>
                    )
                  })()}
                </div>
                {/* Inline FlowRing with centered % label */}
                <div className="relative grid shrink-0 place-items-center">
                  <FlowRing
                    value={ringValue}
                    color={isLong ? 'teal' : '#fb7185'}
                    size="sm"
                    variant="full"
                    ariaLabel={`${pos.symbol} P&L ${pos.plPct.toFixed(1)}%`}
                  />
                  <span
                    className="absolute font-mono text-[10px]"
                    style={{ color: plPos ? T.success : T.danger }}
                  >
                    {pos.plPct >= 0 ? '+' : ''}{pos.plPct.toFixed(1)}%
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ── Risk screen ───────────────────────────────────────────────────────────────
export function Risk() {
  const T = useT()
  const { risk: r, positions: MOCK_POSITIONS } = useV2()
  if (!r) return null
  const plLimitUsed = r.dailyLossLimit ? Math.abs(r.breakerRealizedPL) / r.dailyLossLimit : 0

  return (
    <div className="flex flex-col p-5 gap-5">
      {/* Header */}
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Risk</h2>
        <p style={{ fontSize: 12, color: T.fgTertiary }}>Account-level exposure, open positions, and circuit-breaker state.</p>
      </div>

      {/* Metric cards row */}
      <div className="flex gap-3 flex-wrap">
        <MetricCard
          label="Equity"
          value={`$${r.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}`}
          sub="Paper account"
        />
        <MetricCard
          label="Daily P&L"
          value={`${r.dailyPL >= 0 ? '+' : ''}$${r.dailyPL.toFixed(2)}`}
          sub={`vs −$${r.dailyLossLimit.toFixed(0)} limit (${(plLimitUsed * 100).toFixed(0)}% used)`}
          valueColor={r.dailyPL >= 0 ? T.success : T.danger}
          progress={plLimitUsed}
        />
        <MetricCard
          label="Open positions"
          value={`${r.openPositions}/${r.maxPositions}`}
          sub={`${r.maxPositions - r.openPositions} slot${r.maxPositions - r.openPositions !== 1 ? 's' : ''} available`}
        />
        <MetricCard
          label="Total exposure"
          value={`${r.totalExposure.toFixed(1)}%`}
          sub="of equity in open trades"
        />
      </div>

      {/* Open positions table */}
      <div>
        <SectionLabel>Open positions</SectionLabel>
        {MOCK_POSITIONS.length > 0 ? (
          <div className="rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
            <table className="w-full" style={{ borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: T.bgTertiary }}>
                  {['Symbol / dir.', 'Entry → current', 'Unrealized P&L', 'Dist. to stop', 'Bracket status'].map(h => (
                    <th key={h} className="py-2 px-4 text-left" style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MOCK_POSITIONS.map(p => <PositionRow key={p.symbol} pos={p} />)}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-lg p-6 text-center" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
            <span style={{ fontSize: 13, color: T.fgTertiary }}>No open positions.</span>
          </div>
        )}
      </div>

      {/* Circuit breaker panel */}
      <div
        className="rounded-lg p-4 flex items-start gap-3"
        style={{
          background: r.circuitBreakerTripped ? 'rgba(248,113,113,0.08)' : 'rgba(45,212,191,0.05)',
          border: `0.5px solid ${r.circuitBreakerTripped ? 'rgba(248,113,113,0.25)' : 'rgba(45,212,191,0.18)'}`,
        }}
      >
        {r.circuitBreakerTripped
          ? <AlertTriangle size={16} style={{ color: T.danger, flexShrink: 0, marginTop: 1 }} />
          : <CheckCircle2  size={16} style={{ color: T.success, flexShrink: 0, marginTop: 1 }} />
        }
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, color: r.circuitBreakerTripped ? T.danger : T.success, marginBottom: 2 }}>
            {r.circuitBreakerTripped ? 'Circuit breaker tripped — trading halted' : 'Circuit breaker: armed and monitoring'}
          </div>
          <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>
            {r.circuitBreakerTripped
              ? `Daily loss limit of $${r.dailyLossLimit.toFixed(0)} reached. No new positions until manual reset or next session open.`
              : `Daily loss limit $${r.dailyLossLimit.toFixed(0)} · ${(plLimitUsed * 100).toFixed(0)}% consumed · resets at market close.`
            }
          </div>
        </div>
      </div>

      {/* Per-trade risk model */}
      <RiskModel />
    </div>
  )
}
