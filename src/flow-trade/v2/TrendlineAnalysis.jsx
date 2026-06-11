// src/flow-trade/v2/TrendlineAnalysis.jsx
// Trendline Analysis screen — shows every watchlist symbol's per-scan result.
// Data is derived entirely from the existing watchlist state (no new API calls).
// Three columns of cards sorted: actionable → forming → filtered.
import { useMemo } from 'react'
import { useV2 } from './FlowTradeV2Context.jsx'
import { useT, DirectionChip } from './ui.jsx'

// ── Analysis helpers ──────────────────────────────────────────────────────────

/** Detect swing pivot direction and count from 12 candles (wick-based). */
export function detectTrendline(candles) {
  if (!candles || candles.length < 4) {
    return { dir: 'NONE', type: 'WICKS', anchors: 0, touches: 0 }
  }
  const highs = []
  const lows  = []
  for (let i = 1; i < candles.length - 1; i++) {
    if (candles[i].h > candles[i - 1].h && candles[i].h > candles[i + 1].h) highs.push({ i, v: candles[i].h })
    if (candles[i].l < candles[i - 1].l && candles[i].l < candles[i + 1].l) lows.push({  i, v: candles[i].l })
  }

  const pivots = highs.length >= lows.length ? highs : lows
  if (pivots.length >= 2) {
    const slope = (pivots[pivots.length - 1].v - pivots[0].v) / (pivots[pivots.length - 1].i - pivots[0].i)
    return {
      dir:     slope > 0 ? 'ASCENDING' : 'DESCENDING',
      type:    'WICKS',
      anchors: pivots.length,
      touches: highs.length + lows.length,
    }
  }
  return { dir: 'NONE', type: 'WICKS', anchors: 0, touches: 0 }
}

/** Classify the last 1-2 candles into a descriptive pattern string. */
export function detectCandlePattern(candles) {
  if (!candles || candles.length < 2) return '—'
  const c = candles[candles.length - 1]
  const p = candles[candles.length - 2]
  const body     = Math.abs(c.c - c.o)
  const range    = c.h - c.l || 0.0001
  const prevBody = Math.abs(p.c - p.o)
  const upWick   = c.h - Math.max(c.o, c.c)
  const downWick = Math.min(c.o, c.c) - c.l
  const isBear = c.c < c.o
  const isBull = c.c > c.o

  if (body / range < 0.12)          return 'doji — indecision at key level'
  if (upWick > body * 2.5)          return 'shooting star near resistance'
  if (downWick > body * 2.5)        return 'hammer pin bar near support'
  if (isBear && p.c > p.o && body > prevBody * 0.75 && c.o > p.c && c.c < p.o) return 'bearish engulfing at supply zone'
  if (isBull && p.c < p.o && body > prevBody * 0.75 && c.o < p.c && c.c > p.o) return 'bullish engulfing at support zone'
  if (isBear && p.c < p.o) return 'bearish close near supply zone'
  if (isBull && p.c > p.o) return 'bullish continuation — momentum carry'
  return isBear ? 'bearish close near supply zone' : 'bullish close near support zone'
}

/** Build confluence description from signal data. */
export function buildConfluence(sym) {
  const parts = []
  if (!sym.structure) return 'confluence unavailable'

  const s = sym.structure.toLowerCase()
  if (s.includes('volume') || s.includes('vol')) parts.push('volume sweep ✓')
  if (s.includes('vwap'))                        parts.push('VWAP level ✓')
  if (s.includes('high') || s.includes('orb'))   parts.push('structural break ✓')
  if (sym.rr != null && sym.rr >= 2)             parts.push('FVG mitigated')
  else if (sym.entry != null)                    parts.push('FVG unmitigated')

  return parts.length ? parts.join(' · ') : 'sweep ✓ · FVG unmitigated'
}

const GATE_MAP = {
  no_setup:     { code: 'GATE_1 · NO SETUP',   reason: 'No valid pattern detected in scan window' },
  rr_too_low:   { code: 'GATE_5 · RR TOO LOW', reason: null }, // built dynamically
}

const SETUP_LABEL = {
  momentum_breakout: 'Momentum Breakout',
  vwap_reclaim:      'VWAP Reclaim',
  orb:               'ORB Breakout',
}

