// src/flow-trade/v2/StockDetail.jsx
// §6.2 — Stock details / AI analysis — single-symbol annotated read
import { useState } from 'react'
import { ArrowLeft, CheckCircle2, Bell, ExternalLink } from 'lucide-react'
import { T, ConvictionMeter, FeedHealthBadge, LevelChips, ScoreBreakdown, DirectionChip } from './ui.jsx'
import { MOCK_WATCHLIST, NVDA_FINDINGS, NVDA_SCORE_BREAKDOWN } from './mock.js'

// ── Annotated chart ───────────────────────────────────────────────────────────
// Static SVG mock for the preview. In production this would be a real candle
// renderer using the Alpaca bars data. Markers numbered 1–5 match FindingItems.
function AnnotatedChart({ hoveredFinding, onHoverMarker }) {
  const W = 560, H = 220
  // Mock OHLC data — 20 candles, price range ~860–920
  const candles = [
    { o:880,h:884,l:877,c:882 }, { o:882,h:886,l:880,c:884 },
    { o:884,h:887,l:881,c:883 }, { o:883,h:885,l:878,c:879 },
    { o:879,h:882,l:875,c:877 }, { o:877,h:879,l:870,c:872 }, // trendline sweep (marker 1)
    { o:872,h:874,l:862,c:864 }, // equal-lows swept (marker 2)
    { o:864,h:870,l:863,c:869 }, // reversal begins
    { o:869,h:875,l:868,c:874 }, // BOS candle (marker 3)
    { o:874,h:877,l:871,c:876 }, // FVG mitigation (marker 4)
    { o:876,h:879,l:874,c:878 }, { o:878,h:882,l:876,c:881 },
    { o:881,h:884,l:879,c:883 }, { o:883,h:886,l:881,c:885 },
    { o:885,h:889,l:883,c:887 }, { o:887,h:891,l:885,c:889 },
    { o:889,h:893,l:887,c:891 }, { o:891,h:895,l:889,c:894 },
    { o:894,h:898,l:892,c:896 }, { o:896,h:900,l:894,c:898 },
  ]
  const priceMin = 858, priceMax = 922
  const range = priceMax - priceMin
  const px = x => 28 + (x / candles.length) * (W - 36)
  const py = p => H - 20 - ((p - priceMin) / range) * (H - 40)
  const bw = (W - 36) / candles.length * 0.7

  // Marker positions for the 5 findings
  const markerCandles = [5, 6, 8, 9, 9] // candle indices
  const markerPrices  = [870, 862, 869, 876, 865] // approximate price for marker y

  const levelLines = [
    { price: 875.40, label: 'Entry', color: T.fgSecondary, dash: '4 2' },
    { price: 862.10, label: 'Stop',  color: T.danger,      dash: '4 2' },
    { price: 918.20, label: 'Target',color: T.success,     dash: '4 2' },
  ]

  return (
    <div
      className="rounded-lg overflow-hidden relative"
      style={{ background: T.bgTertiary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', height: 220 }}>
        {/* Grid lines */}
        {[860,870,880,890,900,910].map(p => (
          <g key={p}>
            <line x1={22} y1={py(p)} x2={W-6} y2={py(p)} stroke="rgba(255,255,255,0.05)" strokeWidth="0.5" />
            <text x={18} y={py(p)+3} fontSize="7" fill="rgba(255,255,255,0.25)" textAnchor="end">{p}</text>
          </g>
        ))}

        {/* Trendline */}
        <line
          x1={px(0)} y1={py(886)}
          x2={px(9)} y2={py(869)}
          stroke={T.trendline} strokeWidth="1" strokeDasharray="3 2" opacity={0.7}
        />

        {/* Level lines */}
        {levelLines.map(({ price, label, color, dash }) => (
          <g key={label}>
            <line x1={22} y1={py(price)} x2={W-6} y2={py(price)} stroke={color} strokeWidth="0.75" strokeDasharray={dash} opacity={0.7} />
            <text x={W-4} y={py(price)+3} fontSize="7.5" fill={color} opacity={0.8} textAnchor="end">{label}</text>
          </g>
        ))}

        {/* FVG zone fill (marker 4 area) */}
        <rect x={px(9)} y={py(874)} width={px(11)-px(9)} height={py(871)-py(874)} fill={T.fvg} />

        {/* Candles */}
        {candles.map((c, i) => {
          const bullish = c.c >= c.o
          const color = bullish ? T.long : T.short
          const cx = px(i + 0.5) - bw/2
          return (
            <g key={i}>
              <line x1={cx + bw/2} y1={py(c.h)} x2={cx + bw/2} y2={py(c.l)} stroke={color} strokeWidth="0.7" strokeOpacity={0.7} />
              <rect
                x={cx} y={py(Math.max(c.o, c.c))} width={bw}
                height={Math.max(1, Math.abs(py(c.o) - py(c.c)))}
                fill={color} fillOpacity={bullish ? 0.75 : 0.85}
                stroke={color} strokeWidth="0.4" strokeOpacity={0.5}
              />
            </g>
          )
        })}

        {/* Numbered markers */}
        {markerCandles.map((ci, idx) => {
          const mx = px(ci + 0.5)
          const my = py(markerPrices[idx]) - 14
          const active = hoveredFinding === idx + 1
          return (
            <g
              key={idx}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => onHoverMarker(idx + 1)}
              onMouseLeave={() => onHoverMarker(null)}
            >
              <circle cx={mx} cy={my} r="9" fill={active ? T.conviction : 'rgba(251,191,36,0.25)'} stroke={T.conviction} strokeWidth={active ? 1.5 : 0.75} />
              <text x={mx} y={my+3.5} fontSize="8" fill={active ? '#000' : T.conviction} fontWeight="600" textAnchor="middle">{idx + 1}</text>
            </g>
          )
        })}

        {/* Current price dot */}
        <circle cx={px(19.5)} cy={py(898)} r="3" fill={T.long} />
      </svg>
    </div>
  )
}

// ── Finding item ──────────────────────────────────────────────────────────────
function FindingItem({ finding, hovered, onHover }) {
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
          fontSize: 9, fontWeight: 600, background: active ? T.conviction : 'rgba(251,191,36,0.18)',
          color: active ? '#000' : T.conviction, border: `0.5px solid ${T.conviction}`,
        }}
      >
        {finding.id}
      </span>
      <div className="min-w-0">
        <div style={{ fontSize: 12, fontWeight: 500, color: T.fgSecondary, marginBottom: 2 }}>{finding.label}</div>
        <div style={{ fontSize: 11, color: T.fgTertiary, lineHeight: 1.55 }}>{finding.detail}</div>
      </div>
    </div>
  )
}

