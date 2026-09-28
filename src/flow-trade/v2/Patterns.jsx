// src/flow-trade/v2/Patterns.jsx
// Candlestick pattern library + OHLC sandbox — adapted from the user's
// standalone "Candlestick Suite" prototype, restyled to the FlowAgent design
// system and fused with the LIVE evidence loop: every textbook card also
// shows the pattern's real record (confidence, W/L, net R) from the ledger.
// Patterns gate every strategy's trades; ledger-proven ones (confidence ≥ 55,
// n ≥ 5) can also trigger directly via Pattern Rejection (Plan B) — the cards say so.
import { useEffect, useMemo, useState } from 'react'
import { Search, X } from 'lucide-react'
import { T, useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'

// ── Textbook library (user-authored content; ids = engine pattern types) ─────
// sampleOHLC arrays are illustrative shapes, oldest → newest.
export const PATTERN_LIBRARY = [
  { id: 'marubozu_bull', title: 'Bullish Marubozu', bias: 'bullish', candles: 1,
    description: 'A long green candle with zero wicks — relentless buying from open to close.',
    bullets: ['Open equals the Low, Close equals the High', 'No shadows on either end', 'Absolute buyer dominance through the bar'],
    sample: [{ o: 80, h: 140, l: 80, c: 140 }] },
  { id: 'marubozu_bear', title: 'Bearish Marubozu', bias: 'bearish', candles: 1,
    description: 'A long red candle with no wicks — total seller control throughout the bar.',
    bullets: ['Open equals the High, Close equals the Low', 'Absence of shadows shows intense sell pressure', 'Aggressive bearish continuation or breakout'],
    sample: [{ o: 140, h: 140, l: 80, c: 80 }] },
  { id: 'doji', title: 'Classic Doji', bias: 'neutral', candles: 1,
    description: 'Indecision — open and close nearly identical with wicks both sides.',
    bullets: ['Open ≈ Close', 'Balance between buyers and sellers', 'Needs the next candle to pick a direction'],
    sample: [{ o: 100, h: 125, l: 75, c: 100 }] },
  { id: 'hammer', title: 'Hammer', bias: 'bullish', candles: 1,
    description: 'Small body near the top, long lower wick — lower prices rejected.',
    bullets: ['After a down-move or at support', 'Lower wick ≥ 2× the body', 'Buyers absorbed the sell pressure'],
    sample: [{ o: 120, h: 122, l: 80, c: 118 }] },
  { id: 'hanging_man', title: 'Hanging Man', bias: 'bearish', candles: 1,
    description: 'Hammer shape at the TOP of an up-move — a warning, not a welcome.',
    bullets: ['Appears after an uptrend or at resistance', 'Long lower wick shows sudden heavy selling intraday', 'Buyers recovered, but grip is weakening'],
    sample: [{ o: 130, h: 132, l: 90, c: 128 }] },
  { id: 'shooting_star', title: 'Shooting Star', bias: 'bearish', candles: 1,
    description: 'Long upper wick, small body near the low — rally rejected at resistance.',
    bullets: ['After an up-move or at resistance', 'Upper wick ≥ 2× the body', 'Sellers took control after buyers exhausted'],
    sample: [{ o: 100, h: 145, l: 98, c: 103 }] },
  { id: 'inverted_hammer', title: 'Inverted Hammer', bias: 'bullish', candles: 1,
    description: 'Star shape IN a down-move — buying interest awakening.',
    bullets: ['At the bottom of a downtrend or support', 'Upper wick ≥ 2× the body', 'Bulls probed higher; late pullback, but interest is real'],
    sample: [{ o: 90, h: 135, l: 88, c: 96 }] },
  { id: 'dragonfly_doji', title: 'Dragonfly Doji', bias: 'bullish', candles: 1,
    description: 'Doji with all lower wick — sellers rejected completely.',
    bullets: ['Open, Close and High nearly identical', 'Long lower wick = severe rejection of lower prices', 'Strong reversal signal at key support'],
    sample: [{ o: 120, h: 121, l: 70, c: 120 }] },
  { id: 'gravestone_doji', title: 'Gravestone Doji', bias: 'bearish', candles: 1,
    description: 'Doji with all upper wick — the rally died where it started.',
    bullets: ['Open, Close and Low nearly identical', 'Long upper wick = failed bullish push', 'Potent bearish signal near resistance'],
    sample: [{ o: 80, h: 130, l: 79, c: 80 }] },
  { id: 'spinning_top', title: 'Spinning Top', bias: 'neutral', candles: 1,
    description: 'Small body, wicks both sides — a stalemate bar.',
    bullets: ['Small real body centred between wicks', 'Roughly equal upper and lower shadows', 'Consolidation or trend deceleration'],
    sample: [{ o: 100, h: 130, l: 70, c: 104 }] },
  { id: 'tweezer_top', title: 'Tweezer Top', bias: 'bearish', candles: 2,
    description: 'Two bars hit the same high — a ceiling held twice.',
    bullets: ['First bar bullish, second bearish', 'Highs match almost perfectly', 'Bulls failed the same level twice'],
    sample: [{ o: 90, h: 130, l: 88, c: 125 }, { o: 125, h: 130, l: 85, c: 92 }] },
  { id: 'tweezer_bottom', title: 'Tweezer Bottom', bias: 'bullish', candles: 2,
    description: 'Two bars find the same floor — support held twice.',
    bullets: ['First bar bearish, second bullish', 'Lows align, forming a hard floor', 'Sellers failed to break lower twice'],
    sample: [{ o: 125, h: 127, l: 80, c: 88 }, { o: 88, h: 122, l: 80, c: 120 }] },
  { id: 'bullish_harami', title: 'Bullish Harami', bias: 'bullish', candles: 2,
    description: 'A small green body held inside the prior large red body.',
    bullets: ['First bar is a large red candle', 'Second body fits entirely inside the first', 'Downward momentum decelerating'],
    sample: [{ o: 130, h: 132, l: 90, c: 92 }, { o: 100, h: 110, l: 98, c: 108 }] },
  { id: 'bearish_harami', title: 'Bearish Harami', bias: 'bearish', candles: 2,
    description: 'A small red body contained inside the prior large green body.',
    bullets: ['First bar is a strong green candle', 'Second is a small red body inside it', 'Upward momentum stalling'],
    sample: [{ o: 90, h: 132, l: 88, c: 130 }, { o: 120, h: 122, l: 100, c: 102 }] },
  { id: 'bullish_kicker', title: 'Bullish Kicker', bias: 'bullish', candles: 2,
    description: 'Price gaps up from a red bar into a strong green marubozu — violent sentiment flip.',
    bullets: ['First bar red', 'Second gaps above the first bar’s open and surges', 'One of the most forceful reversals'],
    sample: [{ o: 90, h: 90, l: 60, c: 60 }, { o: 100, h: 130, l: 100, c: 130 }] },
  { id: 'bearish_kicker', title: 'Bearish Kicker', bias: 'bearish', candles: 2,
    description: 'Price gaps down from a green bar into a strong red marubozu.',
    bullets: ['First bar a strong green candle', 'Second gaps sharply down and keeps falling', 'Violent trend reversal signal'],
    sample: [{ o: 100, h: 130, l: 100, c: 130 }, { o: 90, h: 90, l: 60, c: 60 }] },
  { id: 'piercing_line', title: 'Piercing Line', bias: 'bullish', candles: 2,
    description: 'Green bar opens below the red bar’s close and closes past its midpoint.',
    bullets: ['First bar long red', 'Second opens lower, closes above 50% of bar 1’s body', 'Aggressive dip-buying'],
    sample: [{ o: 130, h: 132, l: 90, c: 92 }, { o: 85, h: 118, l: 82, c: 115 }] },
  { id: 'dark_cloud_cover', title: 'Dark Cloud Cover', bias: 'bearish', candles: 2,
    description: 'Red bar opens above the green bar’s close and closes deep into its body.',
    bullets: ['First bar strong green', 'Second opens higher, plunges past the midpoint', 'Bears overwhelming bulls at the highs'],
    sample: [{ o: 90, h: 130, l: 88, c: 128 }, { o: 135, h: 138, l: 102, c: 105 }] },
  { id: 'on_neck', title: 'On Neck', bias: 'bearish', candles: 2,
    description: 'Weak bounce dying exactly at the prior low — bearish continuation.',
    bullets: ['First bar long red', 'Second opens lower, closes right at bar 1’s low', 'The rebound has no force'],
    sample: [{ o: 130, h: 132, l: 85, c: 90 }, { o: 80, h: 91, l: 78, c: 89 }] },
  { id: 'in_neck', title: 'In Neck', bias: 'bearish', candles: 2,
    description: 'Bounce pokes barely into the prior body — still bearish continuation.',
    bullets: ['First bar long red', 'Second closes just above bar 1’s close', 'Insufficient buying to reverse'],
    sample: [{ o: 130, h: 132, l: 85, c: 90 }, { o: 80, h: 93, l: 78, c: 92 }] },
  { id: 'matching_high', title: 'Matching High', bias: 'bearish', candles: 2,
    description: 'Two green bars close at the same level — a ceiling forming.',
    bullets: ['Both bars bullish', 'Closes align at the same high', 'Buyer exhaustion at resistance'],
    sample: [{ o: 90, h: 130, l: 88, c: 130 }, { o: 100, h: 130, l: 98, c: 130 }] },
  { id: 'matching_low', title: 'Matching Low', bias: 'bullish', candles: 2,
    description: 'Two red bars close at the same level — a floor forming.',
    bullets: ['Both bars red, in a down-move', 'Closes meet at the same support', 'A hard price floor being established'],
    sample: [{ o: 130, h: 132, l: 80, c: 80 }, { o: 110, h: 112, l: 80, c: 80 }] },
  { id: 'inside_bar_bull', title: 'Inside Bar (Bullish)', bias: 'bullish', candles: 2,
    description: 'Second bar contained inside the mother bar — a squeeze before an upside break.',
    bullets: ['Second bar’s high/low inside the first’s range', 'Volatility contraction', 'Break of the mother-bar high triggers longs'],
    sample: [{ o: 80, h: 140, l: 75, c: 135 }, { o: 100, h: 120, l: 95, c: 115 }] },
  { id: 'inside_bar_bear', title: 'Inside Bar (Bearish)', bias: 'bearish', candles: 2,
    description: 'Contraction inside a down-move — pause before continuation.',
    bullets: ['Second bar inside the mother-bar range', 'Market pause before continuation', 'Breakdown of the mother-bar low triggers shorts'],
    sample: [{ o: 135, h: 140, l: 75, c: 80 }, { o: 115, h: 120, l: 95, c: 100 }] },
  { id: 'bullish_engulfing', title: 'Bullish Engulfing', bias: 'bullish', candles: 2,
    description: 'A green body completely wraps the prior red body.',
    bullets: ['First bar red, second green', 'Second body engulfs the first entirely', 'Dramatic sentiment shift'],
    sample: [{ o: 110, h: 112, l: 98, c: 100 }, { o: 96, h: 125, l: 95, c: 122 }] },
  { id: 'bearish_engulfing', title: 'Bearish Engulfing', bias: 'bearish', candles: 2,
    description: 'A red body fully engulfs the prior green body.',
    bullets: ['First bar green, second red', 'Second body engulfs the first', 'Seller takeover after an up-move'],
    sample: [{ o: 100, h: 115, l: 98, c: 112 }, { o: 115, h: 117, l: 88, c: 90 }] },
  { id: 'three_white_soldiers', title: 'Three White Soldiers', bias: 'bullish', candles: 3,
    description: 'Three long green bars, each closing at a new high.',
    bullets: ['Three steady green candles, small wicks', 'Each opens inside the prior body, closes higher', 'Sustained buying pressure'],
    sample: [{ o: 80, h: 102, l: 78, c: 100 }, { o: 98, h: 122, l: 96, c: 120 }, { o: 118, h: 142, l: 116, c: 140 }] },
  { id: 'three_black_crows', title: 'Three Black Crows', bias: 'bearish', candles: 3,
    description: 'Three long red bars stepping lower — relentless selling.',
    bullets: ['Three consecutive long red candles', 'Each opens inside the prior body, closes lower', 'Continuous aggressive selling'],
    sample: [{ o: 140, h: 142, l: 118, c: 120 }, { o: 122, h: 124, l: 98, c: 100 }, { o: 102, h: 104, l: 78, c: 80 }] },
  { id: 'morning_star', title: 'Morning Star', bias: 'bullish', candles: 3,
    description: 'Big red bar, small star, then a green bar closing deep into bar 1.',
    bullets: ['Bar 1: large bearish candle', 'Bar 2: small indecision star below it', 'Bar 3: strong green close above bar 1’s midpoint'],
    sample: [{ o: 120, h: 122, l: 85, c: 88 }, { o: 80, h: 86, l: 75, c: 82 }, { o: 85, h: 118, l: 84, c: 115 }] },
  { id: 'evening_star', title: 'Evening Star', bias: 'bearish', candles: 3,
    description: 'Big green bar, small star above, then a deep red close.',
    bullets: ['Bar 1: large bullish candle', 'Bar 2: small body gapping above', 'Bar 3: strong red close deep into bar 1'],
    sample: [{ o: 80, h: 115, l: 78, c: 112 }, { o: 118, h: 124, l: 115, c: 120 }, { o: 116, h: 117, l: 82, c: 85 }] },
  { id: 'three_inside_up', title: 'Three Inside Up', bias: 'bullish', candles: 3,
    description: 'A bullish harami confirmed by a third bar breaking above bar 1.',
    bullets: ['Bars 1–2 form a bullish harami', 'Bar 3 closes above bar 1’s open', 'Confirmation for the harami reversal'],
    sample: [{ o: 130, h: 132, l: 80, c: 82 }, { o: 95, h: 110, l: 92, c: 108 }, { o: 109, h: 138, l: 107, c: 135 }] },
  { id: 'three_inside_down', title: 'Three Inside Down', bias: 'bearish', candles: 3,
    description: 'A bearish harami confirmed by a lower third close.',
    bullets: ['Bars 1–2 form a bearish harami', 'Bar 3 closes below bar 1’s low', 'Confirmation for shorts'],
    sample: [{ o: 80, h: 130, l: 78, c: 128 }, { o: 115, h: 118, l: 100, c: 102 }, { o: 102, h: 104, l: 72, c: 75 }] },
  { id: 'three_outside_up', title: 'Three Outside Up', bias: 'bullish', candles: 3,
    description: 'A bullish engulfing plus follow-through.',
    bullets: ['Bars 1–2 form a bullish engulfing', 'Bar 3 closes higher than bar 2', 'High-probability continuation'],
    sample: [{ o: 110, h: 112, l: 98, c: 100 }, { o: 96, h: 125, l: 95, c: 122 }, { o: 123, h: 140, l: 120, c: 138 }] },
  { id: 'three_outside_down', title: 'Three Outside Down', bias: 'bearish', candles: 3,
    description: 'A bearish engulfing plus follow-through lower.',
    bullets: ['Bars 1–2 form a bearish engulfing', 'Bar 3 closes lower than bar 2', 'High-probability reversal confirmation'],
    sample: [{ o: 100, h: 115, l: 98, c: 112 }, { o: 115, h: 117, l: 88, c: 90 }, { o: 89, h: 91, l: 68, c: 70 }] },
  { id: 'stick_sandwich', title: 'Stick Sandwich', bias: 'bullish', candles: 3,
    description: 'A green bar sandwiched between two red bars with identical closes.',
    bullets: ['Bars 1 and 3 red with matching closes', 'Middle bar green', 'Strong support at the identical floor'],
    sample: [{ o: 120, h: 122, l: 80, c: 80 }, { o: 82, h: 115, l: 82, c: 112 }, { o: 118, h: 120, l: 80, c: 80 }] },
]

const BIAS_STYLE = {
  bullish: { color: '#2dd4bf', bg: 'rgba(45,212,191,0.12)',  border: 'rgba(45,212,191,0.30)' },
  bearish: { color: '#fb7185', bg: 'rgba(251,113,133,0.12)', border: 'rgba(251,113,133,0.30)' },
  neutral: { color: '#fbbf24', bg: 'rgba(251,191,36,0.12)',  border: 'rgba(251,191,36,0.30)' },
}

// ── Candle renderer (SVG, from the user's prototype) ─────────────────────────
function CandleSVG({ ohlc, width = 200, height = 140 }) {
  const pad = 16
  let min = Infinity, max = -Infinity
  ohlc.forEach(c => { min = Math.min(min, c.l); max = Math.max(max, c.h) })
  const range = Math.max(max - min, 1)
  const slot = (width - pad * 2) / ohlc.length
  const cw = Math.min(slot - 10, 34)
  const y = p => height - pad - ((p - min) / range) * (height - pad * 2)
  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: '100%' }} preserveAspectRatio="xMidYMid meet">
      {ohlc.map((c, i) => {
        const x = pad + i * slot + (slot - cw) / 2
        const up = c.c >= c.o
        const col = up ? '#2dd4bf' : '#fb7185'
        const top = Math.min(y(c.o), y(c.c))
        const bh = Math.max(Math.abs(y(c.c) - y(c.o)), 2)
        return (
          <g key={i}>
            <line x1={x + cw / 2} y1={y(c.h)} x2={x + cw / 2} y2={y(c.l)} stroke={col} strokeWidth="2" />
            <rect x={x} y={top} width={cw} height={bh} fill={col} rx="2" />
          </g>
        )
      })}
    </svg>
  )
}