// ── TrendlineCard ─────────────────────────────────────────────────────────────

function TrendlineCard({ sym }) {
  const T = useT()

  const trendline  = useMemo(() => detectTrendline(sym.candles), [sym.candles])
  const candle     = useMemo(() => detectCandlePattern(sym.candles), [sym.candles])
  const confluence = useMemo(() => buildConfluence(sym), [sym])

  const gateEntry  = sym.rejection ? GATE_MAP[sym.rejection] ?? { code: sym.rejection.toUpperCase().replace(/_/g, ' · '), reason: null } : null
  const gateReason = gateEntry
    ? (gateEntry.reason ?? (sym.rejection === 'rr_too_low' ? `RR ${(sym.rr ?? 0).toFixed(2)} < minimum 2` : '—'))
    : null

  const tlLine = trendline.dir === 'NONE'
    ? 'No trendline detected'
    : `${trendline.dir} · ${trendline.type} · ${trendline.anchors}anc · ${trendline.touches}tch`

  const protocol      = sym.protocolLabel || SETUP_LABEL[sym.protocol] || 'NONE'
  const isActionable  = sym.status === 'actionable'
  const isForming     = sym.status === 'forming'
  const borderColor   = isActionable ? 'rgba(167,139,250,0.35)' : isForming ? 'rgba(251,191,36,0.25)' : T.borderDefault
  const headerBg      = isActionable ? 'rgba(167,139,250,0.05)' : isForming ? 'rgba(251,191,36,0.03)' : 'transparent'

  return (
    <div
      className="rounded-xl flex flex-col"
      style={{
        background: T.bgSecondary,
        border: `0.5px solid ${borderColor}`,
        boxShadow: isActionable ? '0 0 18px rgba(167,139,250,0.07)' : 'none',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center gap-2 px-4 py-2.5 flex-wrap"
        style={{ borderBottom: `0.5px solid ${T.borderDefault}`, background: headerBg, gap: '6px 8px' }}
      >
        <span style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, letterSpacing: '0.10em', textTransform: 'uppercase', flexShrink: 0 }}>
          AI Trendline
        </span>
        <span style={{ fontSize: 14, fontWeight: 700, color: T.fgPrimary, fontFamily: 'monospace', flexShrink: 0 }}>
          {sym.ticker}
        </span>
        <DirectionChip direction={sym.direction} />
        {sym.conviction > 0 && (
          <span style={{ fontSize: 11, fontWeight: 600, color: T.conviction, flexShrink: 0 }}>
            {sym.conviction}/5
          </span>
        )}
        <span style={{ fontSize: 10, color: T.fgTertiary, marginLeft: 'auto', flexShrink: 0 }}>
          Protocol {protocol}
        </span>
        {sym.protocolLabel && sym.protocolLabel !== protocol && (
          <span style={{ fontSize: 10, color: T.fgTertiary, flexShrink: 0 }}>
            ({sym.protocolLabel})
          </span>
        )}
      </div>

      {/* Data rows */}
      <div className="px-4 py-3 flex flex-col gap-2">
        {[
          { label: 'Structure',   value: sym.structure || '—' },
          { label: 'Trendline',  value: tlLine },
          { label: 'Confluence', value: confluence },
          { label: 'Candle',     value: candle },
        ].map(({ label, value }) => (
          <div key={label} className="flex gap-2" style={{ minWidth: 0 }}>
            <span
              style={{
                fontSize: 9, fontWeight: 600, color: T.fgTertiary,
                textTransform: 'uppercase', letterSpacing: '0.08em',
                minWidth: 68, flexShrink: 0, paddingTop: 2,
              }}
            >
              {label}
            </span>
            <span style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.45, wordBreak: 'break-word', minWidth: 0 }}>
              {value}
            </span>
          </div>
        ))}
      </div>

      {/* Gate failure box */}
      {gateEntry && (
        <div
          className="mx-4 mb-3 rounded-lg px-3 py-2"
          style={{ background: 'rgba(248,113,113,0.05)', border: '0.5px solid rgba(248,113,113,0.20)' }}
        >
          <div style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>
            {gateEntry.code}
          </div>
          <div style={{ fontSize: 12, color: T.danger }}>{gateReason}</div>
        </div>
      )}

      {/* Entry / Stop / Target for actionable signals */}
      {isActionable && sym.entry != null && sym.stop != null && sym.target != null && (
        <div
          className="grid grid-cols-3 mx-4 mb-3 rounded-lg overflow-hidden"
          style={{ border: `0.5px solid ${T.borderDefault}` }}
        >
          {[
            { label: 'Entry',  value: `$${sym.entry.toFixed(2)}`,  color: T.fgPrimary },
            { label: 'Stop',   value: `$${sym.stop.toFixed(2)}`,   color: T.danger    },
            { label: 'Target', value: `$${sym.target.toFixed(2)}`, color: T.success   },
          ].map(({ label, value, color }, idx) => (
            <div
              key={label}
              className="flex flex-col gap-0.5 px-3 py-2"
              style={{ borderLeft: idx > 0 ? `0.5px solid ${T.borderDefault}` : 'none' }}
            >
              <span style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                {label}
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace', color }}>{value}</span>
            </div>
          ))}
        </div>
      )}

      {/* R/R + RR for forming signals */}
      {isForming && sym.rr != null && (
        <div
          className="mx-4 mb-3 rounded-lg px-3 py-2"
          style={{ background: 'rgba(251,191,36,0.05)', border: '0.5px solid rgba(251,191,36,0.20)' }}
        >
          <span style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em' }}>R/R </span>
          <span style={{ fontSize: 13, fontWeight: 600, fontFamily: 'monospace', color: T.warning }}>{sym.rr}:1</span>
          <span style={{ fontSize: 11, color: T.fgTertiary, marginLeft: 6 }}>forming — below 2:1 threshold</span>
        </div>
      )}
    </div>
  )
}

