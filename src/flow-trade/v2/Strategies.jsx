// src/flow-trade/v2/Strategies.jsx
// Education page. Strategy cards render from the daemon's machine-readable
// definitions (GET /flow-trade/strategy-defs) — the same objects the engine
// exports next to its rule code — so this page cannot drift from what the
// rules actually do. No fabricated win rates, no hand-maintained thresholds.
import { useState, useEffect } from 'react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'
import { useV2 } from './FlowTradeV2Context.jsx'
import { MonthlyGroup, ViewToggle } from './MonthlyLedger.jsx'

// ── Candle data (normalised 0-100 price scale) — illustrations only ────────────

const MB_CANDLES = [
  { o:52, h:57, l:50, c:54, vol:30 },
  { o:53, h:58, l:51, c:52, vol:28 },
  { o:51, h:56, l:49, c:53, vol:25 },
  { o:52, h:57, l:50, c:51, vol:22 },
  { o:50, h:55, l:48, c:52, vol:27 },
  { o:53, h:72, l:52, c:70, vol:82, trigger: true },
]

const VR_CANDLES = [
  { o:63, h:67, l:60, c:61, vol:30 },
  { o:60, h:64, l:57, c:58, vol:28 },
  { o:57, h:61, l:55, c:56, vol:25 },
  { o:55, h:72, l:54, c:70, vol:75, trigger: true },
  { o:69, h:74, l:67, c:72, vol:55 },
]

const ORB_CANDLES = [
  { o:55, h:63, l:53, c:58, vol:38, orb: true },
  { o:57, h:64, l:54, c:56, vol:35, orb: true },
  { o:55, h:63, l:53, c:60, vol:32, orb: true },
  { o:59, h:65, l:57, c:63, vol:30, orb: true },
  { o:63, h:82, l:62, c:80, vol:88, trigger: true },
  { o:79, h:84, l:77, c:82, vol:60 },
]

// ── Mini candlestick chart (SVG) ────────────────────────────────────────────────
function MiniChart({ candles, resistanceY, vwapY, orbHiY, orbLoY, orbBars = 4 }) {
  const W = 210, H = 104
  const padL = 4, padR = 16, padT = 12, padB = 24
  const chartH = H - padT - padB
  const chartW = W - padL - padR

  const allP = candles.flatMap(c => [c.h, c.l])
  const minP = Math.min(...allP) - 2
  const maxP = Math.max(...allP) + 5
  const span = maxP - minP

  const n = candles.length
  const cW = chartW / n
  const gap = cW * 0.18
  const bW = cW - gap * 2

  const py = p => padT + chartH * (1 - (p - minP) / span)
  const volMax = Math.max(...candles.map(c => c.vol))
  const pv = v => (padB - 6) * (v / volMax)

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 104, display: 'block' }}>
      {orbHiY != null && (
        <>
          <rect x={padL} y={py(orbHiY)} width={chartW * (orbBars / n)} height={py(orbLoY) - py(orbHiY)}
            fill="rgba(251,191,36,0.09)" stroke="rgba(251,191,36,0.30)" strokeWidth={0.75} strokeDasharray="3,2" />
          <text x={padL + 3} y={py(orbHiY) - 3} fontSize={6.5} fill="rgba(251,191,36,0.7)" fontFamily="monospace">ORB range</text>
          <line x1={padL + chartW * (orbBars / n)} y1={py(orbHiY)} x2={W - padR} y2={py(orbHiY)} stroke="rgba(251,191,36,0.35)" strokeWidth={0.5} strokeDasharray="3,2" />
          <line x1={padL + chartW * (orbBars / n)} y1={py(orbLoY)} x2={W - padR} y2={py(orbLoY)} stroke="rgba(251,191,36,0.35)" strokeWidth={0.5} strokeDasharray="3,2" />
        </>
      )}
      {resistanceY != null && (
        <>
          <line x1={padL} y1={py(resistanceY)} x2={W - padR} y2={py(resistanceY)} stroke="rgba(248,113,113,0.5)" strokeWidth={0.75} strokeDasharray="3,2" />
          <text x={W - padR + 2} y={py(resistanceY) + 3.5} fontSize={6.5} fill="rgba(248,113,113,0.75)" fontFamily="monospace">HI</text>
        </>
      )}
      {vwapY != null && (
        <>
          <line x1={padL} y1={py(vwapY)} x2={W - padR} y2={py(vwapY)} stroke="rgba(167,139,250,0.75)" strokeWidth={1} strokeDasharray="4,2" />
          <text x={W - padR + 2} y={py(vwapY) + 3.5} fontSize={6.5} fill="#a78bfa" fontFamily="monospace">V</text>
        </>
      )}
      {candles.map((c, i) => {
        const x = padL + i * cW + gap
        const bull = c.c >= c.o
        const col = c.trigger ? '#2dd4bf' : bull ? 'rgba(45,212,191,0.55)' : 'rgba(248,113,113,0.55)'
        const vh = pv(c.vol)
        return <rect key={`v${i}`} x={x} y={H - vh} width={bW} height={vh} fill={col} opacity={c.trigger ? 0.75 : 0.30} rx={0.5} />
      })}
      {candles.map((c, i) => {
        const x = padL + i * cW + gap
        const mx = x + bW / 2
        const bull = c.c >= c.o
        const col = c.trigger ? '#2dd4bf' : bull ? 'rgba(45,212,191,0.70)' : 'rgba(248,113,113,0.70)'
        const bTop = py(Math.max(c.o, c.c))
        const bBot = py(Math.min(c.o, c.c))
        const bH = Math.max(1.5, bBot - bTop)
        return (
          <g key={i}>
            {c.trigger && <rect x={x - 2} y={bTop - 3} width={bW + 4} height={bH + 6} rx={2} fill="rgba(45,212,191,0.10)" stroke="rgba(45,212,191,0.45)" strokeWidth={0.75} />}
            <line x1={mx} y1={py(c.h)} x2={mx} y2={py(c.l)} stroke={col} strokeWidth={0.9} />
            <rect x={x} y={bTop} width={bW} height={bH} fill={col} rx={0.75} />
          </g>
        )
      })}
    </svg>
  )
}

