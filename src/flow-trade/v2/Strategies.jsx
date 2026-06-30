// src/flow-trade/v2/Strategies.jsx
import { useState, useEffect } from 'react'
import {
  CheckCircle2, AlertTriangle, ShieldCheck,
  StopCircle, ArrowUpRight, TrendingUp, Clock,
} from 'lucide-react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'
import { useV2 } from './FlowTradeV2Context.jsx'

// ── Candle data (normalised 0-100 price scale) ─────────────────────────────────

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
    { n:'1', label:'Setup badge',          desc:'Strategy name colour-coded by type. Orange = Breakout, Sky = VWAP, Purple = ORB. "TOP PICK" badge appears when conviction ≥ 4.' },
    { n:'2', label:'Ticker + direction',   desc:'Symbol, LONG / SHORT chip (teal / coral), live price, and % change from open.' },
    { n:'3', label:'AI Analysis',          desc:'Plain-English reason the setup fired — volume multiple, key level broken, candle quality.' },
    { n:'4', label:'E / SL / TP / R:R',   desc:'Entry zone midpoint · Stop-loss · Take-profit target · Risk:reward ratio.' },
    { n:'5', label:'Conviction dots',      desc:'0–5 filled dots (magenta). Drives position size: 5 dots = max shares.' },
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
  { id: 'filters',      label: 'Filters' },
  { id: 'strategies',   label: 'Strategies' },
  { id: 'entry-logic',  label: 'Entry logic' },
  { id: 'exits',        label: 'Exit management' },
  { id: 'signal-card',  label: 'Signal card' },
  { id: 'conviction',   label: 'Conviction' },
  { id: 'pattern-gate', label: 'Pattern gate' },
  { id: 'learning',     label: 'Learning' },
]