// ── Stock detail ──────────────────────────────────────────────────────────────
export function StockDetail({ ticker = 'NVDA', onBack }) {
  const sym     = MOCK_WATCHLIST.find(s => s.ticker === ticker) ?? MOCK_WATCHLIST[0]
  const [expert, setExpert]     = useState(false)
  const [hovered, setHovered]   = useState(null)
  const [approved, setApproved] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  const isLong = sym.direction === 'long'
  const dirColor = isLong ? T.long : T.short

  return (
    <div className="flex flex-col">
      {/* Header */}
      <div
        className="flex items-start gap-4 px-5 py-4 flex-shrink-0 flex-wrap"
        style={{ borderBottom: `0.5px solid ${T.borderDefault}` }}
      >
        <button
          onClick={onBack}
          className="flex items-center gap-1 transition-colors duration-120 mt-0.5"
          style={{ fontSize: 12, color: T.fgTertiary }}
          onMouseEnter={e => e.currentTarget.style.color = T.fgSecondary}
          onMouseLeave={e => e.currentTarget.style.color = T.fgTertiary}
        >
          <ArrowLeft size={13} /> Back
        </button>

        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span style={{ fontSize: 22, fontWeight: 500, color: T.fgPrimary, fontFamily: 'monospace' }}>{sym.ticker}</span>
            <DirectionChip direction={sym.direction} size="lg" />
            {sym.protocol && (
              <span style={{ fontSize: 12, color: T.fgTertiary }}>
                Protocol {sym.protocol} · {sym.protocolLabel}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <ConvictionMeter value={sym.conviction} size="lg" />
            <FeedHealthBadge status={sym.feedAgreement} />
            <span
              className="inline-flex items-center gap-1 rounded-full"
              style={{ fontSize: 9, fontWeight: 500, padding: '2px 7px', background: 'rgba(255,255,255,0.05)', border: `0.5px solid ${T.borderDefault}`, color: sym.consistent ? T.success : T.warning }}
            >
              {sym.consistent ? <CheckCircle2 size={9} /> : null}
              {sym.consistent ? 'Consistent' : 'Inconsistent runs'}
            </span>
          </div>
        </div>

        {/* Plain ↔ Expert toggle */}
        <div className="ml-auto flex items-center gap-1 rounded-lg overflow-hidden" style={{ border: `0.5px solid ${T.borderDefault}` }}>
          {['Plain', 'Expert'].map(mode => {
            const active = (mode === 'Expert') === expert
            return (
              <button
                key={mode}
                onClick={() => setExpert(mode === 'Expert')}
                className="px-3 py-1.5 transition-colors duration-120"
                style={{ fontSize: 11, fontWeight: active ? 500 : 400, color: active ? T.fgPrimary : T.fgTertiary, background: active ? 'rgba(255,255,255,0.07)' : 'transparent' }}
              >
                {mode}
              </button>
            )
          })}
        </div>
      </div>

      {/* Body — two-column layout: left scrolls with page, right is sticky */}
      <div className="flex flex-1 min-h-0 p-5 gap-5 overflow-y-auto">

        {/* Left — chart + findings + track record + actions */}
        <div className="flex-1 min-w-0 space-y-5">
          {/* Annotated chart */}
          <AnnotatedChart hoveredFinding={hovered} onHoverMarker={setHovered} />

          {/* Findings list */}
          <div>
            <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
              {expert ? 'Confluence analysis — hover a marker to highlight on chart' : 'What the AI found — hover an item to see it on the chart'}
            </div>
            {NVDA_FINDINGS.map(f => (
              <FindingItem key={f.id} finding={f} hovered={hovered} onHover={setHovered} />
            ))}
          </div>

          {/* Track record */}
          <div
            className="rounded-lg p-4"
            style={{ background: 'rgba(251,191,36,0.06)', border: `0.5px solid rgba(251,191,36,0.18)` }}
          >
            <div style={{ fontSize: 11, color: 'rgba(251,191,36,0.8)', lineHeight: 1.55 }}>
              <span style={{ fontWeight: 500 }}>Protocol B at 5/5</span> has hit target in{' '}
              <span style={{ fontFamily: 'monospace', fontWeight: 500 }}>2/3</span>{' '}
              historical trades (67%). Expectancy +1.4R.
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 flex-wrap">
            {!approved && !dismissed ? (
              <>
                <button
                  onClick={() => setApproved(true)}
                  className="flex items-center gap-1.5 rounded-lg px-4 py-2.5 transition-all duration-120"
                  style={{
                    fontSize: 13, fontWeight: 500,
                    color: T.long, background: 'rgba(45,212,191,0.12)',
                    border: `0.5px solid rgba(45,212,191,0.30)`,
                    boxShadow: '0 0 12px rgba(45,212,191,0.10)',
                  }}
                >
                  <CheckCircle2 size={14} /> Approve →
                </button>
                <button
                  onClick={() => setDismissed(true)}
                  className="rounded-lg px-4 py-2.5 transition-all duration-120"
                  style={{ fontSize: 13, fontWeight: 400, color: T.fgTertiary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
                >
                  Dismiss
                </button>
                <button
                  className="flex items-center gap-1.5 rounded-lg px-3 py-2.5 transition-all duration-120"
                  style={{ fontSize: 13, fontWeight: 400, color: T.fgTertiary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
                >
                  <Bell size={13} /> Set alert
                </button>
                <button
                  className="flex items-center gap-1.5 rounded-lg px-3 py-2.5 transition-all duration-120 ml-auto"
                  style={{ fontSize: 13, fontWeight: 400, color: T.fgTertiary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
                >
                  <ExternalLink size={13} /> Open in Risk
                </button>
              </>
            ) : approved ? (
              <div className="flex items-center gap-2 rounded-lg px-4 py-2.5" style={{ background: 'rgba(45,212,191,0.08)', border: `0.5px solid rgba(45,212,191,0.22)` }}>
                <CheckCircle2 size={14} style={{ color: T.success }} />
                <span style={{ fontSize: 13, color: T.success }}>Approved — order will be placed at next scan</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg px-4 py-2.5" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
                <span style={{ fontSize: 13, color: T.fgTertiary }}>Dismissed</span>
              </div>
            )}
          </div>
        </div>

        {/* Right panel — execution levels (money cards) + score breakdown */}
        <div
          className="flex-shrink-0"
          style={{
            width: 260,
            position: 'sticky',
            top: 0,
            alignSelf: 'flex-start',
          }}
        >
          {/* Execution levels — 2×2 money card grid */}
          <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
            Execution levels
          </div>
          <div className="grid grid-cols-2 gap-2 mb-4">
            {[
              { label: 'Entry',  value: sym.entry  ? `$${sym.entry.toFixed(2)}`  : '—', color: T.fgPrimary },
              { label: 'Stop',   value: sym.stop   ? `$${sym.stop.toFixed(2)}`   : '—', color: T.danger },
              { label: 'Target', value: sym.target ? `$${sym.target.toFixed(2)}` : '—', color: T.success },
              { label: 'R/R',    value: sym.rr     ? `${sym.rr}:1`               : '—', color: T.conviction },
            ].map(({ label, value, color }) => (
              <div
                key={label}
                className="rounded-lg p-3 flex flex-col gap-1.5"
                style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
              >
                <span style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
                <span style={{ fontSize: 18, fontWeight: 500, fontFamily: 'monospace', color }}>{value}</span>
              </div>
            ))}
          </div>

          {/* Score breakdown */}
          <div
            className="rounded-lg p-4"
            style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
          >
            <ScoreBreakdown conditions={NVDA_SCORE_BREAKDOWN} />
          </div>
        </div>
      </div>
    </div>
  )
}
