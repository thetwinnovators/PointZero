// src/flow-trade/v2/StockDetail.jsx
// §6.2 — Stock detail — real data wired from useV2()
import { useState, useMemo, useEffect, useRef } from 'react'
import { ArrowLeft, CheckCircle2, Bell } from 'lucide-react'
import { T, useT, ConvictionMeter, FeedHealthBadge, DirectionChip, ScoreBreakdown } from './ui.jsx'
import { useV2 } from './FlowTradeV2Context.jsx'
import { detectTrendline, detectCandlePattern, buildConfluence } from './TrendlineAnalysis.jsx'
import { computeLiveRead, triggerLevels, READ_TONE } from './liveRead.js'

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtScanned(iso) {
  if (!iso) return null
  const d = new Date(iso)
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
}

// ── Annotated chart — real OHLC bars from Alpaca ─────────────────────────────
function AnnotatedChart({ candles = [], entry, stop, target, findings = [], hovered, onHover }) {
  const T = useT()
  const W = 560, H = 220

  if (!candles.length) {
    return (
      <div
        className="rounded-lg flex items-center justify-center"
        style={{ height: 220, background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
      >
        <span style={{ fontSize: 12, color: T.fgTertiary }}>No bar data available yet</span>
      </div>
    )
  }

  // Include entry/stop/target in range so level lines never clip outside the chart
  const levels = [entry, stop, target].filter(v => v != null)
  const lo  = Math.min(...candles.map(c => c.l), ...levels)
  const hi  = Math.max(...candles.map(c => c.h), ...levels)
  const pad = (hi - lo) * 0.15   // slightly more padding when levels extend the range
  const priceMin = lo - pad
  const priceMax = hi + pad
  const range    = priceMax - priceMin || 1

  const px = i  => 28 + ((i + 0.5) / candles.length) * (W - 36)
  const py = p  => H - 20 - ((p - priceMin) / range) * (H - 40)
  const bw = (W - 36) / candles.length * 0.68

  // 5 evenly-spaced price labels
  const gridPrices = Array.from({ length: 5 }, (_, i) => {
    const raw = priceMin + (range / 5) * (i + 0.5)
    return Math.round(raw * 100) / 100
  })

  const levelLines = [
    entry  != null && { price: entry,  label: 'Entry',  color: T.fgSecondary, dash: '4 2' },
    stop   != null && { price: stop,   label: 'Stop',   color: T.danger,      dash: '4 2' },
    target != null && { price: target, label: 'Target', color: T.success,     dash: '4 2' },
  ].filter(Boolean)

  const last = candles[candles.length - 1]

  return (
    <div
      className="rounded-lg overflow-hidden relative"
      style={{ background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', height: 220 }}>
        {/* Grid */}
        {gridPrices.map(p => (
          <g key={p}>
            <line x1={22} y1={py(p)} x2={W - 6} y2={py(p)} stroke="rgba(255,255,255,0.05)" strokeWidth="0.5" />
            <text x={18} y={py(p) + 3} fontSize="8.5" fill={T.fgPrimary} textAnchor="end">{p}</text>
          </g>
        ))}

        {/* Level lines + labels + optional finding badges */}
        {levelLines.map(({ price, label, color, dash }) => {
          const y = py(price)
          const labelW = label.length * 6 + 10
          const labelX = W - 6
          const finding = findings.find(f => f.priceLabel === label.toLowerCase())
          const isHov   = finding && hovered === finding.id
          // Badge sits between the dashed line and the label pill
          const BADGE_X = labelX - labelW - 18
          return (
            <g key={label}>
              {/* Dashed level line — ends before badge (if present) */}
              <line
                x1={22} y1={y}
                x2={finding ? BADGE_X - 13 : labelX - labelW - 4} y2={y}
                stroke={color}
                strokeWidth={isHov ? 1.2 : 0.75}
                strokeDasharray={dash}
                opacity={isHov ? 1 : 0.7}
              />

              {/* Numbered badge — shown when a finding maps to this level */}
              {finding && (
                <g
                  style={{ cursor: 'default' }}
                  onMouseEnter={() => onHover?.(finding.id)}
                  onMouseLeave={() => onHover?.(null)}
                >
                  <circle
                    cx={BADGE_X} cy={y} r={9}
                    fill={isHov ? T.conviction : 'rgba(251,191,36,0.18)'}
                    stroke={T.conviction}
                    strokeWidth={isHov ? 1 : 0.75}
                  />
                  <text
                    x={BADGE_X} y={y + 3.5}
                    fontSize="9" fontWeight="700"
                    fill={isHov ? '#000' : T.conviction}
                    textAnchor="middle"
                    style={{ pointerEvents: 'none' }}
                  >{finding.id}</text>
                </g>
              )}

              {/* Label pill with opaque background so candles don't bleed through */}
              <rect
                x={labelX - labelW} y={y - 8}
                width={labelW} height={13}
                rx={3}
                fill="rgba(9,10,13,0.82)"
                stroke={color} strokeWidth="0.5" strokeOpacity={isHov ? 1 : 0.55}
              />
              <text
                x={labelX - labelW / 2} y={y + 3.5}
                fontSize="9" fontWeight="500"
                fill={color}
                textAnchor="middle"
                style={{ letterSpacing: '0.02em' }}
              >{label}</text>
            </g>
          )
        })}

        {/* Candles */}
        {candles.map((c, i) => {
          const bullish = c.c >= c.o
          const color   = bullish ? T.long : T.short
          const cx      = px(i) - bw / 2
          return (
            <g key={i}>
              <line
                x1={cx + bw / 2} y1={py(c.h)}
                x2={cx + bw / 2} y2={py(c.l)}
                stroke={color} strokeWidth="0.7" strokeOpacity={0.7}
              />
              <rect
                x={cx}
                y={py(Math.max(c.o, c.c))}
                width={bw}
                height={Math.max(1, Math.abs(py(c.o) - py(c.c)))}
                fill={color}
                fillOpacity={bullish ? 0.75 : 0.85}
                stroke={color}
                strokeWidth="0.4"
                strokeOpacity={0.5}
              />
            </g>
          )
        })}

        {/* Current price dot */}
        {last && (
          <circle
            cx={px(candles.length - 1)}
            cy={py(last.c)}
            r="3"
            fill={last.c >= last.o ? T.long : T.short}
          />
        )}
      </svg>
    </div>
  )
}

// ── TradingView live chart ────────────────────────────────────────────────────
function TradingViewChart({ symbol }) {
  const containerRef = useRef(null)
  const idRef = useRef(`tv_${symbol}_${Math.random().toString(36).slice(2, 6)}`)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    while (container.firstChild) container.removeChild(container.firstChild)
    const el = document.createElement('div')
    el.id = idRef.current
    container.appendChild(el)

    function createWidget() {
      if (typeof window.TradingView === 'undefined') return
      new window.TradingView.widget({
        container_id: el.id,
        symbol:        symbol,
        interval:      '5',
        timezone:      'America/New_York',
        theme:         'dark',
        style:         '1',
        locale:        'en',
        width:         '100%',
        height:        380,
        allow_symbol_change: false,
        save_image:    false,
        hide_top_toolbar: false,
      })
    }

    if (typeof window.TradingView !== 'undefined') {
      createWidget()
    } else {
      // Load tv.js once; subsequent calls reuse the cached global.
      const existing = document.querySelector('script[src*="tradingview"]')
      if (existing) {
        existing.addEventListener('load', createWidget)
      } else {
        const s = document.createElement('script')
        s.src = 'https://s3.tradingview.com/tv.js'
        s.onload = createWidget
        document.head.appendChild(s)
      }
    }

    return () => { container.innerHTML = '' }
  }, [symbol])

  return (
    <div
      ref={containerRef}
      className="rounded-lg overflow-hidden"
      style={{ height: 380, background: '#0d0f14', border: '0.5px solid rgba(255,255,255,0.07)' }}
    />
  )
}

// ── Finding item ──────────────────────────────────────────────────────────────
function FindingItem({ finding, hovered, onHover }) {
  const T = useT()
  const active = hovered === finding.id
  return (
    <div
      className="flex gap-3 p-3 rounded-lg cursor-default transition-colors duration-120"
      style={{
        background: active ? 'rgba(251,191,36,0.07)' : 'transparent',
        border: `0.5px solid ${active ? 'rgba(251,191,36,0.22)' : T.borderDefault}`,
        marginBottom: 6,
      }}
      onMouseEnter={() => onHover(finding.id)}
      onMouseLeave={() => onHover(null)}
    >
      <span
        className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
        style={{
          fontSize: 9, fontWeight: 600,
          background: active ? T.conviction : 'rgba(251,191,36,0.18)',
          color: active ? '#000' : T.conviction,
          border: `0.5px solid ${T.conviction}`,
        }}
      >
        {finding.id}
      </span>
      <div className="min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary, marginBottom: 2 }}>{finding.label}</div>
        <div style={{ fontSize: 12, color: T.fgTertiary, lineHeight: 1.55 }}>{finding.detail}</div>
      </div>
    </div>
  )
}

// ── Compact trendline analysis panel (sidebar) ────────────────────────────────
function TrendlinePanel({ sym }) {
  const T          = useT()
  const trendline  = useMemo(() => detectTrendline(sym.candles),     [sym.candles])
  const candle     = useMemo(() => detectCandlePattern(sym.candles), [sym.candles])
  const confluence = useMemo(() => buildConfluence(sym),             [sym])

  const tlLine = trendline.dir === 'NONE'
    ? 'None detected'
    : `${trendline.dir} · ${trendline.type} · ${trendline.anchors}anc · ${trendline.touches}tch`

  const rows = [
    { label: 'Trendline',  value: tlLine },
    { label: 'Confluence', value: confluence },
    { label: 'Candle',     value: candle },
  ]

  return (
    <div>
      <div
        style={{
          fontSize: 10, fontWeight: 600, color: T.fgTertiary,
          textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
        }}
      >
        Trendline Analysis
      </div>
      {sym.structure && (
        <p style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.45, marginBottom: 10 }}>
          {sym.structure}
        </p>
      )}
      <div className="flex flex-col gap-2.5">
        {rows.map(({ label, value }) => (
          <div key={label} className="flex flex-col gap-0.5">
            <span style={{ fontSize: 9, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              {label}
            </span>
            <span style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.4 }}>{value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── StockDetail ───────────────────────────────────────────────────────────────
export function StockDetail({ ticker = 'AAPL', onBack }) {
  const T = useT()
  const { watchlist, placeOrder } = useV2()
  const sym = watchlist.find(s => s.ticker === ticker)

  const [expert,     setExpert]     = useState(false)
  const [chartView,  setChartView]  = useState('live') // 'signal' | 'live'
  const [hovered,    setHovered]    = useState(null)
  const [orderState, setOrderState] = useState('idle')  // idle | placing | done
  const [dismissed,  setDismissed]  = useState(false)
  const [qty,        setQty]        = useState(1)

  // Not yet in context — loading state
  if (!sym) {
    return (
      <div className="flex flex-col items-center justify-center flex-1 gap-3 p-10">
        <span style={{ fontSize: 13, color: T.fgTertiary }}>Loading {ticker}…</span>
        <button
          onClick={onBack}
          style={{ fontSize: 12, color: T.fgTertiary, background: 'none', border: 'none', cursor: 'pointer' }}
        >
          ← Back
        </button>
      </div>
    )
  }

  const isLong = sym.direction === 'long'

  // Trigger, risk and reward — shared derivation (see liveRead.js). The entry
  // zone is a band around the trigger bar's close and which END is the trigger
  // depends on side, so this must never be re-derived per component.
  const { trigger, risk: riskPS, reward: rewardPS } = triggerLevels(sym)

  // Derive findings from signal data — up to 3 items, each mapped to a chart level
  const findings = [
    sym.structure && {
      id: 1,
      label: sym.protocolLabel || 'Setup trigger',
      detail: sym.structure,
      priceLabel: 'entry',
    },
    sym.stop != null && {
      id: 2,
      label: 'Risk level',
      detail: [
        `Stop at $${sym.stop.toFixed(2)} — thesis is invalidated if price closes ${isLong ? 'below' : 'above'} this.`,
        riskPS != null ? ` Risk: $${riskPS.toFixed(2)}/share.` : '',
      ].join(''),
      priceLabel: 'stop',
    },
    sym.target != null && {
      id: 3,
      label: 'Profit target',
      detail: [
        `Target $${sym.target.toFixed(2)}`,
        sym.rr != null ? ` · ${sym.rr}:1 R/R` : '',
        riskPS != null && rewardPS != null
          ? ` · $${rewardPS.toFixed(2)} reward vs $${riskPS.toFixed(2)} risk.`
          : '.',
      ].join(''),
      priceLabel: 'target',
    },
  ].filter(Boolean)

  // Live read: the action, re-derived from the current price (liveRead.js).
  const aiRec = computeLiveRead(sym)

  // "Why you should buy/sell" — plain-language reasoning derived from signal data
  const whyPoints = (() => {
    if (!sym.direction || sym.entry == null) return []
    const pts = []
    // 1. The setup, in plain words
    if (sym.setupType === 'vwap_reclaim') {
      pts.push(isLong
        ? `${sym.ticker} spent several bars below VWAP — the day's average price weighted by volume — then pushed back above it. That flip is a classic sign buyers have taken back control.`
        : `${sym.ticker} lost VWAP — the day's volume-weighted average price — and held below it, a sign sellers are in control of the session.`)
    } else if (sym.setupType === 'momentum_breakout') {
      pts.push(isLong
        ? `${sym.ticker} broke above its recent trading range. Momentum traders pile into these breaks, which can fuel the move further.`
        : `${sym.ticker} broke below its recent trading range. When a floor like that snaps, momentum sellers tend to push the price lower.`)
    } else if (sym.setupType === 'orb') {
      pts.push(`${sym.ticker} broke out of its opening range — the first hour's high and low often set the direction for the rest of the day.`)
    } else if (sym.structure) {
      pts.push(sym.structure)
    }
    // 2. Volume conviction (parsed from the rationale when present)
    const volMatch = (sym.structure || '').match(/volume ([\d.]+)×/)
    if (volMatch) {
      pts.push(`The move came on ${volMatch[1]}× normal volume — real participation behind it, not a quiet drift that fades.`)
    }
    // 3. The risk math
    if (riskPS != null && rewardPS != null && riskPS > 0) {
      pts.push(`The risk is defined before entry: lose $${riskPS.toFixed(2)}/share if the stop is hit, make $${rewardPS.toFixed(2)}/share at the target — risking $1 to make $${(rewardPS / riskPS).toFixed(2)}.`)
    }
    // 4. Scoring context — pattern-confirmation score (the real ≥4 entry gate)
    if (sym.conviction >= 4) {
      pts.push(`The setup scored ${sym.conviction} of 5 on the pattern-confirmation checklist, clearing the ≥4 threshold required before a real order is placed.`)
    }
    return pts
  })()

  // Next Steps — generated from signal data
  const nextSteps = sym.entry != null ? [
    {
      n: 1, title: 'Confirm the Entry',
      body: `Place a ${sym.direction === 'short' ? 'short sell' : 'market or limit'} order to ${sym.direction === 'short' ? 'sell' : 'buy'} ${sym.ticker}${
        sym.entryZoneHigh && sym.entryZoneHigh !== sym.entry
          ? ` between $${sym.entry.toFixed(2)} and $${sym.entryZoneHigh.toFixed(2)}`
          : ` at $${sym.entry.toFixed(2)}`
      }.`,
    },
    {
      n: 2, title: 'Set Stop Loss',
      body: sym.stop != null
        ? `Immediately set a stop loss at $${sym.stop.toFixed(2)} to protect your capital if price ${sym.direction === 'short' ? 'rises above' : 'falls below'} this level.`
        : 'Set a stop loss below the nearest support level.',
    },
    {
      n: 3, title: 'Determine Take Profit',
      body: sym.target != null
        ? `Set a take-profit order at $${sym.target.toFixed(2)} to lock in gains if price reaches this level.`
        : 'Set a take-profit at the next resistance level.',
    },
    {
      n: 4, title: 'Monitor Volume and Price Action',
      body: 'Keep an eye on volume and price action around these levels to confirm trend continuation or reversal.',
    },
    {
      n: 5, title: 'Risk Management',
      body: 'Ensure risk per trade is no more than 1–2% of total trading capital, based on the stop distance from entry.',
    },
  ] : []

  // Score conditions — the daemon's real 5-criterion pattern-confirmation
  // checklist, straight from the signal row ("✓ ..." / "✗ ..." strings).
  // Null on legacy signals or when no signal is live — the panel then hides
  // rather than fabricating a checklist.
  const conditions = Array.isArray(sym.confirmationReasons) && sym.confirmationReasons.length > 0
    ? sym.confirmationReasons.map(r => ({
        label: r.replace(/^[✓✗]\s*/, ''),
        met:   r.startsWith('✓'),
      }))
    : null

  async function handleApprove() {
    if (!sym.signalId || !placeOrder || orderState !== 'idle') return
    setOrderState('placing')
    try {
      await placeOrder(sym.signalId, qty)
      setOrderState('done')
    } catch {
      setOrderState('idle')
    }
  }

  const approved = orderState === 'done'
  const canApprove = !!sym.signalId && !approved && !dismissed && orderState === 'idle'

  return (
    <div className="flex flex-col flex-1 min-h-0">

      {/* ── Header — single 52px row ── */}
      <div
        className="flex items-center gap-3 px-5 flex-shrink-0 flex-wrap"
        style={{ height: 52, borderBottom: `0.5px solid ${T.borderDefault}` }}
      >
        <button
          onClick={onBack}
          className="flex items-center gap-1 transition-colors duration-120 flex-shrink-0"
          style={{ fontSize: 12, color: T.fgSecondary, background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          onMouseEnter={e => e.currentTarget.style.color = T.fgPrimary}
          onMouseLeave={e => e.currentTarget.style.color = T.fgSecondary}
        >
          <ArrowLeft size={13} /> Back
        </button>

        <span style={{ color: T.borderDefault, fontSize: 14, flexShrink: 0 }}>|</span>

        <span style={{ fontSize: 18, fontWeight: 600, color: T.fgPrimary, fontFamily: 'monospace', flexShrink: 0 }}>
          {sym.ticker}
        </span>
        <DirectionChip direction={sym.direction} size="lg" />

        {sym.protocolLabel && (
          <span style={{ fontSize: 12, color: T.fgTertiary, flexShrink: 0 }}>{sym.protocolLabel}</span>
        )}

        {sym.conviction != null && (
          <>
            <span style={{ color: T.borderDefault, fontSize: 12, flexShrink: 0 }}>·</span>
            <ConvictionMeter value={sym.conviction} />
          </>
        )}
        <FeedHealthBadge status={sym.feedAgreement} />

        <span
          className="inline-flex items-center gap-1 rounded-full flex-shrink-0"
          style={{
            fontSize: 9, fontWeight: 500, padding: '2px 7px',
            background: 'rgba(255,255,255,0.05)', border: `0.5px solid ${T.borderDefault}`,
            color: sym.consistent ? T.success : T.warning,
          }}
        >
          {sym.consistent ? <CheckCircle2 size={9} /> : null}
          {sym.consistent ? 'Consistent' : 'Inconsistent'}
        </span>

        {/* Last scanned timestamp */}
        {sym.firedAt && (
          <span style={{ fontSize: 11, color: T.fgTertiary, marginLeft: 4, flexShrink: 0 }}>
            Last scanned {fmtScanned(sym.firedAt)}
          </span>
        )}

        {/* Plain ↔ Expert toggle */}
        <div className="ml-auto flex items-center gap-0 rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
          {['Plain', 'Expert'].map(mode => {
            const active = (mode === 'Expert') === expert
            return (
              <button
                key={mode}
                onClick={() => setExpert(mode === 'Expert')}
                className="px-3 py-1.5 transition-colors duration-120"
                style={{
                  fontSize: 11, fontWeight: active ? 500 : 400,
                  color: active ? T.fgPrimary : T.fgTertiary,
                  background: active ? 'rgba(255,255,255,0.07)' : 'transparent',
                  border: 'none', cursor: 'pointer',
                }}
              >
                {mode}
              </button>
            )
          })}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex flex-1 min-h-0 p-5 gap-5 overflow-y-auto">

        {/* Left — chart + findings + info + actions */}
        <div className="flex-1 min-w-0 space-y-5">

          {/* Chart — toggle between annotated signal view and live TradingView */}
          <div>
            {/* Toggle pill */}
            <div className="flex items-center justify-end mb-2">
              <div className="flex rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
                {[{ id: 'signal', label: 'Signal' }, { id: 'live', label: 'Live' }].map(({ id, label }) => {
                  const active = chartView === id
                  return (
                    <button
                      key={id}
                      onClick={() => setChartView(id)}
                      style={{
                        fontSize: 11, fontWeight: active ? 500 : 400, padding: '4px 12px',
                        color: active ? T.fgPrimary : T.fgTertiary,
                        background: active ? 'rgba(255,255,255,0.07)' : 'transparent',
                        border: 'none', cursor: 'pointer',
                      }}
                    >{label}</button>
                  )
                })}
              </div>
            </div>

            {chartView === 'signal' ? (
              <AnnotatedChart
                candles={sym.candles ?? []}
                entry={sym.entry}
                stop={sym.stop}
                target={sym.target}
                findings={findings}
                hovered={hovered}
                onHover={setHovered}
              />
            ) : (
              <TradingViewChart symbol={sym.ticker} />
            )}
          </div>

          {/* ── Execution Levels — horizontal 4-box bar ── */}
          {(sym.entry != null || sym.stop != null || sym.target != null) && (
            <div className="grid grid-cols-4 gap-2">
              {[
                {
                  label: 'Entry Zone',
                  value: sym.entry != null ? `$${sym.entry.toFixed(2)}` : '—',
                  sub:   sym.entryZoneHigh && sym.entryZoneHigh !== sym.entry
                           ? `– $${sym.entryZoneHigh.toFixed(2)}`
                           : null,
                  color: T.fgPrimary,
                },
                {
                  label: 'Stop Loss',
                  value: sym.stop   != null ? `$${sym.stop.toFixed(2)}`   : '—',
                  sub:   riskPS != null ? `$${riskPS.toFixed(2)} max risk / share` : null,
                  color: T.danger,
                },
                {
                  label: 'Target',
                  value: sym.target != null ? `$${sym.target.toFixed(2)}` : '—',
                  sub:   'Take profit level',
                  color: T.success,
                },
                {
                  label: 'R/R Ratio',
                  value: sym.rr != null ? `${sym.rr}:1` : '—',
                  sub:   'Reward vs risk',
                  color: T.conviction,
                },
              ].map(({ label, value, sub, color }) => (
                <div
                  key={label}
                  className="rounded-lg p-3 flex flex-col gap-1"
                  style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
                >
                  <span style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
                  <span style={{ fontSize: 20, fontWeight: 600, fontFamily: 'monospace', color, lineHeight: 1.2 }}>{value}</span>
                  {sub && <span style={{ fontSize: 10, color: T.fgTertiary }}>{sub}</span>}
                </div>
              ))}
            </div>
          )}

          {/* ── Live read: the action, re-derived from the current price ── */}
          {aiRec && (() => {
            const tone = READ_TONE[aiRec.verdict] ?? READ_TONE.wait
            return (
              <div
                className="flex items-start gap-2.5 rounded-lg p-4"
                style={{ background: tone.bg, border: `0.5px solid ${tone.br}` }}
              >
                <span style={{ fontSize: 14, flexShrink: 0, marginTop: 1 }}>{tone.icon}</span>
                <div className="flex flex-col gap-1 min-w-0">
                  <span style={{ fontSize: 13, fontWeight: 600, color: tone.fg, lineHeight: 1.5 }}>{aiRec.headline}</span>
                  <span style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.6 }}>{aiRec.detail}</span>
                </div>
              </div>
            )
          })()}

          {/* ── Why you should buy / sell ── */}
          {whyPoints.length > 0 && (
            <div
              className="rounded-lg"
              style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
            >
              <div
                className="px-4 py-2.5 flex items-center gap-2"
                style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
              >
                <span style={{ fontSize: 10, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Why you should {isLong ? 'buy' : 'sell'}
                </span>
              </div>
              <div className="px-4 py-3 space-y-2.5">
                {whyPoints.map((pt, i) => (
                  <div key={i} className="flex gap-2.5">
                    <span
                      className="w-1 h-1 rounded-full flex-shrink-0"
                      style={{ background: isLong ? T.long : T.short, marginTop: 7 }}
                    />
                    <span style={{ fontSize: 13, color: T.fgSecondary, lineHeight: 1.55 }}>{pt}</span>
                  </div>
                ))}
              </div>
            </div>
          )}


          {/* ── Next Steps ── */}
          {nextSteps.length > 0 && (
            <div
              className="rounded-lg"
              style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
            >
              <div
                className="px-4 py-2.5 flex items-center gap-2"
                style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
              >
                <span style={{ fontSize: 10, fontWeight: 600, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em' }}>→ Next Steps</span>
              </div>
              <div className="px-4 py-3 space-y-3">
                {nextSteps.map(step => (
                  <div key={step.n} className="flex gap-3">
                    <span
                      className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center"
                      style={{ fontSize: 10, fontWeight: 600, background: 'rgba(255,255,255,0.07)', color: T.fgTertiary, marginTop: 1 }}
                    >{step.n}</span>
                    <div className="min-w-0">
                      <span style={{ fontSize: 13, fontWeight: 600, color: T.fgSecondary }}>{step.title}</span>
                      <span style={{ fontSize: 13, color: T.fgTertiary }}>: {step.body}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* Right — findings + trendline analysis + score breakdown (sticky) */}
        <div
          className="flex-shrink-0 flex flex-col gap-3"
          style={{ width: 240, position: 'sticky', top: 0, alignSelf: 'flex-start' }}
        >
          {/* ── Findings — hover to highlight on chart ── */}
          {findings.length > 0 && (
            <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
              <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
                {expert ? 'Signal rationale' : 'What the engine found'}
              </div>
              {findings.map(f => (
                <FindingItem key={f.id} finding={f} hovered={hovered} onHover={setHovered} />
              ))}
            </div>
          )}

          <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
            <TrendlinePanel sym={sym} />
          </div>
          {conditions && (
            <div className="rounded-lg p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
              <ScoreBreakdown conditions={conditions} />
            </div>
          )}
        </div>
      </div>

      {/* ── Pinned actions footer ── */}
      <div
        className="flex items-center gap-2 flex-wrap px-5 py-3 flex-shrink-0"
        style={{ borderTop: `0.5px solid ${T.borderDefault}`, background: T.bgPrimary }}
      >
        {!approved && !dismissed ? (
          <>
            {/* Qty stepper */}
            <div
              className="flex items-center rounded-lg overflow-hidden flex-shrink-0"
              style={{ border: `0.5px solid ${T.borderDefault}`, background: T.bgSecondary }}
            >
              <button
                onClick={() => setQty(q => Math.max(1, q - 1))}
                disabled={qty <= 1}
                className="flex items-center justify-center transition-colors duration-120"
                style={{ width: 30, height: 36, fontSize: 16, fontWeight: 400, color: qty <= 1 ? T.fgTertiary : T.fgSecondary, background: 'transparent', border: 'none', cursor: qty <= 1 ? 'default' : 'pointer' }}
              >−</button>
              <span style={{ minWidth: 36, textAlign: 'center', fontSize: 13, fontFamily: 'monospace', color: T.fgPrimary, fontWeight: 500 }}>{qty}</span>
              <button
                onClick={() => setQty(q => q + 1)}
                className="flex items-center justify-center transition-colors duration-120"
                style={{ width: 30, height: 36, fontSize: 16, fontWeight: 400, color: T.fgSecondary, background: 'transparent', border: 'none', cursor: 'pointer' }}
              >+</button>
            </div>
            <span style={{ fontSize: 11, color: T.fgTertiary }}>shares</span>

            <button
              onClick={handleApprove}
              disabled={!canApprove}
              className="flex items-center gap-1.5 rounded-lg px-4 py-2.5 transition-all duration-120"
              style={{
                fontSize: 13, fontWeight: 500, cursor: canApprove ? 'pointer' : 'not-allowed',
                color: T.long,
                background: 'rgba(45,212,191,0.12)',
                border: '0.5px solid rgba(45,212,191,0.30)',
                boxShadow: '0 0 12px rgba(45,212,191,0.10)',
                opacity: canApprove ? 1 : 0.45,
              }}
            >
              <CheckCircle2 size={14} />
              {orderState === 'placing' ? 'Placing…' : `${sym.direction === 'short' ? 'Sell' : 'Buy'} ${qty} →`}
            </button>
            <button
              onClick={() => setDismissed(true)}
              className="rounded-lg px-4 py-2.5 transition-all duration-120"
              style={{ fontSize: 13, fontWeight: 400, color: T.fgTertiary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, cursor: 'pointer' }}
            >
              Dismiss
            </button>
            <button
              className="flex items-center gap-1.5 rounded-lg px-3 py-2.5 transition-all duration-120"
              style={{ fontSize: 13, fontWeight: 400, color: T.fgTertiary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, cursor: 'pointer' }}
            >
              <Bell size={13} /> Set alert
            </button>
          </>
        ) : approved ? (
          <div
            className="flex items-center gap-2 rounded-lg px-4 py-2.5"
            style={{ background: 'rgba(45,212,191,0.08)', border: '0.5px solid rgba(45,212,191,0.22)' }}
          >
            <CheckCircle2 size={14} style={{ color: T.success }} />
            <span style={{ fontSize: 13, color: T.success }}>Limit bracket order submitted — awaiting fill</span>
          </div>
        ) : (
          <div
            className="flex items-center gap-2 rounded-lg px-4 py-2.5"
            style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
          >
            <span style={{ fontSize: 13, color: T.fgTertiary }}>Dismissed</span>
          </div>
        )}
      </div>
    </div>
  )
}