// ── Page ────────────────────────────────────────────────────────────────────────
export function Strategies() {
  const T = useT()
  const { aiMode } = useV2()
  const [status, setStatus]     = useState(null)
  const [activeId, setActiveId] = useState('overview')
  const [hoverId, setHoverId]   = useState(null)

  useEffect(() => {
    flowTradeApi.getStatus().then(setStatus).catch(() => {})
  }, [])

  const adx      = status?.regimeAdx
  const trending = status?.regimeTrending ?? true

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

  function Sec({ id, title, children }) {
    return (
      <section id={id} style={{ paddingTop: 48 }}>
        <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:24 }}>
          <span style={{ fontSize:10, fontWeight:700, letterSpacing:'0.1em', textTransform:'uppercase', color:T.fgTertiary, whiteSpace:'nowrap' }}>{title}</span>
          <div style={{ flex:1, height:'0.5px', background:T.borderDefault }} />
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
            Five intraday strategies run in parallel, each self-gated to the market regimes they're designed for. A signal only reaches the dashboard — or triggers an autopilot order — when every filter passes.
          </p>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'0.5px', background:T.borderDefault, borderRadius:8, overflow:'hidden' }}>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>SPY ADX · 14-period</div>
              <div style={{ fontSize:40, fontWeight:700, fontFamily:'monospace', lineHeight:1, color: adx == null ? T.fgTertiary : trending ? '#2dd4bf' : '#fbbf24', marginBottom:8 }}>
                {adx != null ? Math.round(adx) : '—'}
              </div>
              <div style={{ fontSize:12, color: adx == null ? T.fgTertiary : trending ? '#2dd4bf' : '#fbbf24' }}>
                {adx == null ? 'Warming up — ~70 min needed' : trending ? 'Trending — breakout setups live' : 'Choppy — fade mode active'}
              </div>
            </div>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>Signal window</div>
              <div style={{ fontSize:26, fontWeight:700, fontFamily:'monospace', color:T.fgPrimary, marginBottom:8 }}>9:45 – 3:45</div>
              <div style={{ fontSize:12, color:T.fgTertiary }}>Eastern Time · first & last 15 min excluded</div>
            </div>
            <div style={{ padding:'18px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:10, fontWeight:700, color:T.fgTertiary, letterSpacing:'0.07em', textTransform:'uppercase', marginBottom:10 }}>Risk per trade</div>
              <div style={{ fontSize:26, fontWeight:700, fontFamily:'monospace', color:T.fgPrimary, marginBottom:8 }}>0.5% equity</div>
              <div style={{ fontSize:12, color:T.fgTertiary }}>Conviction (0–5) scales size · −2% daily cap</div>
            </div>
          </div>
        </section>

        {/* ── Filters ─────────────────────────────────────────────────────────── */}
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
                  label:'ADX Regime',
                  rule:'SPY ADX ≥ 20 (5 min)',
                  note:'Trending → breakout/ORB/pullback enabled. Choppy → directional setups pause, failed-breakout fade takes over. Each strategy self-selects its own regime.',
                  s: adx == null ? 'warming' : trending ? 'pass' : 'choppy',
                },
                { label:'SIP Volume',           rule:'Consolidated tape',          note:'Volume from the Securities Information Processor feed across all exchanges. Eliminates dark pool and venue-level noise.',                                                                                                                   s:'pass' },
                { label:'Pattern Confirmation', rule:'Score ≥ 4 / 5 criteria',    note:'5-criteria gate applied to every signal: (1) candle formed within ±0.3% of a key level (PDH/PDL/PDC/VWAP/ORH/ORL/swing), (2) valid pattern math, (3) confirmation candle aligned, (4) VWAP bias or extreme-level reversal, (5) R/R ≥ 1.5. Score < 4 → paper-only shadow trade; score ≥ 4 → autopilot-eligible.',  s:'pass' },
                { label:'R/R ≥ 2.0',           rule:'2:1 reward per 1 risk',      note:'Stop and take-profit computed before entry. Setup skipped if ratio fails — regardless of signal strength or conviction.',                                                                                                                   s:'pass' },
                { label:'Signal window',    rule:'9:45 AM – 3:45 PM ET',   note:'First 15 min excluded while ORB builds and opening volatility settles. Last 15 min flattens all open positions to avoid overnight exposure.',       s:'pass' },
                { label:'Max positions',    rule:'3 concurrent max',        note:'Hard cap on simultaneously open positions. Prevents a single bad regime from compounding losses across too many trades.',                          s:'pass' },
                { label:'Daily loss gate',  rule:'−2% equity halts day',    note:'Cumulative session P&L hitting −2% of account triggers a full stop for the rest of the day. Prevents revenge-trading after a rough morning.',     s:'pass' },
                { label:'3 consec. losses', rule:'Auto-halt session',        note:'Three losses in a row pauses trading entirely. A streak is often a signal the market regime has shifted before the ADX catches up.',             s:'pass' },
              ].map(({ label, rule, note, s }) => {
                const col = s === 'pass' ? '#2dd4bf' : '#fbbf24'
                const txt = s === 'pass' ? 'Pass' : s === 'warming' ? 'Warming' : 'Choppy'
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

        {/* ── Strategies ──────────────────────────────────────────────────────── */}
        <Sec id="strategies" title="The five strategies">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            Five rule modules run in parallel, each self-gating to its intended regimes. The three flagships are covered in depth in the Setups section below.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:130 }}>Strategy</th>
                <th style={{ ...TH, width:80 }}>Direction</th>
                <th style={{ ...TH }}>Trigger</th>
                <th style={{ ...TH, width:200 }}>Active regimes</th>
              </tr>
            </thead>
            <tbody>
              {[
                { badge:'BREAKOUT', color:'#fb923c', name:'Momentum Breakout',     dir:'Long / Short', trigger:'Close beyond the 5-bar high/low on ≥ 1.5× volume, clean body (no sweep).',              regimes:'trend_expansion · open_drive' },
                { badge:'ORB',      color:'#a78bfa', name:'Opening Range Breakout', dir:'Long / Short', trigger:'Break of the 9:30–10:00 opening range; measured-move target.',                          regimes:'trend_expansion · open_drive' },
                { badge:'VWAP',     color:'#38bdf8', name:'VWAP Reclaim / Failure', dir:'Long & Short', trigger:'Close back across VWAP after 3+ bars on the other side, on volume.',                    regimes:'trend_expansion · trend_pullback · range' },
                { badge:'PULLBACK', color:'#34d399', name:'Pullback Continuation',  dir:'Long / Short', trigger:'Strong impulse bar → 2–6 bar controlled pullback → close back in trend direction.',    regimes:'trend_expansion · trend_pullback' },
                { badge:'FADE',     color:'#fb7185', name:'Failed Breakout Fade',   dir:'Long / Short', trigger:'A breakout that closes back inside the level — fade it toward VWAP.',                   regimes:'range · no_trade_chop' },
              ].map(({ badge, color, name, dir, trigger, regimes }) => (
                <tr key={name}>
                  <td style={{ ...TD }}>
                    <span style={{ fontSize:10, fontWeight:700, letterSpacing:'0.05em', color, display:'block', marginBottom:2 }}>{badge}</span>
                    <span style={{ fontSize:12, fontWeight:600, color:T.fgPrimary }}>{name}</span>
                  </td>
                  <td style={{ ...TD, color:T.fgTertiary, fontSize:11 }}>{dir}</td>
                  <td style={{ ...TD }}>{trigger}</td>
                  <td style={{ ...TD, fontFamily:'monospace', fontSize:10.5, color:T.fgTertiary }}>{regimes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sec>

        {/* ── Entry logic ──────────────────────────────────────────────────────── */}
        <Sec id="entry-logic" title="Entry logic">
          {/* Mini charts + win rates */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:12, marginBottom:28 }}>
            {[
              { badge:'BREAKOUT', color:'#fb923c', name:'Momentum Breakout',     chart:<MiniChart candles={MB_CANDLES}  resistanceY={57} />, winRate:'~58%', mode:'Momentum' },
              { badge:'VWAP',     color:'#38bdf8', name:'VWAP Reclaim',          chart:<MiniChart candles={VR_CANDLES}  vwapY={63} />,       winRate:'~62%', mode:'Reversal' },
              { badge:'ORB',      color:'#a78bfa', name:'Opening Range Breakout', chart:<MiniChart candles={ORB_CANDLES} orbHiY={65} orbLoY={53} orbBars={4} />, winRate:'~57%', mode:'Breakout' },
            ].map(({ badge, color, name, chart, winRate, mode }) => (
              <div key={badge} style={{ padding:'14px 14px', background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:8 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                  <span style={{ fontSize:9, fontWeight:700, letterSpacing:'0.07em', color }}>{badge}</span>
                  <span style={{ fontSize:9, fontWeight:600, letterSpacing:'0.04em', color:T.fgTertiary }}>{mode} entry</span>
                </div>
                <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:10 }}>{name}</div>
                {chart}
                <div style={{ marginTop:8, display:'flex', alignItems:'baseline', gap:5 }}>
                  <span style={{ fontSize:16, fontWeight:700, color:T.fgPrimary, fontFamily:'monospace' }}>{winRate}</span>
                  <span style={{ fontSize:10, color:T.fgTertiary }}>confirmed-signal est.</span>
                </div>
              </div>
            ))}
          </div>

          {/* Three v3 entry modes */}
          <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:12 }}>Entry modes</div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:12, marginBottom:32 }}>
            {[
              {
                label:'Reversal Entry',
                strategies:'VWAP Reclaim · VWAP Failure · Failed BK Fade',
                steps:[
                  'Price must touch or sweep a key level zone.',
                  'A valid reversal pattern must form at that zone.',
                  'The next candle must close in the expected direction.',
                  'The confirmation candle must not damage R/R.',
                  'Enter only if R/R to Target 1 ≥ 1.2.',
                ],
              },
              {
                label:'Breakout Entry',
                strategies:'ORB · Pullback Continuation',
                steps:[
                  'An inside bar, doji, or compression pattern must form at a key level zone.',
                  'Enter on the break of the pattern only — price must not have already extended far from the level.',
                  'Require a close beyond the zone, not just a wick.',
                ],
              },
              {
                label:'Momentum Entry',
                strategies:'Momentum Breakout',
                steps:[
                  'A marubozu or strong continuation sequence must break a major level zone.',
                  'Wait for the first retest of that zone.',
                  'Enter only if the retest holds and the next candle confirms continuation.',
                ],
              },
            ].map(({ label, strategies, steps }) => (
              <div key={label} style={{ padding:'16px 16px', background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:8 }}>
                <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:5 }}>{label}</div>
                <div style={{ fontSize:10, fontFamily:'monospace', color:T.fgTertiary, marginBottom:12, lineHeight:1.5 }}>{strategies}</div>
                <ol style={{ margin:0, padding:'0 0 0 14px' }}>
                  {steps.map((s, i) => (
                    <li key={i} style={{ fontSize:11.5, color:T.fgSecondary, lineHeight:1.6, marginBottom: i < steps.length-1 ? 6 : 0 }}>{s}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>

          {/* Worked example */}
          <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:4 }}>Worked example — NVDA Momentum Breakout</div>
          <div style={{ fontSize:11, color:T.fgTertiary, marginBottom:20, fontStyle:'italic' }}>Hypothetical. Shows signal → entry → management → exit.</div>
          <div style={{ position:'relative', paddingLeft:32 }}>
            <div style={{ position:'absolute', left:8, top:8, bottom:8, width:1, background:T.borderDefault }} />
            {[
              { n:1, label:'Signal fires — 10:23 AM',         detail:'NVDA closes above 5-bar high ($871.20) on 2.1× SIP volume. ADX = 28. Confirmation score 4/5. R:R = 2.5×.' },
              { n:2, label:'Bracket placed — 10:23 AM',       detail:'Limit buy $875.40. Stop $862.00 (−$13.40). Target $910.00. 16 shares. Alpaca bracket confirmed on exchange.' },
              { n:3, label:'Break-even at 1R — 11:14 AM',     detail:'Price hits $888.80. Sell 8 shares at market. Stop moved to $875.40. Remaining 8 shares are risk-free.' },
              { n:4, label:'Trail active — 11:14 → 2:38 PM',  detail:'8 shares trail a chandelier stop (highest close − 2 × ATR). Session high = $906.20. Trail = $901.50.' },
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
                { label:'Break-even at 1R',   danger:false, desc:'When price reaches 1× risk in profit: sell 50% at market, move stop to entry. The second half is now a free ride with zero downside.' },
                { label:'Chandelier trail',   danger:false, desc:'Remaining 50% trails a chandelier stop (highest close − 2 × ATR). Updated every 60 s. Locks gains while letting winners extend.' },
                { label:'Hard stop (Alpaca)', danger:true,  desc:'Stop-loss bracket leg lives on Alpaca and fires independently of the daemon. The loss cap is always honoured, even if the daemon crashes.' },
                { label:'EOD flatten 3:45 PM',danger:false, desc:'All positions forcibly closed at 3:45 PM ET. No overnight holds. Eliminates earnings gap risk and after-hours illiquidity.' },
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

        {/* ── Conviction scoring ───────────────────────────────────────────────── */}
        <Sec id="conviction" title="Conviction scoring  (0 – 5 points)">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            Each point earned tightens the case that this particular signal, at this particular time, is worth the risk. Conviction score drives <strong style={{ color:T.fgPrimary }}>position size</strong> — a separate pattern confirmation score (0–5) gates <strong style={{ color:T.fgPrimary }}>autopilot eligibility</strong>. Both scores are computed independently; both must be satisfied for real capital to be risked.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:16 }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:50 }}>Pts</th>
                <th style={{ ...TH, width:200 }}>Criterion</th>
                <th style={{ ...TH }}>Why it matters</th>
              </tr>
            </thead>
            <tbody>
              {[
                { pts:'+1', label:'HTF trend aligned',      desc:'Daily / 1-hour chart trend matches signal direction. Reduces counter-trend trades that work against the larger structure.' },
                { pts:'+1', label:'Volume surge ≥ 2×',      desc:'Volume more than double the 20-bar average. Extra conviction that institutional money is behind the move.' },
                { pts:'+1', label:'R/R ≥ 3.0',              desc:'Risk/reward ratio above 3.0 — structurally superior setup where winners compound faster than losers.' },
                { pts:'+1', label:'Strong body ≥ 1 × ATR',  desc:'Candle body equals or exceeds the full ATR. Decisive institutional bar with no ambiguity about direction.' },
                { pts:'+1', label:'Feed agreement',         desc:'Alpaca and Yahoo prices within 0.5% of each other. Confirms no stale data or crossed-wire pricing error.' },
              ].map(({ pts, label, desc }) => (
                <tr key={label} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:700, fontFamily:'monospace', color:T.fgPrimary, fontSize:14 }}>{pts}</td>
                  <td style={{ ...TD, fontWeight:600, color:T.fgPrimary, whiteSpace:'nowrap' }}>{label}</td>
                  <td style={{ ...TD }}>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:0 }}>
            Score 5 = 20 shares (max) · Score 0 = 5 shares (min). Conviction score controls sizing, not entry gating.
            A separate pattern confirmation score (0–5, next section) independently gates autopilot eligibility:
            confirmation score &lt; 4 → paper/shadow trade only · ≥ 4 → real order placed.
          </p>
        </Sec>

        {/* ── Pattern confirmation gate ─────────────────────────────────────────── */}
        <Sec id="pattern-gate" title="Pattern confirmation gate  (0 – 5 criteria)">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:600 }}>
            Before autopilot places a real order, the signal must score at least 4 out of 5 on this independent gate. Every criterion is evaluated on the bars at the moment the strategy fires. Score &lt; 4 → the signal runs as a paper shadow trade only. Score ≥ 4 → eligible for real execution.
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
                { pts:'+1', label:'Pattern at key level',       desc:'The pattern candle\'s high, low, open, or close falls within ±0.3% of a key level: PDH, PDL, PDC, VWAP, ORH, ORL, or the nearest swing high/low. Levels within 0.05% of each other are merged — the outer extreme is kept.' },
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
          <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
            Each strategy has natural patterns that confirm it. The engine detects any of the 13 patterns — these are the ones that appear most often in practice for each setup.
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
                { badge:'BREAKOUT', col:'#fb923c', setup:'Momentum Breakout',    patterns:'Marubozu Bull · 3 White Soldiers',           level:'5-bar high / swing high',   why:'A clean close-above needs a strong-bodied candle — no wicks, high body ratio. Marubozu is the gold standard. 3WS confirms trending conviction.' },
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
          <div style={{ height:24 }} />
          <div style={{ fontSize:10, fontWeight:700, letterSpacing:'0.09em', textTransform:'uppercase', color:T.fgTertiary, marginBottom:12 }}>Estimated win-rate bands</div>
          <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
            Practical testing ranges per pattern when confirmed at the right key level. Not guarantees — the system tracks actual results in the Journal analytics.
          </p>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:180 }}>Pattern</th>
                <th style={{ ...TH, width:220 }}>Best location</th>
                <th style={{ ...TH, width:150 }}>Est. win-rate band</th>
              </tr>
            </thead>
            <tbody>
              {[
                { pattern:'Hammer / Pin Bar',              loc:'PDL · VWAP · support',            band:'50% – 62%' },
                { pattern:'Shooting Star / Inv. Hammer',   loc:'PDH · PDC · resistance',          band:'50% – 62%' },
                { pattern:'Bullish Engulfing',             loc:'Support · VWAP reclaim',          band:'52% – 65%' },
                { pattern:'Bearish Engulfing',             loc:'PDH · PDC · resistance',          band:'52% – 66%' },
                { pattern:'Doji + confirmation',           loc:'Major level only',                band:'48% – 58%' },
                { pattern:'Inside Bar breakout',           loc:'Trend or compression at level',   band:'48% – 60%' },
                { pattern:'Marubozu breakout',             loc:'Break-and-hold of major level',   band:'55% – 70%' },
                { pattern:'Tweezer Bottom',                loc:'Major support',                   band:'50% – 60%' },
                { pattern:'Tweezer Top',                   loc:'Major resistance',                band:'50% – 60%' },
                { pattern:'Morning Star',                  loc:'Major bottom / PDL sweep',        band:'55% – 68%' },
                { pattern:'Evening Star',                  loc:'Major top / PDH sweep',           band:'55% – 68%' },
                { pattern:'Three White Soldiers',          loc:'Trend continuation',              band:'54% – 66%' },
                { pattern:'Three Black Crows',             loc:'Trend continuation',              band:'54% – 66%' },
              ].map(({ pattern, loc, band }) => (
                <tr key={pattern} style={{ borderBottom:`0.5px solid ${T.borderDefault}` }}>
                  <td style={{ ...TD, fontWeight:600, color:T.fgPrimary }}>{pattern}</td>
                  <td style={{ ...TD, color:T.fgSecondary }}>{loc}</td>
                  <td style={{ ...TD, fontFamily:'monospace', fontWeight:600, color:'#2dd4bf' }}>{band}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Sec>

        {/* ── Learning ladder ───────────────────────────────────────────────────── */}
        <Sec id="learning" title="How autopilot earns the right to trade">
          <p style={{ fontSize:13, color:T.fgSecondary, lineHeight:1.65, margin:'0 0 20px', maxWidth:580 }}>
            Autopilot never commits real capital to a setup it hasn't proven in simulation first. Every strategy × stock class combination climbs a three-stage validation ladder. Only validated setups trade at full size.
          </p>

          <table style={{ width:'100%', borderCollapse:'collapse', marginBottom:32 }}>
            <thead>
              <tr>
                <th style={{ ...TH, width:30 }}>#</th>
                <th style={{ ...TH, width:90 }}>Stage</th>
                <th style={{ ...TH, width:260 }}>Threshold to advance</th>
                <th style={{ ...TH, width:110 }}>Position size</th>
                <th style={{ ...TH }}>What happens</th>
              </tr>
            </thead>
            <tbody>
              {[
                { n:'1', label:'Shadow',  col:'#fbbf24', threshold:'None — runs from day one',                                  size:'No orders',    desc:'Every qualifying signal runs as a paper trade in the background. Entry, stop, and target tracked. No capital at risk.' },
                { n:'2', label:'Limited', col:'#a78bfa', threshold:'≥ 20 shadow trades · expectancy ≥ $0.10/trade',             size:'Half size',    desc:'Positive expected value confirmed across 20 simulations. Real paper orders placed at half position. Still proving itself.' },
                { n:'3', label:'Full',    col:'#2dd4bf', threshold:'≥ 50 trades · expectancy ≥ $0.15 · profit factor ≥ 1.3',   size:'Full (0–20 shares)', desc:'Winners outweigh losers by ≥ 30% (PF ≥ 1.3) across 50+ trades. Autopilot trades at full conviction-based sizing.' },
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
            <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.65, margin:'0 0 16px', maxWidth:580 }}>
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
                  { bucket:'ETF',       col:'#38bdf8', examples:'SPY · QQQ',                      desc:'Index funds. Most liquid, tightest spreads, lowest intraday volatility. Best for learning phase baseline.' },
                  { bucket:'Mega Cap',  col:'#a78bfa', examples:'AAPL · MSFT · NVDA · GOOGL',     desc:'$500B+ companies. High liquidity, well-behaved technically, deep order books.' },
                  { bucket:'High Beta', col:'#fb923c', examples:'TSLA · HOOD · ASTS · CRWV',      desc:'Volatile momentum names. Higher reward potential, wider stops required, more false signals.' },
                  { bucket:'Other',     col:'#6b7280', examples:'Mid/small cap, sector plays',     desc:'Everything else. Bench rotation candidates fill this bucket.' },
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
                At ~10–15 trades/day across 3–4 active buckets, each bucket reaches <span style={{ color:'#a78bfa' }}>Limited</span> in 1–2 weeks and <span style={{ color:'#2dd4bf' }}>Full</span> validation in 3–5 weeks — assuming genuine edge. Fewer, higher-quality signals extend the timeline but produce more reliable data.
              </div>
            </div>
            <div style={{ padding:'16px 20px', background:T.bgPrimary }}>
              <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:8 }}>Same-day re-entry is blocked</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>
                If a symbol stops out during the session, autopilot will not re-enter it for the rest of the day — even if a new signal fires. The loss signals the setup isn't working in current conditions. Shadow trades continue so learning doesn't pause.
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