// ── Sandbox classifier — the ENGINE's single-candle ratios, exactly ──────────
// Same thresholds as candlePatternEngine.ts for the 1-candle subset:
//   doji family: body/range ≤ 0.10 (dragonfly = lower wick ≥ 60% of range with
//   upper ≤ 10%; gravestone mirrored) · marubozu: body ≥ 80% of range with
//   each wick ≤ 10% · spinning top: body 10–35% with both wicks ≥ body ·
//   pin shapes: wick ≥ 2× body. Multi-candle patterns need the bars around
//   them, which only the live engine sees.
function classifySandbox(o, h, l, c) {
  const body  = Math.abs(c - o)
  const range = Math.max(h - l, 0.01)
  const upper = h - Math.max(o, c)
  const lower = Math.min(o, c) - l
  const bodyR = body / range, upR = upper / range, loR = lower / range
  if (bodyR <= 0.10) {
    if (loR >= 0.60 && upR <= 0.10) return { name: 'Dragonfly Doji', bias: 'bullish', why: 'Lower wick ≥ 60% of the range, upper ≤ 10% — sellers pushed hard and were fully rejected.' }
    if (upR >= 0.60 && loR <= 0.10) return { name: 'Gravestone Doji', bias: 'bearish', why: 'Upper wick ≥ 60% of the range, lower ≤ 10% — the rally died where it started.' }
    return { name: 'Classic Doji', bias: 'neutral', why: 'Body ≤ 10% of range with wicks both sides — pure indecision.' }
  }
  if (lower >= body * 2 && upper < body * 0.5) return { name: 'Hammer shape', bias: 'bullish', why: 'Lower wick ≥ 2× body — lower prices rejected. Trend context decides hammer vs hanging man (the engine checks 6 bars back).' }
  if (upper >= body * 2 && lower < body * 0.5) return { name: 'Star shape', bias: 'bearish', why: 'Upper wick ≥ 2× body — higher prices rejected. Trend context decides shooting star vs inverted hammer.' }
  if (bodyR >= 0.80 && upR <= 0.10 && loR <= 0.10) return c >= o
    ? { name: 'Bullish Marubozu', bias: 'bullish', why: 'Body ≥ 80% of range, wicks ≤ 10% each — buyers held control the whole bar.' }
    : { name: 'Bearish Marubozu', bias: 'bearish', why: 'Body ≥ 80% of range, wicks ≤ 10% each — sellers held control the whole bar.' }
  if (bodyR > 0.10 && bodyR <= 0.35 && upper >= body && lower >= body)
    return { name: 'Spinning Top', bias: 'neutral', why: 'Body 10–35% of range with wicks ≥ body on both sides — a stalemate bar.' }
  return { name: 'Plain candle', bias: 'neutral', why: 'No single-candle pattern at these ratios.' }
}