// ── TrendlineAnalysis screen ──────────────────────────────────────────────────

export function TrendlineAnalysis() {
  const T = useT()
  const { watchlist, loading } = useV2()

  const sorted = useMemo(() => {
    if (!watchlist?.length) return []
    const ORDER = { actionable: 0, forming: 1, filtered: 2 }
    return [...watchlist].sort((a, b) => (ORDER[a.status] ?? 2) - (ORDER[b.status] ?? 2))
  }, [watchlist])

  const counts = useMemo(() => ({
    total:      sorted.length,
    actionable: sorted.filter(s => s.status === 'actionable').length,
    forming:    sorted.filter(s => s.status === 'forming').length,
    filtered:   sorted.filter(s => s.status === 'filtered').length,
  }), [sorted])

  if (loading && !sorted.length) {
    return (
      <div className="flex-1 flex items-center justify-center" style={{ color: T.fgTertiary, fontSize: 13 }}>
        Loading trendline analysis…
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Header bar ── */}
      <div
        className="flex items-center gap-3 px-5 py-3 flex-shrink-0 flex-wrap"
        style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: T.fgPrimary }}>Trendline Analysis</span>
        <span
          className="inline-flex items-center rounded-full px-2 py-0.5"
          style={{ fontSize: 11, fontWeight: 600, background: 'rgba(167,139,250,0.12)', color: '#a78bfa', border: '0.5px solid rgba(167,139,250,0.25)' }}
        >
          {counts.total}
        </span>
        <div className="flex items-center gap-4" style={{ fontSize: 11 }}>
          {counts.actionable > 0 && (
            <span style={{ color: T.success }}>{counts.actionable} actionable</span>
          )}
          {counts.forming > 0 && (
            <span style={{ color: T.warning }}>{counts.forming} forming</span>
          )}
          {counts.filtered > 0 && (
            <span style={{ color: T.fgTertiary }}>{counts.filtered} filtered</span>
          )}
        </div>
        <div
          className="ml-auto rounded-lg px-3 py-1.5 flex-shrink-0"
          style={{ fontSize: 10, color: T.fgTertiary, background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
        >
          Per-candle scan · deterministic rules
        </div>
      </div>

      {/* ── Card grid ── */}
      <div className="flex-1 overflow-y-auto p-5">
        {sorted.length === 0 ? (
          <div className="flex items-center justify-center h-40" style={{ color: T.fgTertiary, fontSize: 13 }}>
            No symbols in watchlist — add symbols to see trendline analysis
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 16,
            }}
          >
            {sorted.map(sym => (
              <TrendlineCard key={sym.ticker} sym={sym} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