// ── Signal card anatomy ─────────────────────────────────────────────────────────
function Anatomy() {
  const T = useT()
  const parts = [
    { n:'1', label:'Setup badge',          desc:'Strategy name colour-coded by type. Orange = Breakout, Sky = VWAP, Purple = ORB.' },
    { n:'2', label:'Ticker + direction',   desc:'Symbol, LONG / SHORT chip (teal / coral), live price, and % change from open.' },
    { n:'3', label:'Signal rationale',     desc:'Plain-English reason the setup fired — volume multiple, key level broken, candle quality. Written by the rule that fired, not an LLM.' },
    { n:'4', label:'E / SL / TP / R:R',   desc:'Entry zone midpoint · Stop-loss · Take-profit target · Risk:reward ratio.' },
    { n:'5', label:'Confirmation dots',    desc:'0–5 pattern-confirmation score. Score ≥ 4 is required before autopilot places a real order; below 4 the signal runs paper-only. Position size comes from the risk engine (equity × risk %), not from this score.' },
    { n:'6', label:'Action',               desc:'Autopilot: fires automatically. Approval mode: confirm before the bracket reaches Alpaca.' },
  ]
  return (
    <div style={{ display:'flex', gap:32, alignItems:'flex-start', flexWrap:'wrap' }}>
      <div style={{ width:214, flexShrink:0, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:10, overflow:'hidden' }}>
        <div style={{ padding:'9px 12px 0', display:'flex', justifyContent:'space-between' }}>
          <span style={{ padding:'2px 7px', borderRadius:4, fontSize:10, fontWeight:600, background:'rgba(251,146,60,0.15)', color:'#fb923c' }}>BREAKOUT</span>
          <span style={{ padding:'2px 6px', borderRadius:4, fontSize:10, fontWeight:600, background:'rgba(217,70,239,0.12)', color:'#e879f9' }}>TOP PICK ★</span>
        </div>
        <div style={{ padding:'6px 12px 0', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
            <span style={{ fontSize:16, fontWeight:700, color:T.fgPrimary, fontFamily:'monospace' }}>NVDA</span>
            <span style={{ padding:'2px 6px', borderRadius:4, fontSize:10, fontWeight:600, background:'rgba(45,212,191,0.15)', color:'#2dd4bf' }}>LONG</span>
          </div>
          <div style={{ textAlign:'right' }}>
            <div style={{ fontSize:13, fontWeight:600, color:T.fgPrimary, fontFamily:'monospace' }}>$875.40</div>
            <div style={{ fontSize:10, color:'#2dd4bf' }}>+1.8%</div>
          </div>
        </div>
        <div style={{ padding:'3px 12px 6px' }}>
          <span style={{ fontSize:10, color:T.fgTertiary }}>NVIDIA Corporation</span>
        </div>
        <div style={{ padding:'6px 12px', fontSize:11, color:T.fgSecondary, lineHeight:1.45, borderTop:`0.5px solid ${T.borderDefault}`, borderBottom:`0.5px solid ${T.borderDefault}` }}>
          Bar closed above 5-bar high $871.20 on 2.1× avg volume. Clean body, no sweep.
        </div>
        <div style={{ padding:'4px 12px', borderBottom:`0.5px solid ${T.borderDefault}` }}>
          <svg viewBox="0 0 190 32" style={{ width:'100%', height:32 }}>
            {[3.5,3,4,3.5,3,7.5].map((h,i)=>(
              <rect key={i} x={i*32+1} y={32-h*4} width={28} height={h*4-1} fill={i===5?'#2dd4bf':'rgba(45,212,191,0.38)'} rx={1} />
            ))}
          </svg>
        </div>
        <div style={{ display:'flex', borderBottom:`0.5px solid ${T.borderDefault}` }}>
          {[['E','$875',T.fgPrimary],['SL','$862','#f87171'],['TP','$910','#2dd4bf'],['R:R','2.5×','#e879f9']].map(([k,v,c])=>(
            <div key={k} style={{ flex:1, padding:'6px 4px', textAlign:'center' }}>
              <div style={{ fontSize:9, color:T.fgTertiary, marginBottom:2 }}>{k}</div>
              <div style={{ fontSize:11, fontWeight:600, color:c, fontFamily:'monospace' }}>{v}</div>
            </div>
          ))}
        </div>
        <div style={{ padding:'7px 12px 9px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div style={{ display:'flex', gap:4 }}>
            {[1,2,3,4,5].map(d=>(
              <div key={d} style={{ width:8, height:8, borderRadius:'50%', background: d<=4 ? '#e879f9' : T.borderDefault }} />
            ))}
          </div>
          <span style={{ fontSize:10, padding:'2px 7px', borderRadius:4, background:'rgba(45,212,191,0.10)', color:'#2dd4bf', fontWeight:500 }}>Feed ✓</span>
        </div>
      </div>
      <div style={{ flex:1, minWidth:200 }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <tbody>
            {parts.map((p) => (
              <tr key={p.n} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                <td style={{ padding:'10px 12px 10px 0', width:32, verticalAlign:'top' }}>
                  <span style={{ fontSize:11, fontWeight:700, color:'#e879f9', fontFamily:'monospace' }}>{p.n}</span>
                </td>
                <td style={{ padding:'10px 12px 10px 0', width:140, verticalAlign:'top', fontSize:12, fontWeight:600, color:T.fgPrimary, whiteSpace:'nowrap' }}>{p.label}</td>
                <td style={{ padding:'10px 0', fontSize:12, color:T.fgSecondary, lineHeight:1.55 }}>{p.desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Nav sections ────────────────────────────────────────────────────────────────
const NAV = [
  { id: 'overview',     label: 'Overview' },
  { id: 'ai-pipeline',  label: 'Engine & AI advisor' },
  { id: 'filters',      label: 'Filters' },
  { id: 'strategies',   label: 'Strategies' },
  { id: 'entry-logic',  label: 'Entry examples' },
  { id: 'exits',        label: 'Exit management' },
  { id: 'signal-card',  label: 'Signal card' },
  { id: 'pattern-gate', label: 'Pattern gate' },
  { id: 'learning',     label: 'Learning' },
]

// ── Strategy-def presentation helpers ───────────────────────────────────────────

const STRAT_COLOR = {
  momentum_breakout:     '#fb923c',
  vwap_family:           '#38bdf8',
  orb:                   '#a78bfa',
  pullback_continuation: '#34d399',
  failed_breakout_fade:  '#fb7185',
  pattern_rejection:     '#f472b6',
}
const STRAT_BADGE = {
  momentum_breakout:     'BREAKOUT',
  vwap_family:           'VWAP',
  orb:                   'ORB',
  pullback_continuation: 'PULLBACK',
  failed_breakout_fade:  'FADE',
  pattern_rejection:     'PLAN B',
}

const REGIME_LABEL = {
  open_drive:           'open drive',
  trend_expansion:      'trend expansion',
  trend_pullback:       'trend pullback',
  range_mean_reversion: 'range / mean-reversion',
  no_trade_chop:        'chop (no trade)',
  news_distorted:       'news-distorted (no trade)',
}

// ── AI brief — the strategy-aware LLM advisor ──────────────────────────────────
// One button, one grounded read. The daemon hands the local LLM the complete
// live strategy state (all defs, verdicts, pattern ledger, session cells,
// qualification ladder, today's risk) and returns its brief. Advisory only —
// a bridge failure shows the error, never invented prose.
function AiBriefCard() {
  const T = useT()
  const [state, setState] = useState({ status: 'idle' }) // idle | loading | done | error

  const generate = async () => {
    setState({ status: 'loading' })
    try {
      const res = await flowTradeApi.generateAiBrief()
      setState({ status: 'done', brief: res })
    } catch (e) {
      setState({ status: 'error', error: String(e?.message ?? e) })
    }
  }

  return (
    <div style={{ marginTop:20, maxWidth:680, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:10, padding:'16px 18px' }}>
      <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
        <span style={{ fontSize:12, fontWeight:700, letterSpacing:'0.05em', textTransform:'uppercase', color:'#f9a8d4' }}>AI brief</span>
        <span style={{ fontSize:11, color:T.fgTertiary }}>
          The LLM reads the full live strategy state and reports. Advisory only — it cannot move a gate.
        </span>
        <button
          onClick={generate}
          disabled={state.status === 'loading'}
          style={{
            marginLeft:'auto', fontSize:11, fontWeight:600, padding:'5px 12px', borderRadius:7,
            border:`0.5px solid ${T.borderDefault}`, cursor: state.status === 'loading' ? 'wait' : 'pointer',
            background:'rgba(249,168,212,0.10)', color:'#f9a8d4',
          }}
        >
          {state.status === 'loading' ? 'Reading the ledgers…' : state.status === 'done' ? 'Regenerate' : 'Generate brief'}
        </button>
      </div>
      {state.status === 'done' && (
        <>
          <p style={{ fontSize:12.5, color:T.fgSecondary, lineHeight:1.7, margin:'12px 0 8px', whiteSpace:'pre-wrap' }}>{state.brief.text}</p>
          <div style={{ fontSize:10, color:T.fgTertiary }}>
            {state.brief.model} · {new Date(state.brief.generatedAt).toLocaleTimeString()} ·
            grounded on {state.brief.grounding?.defs ?? '?'} strategy defs, {state.brief.grounding?.patterns ?? '?'} pattern records, {state.brief.grounding?.sessions ?? '?'} session windows
          </div>
        </>
      )}
      {state.status === 'error' && (
        <p style={{ fontSize:12, color:'#f87171', margin:'12px 0 0' }}>
          AI bridge unavailable: {state.error}. The evidence tables below stay authoritative — the brief is garnish, never the source.
        </p>
      )}
    </div>
  )
}

function StrategyDefCard({ def, verdict }) {
  const T = useT()
  const color = STRAT_COLOR[def.id] ?? '#2dd4bf'
  const retired = verdict?.verdict === 'retired'
  const chip = verdict ? (VERDICT_CHIP[verdict.verdict] ?? null) : null
  return (
    <div
      title={retired ? verdict.reason : undefined}
      style={{ background:T.bgSecondary, border:`0.5px solid ${retired ? 'rgba(248,113,113,0.30)' : T.borderDefault}`, borderRadius:10, padding:'16px 18px', opacity: retired ? 0.55 : 1 }}
    >
      {/* Header */}
      <div style={{ display:'flex', alignItems:'baseline', gap:10, flexWrap:'wrap', marginBottom:6 }}>
        <span style={{ fontSize:10, fontWeight:700, letterSpacing:'0.07em', color }}>{STRAT_BADGE[def.id] ?? def.id.toUpperCase()}</span>
        <span style={{ fontSize:14, fontWeight:700, color:T.fgPrimary }}>{def.label}</span>
        {chip && (
          <span className="rounded px-1.5 py-0.5" style={{ fontSize:9, fontWeight:700, color:chip.color, background:chip.bg }}>
            {chip.label}
          </span>
        )}
        <span style={{ fontSize:10, fontFamily:'monospace', color:T.fgTertiary, marginLeft:'auto' }}>
          cooldown {def.cooldown_min}m · signal expires {def.expiry_min}m
        </span>
      </div>
      {/* Regimes */}
      <div style={{ display:'flex', gap:6, flexWrap:'wrap', marginBottom:10 }}>
        {(def.regimes ?? []).map(r => (
          <span key={r} style={{ fontSize:10, fontFamily:'monospace', padding:'2px 7px', borderRadius:4, background:'rgba(255,255,255,0.05)', border:`0.5px solid ${T.borderDefault}`, color:T.fgSecondary }}>
            {REGIME_LABEL[r] ?? r}
          </span>
        ))}
      </div>
      {def.regime_notes && (
        <div style={{ fontSize:11, color:T.fgTertiary, marginBottom:10, lineHeight:1.5 }}>{def.regime_notes}</div>
      )}
      {/* Entry conditions */}
      <div style={{ fontSize:9, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:6 }}>Entry — all must hold</div>
      <ul style={{ margin:'0 0 12px', padding:0, listStyle:'none' }}>
        {(def.entry?.all ?? []).map((c, i) => (
          <li key={i} style={{ display:'flex', gap:8, alignItems:'flex-start', marginBottom:5 }}>
            <span style={{ width:5, height:5, borderRadius:'50%', background:color, flexShrink:0, marginTop:6 }} />
            <span style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.55 }}>{c.desc}</span>
          </li>
        ))}
      </ul>
      {/* Stop / target / veto */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))', gap:'0.5px', background:T.borderDefault, borderRadius:6, overflow:'hidden' }}>
        {[
          ['Stop',   def.stop?.desc],
          ['Target', def.target?.desc],
          ['Veto',   (def.veto ?? []).map(v => v.desc).join(' · ') || '—'],
        ].map(([k, v]) => (
          <div key={k} style={{ background:T.bgPrimary, padding:'10px 12px' }}>
            <div style={{ fontSize:9, fontWeight:700, letterSpacing:'0.07em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:4 }}>{k}</div>
            <div style={{ fontSize:11.5, color:T.fgSecondary, lineHeight:1.55 }}>{v ?? '—'}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────────────────
// ── Evidence loop — strategy retirement verdicts + candlestick-pattern ledger ─
// "Only run a strategy that works; abandon the ones with a history of loss."
// Verdicts come live from the daemon (derived from the scorecard and the
// resolved-trade ledger, never stored as opinion). Hidden on older daemons.
const VERDICT_CHIP = {
  active_proven:  { label: 'Proven — real capital', color: '#2dd4bf', bg: 'rgba(45,212,191,0.10)' },
  active_proving: { label: 'Proving — shadows only', color: 'rgba(255,255,255,0.55)', bg: 'rgba(255,255,255,0.07)' },
  retired:        { label: 'Retired', color: '#f87171', bg: 'rgba(248,113,113,0.10)' },
}
const STRAT_LABEL = {
  failed_breakout_fade: 'Failed Breakout Fade', pullback_continuation: 'Pullback Continuation',
  momentum_breakout: 'Momentum Breakout', vwap_reclaim: 'VWAP Reclaim', vwap_failure: 'VWAP Failure',
  orb: 'Opening Range Breakout', pattern_rejection: 'Pattern Rejection (Plan B)',
}
// Which side of the tape each detected pattern argues for. Patterns GATE every
// strategy's trades (a long needs an aligned bullish pattern at a key level for
// confirmation credit, a short a bearish one) and, once ledger-proven, can also
// TRIGGER via Pattern Rejection. Doji is neutral (indecision — context decides).
const PATTERN_SIDE = {
  hammer: 'bullish', inverted_hammer: 'bullish', marubozu_bull: 'bullish', inside_bar_bull: 'bullish',
  bullish_engulfing: 'bullish', tweezer_bottom: 'bullish', morning_star: 'bullish', three_white_soldiers: 'bullish',
  bullish_kicker: 'bullish', piercing_line: 'bullish', bullish_harami: 'bullish', matching_low: 'bullish',
  three_inside_up: 'bullish', three_outside_up: 'bullish', stick_sandwich: 'bullish',
  shooting_star: 'bearish', marubozu_bear: 'bearish', inside_bar_bear: 'bearish',
  bearish_engulfing: 'bearish', tweezer_top: 'bearish', evening_star: 'bearish', three_black_crows: 'bearish',
  bearish_kicker: 'bearish', dark_cloud_cover: 'bearish', bearish_harami: 'bearish', matching_high: 'bearish',
  hanging_man: 'bearish', three_inside_down: 'bearish', three_outside_down: 'bearish', on_neck: 'bearish', in_neck: 'bearish',
  dragonfly_doji: 'bullish', gravestone_doji: 'bearish',
  doji: 'neutral', spinning_top: 'neutral',
}
const SESSION_LABEL = {
  open_drive: 'Open drive · 9:30–10:30 ET',
  morning:    'Morning · 10:30–12:00 ET',
  lunch:      'Lunch chop · 12:00–14:00 ET',
  afternoon:  'Afternoon · 14:00–15:00 ET',
  power_hour: 'Power hour · 15:00–16:00 ET',
}
const SIDE_STYLE = {
  bullish: { label: 'Bullish', color: '#2dd4bf' },
  bearish: { label: 'Bearish', color: '#fb7185' },
  neutral: { label: 'Neutral', color: 'rgba(255,255,255,0.45)' },
}
const fmtR = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`

/** Real vs shadow split of one row's record. The daemon reports the REAL
 *  subset, so shadows are the remainder — and a row with no resolved trades
 *  omits the real fields entirely, hence the fallbacks. One helper feeds both
 *  the SH W/L column and the hover proof, so the two can never disagree. */
function splitWL(row) {
  const losses     = row.losses ?? (row.n - row.wins)
  const realN      = row.realN ?? 0
  const realWins   = row.realWins ?? 0
  const realLosses = row.realLosses ?? 0
  const realNetR   = row.realNetR ?? 0
  return {
    losses, realN, realWins, realLosses, realNetR,
    shN:      row.n - realN,
    shWins:   row.wins - realWins,
    shLosses: losses - realLosses,
    shNetR:   (row.netR ?? 0) - realNetR,
  }
}

// Hover proof for a W/L cell: how much of the record is real fills vs shadows.
function wlTitle(row) {
  if (!row.n) return undefined
  const { realN, realWins, realLosses, realNetR, shN, shWins, shLosses, shNetR } = splitWL(row)
  const real = realN > 0
    ? `Real trades (credited to balance): ${realN} — ${realWins}W/${realLosses}L, ${fmtR(realNetR)}`
    : 'Real trades (credited to balance): none yet'
  const sh = shN > 0
    ? `Shadows (simulated, never credited): ${shN} — ${shWins}W/${shLosses}L, ${fmtR(shNetR)}`
    : 'Shadows: none'
  return `${real} · ${sh}. Both count toward verdicts; only real fills touch your P&L.`
}

function EvidenceLoopSection({ T, TH, TD, Sec }) {
  const [loop, setLoop] = useState(null)
  const [view, setView] = useState('table')
  const [monthly, setMonthly] = useState(null)
  const [monthlyErr, setMonthlyErr] = useState(null)

  useEffect(() => {
    let alive = true
    const load = () => flowTradeApi.getStrategyLoop()
      .then(r => { if (alive) setLoop(r) })
      .catch(() => { if (alive) setLoop(null) })
    load()
    const t = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(t) }
  }, [])

  // Fetched once, only when somebody asks for it. History does not move the
  // way the live verdicts do, so there is nothing here worth polling for.
  useEffect(() => {
    if (view !== 'monthly' || monthly) return
    let alive = true
    flowTradeApi.getStrategyLoopMonthly()
      .then(r => { if (alive) { setMonthly(r); setMonthlyErr(null) } })
      .catch(() => { if (alive) setMonthlyErr('This daemon does not serve the monthly ledger yet — restart it to pick up the new route.') })
    return () => { alive = false }
  }, [view, monthly])

  if (!loop) return null
  const strategies = [...(loop.strategies ?? [])].sort((a, b) =>
    ({ active_proven: 0, active_proving: 1, retired: 2 }[a.verdict] ?? 3) -
    ({ active_proven: 0, active_proving: 1, retired: 2 }[b.verdict] ?? 3))
  // Highest conviction first — proven earners on top, benched losers sink.
  const patterns = [...(loop.patterns ?? [])].sort((a, b) =>
    ((b.confidence ?? 50) - (a.confidence ?? 50)) || (b.n - a.n))

  const toggle = <ViewToggle T={T} value={view} onChange={setView} />

  // Shared between both views — the rules it states are true either way, and
  // two copies would be two things to keep in step.
  const intro = (
    <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
      Nothing keeps its place by default. A strategy with a proven losing record (25+ trades on the
      tradeable universe, profit factor below 0.70, nothing promoted) is <span style={{ color:'#f87171' }}>retired</span> —
      no signals, no shadows — until manually reinstated. Verdicts count only symbols the engine can still
      trade: retired-era history convicts nothing. Candlestick patterns earn or lose confirmation credit by their own ledger:
      a pattern that has lost money over 10+ resolved trades is benched (still measured, no credit) until its record recovers.
    </p>
  )

  if (view === 'monthly') {
    return (
      <Sec id="evidence-loop" title="Evidence loop" action={toggle}>
        {intro}
        <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:'0 0 20px', maxWidth:580 }}>
          The same three ledgers over time. Strategies are counted in money, because the rows behind them
          carry no risk column and so have no R; patterns and sessions are counted in R, exactly as their
          tables are. Each trade lands in the month it closed in, Eastern time.
        </p>

        {monthlyErr && (
          <p style={{ fontSize:12, color:'#fbbf24', lineHeight:1.6, margin:'0 0 20px', maxWidth:580 }}>{monthlyErr}</p>
        )}
        {!monthly && !monthlyErr && (
          <p style={{ fontSize:12, color:T.fgTertiary }}>Reading the history…</p>
        )}
        {monthly && monthly.months.length === 0 && (
          <p style={{ fontSize:12, color:T.fgTertiary }}>
            Nothing has resolved a trade yet, so there is no history to draw.
          </p>
        )}
        {monthly && monthly.months.length > 0 && (
          <>
            <MonthlyGroup
              T={T} months={monthly.months} group={monthly.strategies}
              title="Strategies — net P&amp;L by month"
              label={(k) => STRAT_LABEL[k] ?? k}
            />
            <MonthlyGroup
              T={T} months={monthly.months} group={monthly.patterns}
              title="Candlestick pattern ledger — net R by month"
              label={(k) => k.replace(/_/g, ' ')}
            />
            <MonthlyGroup
              T={T} months={monthly.months} group={monthly.sessions}
              title="Time-of-day ledger — net R by month"
              label={(k) => SESSION_LABEL[k] ?? k}
            />
          </>
        )}
      </Sec>
    )
  }

  return (
    <Sec id="evidence-loop" title="Evidence loop" action={toggle}>
      {intro}

      <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:28 }}>
        <thead><tr>
          <th style={TH}>Strategy</th><th style={TH}>Trades</th><th style={TH}>Profit factor</th>
          <th style={TH}>Status</th><th style={TH}>Why</th>
        </tr></thead>
        <tbody>
          {strategies.map(s => {
            const chip = VERDICT_CHIP[s.verdict] ?? VERDICT_CHIP.active_proving
            return (
              <tr key={s.strategy} style={{ borderTop:`0.5px solid ${T.borderDefault}` }}>
                <td style={{ ...TD, fontWeight:600, color:T.fgPrimary }}>{STRAT_LABEL[s.strategy] ?? s.strategy}</td>
                <td style={{ ...TD, fontFamily:'monospace' }}>{s.n}</td>
                <td style={{ ...TD, fontFamily:'monospace' }}>{s.pf == null ? '—' : s.pf === Infinity ? '∞' : s.pf.toFixed(2)}</td>
                <td style={TD}>
                  <span className="rounded px-1.5 py-0.5" style={{ fontSize:10, fontWeight:600, color:chip.color, background:chip.bg }}>{chip.label}</span>
                </td>
                <td style={{ ...TD, color:T.fgTertiary }}>{s.reason}</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      {patterns.length > 0 && (
        <>
          <div style={{ fontSize:11, fontWeight:600, color:T.fgTertiary, textTransform:'uppercase', letterSpacing:'0.06em', marginBottom:8 }}>
            Candlestick pattern ledger
          </div>
          <p style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6, margin:'0 0 10px', maxWidth:580 }}>
            Patterns gate every strategy's signals: a signal needs an <em>aligned</em> pattern
            for its confirmation credit — bullish patterns validate longs, bearish patterns validate shorts.
            Each side keeps its own ledger — the same family can earn credit in one direction and lose it in the other.
            And once a pattern <em>earns</em> its record, it can also trigger directly through Pattern
            Rejection — the Plan&nbsp;B strategy — when it confirms at a key level. That bar is measured
            against the system's own baseline rather than a fixed number:
            {loop?.patternPrior
              ? ` beat ${loop.patternPrior.confidence}% by ${loop.patternPrior.planBRule?.minConfidenceLift ?? 12} points (${loop.patternPrior.planBBar}% today) over ${loop.patternPrior.planBRule?.minSample ?? 5}+ resolved trades with positive net R.`
              : ' a set margin above the learned baseline, over enough resolved trades with positive net R.'}
            {' '}A fixed threshold would drift with the population and raise the bar exactly when the system
            most needs its best pattern.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead><tr>
              <th style={TH}>Pattern</th><th style={TH}>Side</th><th style={TH} title="Resolved trades — every trade that reached an exit, real or shadow.">Resolved</th>
              <th style={TH} title="Wins / losses — profitable vs losing resolved trades. Both sides feed the score: Net R and Confidence already net every loss against every win. Hover any row's W/L numbers for that pattern's real-vs-shadow split.">W / L</th>
              <th style={TH} title="The shadow subset of W / L — simulated trades that were never credited to your balance. W / L to the left is the combined record; whatever is not shown here was a real fill. While nothing has earned its way up the validation ladder, almost the entire record is shadow, which is the system working as designed.">SH W / L</th>
              <th style={TH}>Net R</th>
              <th style={TH} title="Rolling last-20 window — the verdict's basis once it holds 10+ trades; all-time applies before that">Last 20</th>
              <th style={TH} title="Learned 0–100 score, re-estimated from the ledger on every refresh. Baseline = the system's own average R per trade across ALL resolved pattern trades; each pattern's average R (rolling last-20 once it holds 10+) pulls it away from that baseline in proportion to its evidence — a couple of trades barely move it, a real record moves it a lot. Nothing is hand-set.">Confidence</th>
              <th style={TH}>Status</th>
            </tr></thead>
            <tbody>
              {patterns.map(p => {
                const side = SIDE_STYLE[PATTERN_SIDE[p.pattern] ?? 'neutral']
                const conf = p.confidence ?? 50
                const confColor = conf >= 60 ? '#2dd4bf' : conf <= 40 ? '#f87171' : 'rgba(255,255,255,0.55)'
                return (
                <tr key={p.pattern} style={{ borderTop:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:600, color:T.fgPrimary }}>{p.pattern.replace(/_/g, ' ')}</td>
                  <td style={{ ...TD, fontSize:11, fontWeight:600, color: side.color }}>{side.label}</td>
                  <td style={{ ...TD, fontFamily:'monospace' }}>{p.n}</td>
                  <td style={{ ...TD, fontFamily:'monospace' }} title={wlTitle(p)}>
                    {p.n === 0 ? '—' : (<>
                      <span style={{ color:'#2dd4bf' }}>{p.wins}</span>
                      <span style={{ color:T.fgTertiary }}> / </span>
                      <span style={{ color:'#f87171' }}>{p.losses ?? (p.n - p.wins)}</span>
                    </>)}
                  </td>
                  {/* Shadow subset. Dimmed against the combined W/L beside it —
                      these never touched the balance, so they should not read
                      with the same weight as a real fill. */}
                  {(() => {
                    const { shN, shWins, shLosses } = splitWL(p)
                    return (
                      <td style={{ ...TD, fontFamily:'monospace' }} title={wlTitle(p)}>
                        {shN === 0 ? <span style={{ color:T.fgTertiary }}>—</span> : (<>
                          <span style={{ color:'rgba(45,212,191,0.62)' }}>{shWins}</span>
                          <span style={{ color:T.fgTertiary }}> / </span>
                          <span style={{ color:'rgba(248,113,113,0.62)' }}>{shLosses}</span>
                        </>)}
                      </td>
                    )
                  })()}
                  <td style={{ ...TD, fontFamily:'monospace', color: p.netR > 0 ? '#2dd4bf' : p.netR < 0 ? '#f87171' : T.fgTertiary }}>
                    {p.netR > 0 ? '+' : ''}{p.netR.toFixed(2)}R
                  </td>
                  <td style={{ ...TD, fontFamily:'monospace', color: (p.recentNetR ?? 0) > 0 ? '#2dd4bf' : (p.recentNetR ?? 0) < 0 ? '#f87171' : T.fgTertiary }}>
                    {p.recentN > 0 ? `${p.recentNetR >= 0 ? '+' : ''}${p.recentNetR.toFixed(2)}R (${p.recentN})` : '—'}
                  </td>
                  <td style={TD} title={p.n === 0
                    ? `No resolved trades yet — starts at the baseline learned from every resolved pattern trade (currently ${loop.patternPrior?.confidence ?? 50}%) and earns its way up or down.`
                    : `Average R per trade over ${p.recentN >= 10 ? `the last ${p.recentN}` : `${p.n} resolved trades`}, weighed against the ledger-learned baseline of ${loop.patternPrior?.confidence ?? 50}% by sample size.`}>
                    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                      <div style={{ width:44, height:4, borderRadius:2, background:'rgba(255,255,255,0.08)', overflow:'hidden', flexShrink:0 }}>
                        <div style={{ width:`${conf}%`, height:'100%', borderRadius:2, background:confColor }} />
                      </div>
                      <span style={{ fontFamily:'monospace', fontSize:12, color: p.n === 0 ? T.fgTertiary : confColor }}>{conf}%</span>
                    </div>
                  </td>
                  <td style={TD}>
                    <span className="rounded px-1.5 py-0.5" style={{
                      fontSize:10, fontWeight:600,
                      color: p.status === 'benched' ? '#f87171' : 'rgba(255,255,255,0.55)',
                      background: p.status === 'benched' ? 'rgba(248,113,113,0.10)' : 'rgba(255,255,255,0.07)',
                    }}>
                      {p.status === 'benched' ? 'Benched — no credit' : p.n === 0 ? 'Watching — no data yet' : 'Earning'}
                    </span>
                  </td>
                </tr>
              )})}
            </tbody>
          </table>
          <p style={{ fontSize:11, color:T.fgSecondary, marginTop:10 }}>
            Benched patterns are still detected and recorded on every signal — the ledger keeps filling, and a
            pattern that turns profitable wins its confirmation credit back automatically. Confidence is learned,
            not set: the baseline{loop.patternPrior ? ` (currently ${loop.patternPrior.confidence}%, from all ${loop.patternPrior.n} resolved pattern trades)` : ''} is
            what the whole system earns per trade, and each pattern's own results pull it away from that baseline in
            proportion to its evidence — a lucky week can't fake conviction. Re-estimated on every refresh; the table ranks by it.
          </p>
        </>
      )}

      {(loop.sessions?.length ?? 0) > 0 && (
        <>
          <div style={{ fontSize:11, fontWeight:600, color:T.fgTertiary, textTransform:'uppercase', letterSpacing:'0.06em', marginTop:28, marginBottom:8 }}>
            Time-of-day ledger
          </div>
          <p style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6, margin:'0 0 10px', maxWidth:580 }}>
            The same rule applied to the clock — at asset-group granularity. Every resolved trade on the
            tradeable universe (index, gold, oil, bitcoin — retired-era symbols gate nothing) is bucketed by
            the window it was opened in, and each window × group cell earns its own verdict once it holds 15+
            trades: a losing index power hour no longer silences a winning oil one. Thin cells inherit their
            window's verdict; shadows keep trading through every bench so records can recover.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead><tr>
              <th style={TH}>Window</th><th style={TH}>Resolved trades</th>
              <th style={TH} title="Wins / losses — profitable vs losing resolved trades opened in this window. Hover any row's W/L numbers for that window's real-vs-shadow split.">W / L</th>
              <th style={TH}>Net R</th>
              <th style={TH} title="Rolling last-50 window — the verdict's basis once it holds 15+ trades; all-time applies before that">Last 50</th>
              <th style={TH}>Status</th>
            </tr></thead>
            <tbody>
              {loop.sessions.map(s => (
                <tr key={s.session} style={{ borderTop:`0.5px solid ${T.borderDefault}` }}>
                  <td
                    style={{ ...TD, fontWeight:600, color:T.fgPrimary }}
                    title={s.groups ? 'Per-group verdicts — ' + Object.entries(s.groups)
                      .map(([g, c]) => `${g.replace(/_/g, ' ')}: ${c.status}${c.n > 0 ? ` (${c.netR >= 0 ? '+' : ''}${c.netR}R over ${c.n})` : ' (no data — inherits window)'}`)
                      .join(' · ') : undefined}
                  >
                    {SESSION_LABEL[s.session] ?? s.session}
                    {s.groups && Object.values(s.groups).some(c => c.status === 'active') && s.status === 'benched' && (
                      <span style={{ fontSize:9, fontWeight:600, color:'#2dd4bf', marginLeft:6 }} title="At least one asset group is active inside this otherwise-benched window — hover for the split">
                        partial
                      </span>
                    )}
                  </td>
                  <td style={{ ...TD, fontFamily:'monospace' }}>{s.n}</td>
                  <td style={{ ...TD, fontFamily:'monospace' }} title={wlTitle(s)}>
                    {s.n === 0 ? '—' : (<>
                      <span style={{ color:'#2dd4bf' }}>{s.wins}</span>
                      <span style={{ color:T.fgTertiary }}> / </span>
                      <span style={{ color:'#f87171' }}>{s.losses ?? (s.n - s.wins)}</span>
                    </>)}
                  </td>
                  <td style={{ ...TD, fontFamily:'monospace', color: s.netR > 0 ? '#2dd4bf' : s.netR < 0 ? '#f87171' : T.fgTertiary }}>
                    {s.netR > 0 ? '+' : ''}{s.netR.toFixed(2)}R
                  </td>
                  <td style={{ ...TD, fontFamily:'monospace', color: (s.recentNetR ?? 0) > 0 ? '#2dd4bf' : (s.recentNetR ?? 0) < 0 ? '#f87171' : T.fgTertiary }}>
                    {s.recentN > 0 ? `${s.recentNetR >= 0 ? '+' : ''}${s.recentNetR.toFixed(2)}R (${s.recentN})` : '—'}
                  </td>
                  <td style={TD}>
                    <span className="rounded px-1.5 py-0.5" style={{
                      fontSize:10, fontWeight:600,
                      color: s.status === 'benched' ? '#f87171' : 'rgba(255,255,255,0.55)',
                      background: s.status === 'benched' ? 'rgba(248,113,113,0.10)' : 'rgba(255,255,255,0.07)',
                    }}>
                      {s.status === 'benched' ? 'Benched — shadows only' : s.n === 0 ? 'Watching — no data yet' : 'Earning'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Sec>
  )
}

export function Strategies() {
  const T = useT()
  const { ftSettings } = useV2()
  const [status, setStatus]     = useState(null)
  const [defs, setDefs]         = useState(null)     // { strategies, gates }
  const [defsError, setDefsError] = useState(false)
  const [activeId, setActiveId] = useState('overview')
  const [hoverId, setHoverId]   = useState(null)

  const [loopVerdicts, setLoopVerdicts] = useState(null) // evidence-loop verdicts for the def cards

  useEffect(() => {
    flowTradeApi.getStatus().then(setStatus).catch(() => {})
    flowTradeApi.getStrategyDefs()
      .then(d => { if (d?.strategies?.length) setDefs(d); else setDefsError(true) })
      .catch(() => setDefsError(true))
    flowTradeApi.getStrategyLoop().then(setLoopVerdicts).catch(() => {})
  }, [])

  const adx        = status?.regimeAdx
  const regime     = status?.regime ?? null
  const sipOk      = status?.sipVolumeAvailable
  const gates      = defs?.gates ?? null
  const strategies = defs?.strategies ?? null
  const riskPct    = ftSettings?.riskPerTradePct ?? null
  const lossPct    = ftSettings?.dailyLossLimitPct ?? null

  // Scroll-spy via rAF — works regardless of which container scrolls
  useEffect(() => {
    let rafId
    let lastId = NAV[0].id
    const tick = () => {
      const THRESHOLD = window.innerHeight * 0.38
      let best = NAV[0].id
      for (const { id } of NAV) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= THRESHOLD) best = id
      }
      if (best !== lastId) { lastId = best; setActiveId(best) }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [])

  // Shared table cell styles
  const TH = {
    padding: '8px 12px',
    textAlign: 'left',
    fontSize: 10,
    fontWeight: 700,
    color: T.fgTertiary,
    letterSpacing: '0.07em',
    textTransform: 'uppercase',
    borderBottom: `1px solid ${T.borderDefault}`,
    whiteSpace: 'nowrap',
  }
  const TD = { padding: '11px 12px', fontSize: 12, color: T.fgSecondary, verticalAlign: 'top', borderBottom: `0.5px solid ${T.borderDefault}` }

  // `action` rides in the header rule, to the right of the title. Optional, so
  // every other section renders exactly as before.
  function Sec({ id, title, children, action }) {
    return (
      <section id={id} style={{ paddingTop: 48 }}>
        <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:24 }}>
          <span style={{ fontSize:10, fontWeight:700, letterSpacing:'0.1em', textTransform:'uppercase', color:T.fgTertiary, whiteSpace:'nowrap' }}>{title}</span>
          <div style={{ flex:1, height:'0.5px', background:T.borderDefault }} />
          {action}
        </div>
        {children}
      </section>
    )
  }

  return (
    <div style={{ display:'flex', alignItems:'flex-start', maxWidth:1100, margin:'0 auto' }}>

      {/* ── Sticky side nav ──────────────────────────────────────────────────── */}
      <nav style={{ width:156, flexShrink:0, position:'sticky', top:0, alignSelf:'flex-start', maxHeight:'100vh', overflowY:'auto', padding:'28px 0 28px 20px', borderRight:`0.5px solid ${T.borderDefault}` }}>
        <div style={{ fontSize:9, fontWeight:700, letterSpacing:'0.12em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:14, paddingLeft:10 }}>On this page</div>
        {NAV.map(({ id, label }) => {
          const active = activeId === id
          const hovered = hoverId === id && !active
          return (
            <button
              key={id}
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior:'smooth', block:'start' })}
              onMouseEnter={() => setHoverId(id)}
              onMouseLeave={() => setHoverId(null)}
              style={{
                display:'block', width:'100%', textAlign:'left',
                padding:'5px 10px', borderRadius:4, marginBottom:1,
                background: active ? 'rgba(45,212,191,0.10)' : hovered ? 'rgba(255,255,255,0.05)' : 'transparent',
                border:'none', cursor:'pointer', outline:'none',
                fontSize:12,
                fontWeight: active ? 700 : 400,
                color: active ? '#2dd4bf' : hovered ? 'rgba(255,255,255,0.65)' : T.fgTertiary,
                boxShadow: active ? 'inset 3px 0 0 #2dd4bf' : 'none',
                letterSpacing: active ? '-0.01em' : 'normal',
                transition:'background 0.15s, color 0.15s, box-shadow 0.15s',
              }}
            >
              {label}
            </button>
          )
        })}
      </nav>

      {/* ── Main content ─────────────────────────────────────────────────────── */}
      <main style={{ flex:1, minWidth:0, padding:'28px 32px 80px 32px' }}>

        {/* Overview */}
        <section id="overview" style={{ paddingBottom:40, marginBottom:0, borderBottom:`0.5px solid ${T.borderDefault}` }}>
          <h1 style={{ fontSize:22, fontWeight:700, color:T.fgPrimary, margin:'0 0 10px', letterSpacing:'-0.02em' }}>Signal selection</h1>
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.7, maxWidth:580, margin:'0 0 28px' }}>
            Strategies run in parallel only while their record earns it — the evidence loop retires proven losers outright (see the Evidence loop section below). A signal only reaches the dashboard — or triggers an autopilot order — when every filter passes.
          </p>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'0.5px', background:T.borderDefault, borderRadius:8, overflow:'hidden' }}>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>SPY regime · 5-min</div>
              <div style={{ fontSize:20, fontWeight:700, fontFamily:'monospace', lineHeight:1.2, color: regime == null ? T.fgTertiary : '#2dd4bf', marginBottom:8, textTransform:'capitalize' }}>
                {regime != null ? (REGIME_LABEL[regime] ?? regime) : '—'}
              </div>
              <div style={{ fontSize:12, color:T.fgTertiary }}>
                {regime == null
                  ? 'Warming up — needs ~70 min of SPY bars'
                  : `Each strategy self-gates to its regimes${adx != null ? ` · ADX ${Math.round(adx)}` : ''}`}
              </div>
            </div>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>Signal window</div>
              <div style={{ fontSize:26, fontWeight:700, fontFamily:'monospace', color:T.fgPrimary, marginBottom:8 }}>{gates?.session ?? '9:45 – 3:45'}</div>
              <div style={{ fontSize:12, color:T.fgTertiary }}>Eastern Time · first &amp; last 15 min excluded</div>
            </div>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>Risk per trade</div>
              <div style={{ fontSize:26, fontWeight:700, fontFamily:'monospace', color: riskPct != null ? T.fgPrimary : T.fgTertiary, marginBottom:8 }}>
                {riskPct != null ? `${riskPct}% equity` : '—'}
              </div>
              <div style={{ fontSize:12, color:T.fgTertiary }}>
                Shares = risk$ ÷ stop distance{lossPct != null ? ` · −${lossPct}% daily cap` : ''}
              </div>
            </div>
          </div>
        </section>

        {/* ── Evidence loop: retirement verdicts + pattern ledger ─────────────── */}
        <EvidenceLoopSection T={T} TH={TH} TD={TD} Sec={Sec} />

        {/* ── Filters ─────────────────────────────────────────────────────────── */}
        <Sec id="ai-pipeline" title="Engine & AI advisor — who decides, who advises">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 12px', maxWidth:620 }}>
            Every trade idea travels the same six-stage pipeline. Two kinds of intelligence run it, and
            honesty requires naming them separately. <strong style={{ color:T.fgPrimary }}>Decisions</strong> are
            made by the <strong style={{ color:T.fgPrimary }}>learning engine</strong> — statistics measured
            from this system's own resolved trades (learned pattern confidence, evidence verdicts, the
            qualification ladder). No large language model sits in the capital path, ever.
            The <strong style={{ color:T.fgPrimary }}>LLM</strong> (local Ollama) is
            the <strong style={{ color:T.fgPrimary }}>advisor</strong>: on demand it reads the complete live
            strategy state — all seven setups, verdicts, ledger records, session cells, ladder, today's risk —
            and writes the brief at the end of this section. It advises; it never decides.
          </p>
          <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:'0 0 18px', maxWidth:620 }}>
            Nothing here is a black box: every stage reads a ledger you can inspect on this page or ML&nbsp;Progress.
          </p>
          {[
            { n: 1, name: 'Watch', tone: '#5eead4',
              body: 'On every completed 1-minute bar, for every watchlist symbol: the 35-pattern candlestick engine reads the chart (the live chip on each watchlist card), SPY bars classify the market regime, key levels update (prior-day high/low/close, premarket high/low, opening range, volume-profile POC/VAH/VAL, VWAP, swings), and volume is paced against the symbol’s own 20-day baseline.' },
            { n: 2, name: 'Propose', tone: '#93c5fd',
              body: 'Strategies still in the rotation fire their entry rules on bar close. One candidate per symbol survives arbitration, and any setup whose stop sits inside spread noise is dropped before it goes further. Retired strategies emit nothing until reinstated.' },
            { n: 3, name: 'Judge', tone: '#c4b5fd',
              body: 'The 5-criteria confirmation gate scores the idea: at a key level, valid candle pattern (benched patterns are still recorded but earn no credit), confirmation candle aligned, VWAP bias or extreme-level reversal, R/R ≥ 1.5. Score ≥ 4 makes it eligible for real capital — anything less runs paper-only.' },
            { n: 4, name: 'Decide capital', tone: '#fbbf24',
              body: 'The risk stack runs in strict order: trading mode → kill switch → account limits (daily loss in R and %, max trades/day, max positions, 15-min cooldown after two straight losses) → your overrides (a symbol you force-closed stands down for the session) → news blackout → thin tape → time-of-day × asset-group bench → one real position per correlated group → the validation ladder (shadow → limited 0.35× → full, earned per strategy × bucket × regime) → notional caps → bracket order at the broker. Every “no” still opens a shadow trade: gates control capital, never data.' },
            { n: 5, name: 'Learn', tone: '#2dd4bf',
              body: 'Every resolved trade — real or shadow — feeds the ledgers: pattern confidence (learned baseline, no hand-set numbers), time-of-day × group records, strategy retirement (tradeable-universe evidence only; dead symbols convict nothing), ladder qualification in R-expectancy, and MFE capture for exit science. Rolling windows let benched patterns and hours earn their way back automatically; retiring, benching, and promoting need no human — reinstatement is one click.' },
            { n: 6, name: 'Advise', tone: '#f9a8d4',
              body: 'The system talks back instead of just acting: take-profit alerts at +1R / +1.5R carry the entry pattern’s own ledger record and the hold-through base rate, the alerts feed offers one-click actions, the bench flags symbols moving with volume behind them, and every card shows the engine’s latest chart read. On demand, the LLM advisor below reads the full strategy state and writes a grounded brief.' },
          ].map(s => (
            <div key={s.n} style={{ display:'flex', gap:14, marginBottom:14, maxWidth:680 }}>
              <div style={{ flexShrink:0, width:26, height:26, borderRadius:8, display:'grid', placeItems:'center',
                            fontSize:12, fontWeight:700, fontFamily:'monospace', color:'#0f172a', background:s.tone }}>
                {s.n}
              </div>
              <div style={{ minWidth:0 }}>
                <div style={{ fontSize:12, fontWeight:700, letterSpacing:'0.05em', textTransform:'uppercase', color:s.tone, marginBottom:3 }}>{s.name}</div>
                <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>{s.body}</div>
              </div>
            </div>
          ))}
          <p style={{ fontSize:11, color:T.fgTertiary, marginTop:4, maxWidth:620 }}>
            Every stage is auditable: the Evidence loop below shows the live records stages 2, 4, and 5 read,
            and ML&nbsp;Progress shows how close each combination is to earning real capital back.
          </p>
          <AiBriefCard />
        </Sec>

        <Sec id="filters" title="Active filters">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            All gates run on every signal. A single failure silences it — the signal logs as skipped with the blocking reason recorded.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:150 }}>Filter</th>
                <th style={{ ...TH, width:180 }}>Rule</th>
                <th style={{ ...TH }}>Why it matters</th>
                <th style={{ ...TH, width:80, textAlign:'right' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {[
                {
                  label:'Market regime',
                  rule:'SPY 5-min classifier',
                  note:'SPY bars classify the tape as open_drive, trend_expansion, trend_pullback, range_mean_reversion, or no_trade_chop. Each strategy only evaluates in the regimes it was designed for — there is no single on/off ADX line. Open drive is judged inside the 9:30–10:00 window on the young session\'s own bars (directional efficiency ≥ 0.5 plus a move of at least one bar\'s range); the ADX-based regimes need ~28 five-minute bars, so they cannot appear before late morning.',
                  s: regime == null ? 'warming' : 'pass',
                  statusText: regime == null ? 'Warming' : (REGIME_LABEL[regime] ?? regime),
                },
                {
                  label:'Volume baseline',
                  rule:'rel_vol vs prior-20 SMA',
                  note:'One relative-volume definition everywhere: trigger-bar volume ÷ average of up to 20 prior bars (trigger excluded). Momentum and ORB require ≥ 1.5×, the VWAP family ≥ 1.3×. SIP consolidated volume overlays when the data plan allows it; otherwise IEX-only volume is used.',
                  s: sipOk === false ? 'choppy' : 'pass',
                  statusText: sipOk === false ? 'IEX only' : 'Pass',
                },
                { label:'Volatility floor',     rule:'ATR/price ≥ 0.03%',       note:'Dead tape produces noise setups whose stops sit inside the spread. When ATR(14) falls below 0.03% of price, signal evaluation is skipped — bars and regime keep updating.', s:'pass' },
                { label:'Pattern Confirmation', rule:'Score ≥ 4 / 5 criteria',  note:'5-criteria gate applied to every signal: (1) candle formed within ±0.3% of a key level (PDH/PDL/PDC · premarket H/L · VWAP · ORH/ORL · volume-profile POC/VAH/VAL · swings), (2) valid pattern math, (3) confirmation candle aligned, (4) VWAP bias or extreme-level reversal, (5) R/R ≥ 1.5. Score < 4 → paper-only shadow trade; score ≥ 4 → autopilot-eligible.',  s:'pass' },
                { label:'R/R ≥ 2.0',           rule:'2:1 reward per 1 risk',    note:'Stop and take-profit computed before entry. Setup skipped if the ratio fails — regardless of signal strength.', s:'pass' },
                { label:'Signal window',    rule: gates?.session ?? '9:45 AM – 3:45 PM ET',   note:'First 15 min excluded while the ORB builds and opening volatility settles. From 15:45 all open local-sim positions flatten to avoid overnight exposure.',       s:'pass' },
                { label:'Max positions',    rule:'3 concurrent max',        note:'Hard cap on simultaneously open positions. Prevents a single bad regime from compounding losses across too many trades.',                          s:'pass' },
                {
                  label:'Daily loss gate',
                  rule: lossPct != null ? `−${lossPct}% equity halts day` : 'configurable % of equity',
                  note:'Cumulative realized P&L hitting the configured share of equity-at-open halts new entries for the rest of the day (shadow learning continues). The daemon computes the dollar line; the Risk page displays the same number.',
                  s:'pass',
                },
                { label:'3 consec. losses', rule:'Auto-halt session',        note:'Three losses in a row pauses trading entirely. A streak is often a signal the market regime has shifted before the classifier catches up.',             s:'pass' },
                { label:'2-loss cooldown',  rule:'15-min pause',             note:'Two losing real trades in a row pause NEW real entries for 15 minutes (anchored to the newest close). Shadows keep learning through the pause. A win or scratch breaks the streak.', s:'pass' },
                { label:'News blackout',    rule:'−5 min / +15 min',         note:'No new real entries around scheduled macro releases. FOMC decision times (14:00 ET, published Fed calendar) are built in; CPI/NFP print at 8:30 ET — before the signal window — so they can\'t collide. Extra events can be added in settings (news_blackouts).', s:'pass' },
                { label:'Thin tape',        rule:'≥ 60% of 20-day pace',     note:'Today\'s cumulative volume is compared to the symbol\'s own 20-day average pace (after a 30-min warm-up). Far below pace = unreliable flow: real entries blocked, shadows continue.', s:'pass' },
              ].map(({ label, rule, note, s, statusText }) => {
                const col = s === 'pass' ? '#2dd4bf' : '#fbbf24'
                const txt = statusText ?? (s === 'pass' ? 'Pass' : s === 'warming' ? 'Warming' : 'Degraded')
                return (
                  <tr key={label}>
                    <td style={{ ...TD, fontWeight:600, color:T.fgPrimary, whiteSpace:'nowrap' }}>{label}</td>
                    <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgTertiary }}>{rule}</td>
                    <td style={{ ...TD }}>{note}</td>
                    <td style={{ ...TD, textAlign:'right', whiteSpace:'nowrap' }}>
                      <span style={{ display:'inline-flex', alignItems:'center', gap:5, fontSize:11, fontWeight:600, color:col }}>
                        <span style={{ width:5, height:5, borderRadius:'50%', background:col, flexShrink:0 }} />
                        {txt}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Sec>

        {/* ── Strategies — rendered from the daemon's live definitions ─────────── */}
        <Sec id="strategies" title="The five strategies — live definitions">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            These cards render from <span style={{ fontFamily:'monospace', fontSize:12 }}>/flow-trade/strategy-defs</span> — the same machine-readable objects exported next to the rule code — so what you read here is what the engine executes.
          </p>

          {strategies ? (
            <>
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                {strategies.map(def => (
                  <StrategyDefCard
                    key={def.id}
                    def={def}
                    verdict={loopVerdicts?.strategies?.find(s => s.strategy === def.id) ?? null}
                  />
                ))}
              </div>
              {gates && (
                <div style={{ marginTop:16, padding:'12px 16px', borderRadius:8, background:'rgba(45,212,191,0.05)', border:'0.5px solid rgba(45,212,191,0.18)' }}>
                  <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:6 }}>Pipeline gates — every strategy, every signal</div>
                  <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.7, fontFamily:'monospace' }}>
                    R/R ≥ {gates.min_rr} · confirmation score ≥ {gates.confirmation_min}/5 · session {gates.session} · volatility floor ATR/price ≥ {(gates.volatility_floor * 100).toFixed(2)}%
                  </div>
                </div>
              )}
            </>
          ) : (
            <div style={{ padding:'16px 18px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}` }}>
              <div style={{ fontSize:13, fontWeight:600, color:T.fgPrimary, marginBottom:6 }}>
                {defsError ? 'Strategy definitions unavailable' : 'Loading strategy definitions…'}
              </div>
              <div style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, maxWidth:560 }}>
                {defsError
                  ? 'This daemon build predates the machine-readable strategy schema (no /flow-trade/strategy-defs endpoint). Five rule modules still run — Momentum Breakout, VWAP Reclaim/Failure, Opening Range Breakout, Pullback Continuation, and Failed Breakout Fade — but their exact thresholds can only be shown from a daemon that exports them. Update and restart the daemon to see the live definitions.'
                  : 'Fetching the live rule definitions from the daemon.'}
              </div>
            </div>
          )}
        </Sec>

        {/* ── Entry examples ───────────────────────────────────────────────────── */}
        <Sec id="entry-logic" title="Entry examples">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
            Illustrations of three trigger shapes. Bars are synthetic — thresholds and conditions come from the live definitions above.
          </p>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:12, marginBottom:28 }}>
            {[
              { badge:'BREAKOUT', color:'#fb923c', name:'Momentum Breakout',      chart:<MiniChart candles={MB_CANDLES}  resistanceY={57} />, mode:'Momentum' },
              { badge:'VWAP',     color:'#38bdf8', name:'VWAP Reclaim',           chart:<MiniChart candles={VR_CANDLES}  vwapY={63} />,       mode:'Reversal' },
              { badge:'ORB',      color:'#a78bfa', name:'Opening Range Breakout', chart:<MiniChart candles={ORB_CANDLES} orbHiY={65} orbLoY={53} orbBars={4} />, mode:'Breakout' },
            ].map(({ badge, color, name, chart, mode }) => (
              <div key={badge} style={{ padding:'14px 14px', background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:8 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                  <span style={{ fontSize:9, fontWeight:700, letterSpacing:'0.07em', color }}>{badge}</span>
                  <span style={{ fontSize:9, fontWeight:600, letterSpacing:'0.04em', color:T.fgTertiary }}>{mode} entry</span>
                </div>
                <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:10 }}>{name}</div>
                {chart}
              </div>
            ))}
          </div>

          {/* Worked example */}
          <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:4 }}>Worked example — NVDA Momentum Breakout</div>
          <div style={{ fontSize:11, color:T.fgTertiary, marginBottom:20, fontStyle:'italic' }}>Hypothetical. Shows signal → entry → management → exit.</div>
          <div style={{ position:'relative', paddingLeft:32 }}>
            <div style={{ position:'absolute', left:8, top:8, bottom:8, width:1, background:T.borderDefault }} />
            {[
              { n:1, label:'Signal fires — 10:23 AM',         detail:'NVDA closes above 5-bar high ($871.20) on 2.1× relative volume. Regime: trend expansion. Confirmation score 4/5. R:R = 2.5×.' },
              { n:2, label:'Bracket placed — 10:23 AM',       detail:'Limit buy $875.40. Stop $862.00 (−$13.40). Target $910.00. 16 shares (risk$ ÷ stop distance). Alpaca bracket confirmed on exchange.' },
              { n:3, label:'Break-even at 1R — 11:14 AM',     detail:'Price hits $888.80. Sell 8 shares at market; the +1R half is booked as realized P&L immediately. Stop moved to $875.40 — remaining 8 shares are risk-free.' },
              { n:4, label:'Trail active — 11:14 → 2:38 PM',  detail:'8 shares trail a chandelier stop (5-bar extreme − 2.5 × ATR). Session high = $906.20. Trail = $901.50.' },
              { n:5, label:'Trail fires — 2:38 PM',           detail:'Price dips to $901.50. 8 shares exit. Total P&L: 8 × $13.40 + 8 × $26.10 = +$316.00.' },
            ].map(({ n, label, detail }, i, arr) => (
              <div key={i} style={{ position:'relative', marginBottom: i < arr.length-1 ? 20 : 0, display:'flex', gap:12, alignItems:'flex-start' }}>
                <div style={{ position:'absolute', left:-32, top:2, width:16, height:16, borderRadius:'50%', background:T.bgSecondary, border:`1px solid ${T.borderDefault}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:9, fontWeight:700, color:T.fgTertiary, flexShrink:0 }}>{n}</div>
                <div>
                  <div style={{ fontSize:12, fontWeight:600, color:T.fgPrimary, marginBottom:3 }}>{label}</div>
                  <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>{detail}</div>
                </div>
              </div>
            ))}
          </div>
        </Sec>

        {/* ── Exit management ──────────────────────────────────────────────────── */}
        <Sec id="exits" title="Exit management">
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:160 }}>Stage</th>
                <th style={{ ...TH }}>What happens</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label:'Entry',              danger:false, desc:'Limit order at entry zone midpoint. Bracket (stop-loss + take-profit) placed on Alpaca simultaneously. Both legs live on exchange.' },
                { label:'Break-even at 1R',   danger:false, desc:'Local-sim positions: when price reaches 1× risk in profit, 50% is sold and its P&L is realized immediately; the stop moves to entry. Alpaca positions keep their static broker bracket.' },
                { label:'Chandelier trail',   danger:false, desc:'The remaining local-sim half trails a chandelier stop (5-bar extreme ∓ 2.5 × ATR). Locks gains while letting winners extend.' },
                { label:'Hard stop (Alpaca)', danger:true,  desc:'Stop-loss bracket leg lives on Alpaca and fires independently of the daemon. The loss cap is always honoured, even if the daemon crashes.' },
                { label:'EOD flatten 3:45 PM',danger:false, desc:'All positions forcibly closed from 3:45 PM ET (broker-side sweep 3:55). No overnight holds — eliminates earnings gap risk and after-hours illiquidity.' },
              ].map(({ label, danger, desc }) => (
                <tr key={label} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:600, color: danger ? '#f87171' : T.fgPrimary, whiteSpace:'nowrap' }}>{label}</td>
                  <td style={{ ...TD }}>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sec>

        {/* ── Signal card ──────────────────────────────────────────────────────── */}
        <Sec id="signal-card" title="Signal card anatomy">
          <Anatomy />
        </Sec>

        {/* ── Pattern confirmation gate ─────────────────────────────────────────── */}
        <Sec id="pattern-gate" title="Pattern confirmation gate  (0 – 5 criteria)">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:600 }}>
            Before autopilot places a real order, the signal must score at least 4 out of 5 on this gate. Every criterion is evaluated on the bars at the moment the strategy fires. Score &lt; 4 → the signal runs as a paper shadow trade only. Score ≥ 4 → eligible for real execution. This is the score shown as dots on the signal card.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:28 }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:50 }}>Pts</th>
                <th style={{ ...TH, width:220 }}>Criterion</th>
                <th style={{ ...TH }}>Detail</th>
              </tr>
            </thead>
            <tbody>
              {[
                { pts:'+1', label:'Pattern at key level',       desc:'The pattern candle\'s high, low, open, or close falls within ±0.3% of a key level: PDH, PDL, PDC, premarket high/low, VWAP, ORH, ORL, volume-profile POC/VAH/VAL, or the nearest swing high/low. Levels within 0.05% of each other are merged — the outer extreme is kept.' },
                { pts:'+1', label:'Valid candle pattern',       desc:'One of 13 patterns is mathematically confirmed on bars[-2] using exact ratio thresholds: Hammer (lower wick ≥ 2× body), Shooting Star, Doji, Marubozu (body ≥ 80%), Engulfing, Inside Bar, Tweezer, Morning/Evening Star, Three White Soldiers / Three Black Crows.' },
                { pts:'+1', label:'Confirmation candle',        desc:'bars[-1] (the candle that just closed) closes in the direction the pattern predicts. A hammer that the next bar trades up through is confirmed long. A pattern with no confirming bar scores 0 on this criterion.' },
                { pts:'+1', label:'VWAP bias',                  desc:'Long signals fire above VWAP; short signals fire below VWAP. Exception: reversals at extreme levels (PDH/PDL/ORH/ORL) score this criterion even when counter-VWAP — they represent structural mean-reversion from an extreme.' },
                { pts:'+1', label:'R/R ≥ 1.5',                 desc:'The signal\'s risk/reward ratio to Target 1 must be at least 1.5. This is softer than the outer 2.0 gate — the confirmation filter catches setups that barely pass the outer gate but have adequate structure.' },
              ].map(({ pts, label, desc }) => (
                <tr key={label} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:700, fontFamily:'monospace', color:T.fgPrimary, fontSize:14 }}>{pts}</td>
                  <td style={{ ...TD, fontWeight:600, color:T.fgPrimary, whiteSpace:'nowrap' }}>{label}</td>
                  <td style={{ ...TD }}>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:12 }}>Pattern → strategy mapping</div>
          <p style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
            Each strategy has natural patterns that confirm it. The engine detects any of the 13 patterns — these are the ones that appear most often in practice for each setup. Actual per-pattern win rates accumulate in the Journal's signal analytics; nothing is promised up front.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:130 }}>Strategy</th>
                <th style={{ ...TH, width:170 }}>Primary patterns</th>
                <th style={{ ...TH, width:110 }}>Key level</th>
                <th style={{ ...TH }}>Why it fits</th>
              </tr>
            </thead>
            <tbody>
              {[
                { badge:'BREAKOUT', col:'#fb923c', setup:'Momentum Breakout',    patterns:'Marubozu Bull · 3 White Soldiers',           level:'5-bar high / swing high',   why:'A clean close-above needs a strong-bodied candle — no wicks, high body ratio. Marubozu is the gold standard. 3WS confirms trending momentum.' },
                { badge:'ORB',      col:'#a78bfa', setup:'Opening Range BK',     patterns:'Marubozu Bull/Bear · Inside Bar BK',         level:'ORH / ORL',                 why:'ORB breakouts thrive on decisive bars. Inside Bar just inside the range that resolves on the breakout candle also confirms with momentum.' },
                { badge:'VWAP',     col:'#38bdf8', setup:'VWAP Reclaim',         patterns:'Hammer · Bullish Engulfing',                 level:'VWAP zone ±0.3%',           why:'Reclaim needs a reversal pattern — wicking below then closing above. Hammer is ideal; engulfing adds the prior-bar-absorbed context.' },
                { badge:'VWAP',     col:'#38bdf8', setup:'VWAP Failure',         patterns:'Shooting Star · Bearish Engulfing',          level:'VWAP zone ±0.3%',           why:'Failure is a rejection: upper wick dominant, close fails to hold VWAP. Shooting star captures this precisely.' },
                { badge:'PULLBACK', col:'#34d399', setup:'Pullback Continuation', patterns:'Inside Bar · Tweezer Bottom/Top',            level:'Swing high/low · PDC',      why:'Controlled pullbacks compress into inside bars. Tweezer bottoms form when two legs of pullback find the same low — ready to resume.' },
                { badge:'FADE',     col:'#fb7185', setup:'Failed BK Fade',       patterns:'Doji · Shooting Star (short) · Hammer (long)', level:'PDH · PDL · swing high/low', why:'Failed breakouts show exhaustion candles at the false-breakout level. Doji or wick-heavy bar at PDH/PDL is the classic failed-breakout signature.' },
              ].map(({ badge, col, setup, patterns, level, why }) => (
                <tr key={setup} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, verticalAlign:'top' }}>
                    <span style={{ fontSize:10, fontWeight:700, letterSpacing:'0.05em', color:col, display:'block', marginBottom:2 }}>{badge}</span>
                    <span style={{ fontSize:12, fontWeight:600, color:T.fgPrimary }}>{setup}</span>
                  </td>
                  <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgTertiary, verticalAlign:'top', lineHeight:1.6 }}>{patterns}</td>
                  <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgTertiary, verticalAlign:'top', lineHeight:1.6 }}>{level}</td>
                  <td style={{ ...TD, verticalAlign:'top' }}>{why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sec>

        {/* ── Learning ladder ───────────────────────────────────────────────────── */}
        <Sec id="learning" title="How autopilot earns the right to trade">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            Autopilot never commits capital to a setup it hasn't proven in simulation first. Every strategy × stock class × regime combination climbs a three-stage validation ladder scored in R-multiples (result ÷ initial risk), so expensive and cheap symbols are measured on the same scale.
          </p>

          <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:32 }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:30 }}>#</th>
                <th style={{ ...TH, width:90 }}>Stage</th>
                <th style={{ ...TH, width:280 }}>Threshold to advance</th>
                <th style={{ ...TH, width:110 }}>Position size</th>
                <th style={{ ...TH }}>What happens</th>
              </tr>
            </thead>
            <tbody>
              {[
                { n:'1', label:'Shadow',  col:'#fbbf24', threshold:'None — runs from day one',                                              size:'No orders',   desc:'Every qualifying signal runs as a paper trade in the background. Entry, stop, and target tracked. No capital at risk.' },
                { n:'2', label:'Limited', col:'#a78bfa', threshold:'≥ 20 shadow trades · expectancy ≥ +0.05R · max drawdown ≤ 5R',          size:'0.35× size',  desc:'Positive expected value confirmed across 20 simulations. Real paper orders placed at 35% of the risk-based size. Still proving itself.' },
                { n:'3', label:'Full',    col:'#2dd4bf', threshold:'≥ 50 trades · expectancy ≥ +0.10R · profit factor ≥ 1.3 · maxDD ≤ 4R',  size:'Full size',   desc:'Winners outweigh losers by ≥ 30% (PF ≥ 1.3) across 50+ trades. Autopilot trades at the full risk-based size (equity × risk-per-trade ÷ stop distance).' },
              ].map(({ n, label, col, threshold, size, desc }) => (
                <tr key={n} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:700, fontFamily:'monospace', color:T.fgTertiary }}>{n}</td>
                  <td style={{ ...TD, fontWeight:700, color:col }}>{label}</td>
                  <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgTertiary, lineHeight:1.6 }}>{threshold}</td>
                  <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgPrimary }}>{size}</td>
                  <td style={{ ...TD }}>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Stock buckets */}
          <div style={{ marginBottom:28 }}>
            <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:12 }}>Stock buckets — tracked independently per class</div>
            <p style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
              The scorecard doesn't track per-symbol. It tracks by stock <em>class</em> — one bad run on NVDA doesn't lock out all mega-caps. A pattern across the class is needed before a bucket moves up or gets disabled.
            </p>
            <table style={{ width:'100%', borderCollapse:'collapse' }}>
              <thead>
                <tr>
                  <th style={{ ...TH, width:110 }}>Bucket</th>
                  <th style={{ ...TH, width:220 }}>Examples</th>
                  <th style={{ ...TH }}>Characteristics</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { bucket:'ETF',       col:'#38bdf8', examples:'SPY · QQQ · IWM · DIA',            desc:'Index funds. Most liquid, tightest spreads, lowest intraday volatility. Best for learning phase baseline.' },
                  { bucket:'Mega Cap',  col:'#a78bfa', examples:'AAPL · MSFT · NVDA · GOOGL',       desc:'$500B+ companies. High liquidity, well-behaved technically, deep order books.' },
                  { bucket:'High Beta', col:'#fb923c', examples:'TSLA · AMD · COIN · MARA',         desc:'Volatile momentum names. Higher reward potential, wider stops required, more false signals.' },
                  { bucket:'Other',     col:'#6b7280', examples:'Everything else',                   desc:'Symbols outside the named lists — including most of the approved ETF universe beyond the big four.' },
                ].map(({ bucket, col, examples, desc }) => (
                  <tr key={bucket} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                    <td style={{ ...TD, fontWeight:700, color:col }}>{bucket}</td>
                    <td style={{ ...TD, fontFamily:'monospace', fontSize:11, color:T.fgTertiary }}>{examples}</td>
                    <td style={{ ...TD }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Notes */}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'0.5px', background:T.borderDefault, borderRadius:8, overflow:'hidden', marginBottom:20 }}>
            <div style={{ padding:'16px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:8 }}>How long does learning take?</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>
                At ~10–15 shadow resolutions/day across 3–4 active buckets, each bucket reaches <span style={{ color:'#a78bfa' }}>Limited</span> in 1–2 weeks and <span style={{ color:'#2dd4bf' }}>Full</span> validation in 3–5 weeks — assuming genuine edge. Fewer, higher-quality signals extend the timeline but produce more reliable data.
              </div>
            </div>
            <div style={{ padding:'16px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:8 }}>Quiet autopilot is by design</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>
                Autopilot only places real (paper) orders for buckets that have earned Limited or Full status. Everything else runs as shadow trades that feed the scorecard — so a silent session usually means the ladder is still being climbed, not that the system is broken.
              </div>
            </div>
          </div>

          {/* Auto-disable */}
          <div style={{ padding:'14px 16px', borderRadius:6, background:'rgba(248,113,113,0.04)', border:`0.5px solid rgba(248,113,113,0.2)` }}>
            <div style={{ fontSize:12, fontWeight:700, color:'#f87171', marginBottom:6 }}>Auto-disable</div>
            <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>
              If any bucket accumulates <strong style={{ color:T.fgPrimary }}>10 or more trades with a profit factor below 0.70</strong> — losses outweighing wins by more than 30% — that strategy is automatically disabled for that stock class. No more orders for that combination until manually re-enabled. The Scorecard tab shows each bucket's current status.
            </div>
          </div>
        </Sec>

      </main>
    </div>
  )
}