function Slider({ label, value, onChange, accent }) {
  const T = useT()
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="flex justify-between" style={{ fontSize: 11, marginBottom: 4 }}>
        <span style={{ color: T.fgSecondary, fontWeight: 500 }}>{label}</span>
        <span style={{ fontFamily: 'monospace', color: accent, fontWeight: 600 }}>{value.toFixed(2)}</span>
      </div>
      <input type="range" min="10" max="190" value={value} onChange={e => onChange(Number(e.target.value))}
        style={{ width: '100%', accentColor: accent, cursor: 'pointer' }} />
    </div>
  )
}

export function Patterns() {
  const T = useT()
  const [search, setSearch] = useState('')
  const [bias, setBias]     = useState('all')
  const [count, setCount]   = useState('all')
  const [detail, setDetail] = useState(null)   // pattern object for the modal
  const [loop, setLoop]     = useState(null)   // live ledger (strategy-loop)

  // Sandbox OHLC
  const [sb, setSb] = useState({ o: 120, h: 122, l: 60, c: 118 })
  const setPart = (k, v) => setSb(prev => {
    const next = { ...prev, [k]: v }
    next.h = Math.max(next.h, next.o, next.c, next.l)
    next.l = Math.min(next.l, next.o, next.c, next.h)
    return next
  })
  const verdict = classifySandbox(sb.o, sb.h, sb.l, sb.c)
  const vStyle = BIAS_STYLE[verdict.bias]

  useEffect(() => {
    let alive = true
    flowTradeApi.getStrategyLoop().then(r => { if (alive) setLoop(r) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const ledgerByPattern = useMemo(() => {
    const m = {}
    for (const p of loop?.patterns ?? []) m[p.pattern] = p
    return m
  }, [loop])

  // Ranked by the live record, high to low: Plan B patterns first (they can
  // fire their own trades), then confidence (the learned composite the pattern
  // ledger also ranks by), then net R, then sample size. Before the ledger
  // loads, library order holds (stable sort).
  const filtered = PATTERN_LIBRARY.filter(p => {
    const q = search.toLowerCase()
    return (p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q))
      && (bias === 'all' || p.bias === bias)
      && (count === 'all' || String(p.candles) === count)
  }).sort((a, b) => {
    const la = ledgerByPattern[a.id], lb = ledgerByPattern[b.id]
    const dp = (lb?.planB ? 1 : 0) - (la?.planB ? 1 : 0)
    if (dp !== 0) return dp
    const dc = (lb?.confidence ?? -1) - (la?.confidence ?? -1)
    if (dc !== 0) return dc
    const dr = (lb?.netR ?? 0) - (la?.netR ?? 0)
    if (dr !== 0) return dr
    return (lb?.n ?? 0) - (la?.n ?? 0)
  })

  const LedgerStrip = ({ id }) => {
    const l = ledgerByPattern[id]
    if (!l) return <span style={{ fontSize: 10, color: T.fgTertiary }}>Ledger: loading…</span>
    const conf = l.confidence ?? 50
    const confCol = conf >= 60 ? '#2dd4bf' : conf <= 40 ? '#f87171' : T.fgSecondary
    return (
      <div className="flex items-center gap-2 flex-wrap" style={{ fontSize: 10.5, fontFamily: 'monospace' }}
        title="This pattern's LIVE record from the evidence loop — the same ledger that grants or withholds its confirmation credit.">
        <span style={{ color: confCol, fontWeight: 700 }}>{conf}%</span>
        <span style={{ color: T.fgTertiary }}>·</span>
        {l.n > 0 ? (
          <>
            <span style={{ color: '#2dd4bf' }}>{l.wins}W</span>
            <span style={{ color: T.fgTertiary }}>/</span>
            <span style={{ color: '#f87171' }}>{(l.losses ?? (l.n - l.wins))}L</span>
            <span style={{ color: T.fgTertiary }}>·</span>
            <span style={{ color: l.netR > 0 ? '#2dd4bf' : l.netR < 0 ? '#f87171' : T.fgTertiary }}>
              {l.netR >= 0 ? '+' : ''}{l.netR}R
            </span>
          </>
        ) : (
          <span style={{ color: T.fgTertiary }}>no resolved trades yet</span>
        )}
        {l.status === 'benched' && (
          <span style={{ color: '#f87171', fontWeight: 700, fontFamily: 'inherit', fontSize: 9 }}>BENCHED</span>
        )}
        {l.planB && (
          <span
            title="Cleared to trigger the Pattern Rejection strategy (Plan B) on its own: beats the system's learned baseline by the rule's margin, positive net R, enough samples, not benched. Capital is still gated — Plan B trades start as shadows."
            style={{ color: '#f472b6', fontWeight: 700, fontFamily: 'inherit', fontSize: 9 }}
          >
            PLAN B
          </span>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col p-5 gap-5">
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 500, color: T.fgPrimary, marginBottom: 2 }}>Candlestick patterns</h2>
        <p style={{ fontSize: 12, color: T.fgSecondary, maxWidth: 640, lineHeight: 1.6 }}>
          The textbook next to the ledger: every pattern the engine detects, what it looks like, what it means —
          and its live record from the evidence loop. Every pattern gates trades; a pattern that has <em>earned</em> its
          record can also trigger one directly via Pattern Rejection (Plan B), shadow-first like every strategy.
          {loop?.patternPrior && (
            <> The bar is relative, not fixed: beat the system's own learned baseline
              ({loop.patternPrior.confidence}%) by {loop.patternPrior.planBRule?.minConfidenceLift ?? 12} points
              — <strong style={{ color: T.fgPrimary }}>{loop.patternPrior.planBBar}% today</strong> — over at least
              {' '}{loop.patternPrior.planBRule?.minSample ?? 5} resolved trades with positive net R. It moves with the
              baseline, so a strong pattern still earns its shot when the system as a whole is struggling.</>
          )}
        </p>
      </div>

      {/* Filter bar */}
      <div className="glass-panel p-3 flex flex-wrap items-center gap-3" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
        <div className="relative" style={{ flex: '1 1 220px', maxWidth: 320 }}>
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: T.fgTertiary }} />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search patterns…"
            className="w-full rounded-lg outline-none"
            style={{ padding: '8px 12px 8px 32px', fontSize: 12, color: T.fgPrimary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }} />
        </div>
        <div className="flex items-center gap-1.5">
          {['all', 'bullish', 'bearish', 'neutral'].map(b => (
            <button key={b} onClick={() => setBias(b)}
              style={{
                fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 8, cursor: 'pointer',
                textTransform: 'capitalize',
                color: bias === b ? (b === 'all' ? '#0f172a' : BIAS_STYLE[b]?.color ?? '#0f172a') : T.fgTertiary,
                background: bias === b ? (b === 'all' ? '#2dd4bf' : BIAS_STYLE[b]?.bg) : 'transparent',
                border: `0.5px solid ${bias === b ? (BIAS_STYLE[b]?.border ?? 'rgba(45,212,191,0.5)') : T.borderDefault}`,
              }}>
              {b}
            </button>
          ))}
        </div>
        <select value={count} onChange={e => setCount(e.target.value)}
          style={{ fontSize: 11, color: T.fgSecondary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, borderRadius: 8, padding: '5px 8px' }}>
          <option value="all">Any length</option>
          <option value="1">1 candle</option>
          <option value="2">2 candles</option>
          <option value="3">3 candles</option>
        </select>
        <span style={{ fontSize: 11, color: T.fgTertiary, marginLeft: 'auto' }}>
          {filtered.length} of {PATTERN_LIBRARY.length} · ranked by live record
        </span>
      </div>

      {/* Library grid */}
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {filtered.map(p => {
          const bs = BIAS_STYLE[p.bias]
          return (
            <div key={p.id} className="glass-panel p-4 flex flex-col gap-3 cursor-pointer transition-[border-color] duration-150 hover:border-[rgba(255,255,255,0.18)]"
              onClick={() => setDetail(p)}>
              <div className="flex items-center justify-between">
                <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 7px', borderRadius: 999, color: bs.color, background: bs.bg, border: `0.5px solid ${bs.border}` }}>
                  {p.bias}
                </span>
                <span style={{ fontSize: 10, fontFamily: 'monospace', color: T.fgTertiary }}>{p.candles} candle{p.candles > 1 ? 's' : ''}</span>
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: T.fgPrimary, lineHeight: 1.2 }}>{p.title}</div>
              <div style={{ height: 110, background: 'rgba(0,0,0,0.25)', borderRadius: 10, border: `0.5px solid ${T.borderDefault}`, padding: 6 }}>
                <CandleSVG ohlc={p.sample} />
              </div>
              <LedgerStrip id={p.id} />
            </div>
          )
        })}
      </div>

      {/* Detail modal */}
      {detail && (() => {
        const bs = BIAS_STYLE[detail.bias]
        const l = ledgerByPattern[detail.id]
        return (
          <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
            onClick={() => setDetail(null)}>
            <div className="glass-panel" onClick={e => e.stopPropagation()}
              style={{ maxWidth: 620, width: '100%', padding: 24, position: 'relative', background: T.bgPrimary, border: `0.5px solid ${T.borderStrong ?? T.borderDefault}` }}>
              <button aria-label="Close" onClick={() => setDetail(null)} style={{ position: 'absolute', top: 14, right: 14, background: 'transparent', border: 'none', color: T.fgTertiary, cursor: 'pointer' }}>
                <X size={16} />
              </button>
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '2px 8px', borderRadius: 999, color: bs.color, background: bs.bg, border: `0.5px solid ${bs.border}` }}>
                {detail.bias} · {detail.candles} candle{detail.candles > 1 ? 's' : ''}
              </span>
              <h3 style={{ fontSize: 18, fontWeight: 600, color: T.fgPrimary, margin: '10px 0 4px' }}>{detail.title}</h3>
              <p style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.6, marginBottom: 14 }}>{detail.description}</p>
              <div className="flex gap-4 flex-wrap">
                <div style={{ flex: '1 1 220px', height: 170, background: 'rgba(0,0,0,0.25)', borderRadius: 12, border: `0.5px solid ${T.borderDefault}`, padding: 8 }}>
                  <CandleSVG ohlc={detail.sample} width={240} height={170} />
                </div>
                <div style={{ flex: '1 1 220px' }}>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.fgTertiary, marginBottom: 8 }}>Key characteristics</div>
                  <ul style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.7, paddingLeft: 16, margin: 0 }}>
                    {detail.bullets.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                </div>
              </div>
              <div style={{ marginTop: 16, padding: 12, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: `0.5px solid ${T.borderDefault}` }}>
                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.fgTertiary, marginBottom: 6 }}>Live record — evidence loop</div>
                <LedgerStrip id={detail.id} />
                <p style={{ fontSize: 11, color: T.fgSecondary, lineHeight: 1.6, margin: '8px 0 0' }}>
                  {l?.status === 'benched'
                    ? 'This pattern is currently benched: its record is negative at 10+ resolved trades, so it earns no confirmation credit until the rolling window recovers. It is still detected and recorded on every signal.'
                    : l?.planB
                      ? `This pattern has earned Plan B: it beats the system's learned baseline${loop?.patternPrior ? ` (${loop.patternPrior.confidence}%)` : ''} by the required margin on a positive record, so a confirmed read at a key level can fire its own trade through Pattern Rejection — shadow-first until that strategy earns promotion.`
                      : `An aligned read at a key level earns confirmation credit inside the 5-criteria gate, and this ledger record sets the confidence score. Clear ${loop?.patternPrior ? `${loop.patternPrior.planBBar}% (the learned baseline plus ${loop.patternPrior.planBRule?.minConfidenceLift ?? 12} points)` : 'the live Plan B bar'} over ${loop?.patternPrior?.planBRule?.minSample ?? 5}+ resolved trades with positive net R, and the pattern also unlocks Pattern Rejection (Plan B): a confirmed read at a key level can fire its own trade — shadow-first until the strategy earns promotion.`}
                </p>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Sandbox */}
      <div className="glass-panel p-5" style={{ boxShadow: 'inset 0 1px 0 var(--color-bg-glass-strong)' }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, color: T.fgPrimary, marginBottom: 2 }}>Candle sandbox</h3>
        <p style={{ fontSize: 12, color: T.fgSecondary, lineHeight: 1.6, marginBottom: 16, maxWidth: 560 }}>
          Build a candle with the OHLC sliders and see how the engine's single-candle ratios classify it —
          the exact thresholds the live detector uses (pin wicks ≥ 2× body, marubozu ≥ 80% body with ≤10% wicks,
          doji ≤ 10% body). Multi-candle patterns need the bars around them, which only the live engine sees.
        </p>
        <div className="flex gap-6 flex-wrap">
          <div style={{ flex: '1 1 260px', maxWidth: 380 }}>
            {[
              { k: 'o', label: 'Open',  accent: '#93c5fd' },
              { k: 'h', label: 'High',  accent: '#2dd4bf' },
              { k: 'l', label: 'Low',   accent: '#fb7185' },
              { k: 'c', label: 'Close', accent: '#93c5fd' },
            ].map(({ k, label, accent }) => (
              <Slider key={k} label={label} value={sb[k]} accent={accent} onChange={v => setPart(k, v)} />
            ))}
            <div className="flex gap-2 flex-wrap" style={{ marginTop: 4 }}>
              {[
                ['Hammer',    { o: 120, h: 122, l: 60, c: 118 }],
                ['Star',      { o: 80,  h: 140, l: 78, c: 82 }],
                ['Doji',      { o: 100, h: 130, l: 70, c: 100 }],
                ['Dragonfly', { o: 130, h: 131, l: 70, c: 130 }],
                ['Marubozu',  { o: 60,  h: 150, l: 60, c: 150 }],
              ].map(([name, preset]) => (
                <button key={name} onClick={() => setSb(preset)}
                  style={{ fontSize: 10.5, padding: '3px 9px', borderRadius: 8, cursor: 'pointer', color: T.fgSecondary, background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '3px 10px', borderRadius: 999, color: vStyle.color, background: vStyle.bg, border: `0.5px solid ${vStyle.border}` }}>
              {verdict.name}
            </span>
            <div style={{ width: 190, height: 190, background: 'rgba(0,0,0,0.25)', borderRadius: 12, border: `0.5px solid ${T.borderDefault}`, padding: 10 }}>
              <CandleSVG ohlc={[sb]} width={180} height={180} />
            </div>
            <div className="flex gap-3" style={{ fontSize: 10.5, fontFamily: 'monospace', color: T.fgSecondary }}>
              <span>body {Math.abs(sb.c - sb.o).toFixed(0)}</span>
              <span>↑wick {(sb.h - Math.max(sb.o, sb.c)).toFixed(0)}</span>
              <span>↓wick {(Math.min(sb.o, sb.c) - sb.l).toFixed(0)}</span>
            </div>
            <p style={{ fontSize: 11, color: T.fgSecondary, textAlign: 'center', lineHeight: 1.55, maxWidth: 260, margin: 0 }}>{verdict.why}</p>
          </div>
        </div>
      </div>
    </div>
  )
}
