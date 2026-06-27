// src/flow-trade/v2/Strategies.jsx
import { useState, useEffect } from 'react'
import {
  Zap, CheckCircle2, Circle, Clock,
  ShieldCheck, AlertTriangle, Target, StopCircle, ArrowUpRight,
  Activity, TrendingUp, BarChart2, Eye, ArrowRight, Ban,
  Layers, Percent, Volume2, Timer, GraduationCap, FlaskConical,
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
      {/* ORB range shading */}
      {orbHiY != null && (
        <>
          <rect
            x={padL} y={py(orbHiY)}
            width={chartW * (orbBars / n)}
            height={py(orbLoY) - py(orbHiY)}
            fill="rgba(251,191,36,0.09)" stroke="rgba(251,191,36,0.30)"
            strokeWidth={0.75} strokeDasharray="3,2"
          />
          <text x={padL + 3} y={py(orbHiY) - 3} fontSize={6.5} fill="rgba(251,191,36,0.7)" fontFamily="monospace">ORB range</text>
          <line x1={padL + chartW * (orbBars / n)} y1={py(orbHiY)} x2={W - padR} y2={py(orbHiY)} stroke="rgba(251,191,36,0.35)" strokeWidth={0.5} strokeDasharray="3,2" />
          <line x1={padL + chartW * (orbBars / n)} y1={py(orbLoY)} x2={W - padR} y2={py(orbLoY)} stroke="rgba(251,191,36,0.35)" strokeWidth={0.5} strokeDasharray="3,2" />
        </>
      )}

      {/* Resistance level */}
      {resistanceY != null && (
        <>
          <line x1={padL} y1={py(resistanceY)} x2={W - padR} y2={py(resistanceY)} stroke="rgba(248,113,113,0.5)" strokeWidth={0.75} strokeDasharray="3,2" />
          <text x={W - padR + 2} y={py(resistanceY) + 3.5} fontSize={6.5} fill="rgba(248,113,113,0.75)" fontFamily="monospace">HI</text>
        </>
      )}

      {/* VWAP line */}
      {vwapY != null && (
        <>
          <line x1={padL} y1={py(vwapY)} x2={W - padR} y2={py(vwapY)} stroke="rgba(167,139,250,0.75)" strokeWidth={1} strokeDasharray="4,2" />
          <text x={W - padR + 2} y={py(vwapY) + 3.5} fontSize={6.5} fill="#a78bfa" fontFamily="monospace">V</text>
        </>
      )}

      {/* Volume bars (bottom) */}
      {candles.map((c, i) => {
        const x = padL + i * cW + gap
        const bull = c.c >= c.o
        const col = c.trigger ? '#2dd4bf' : bull ? 'rgba(45,212,191,0.55)' : 'rgba(248,113,113,0.55)'
        const vh = pv(c.vol)
        return (
          <rect key={`v${i}`} x={x} y={H - vh} width={bW} height={vh}
            fill={col} opacity={c.trigger ? 0.75 : 0.30} rx={0.5} />
        )
      })}

      {/* Candles */}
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
            {c.trigger && (
              <rect x={x - 2} y={bTop - 3} width={bW + 4} height={bH + 6}
                rx={2} fill="rgba(45,212,191,0.10)" stroke="rgba(45,212,191,0.45)" strokeWidth={0.75} />
            )}
            <line x1={mx} y1={py(c.h)} x2={mx} y2={py(c.l)} stroke={col} strokeWidth={0.9} />
            <rect x={x} y={bTop} width={bW} height={bH} fill={col} rx={0.75} />
          </g>
        )
      })}
    </svg>
  )
}

// ── Filter pill ─────────────────────────────────────────────────────────────────
function Pill({ ok, label, value }) {
  const T = useT()
  const col = ok === null ? T.fgTertiary : ok ? '#2dd4bf' : '#fbbf24'
  const bg  = ok === null ? 'rgba(255,255,255,0.04)' : ok ? 'rgba(45,212,191,0.08)' : 'rgba(251,191,36,0.08)'
  return (
    <div style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:6, background:bg, border:`0.5px solid ${col}33`, fontSize:11, color:col }}>
      {ok === null ? <Circle size={9} /> : ok ? <CheckCircle2 size={9} /> : <AlertTriangle size={9} />}
      <span style={{ fontWeight:500 }}>{label}</span>
      {value != null && <span style={{ opacity:0.65, fontFamily:'monospace', marginLeft:2 }}>{value}</span>}
    </div>
  )
}

// ── Condition row ───────────────────────────────────────────────────────────────
function Cond({ label, value, sub }) {
  const T = useT()
  return (
    <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', padding:'8px 0', borderBottom:`0.5px solid ${T.borderDefault}` }}>
      <span style={{ fontSize:12, color:T.fgSecondary }}>{label}</span>
      <div style={{ textAlign:'right', maxWidth:'58%' }}>
        <div style={{ fontSize:12, color:T.fgPrimary, fontWeight:600 }}>{value}</div>
        {sub && <div style={{ fontSize:11, color:T.fgTertiary, marginTop:2 }}>{sub}</div>}
      </div>
    </div>
  )
}

// ── Signal card anatomy ─────────────────────────────────────────────────────────
function Anatomy() {
  const T = useT()
  const parts = [
    { n:'1', label:'Setup badge',          col:'#e879f9', desc:'Strategy name colour-coded by type. Orange = Breakout, Sky = VWAP, Purple = ORB. "TOP PICK" badge appears when conviction ≥ 4.' },
    { n:'2', label:'Ticker + direction',   col:'#e879f9', desc:'Symbol, LONG / SHORT chip (teal / coral), live price, and % change from open.' },
    { n:'3', label:'AI Analysis',          col:'#e879f9', desc:'Plain-English reason the setup fired — volume multiple, key level broken, candle quality.' },
    { n:'4', label:'E / SL / TP / R:R',   col:'#e879f9', desc:'Entry zone midpoint · Stop-loss · Take-profit target · Risk:reward ratio. SL is red, TP is teal, R:R is magenta.' },
    { n:'5', label:'Conviction dots',      col:'#e879f9', desc:'0 – 5 filled dots (magenta). Drives position size: 5 dots = max shares. Feed badge confirms price data is consistent across sources.' },
    { n:'6', label:'Action',               col:'#2dd4bf', desc:'Autopilot: fires automatically. Approval mode: tap to confirm before the bracket order reaches Alpaca.' },
  ]
  return (
    <div style={{ display:'flex', gap:28, alignItems:'flex-start', flexWrap:'wrap' }}>
      {/* Mock card */}
      <div style={{ width:214, flexShrink:0, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderRadius:10, overflow:'hidden' }}>
        {/* Row 1 */}
        <div style={{ padding:'9px 12px 0', display:'flex', justifyContent:'space-between' }}>
          <span style={{ padding:'2px 7px', borderRadius:4, fontSize:10, fontWeight:600, background:'rgba(251,146,60,0.15)', color:'#fb923c' }}>BREAKOUT</span>
          <span style={{ padding:'2px 6px', borderRadius:4, fontSize:10, fontWeight:600, background:'rgba(217,70,239,0.12)', color:'#e879f9' }}>TOP PICK ★</span>
        </div>
        {/* Row 2 */}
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
        {/* Row 3 — name */}
        <div style={{ padding:'3px 12px 6px' }}>
          <span style={{ fontSize:10, color:T.fgTertiary }}>NVIDIA Corporation</span>
        </div>
        {/* Row 4 — AI analysis */}
        <div style={{ padding:'6px 12px', fontSize:11, color:T.fgSecondary, lineHeight:1.45, borderTop:`0.5px solid ${T.borderDefault}`, borderBottom:`0.5px solid ${T.borderDefault}` }}>
          Bar closed above 5-bar high $871.20 on 2.1× avg volume. Clean body, no sweep.
        </div>
        {/* Row 5 — mini chart */}
        <div style={{ padding:'4px 12px', borderBottom:`0.5px solid ${T.borderDefault}` }}>
          <svg viewBox="0 0 190 32" style={{ width:'100%', height:32 }}>
            {[3.5,3,4,3.5,3,7.5].map((h,i)=>(
              <rect key={i} x={i*32+1} y={32-h*4} width={28} height={h*4-1} fill={i===5?'#2dd4bf':'rgba(45,212,191,0.38)'} rx={1} />
            ))}
          </svg>
        </div>
        {/* Row 6 — levels */}
        <div style={{ display:'flex', borderBottom:`0.5px solid ${T.borderDefault}` }}>
          {[['E','$875',T.fgPrimary],['SL','$862','#f87171'],['TP','$910','#2dd4bf'],['R:R','2.5×','#e879f9']].map(([k,v,c])=>(
            <div key={k} style={{ flex:1, padding:'6px 4px', textAlign:'center' }}>
              <div style={{ fontSize:9, color:T.fgTertiary, marginBottom:2 }}>{k}</div>
              <div style={{ fontSize:11, fontWeight:600, color:c, fontFamily:'monospace' }}>{v}</div>
            </div>
          ))}
        </div>
        {/* Row 7 — conviction + feed */}
        <div style={{ padding:'7px 12px 9px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div style={{ display:'flex', gap:4 }}>
            {[1,2,3,4,5].map(d=>(
              <div key={d} style={{ width:8, height:8, borderRadius:'50%', background: d<=4 ? '#e879f9' : T.borderDefault }} />
            ))}
          </div>
          <span style={{ fontSize:10, padding:'2px 7px', borderRadius:4, background:'rgba(45,212,191,0.10)', color:'#2dd4bf', fontWeight:500 }}>Feed ✓</span>
        </div>
      </div>

      {/* Labels */}
      <div style={{ flex:1, minWidth:200, display:'flex', flexDirection:'column', gap:14, paddingTop:4 }}>
        {parts.map((p) => (
          <div key={p.n} style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
            <div style={{ width:24, height:24, borderRadius:'50%', background:`${p.col}18`, border:`0.5px solid ${p.col}55`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, fontSize:12, fontWeight:700, color:p.col }}>
              {p.n}
            </div>
            <div>
              <div style={{ fontSize:13, fontWeight:700, color:T.fgPrimary, marginBottom:4 }}>{p.label}</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.55 }}>{p.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ── Page ────────────────────────────────────────────────────────────────────────
export function Strategies() {
  const T = useT()
  const { aiMode } = useV2()
  const [status, setStatus] = useState(null)

  useEffect(() => {
    flowTradeApi.getStatus().then(setStatus).catch(() => {})
  }, [])

  const adx      = status?.regimeAdx
  const trending = status?.regimeTrending ?? true

  function Section({ title, children }) {
    return (
      <section style={{ marginBottom:48, borderTop:`1px solid ${T.borderDefault}`, paddingTop:20 }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:20 }}>
          <span style={{ width:3, height:18, borderRadius:2, background:'#2dd4bf', flexShrink:0 }} />
          <h2 style={{ fontSize:15, fontWeight:700, color:T.fgPrimary, margin:0 }}>{title}</h2>
        </div>
        {children}
      </section>
    )
  }

  return (
    <div style={{ padding:'32px 28px 64px', maxWidth:980, margin:'0 auto' }}>

      {/* Header */}
      <div style={{ marginBottom:40, paddingBottom:28, borderBottom:`1px solid ${T.borderDefault}` }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
          <div style={{ width:36, height:36, borderRadius:9, background:'rgba(45,212,191,0.12)', border:'0.5px solid rgba(45,212,191,0.3)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <Activity size={18} style={{ color:'#2dd4bf' }} />
          </div>
          <div>
            <h1 style={{ fontSize:24, fontWeight:700, color:T.fgPrimary, margin:0, letterSpacing:'-0.01em' }}>How Flow Trade selects signals</h1>
            <div style={{ fontSize:11, color:T.fgTertiary, marginTop:2, letterSpacing:'0.04em', textTransform:'uppercase' }}>Signal intelligence · Rule-based · Regime-aware</div>
          </div>
        </div>
        <p style={{ fontSize:14, color:T.fgSecondary, lineHeight:1.7, maxWidth:660, margin:0 }}>
          Five proven intraday strategies run in parallel, each self-gated to the market regimes it's built for. A signal only reaches your dashboard — or triggers an autopilot order — when <strong style={{ color:T.fgPrimary }}>every filter below passes</strong>.
        </p>
      </div>

      {/* ── Today's setup ──────────────────────────────────────────────────── */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', marginBottom:40, borderRadius:10, border:`0.5px solid ${T.borderDefault}`, overflow:'hidden' }}>
        <div style={{ padding:'20px 22px', borderRight:`0.5px solid ${T.borderDefault}`, background: adx != null ? (trending ? 'rgba(45,212,191,0.04)' : 'rgba(251,191,36,0.04)') : 'transparent' }}>
          <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:12 }}>
            <BarChart2 size={13} style={{ color:T.fgTertiary }} />
            <div style={{ fontSize:10, fontWeight:600, color:T.fgTertiary, letterSpacing:'0.08em', textTransform:'uppercase' }}>Market Regime · SPY ADX</div>
          </div>
          <div style={{ display:'flex', alignItems:'baseline', gap:8, marginBottom:8 }}>
            <span style={{ fontSize:44, fontWeight:700, fontFamily:'monospace', lineHeight:1, color:trending ? '#2dd4bf' : '#fbbf24' }}>
              {adx != null ? Math.round(adx) : '—'}
            </span>
            {adx != null && <span style={{ fontSize:12, color:T.fgTertiary }}>/14</span>}
          </div>
          <div style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'4px 8px', borderRadius:5, background: adx == null ? 'rgba(251,191,36,0.1)' : trending ? 'rgba(45,212,191,0.1)' : 'rgba(251,191,36,0.1)', border:`0.5px solid ${adx == null ? 'rgba(251,191,36,0.25)' : trending ? 'rgba(45,212,191,0.25)' : 'rgba(251,191,36,0.25)'}` }}>
            <span style={{ width:6, height:6, borderRadius:'50%', background: adx == null ? '#fbbf24' : trending ? '#2dd4bf' : '#fbbf24', flexShrink:0 }} />
            <span style={{ fontSize:11, fontWeight:500, color: adx == null ? '#fbbf24' : trending ? '#2dd4bf' : '#fbbf24' }}>
              {adx == null ? 'Warming up — ~70 min needed' : trending ? 'Trending — breakout setups live' : 'Choppy — fade mode active'}
            </span>
          </div>
        </div>
        <div style={{ padding:'20px 22px', borderRight:`0.5px solid ${T.borderDefault}` }}>
          <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:12 }}>
            <Timer size={13} style={{ color:T.fgTertiary }} />
            <div style={{ fontSize:10, fontWeight:600, color:T.fgTertiary, letterSpacing:'0.08em', textTransform:'uppercase' }}>Signal window</div>
          </div>
          <div style={{ fontSize:20, fontWeight:700, color:T.fgPrimary, marginBottom:8, fontFamily:'monospace' }}>9:45 – 3:45 ET</div>
          <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>First 15 min skipped (ORB builds + volatility settles). Last 15 min flattens all positions — no overnight holds.</div>
        </div>
        <div style={{ padding:'20px 22px' }}>
          <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:12 }}>
            <ShieldCheck size={13} style={{ color:T.fgTertiary }} />
            <div style={{ fontSize:10, fontWeight:600, color:T.fgTertiary, letterSpacing:'0.08em', textTransform:'uppercase' }}>Risk per trade</div>
          </div>
          <div style={{ fontSize:20, fontWeight:700, color:T.fgPrimary, marginBottom:8, fontFamily:'monospace' }}>0.5% of equity</div>
          <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>Conviction (0–5) scales position size. Daily loss cap −2% halts all trading for the session.</div>
        </div>
      </div>

      {/* ── Active filters ────────────────────────────────────────────────── */}
      <Section title="Active filters — all must pass">
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(240px, 1fr))', gap:8 }}>
          {[
            { ok:trending,  Icon:BarChart2,    label:'ADX Regime',        value: adx != null ? `SPY ADX ${Math.round(adx)}` : 'warming…', desc:'14-period Wilder\'s ADX on 5-min SPY bars. ≥ 20 = trending — breakout, ORB & pullback setups fire. Below 20 = choppy — directional setups pause and the failed-breakout fade takes over.' },
            { ok:true,      Icon:Volume2,       label:'SIP Volume',        value:'Consolidated tape', desc:'Volume is read from the Securities Information Processor feed — the consolidated tape across all exchanges. Eliminates venue-specific noise and dark pool distortion.' },
            { ok:true,      Icon:Target,        label:'R/R ≥ 2.0',         value:'Min risk/reward', desc:'Every trade must offer at least 2× reward for 1× of risk. If stop and target don\'t produce this ratio, the setup is skipped regardless of signal quality.' },
            { ok:true,      Icon:Timer,         label:'Signal window',      value:'9:45 AM – 3:45 PM ET', desc:'First 15 min excluded so the ORB range can form and opening volatility settles. Last 15 min forces all positions flat — no overnight gap exposure.' },
            { ok:true,      Icon:Layers,        label:'Max positions',      value:'3 open at once', desc:'Never more than 3 positions open simultaneously. Caps total portfolio exposure and prevents a single bad regime compounding across too many trades.' },
            { ok:true,      Icon:ShieldCheck,   label:'Daily loss gate',    value:'−2% equity halts', desc:'If cumulative P&L for the session hits −2% of account equity, trading halts for the rest of the day. Prevents revenge-trading after a rough morning.' },
            { ok:true,      Icon:AlertTriangle, label:'3 consec. losses',   value:'Auto-halt session', desc:'Three consecutive losses triggers a session pause. A losing streak is often a signal that the market regime has shifted before the ADX catches up.' },
          ].map(({ ok, Icon, label, value, desc }) => {
            const col = ok ? '#2dd4bf' : '#fbbf24'
            return (
              <div key={label} style={{ padding:'14px 14px 14px 16px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderLeft:`2.5px solid ${col}`, position:'relative', overflow:'hidden' }}>
                <div style={{ position:'absolute', top:0, right:0, width:60, height:60, background:`${col}07`, borderRadius:'0 8px 0 60px', pointerEvents:'none' }} />
                <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:7 }}>
                  <div style={{ width:22, height:22, borderRadius:5, background:`${col}18`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                    <Icon size={12} style={{ color:col }} />
                  </div>
                  <span style={{ fontSize:12, fontWeight:700, color:col }}>{label}</span>
                </div>
                <div style={{ fontSize:10.5, fontFamily:'monospace', color:T.fgTertiary, marginBottom:7, fontWeight:500 }}>{value}</div>
                <div style={{ fontSize:11, color:T.fgSecondary, lineHeight:1.6 }}>{desc}</div>
              </div>
            )
          })}
        </div>
      </Section>

      {/* ── Strategy comparison table ──────────────────────────────────────── */}
      <Section title="The five strategies">
        <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:'0 0 18px' }}>
          Five rule modules run in parallel, each self-gating to the regimes it's designed for. The full roster is below; three flagship setups are then broken down in depth.
        </p>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(280px, 1fr))', gap:10, marginBottom:30 }}>
          {[
            { badge:'BREAKOUT', color:'#fb923c', name:'Momentum Breakout',      setup:'momentum_breakout',            dir:'Long / Short', regimes:'trend_expansion · open_drive',                 trigger:'Close beyond the 5-bar high/low on ≥ 1.5× volume, clean body (no sweep).' },
            { badge:'ORB',      color:'#a78bfa', name:'Opening Range Breakout',  setup:'orb',                          dir:'Long / Short', regimes:'trend_expansion · open_drive',                 trigger:'Break of the 9:30–10:00 opening range; measured-move target.' },
            { badge:'VWAP',     color:'#38bdf8', name:'VWAP Reclaim / Failure',  setup:'vwap_reclaim · vwap_failure',  dir:'Long & Short', regimes:'trend_expansion · trend_pullback · range',     trigger:'Close back across VWAP after 3+ bars on the other side, on volume.' },
            { badge:'PULLBACK', color:'#34d399', name:'Pullback Continuation',   setup:'pullback_continuation',        dir:'Long / Short', regimes:'trend_expansion · trend_pullback',             trigger:'Strong impulse bar → 2–6 bar controlled pullback → close back in trend.' },
            { badge:'FADE',     color:'#fb7185', name:'Failed Breakout Fade',    setup:'failed_breakout_fade',         dir:'Long / Short', regimes:'range · no_trade_chop',                        trigger:'A breakout that closes back inside the level — fade it toward VWAP.' },
          ].map((s) => (
            <div key={s.name} style={{ padding:'12px 14px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}` }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:7 }}>
                <span style={{ padding:'2px 7px', borderRadius:4, fontSize:10, fontWeight:700, letterSpacing:'0.05em', background:`${s.color}1a`, color:s.color }}>{s.badge}</span>
                <span style={{ fontSize:13, fontWeight:700, color:T.fgPrimary }}>{s.name}</span>
              </div>
              <div style={{ fontSize:10.5, fontFamily:'monospace', color:T.fgTertiary, marginBottom:7 }}>{s.setup}</div>
              <div style={{ fontSize:11.5, color:T.fgSecondary, lineHeight:1.5, marginBottom:8 }}>{s.trigger}</div>
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:10.5, color:T.fgTertiary }}>{s.dir}</span>
                <span style={{ fontSize:10, color:T.fgTertiary, fontFamily:'monospace', textAlign:'right' }}>{s.regimes}</span>
              </div>
            </div>
          ))}
        </div>
        <div style={{ fontSize:11, fontWeight:600, color:T.fgTertiary, letterSpacing:'0.04em', textTransform:'uppercase', marginBottom:14 }}>Three flagship setups in depth</div>
        {(() => {
          const cols = [
            { badge:'BREAKOUT', badgeColor:'#fb923c', name:'Momentum Breakout',    chart:<MiniChart candles={MB_CANDLES}  resistanceY={57} />,                              edge:'Volume ≥ 1.5× eliminates 60–70% of false breaks. Performs best in trending markets — now gated by ADX ≥ 20.',    winRate:'~42%' },
            { badge:'VWAP',     badgeColor:'#38bdf8', name:'VWAP Reclaim',         chart:<MiniChart candles={VR_CANDLES}  vwapY={63} />,                                    edge:'VWAP is the institutional fair-value anchor. Reclaim after 3+ bars below has ~60% hit rate in momentum markets.', winRate:'~58%' },
            { badge:'ORB',      badgeColor:'#a78bfa', name:'Opening Range Breakout',chart:<MiniChart candles={ORB_CANDLES} orbHiY={65} orbLoY={53} orbBars={4} />,           edge:'Tom Hougaard / Toby Crabel research. Best documented intraday setup. Strongest on gap-and-go days with high pre-market volume.', winRate:'~53%' },
          ]
          const rows = [
            { label:'Setup / Range',  values:[
              { value:'5-bar high/low range',       sub:'breakout above prior resistance' },
              { value:'3+ bars below VWAP',         sub:'pulled away from fair value' },
              { value:'9:30 – 10:00 AM ET',         sub:'first 30 min builds the range' },
            ]},
            { label:'Trigger',        values:[
              { value:'Close above 5-bar high',     sub:'or below low for short' },
              { value:'Close back above VWAP',      sub:'long-only — mean reversion' },
              { value:'Close outside range',        sub:'above high (long) or below low' },
            ]},
            { label:'Volume gate',    values:[
              { value:'≥ 1.5× 20-bar SIP avg',     sub:'filters ghost breakouts' },
              { value:'≥ 1.3× prior bar volume',    sub:'confirms institutional bid' },
              { value:'≥ 1.5× 20-bar SIP avg',     sub:'high-conviction only' },
            ]},
            { label:'Body filter',    values:[
              { value:'Body ≥ 0.8 × ATR',           sub:'removes doji & sweeps' },
              { value:'Body ≥ 0.8 × ATR',           sub:'genuine reclaim, not a wick' },
              { value:'—',                          sub:'' },
            ]},
            { label:'Stop',           values:[
              { value:'30 min cooldown',            sub:'re-entry block per symbol' },
              { value:'Below reclaim low',          sub:'or VWAP − 0.1 × ATR' },
              { value:'Just inside range (0.5%)',   sub:'tight vs measured-move target' },
            ]},
            { label:'Direction',      values:[
              { value:'Long & short',               sub:'whichever side breaks first' },
              { value:'Long only',                  sub:'mean-reversion bias' },
              { value:'ORB height projected',       sub:'measured-move target' },
            ]},
          ]

          const rowBg = (i) => i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'transparent'
          const cellPad = { padding:'10px 14px' }
          const borderR = { borderRight:`0.5px solid ${T.borderDefault}` }
          const borderB = { borderBottom:`0.5px solid ${T.borderDefault}` }

          return (
            <div style={{ overflowX:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', tableLayout:'fixed' }}>
                {/* ── Header: charts ── */}
                <thead>
                  <tr style={{ borderBottom:`1px solid ${T.borderDefault}` }}>
                    <th style={{ width:110, ...cellPad, ...borderR, textAlign:'left', fontWeight:400, color:T.fgTertiary, fontSize:11, verticalAlign:'bottom', paddingBottom:14 }}>Condition</th>
                    {cols.map((c) => (
                      <th key={c.badge} style={{ ...cellPad, ...(c !== cols[cols.length-1] ? borderR : {}), verticalAlign:'top', textAlign:'left' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:10 }}>
                          <span style={{ padding:'2px 7px', borderRadius:4, fontSize:10, fontWeight:700, letterSpacing:'0.05em', background:`${c.badgeColor}1a`, color:c.badgeColor }}>{c.badge}</span>
                          <span style={{ fontSize:14, fontWeight:700, color:T.fgPrimary }}>{c.name}</span>
                        </div>
                        {c.chart}
                      </th>
                    ))}
                  </tr>
                </thead>

                {/* ── Condition rows ── */}
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={row.label} style={{ background:rowBg(ri), borderBottom:`0.5px solid ${T.borderDefault}` }}>
                      <td style={{ ...cellPad, ...borderR, fontSize:11, color:T.fgTertiary, fontWeight:500, verticalAlign:'top', paddingTop:12 }}>{row.label}</td>
                      {row.values.map((v, ci) => (
                        <td key={ci} style={{ ...cellPad, ...(ci < 2 ? borderR : {}), verticalAlign:'top' }}>
                          <div style={{ fontSize:13, fontWeight:600, color:v.value === '—' ? T.fgTertiary : T.fgPrimary }}>{v.value}</div>
                          {v.sub && <div style={{ fontSize:11, color:T.fgTertiary, marginTop:2, lineHeight:1.45 }}>{v.sub}</div>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>

                {/* ── Research edge + win rate ── */}
                <tfoot>
                  <tr style={{ borderTop:`1px solid ${T.borderDefault}` }}>
                    <td style={{ ...cellPad, ...borderR, fontSize:10, fontWeight:600, color:'#a78bfa', letterSpacing:'0.05em', textTransform:'uppercase', verticalAlign:'top', paddingTop:14 }}>Research edge</td>
                    {cols.map((c, i) => (
                      <td key={c.badge} style={{ ...cellPad, ...(i < 2 ? borderR : {}), verticalAlign:'top' }}>
                        <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.55, marginBottom:8 }}>{c.edge}</div>
                        <div style={{ display:'flex', alignItems:'baseline', gap:4 }}>
                          <span style={{ fontSize:22, fontWeight:700, color:'#2dd4bf', fontFamily:'monospace', lineHeight:1 }}>{c.winRate}</span>
                          <span style={{ fontSize:10, color:T.fgTertiary }}>est. win rate</span>
                        </div>
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )
        })()}
      </Section>

      {/* ── Why it works ─────────────────────────────────────────────────────── */}
      <Section title="Why the three flagship edges beat random entry">
        <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', borderRadius:10, border:`0.5px solid ${T.borderDefault}`, overflow:'hidden' }}>
          {[
            { badge:'BREAKOUT', badgeColor:'#fb923c', heading:'Momentum persistence', body:'Stocks that break key resistance on high volume continue directionally ~60% of the time intraday. The 1.5× volume filter cuts false breakouts by 60–70% — the ghost moves that reverse within 1–2 bars before structure resumes.', cite:'Jegadeesh & Titman (1993); Lo & MacKinlay (1990)' },
            { badge:'VWAP',     badgeColor:'#38bdf8', heading:'Institutional fair value', body:"Market makers and algo funds benchmark large orders to VWAP. When price reclaims VWAP after pulling away, that's institutional demand stepping back in at fair value — a high-probability reversal supported by real order flow.", cite:'VWAP execution theory; Kissell (2006)' },
            { badge:'ORB',      badgeColor:'#a78bfa', heading:'Opening range decides the day', body:'The first 30 minutes captures the tug-of-war between buyers and sellers. A high-volume breakout signals that one side has decisively won and continuation follows. The most consistently documented intraday pattern across asset classes.', cite:'Crabel (1990); Hougaard — Trade Like a Casino' },
          ].map((e, i, arr) => (
            <div key={e.badge} style={{ padding:'18px 20px', ...(i < arr.length-1 ? { borderRight:`0.5px solid ${T.borderDefault}` } : {}) }}>
              <span style={{ padding:'2px 7px', borderRadius:4, fontSize:10, fontWeight:700, letterSpacing:'0.05em', background:`${e.badgeColor}1a`, color:e.badgeColor, display:'inline-block', marginBottom:10 }}>{e.badge}</span>
              <div style={{ fontSize:14, fontWeight:700, color:T.fgPrimary, marginBottom:8 }}>{e.heading}</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6, marginBottom:10 }}>{e.body}</div>
              <div style={{ fontSize:10, color:T.fgTertiary, fontStyle:'italic' }}>{e.cite}</div>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Worked trade example ─────────────────────────────────────────────── */}
      <Section title="A trade from signal to close — worked example">
        <div style={{ fontSize:12, color:T.fgTertiary, marginBottom:24, fontStyle:'italic' }}>
          Hypothetical Momentum Breakout on NVDA. Shows how the system enters, manages risk, and exits automatically.
        </div>
        <div style={{ position:'relative', paddingLeft:40 }}>
          <div style={{ position:'absolute', left:10, top:10, bottom:10, width:1.5, background:'linear-gradient(to bottom, rgba(45,212,191,0.4), rgba(251,191,36,0.3))', borderRadius:1 }} />
          {[
            { n:1, color:'#2dd4bf', label:'Signal fires — 10:23 AM ET',          detail:'NVDA closes above its 5-bar high ($871.20) on 2.1× average SIP volume. SPY ADX = 28 (trending). Conviction score: 4/5 — high volume surge, R:R = 2.5×, strong body ≥ ATR, feed agreement. Four of five possible criteria met.' },
            { n:2, color:'#2dd4bf', label:'Bracket order placed — 10:23 AM ET',  detail:'Limit buy at $875.40. Stop-loss: $862.00 (−$13.40 risk). Take-profit: $910.00. R:R = 2.5×. Position: 16 shares (conviction 4 × base 4). Alpaca bracket order confirmed — stop leg lives on exchange independently of the daemon.' },
            { n:3, color:'#a78bfa', label:'Break-even at 1R — 11:14 AM ET',      detail:'Price reaches $888.80 (+$13.40, exactly 1× risk in profit). Autopilot sells 8 shares at market. Stop moved from $862.00 to $875.40 (entry). No further downside risk on remaining 8 shares — the second half is now a free ride.' },
            { n:4, color:'#a78bfa', label:'Chandelier trail active — 11:14 AM → 2:38 PM ET', detail:'Remaining 8 shares trail: stop = highest close − 2 × ATR. Price climbs to $906.20 session high. Trail stop rises to $901.50, locking in $26.10/share on the second half. Daemon polls every 60 s and adjusts the Alpaca order when the stop ticks up.' },
            { n:5, color:'#fbbf24', label:'Trail stop fires — 2:38 PM ET',       detail:'Price dips to $901.50. Trailing stop triggers. 8 shares sold at $901.50. Total P&L: 8 × ($888.80 − $875.40) + 8 × ($901.50 − $875.40) = $107.20 + $208.80 = +$316.00. Trade journaled automatically.' },
          ].map((s, i, arr) => (
            <div key={i} style={{ position:'relative', marginBottom: i < arr.length-1 ? 28 : 0 }}>
              <div style={{ position:'absolute', left:-40, top:0, width:20, height:20, borderRadius:'50%', background:s.color, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10, fontWeight:700, color:'#000', boxShadow:`0 0 0 3px ${s.color}20` }}>
                {s.n}
              </div>
              <div style={{ fontSize:13, fontWeight:700, color:T.fgPrimary, marginBottom:5 }}>{s.label}</div>
              <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>{s.detail}</div>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Exit management ─────────────────────────────────────────────────── */}
      <Section title="How every position is managed after entry">
        <div style={{ display:'grid', gridTemplateColumns:'repeat(3, 1fr)', gap:10 }}>
          {[
            { icon:ArrowUpRight, color:'#2dd4bf', label:'Entry',              desc:'Limit order at midpoint of entry zone. Bracket order (stop-loss + take-profit legs) placed on Alpaca simultaneously.' },
            { icon:ShieldCheck,  color:'#2dd4bf', label:'Break-even at 1R',   desc:'When price reaches 1× risk in profit: sell 50% of shares at market, move stop to entry. Zero risk on remaining half.' },
            { icon:TrendingUp,   color:'#a78bfa', label:'Chandelier trail',   desc:'Remaining 50% trails a chandelier stop (highest close − 2 × ATR). Locks in gains while letting winners run.' },
            { icon:StopCircle,   color:'#f87171', label:'Hard stop (Alpaca)', desc:'Stop-loss bracket leg lives on Alpaca and fires independently of the daemon — the loss cap is always honoured.' },
            { icon:Clock,        color:'#fbbf24', label:'EOD flatten 3:45 PM', desc:'All positions forcibly closed at 3:45 PM ET. No overnight holds — avoids earnings gaps and after-hours exposure.' },
          ].map(({ icon: Icon, color, label, desc }) => (
            <div key={label} style={{ padding:'14px 16px', borderRadius:8 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8 }}>
                <Icon size={15} style={{ color, flexShrink:0 }} />
                <span style={{ fontSize:13, fontWeight:700, color:T.fgPrimary }}>{label}</span>
              </div>
              <p style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6, margin:0 }}>{desc}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* ── Signal card anatomy ─────────────────────────────────────────────── */}
      <Section title="Signal card anatomy">
        <Anatomy />
      </Section>

      {/* ── Conviction scoring ──────────────────────────────────────────────── */}
      <Section title="Conviction scoring  (0 – 5 points)">
        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(230px, 1fr))', gap:10, marginBottom:10 }}>
          {[
            { pts:'+1', label:'HTF trend aligned',      desc:'Daily / 1-hour chart trend matches signal direction.' },
            { pts:'+1', label:'Volume surge ≥ 2×',      desc:'Volume more than double the 20-bar average — extra confidence.' },
            { pts:'+1', label:'R/R ≥ 3.0',              desc:'Risk/reward ratio above 3.0 — structurally superior setup.' },
            { pts:'+1', label:'Strong body ≥ 1 × ATR',  desc:'Candle body equals or exceeds full ATR — decisive institutional bar.' },
            { pts:'+1', label:'Feed agreement',         desc:'Alpaca + Yahoo Finance prices within 0.5% — confirms no data error.' },
          ].map(({ pts, label, desc }) => (
            <div key={label} style={{ padding:'12px 14px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, display:'flex', gap:12 }}>
              <div style={{ width:30, height:30, borderRadius:7, background:'rgba(232,121,249,0.12)', border:'0.5px solid rgba(232,121,249,0.30)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, fontSize:13, fontWeight:700, color:'#e879f9' }}>
                {pts}
              </div>
              <div>
                <div style={{ fontSize:13, fontWeight:700, color:T.fgPrimary, marginBottom:4 }}>{label}</div>
                <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.55 }}>{desc}</div>
              </div>
            </div>
          ))}
        </div>
        <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:0 }}>
          Score drives position size: <span style={{ color:T.fgSecondary }}>5 = 20 shares (max)</span> · <span style={{ color:T.fgSecondary }}>0 = 5 shares (min)</span>.
          In Autopilot mode, all actionable signals are placed — conviction score controls sizing, not gating.
        </p>
      </Section>

      {/* ── Autopilot learning ladder ─────────────────────────────────────────── */}
      <Section title="How autopilot earns the right to trade">
        <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:'0 0 20px' }}>
          Autopilot never commits real capital to a setup it hasn't proven in simulation first. Every strategy × stock class × market regime combination runs through a three-stage validation ladder. Only validated setups trade at full size.
        </p>

        {/* Three stages — visual flow */}
        <div style={{ display:'flex', alignItems:'stretch', gap:0, marginBottom:24, position:'relative' }}>
          {[
            { stage:'1', label:'Shadow',  Icon:Eye,            color:'#fbbf24', badge:'Watching only', threshold:'0 trades needed',                                        desc:'Autopilot watches every qualifying signal but places no real orders. Paper trades run in the background — tracking entry, stop, and target — recording whether they would have won or lost. No capital at risk. Starts from day one.' },
            { stage:'2', label:'Limited', Icon:FlaskConical,   color:'#a78bfa', badge:'Half size',     threshold:'≥ 20 shadow trades · expectancy ≥ $0.10/trade',          desc:'The setup has shown positive expected value across at least 20 simulated trades. Autopilot now places real paper orders at half position size — still proving itself, but with skin in the game.' },
            { stage:'3', label:'Full',    Icon:GraduationCap,  color:'#2dd4bf', badge:'Max size',      threshold:'≥ 50 trades · expectancy ≥ $0.15 · profit factor ≥ 1.3', desc:'Winners outweigh losers by at least 30% (profit factor ≥ 1.3) across 50+ trades. Autopilot trades at full conviction-based position size. Maximum shares only here.' },
          ].map((s, i) => (
            <div key={s.stage} style={{ display:'flex', alignItems:'stretch', flex:1, minWidth:0 }}>
              <div style={{ flex:1, padding:'18px 18px 18px 20px', borderRadius: i === 0 ? '10px 0 0 10px' : i === 2 ? '0 10px 10px 0' : 0, border:`0.5px solid ${T.borderDefault}`, borderRight: i < 2 ? 'none' : `0.5px solid ${T.borderDefault}`, background: `${s.color}05`, position:'relative', overflow:'hidden' }}>
                <div style={{ position:'absolute', top:0, left:0, width:'100%', height:3, background:`linear-gradient(90deg, ${s.color}cc, ${s.color}33)` }} />
                <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
                  <div style={{ width:30, height:30, borderRadius:8, background:`${s.color}18`, border:`0.5px solid ${s.color}40`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                    <s.Icon size={15} style={{ color:s.color }} />
                  </div>
                  <div>
                    <div style={{ fontSize:13, fontWeight:700, color:s.color, lineHeight:1 }}>{s.label}</div>
                    <div style={{ fontSize:10, color:`${s.color}99`, fontWeight:500, marginTop:2 }}>Stage {s.stage}</div>
                  </div>
                  <span style={{ marginLeft:'auto', fontSize:10, padding:'3px 8px', borderRadius:20, background:`${s.color}18`, color:s.color, fontWeight:600, whiteSpace:'nowrap', border:`0.5px solid ${s.color}33` }}>{s.badge}</span>
                </div>
                <div style={{ fontSize:10, fontFamily:'monospace', color:T.fgTertiary, marginBottom:10, lineHeight:1.6, padding:'6px 8px', background:'rgba(255,255,255,0.03)', borderRadius:5, border:`0.5px solid ${T.borderDefault}` }}>{s.threshold}</div>
                <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>{s.desc}</div>
              </div>
              {i < 2 && (
                <div style={{ display:'flex', alignItems:'center', justifyContent:'center', width:28, flexShrink:0, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}`, borderLeft:'none', borderRight:'none', zIndex:1 }}>
                  <ArrowRight size={14} style={{ color:T.fgTertiary, opacity:0.5 }} />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Stock buckets */}
        <div style={{ marginBottom:20 }}>
          <div style={{ fontSize:11, fontWeight:600, color:T.fgTertiary, letterSpacing:'0.04em', textTransform:'uppercase', marginBottom:12 }}>Stock buckets — each tracked independently</div>
          <p style={{ fontSize:12, color:T.fgTertiary, lineHeight:1.6, margin:'0 0 12px' }}>
            The scorecard doesn't track individual symbols. It tracks by stock <em>class</em>, so one bad run on NVDA doesn't lock out all mega-caps — it needs a pattern across the whole class before a bucket moves up or gets disabled.
          </p>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(200px, 1fr))', gap:8 }}>
            {[
              { bucket:'ETF',       color:'#38bdf8', examples:'SPY · QQQ',                      desc:'Index funds — most liquid, tightest spreads, lowest volatility.' },
              { bucket:'Mega Cap',  color:'#a78bfa', examples:'AAPL · MSFT · NVDA · GOOGL',     desc:'$500B+ companies. High liquidity, generally well-behaved technically.' },
              { bucket:'High Beta', color:'#fb923c', examples:'TSLA · HOOD · ASTS · CRWV',      desc:'Volatile momentum names. Higher reward potential, wider stops required.' },
              { bucket:'Other',     color:'#6b7280', examples:'Everything else',                 desc:'Mid/small cap, sector plays, and bench rotation candidates.' },
            ].map((b) => (
              <div key={b.bucket} style={{ padding:'12px 14px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}` }}>
                <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:5 }}>
                  <span style={{ width:7, height:7, borderRadius:'50%', background:b.color, flexShrink:0 }} />
                  <span style={{ fontSize:12, fontWeight:700, color:T.fgPrimary }}>{b.bucket}</span>
                </div>
                <div style={{ fontSize:10, fontFamily:'monospace', color:b.color, marginBottom:6 }}>{b.examples}</div>
                <div style={{ fontSize:11, color:T.fgSecondary, lineHeight:1.5 }}>{b.desc}</div>
              </div>
            ))}
          </div>
        </div>

        {/* How long it takes */}
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:16 }}>
          <div style={{ padding:'14px 16px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}` }}>
            <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:6 }}>How long does learning take?</div>
            <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>
              At current signal volume (~10–15 trades/day spread across 3–4 active buckets), each active bucket reaches the <strong style={{ color:'#a78bfa' }}>Limited</strong> stage in roughly <strong style={{ color:T.fgPrimary }}>1–2 weeks</strong> and <strong style={{ color:'#2dd4bf' }}>Full</strong> validation in <strong style={{ color:T.fgPrimary }}>3–5 weeks</strong> — assuming the setup shows genuine edge. Fewer, higher-quality signals extend the timeline but produce more reliable data.
            </div>
          </div>
          <div style={{ padding:'14px 16px', borderRadius:8, background:T.bgSecondary, border:`0.5px solid ${T.borderDefault}` }}>
            <div style={{ fontSize:12, fontWeight:700, color:T.fgPrimary, marginBottom:6 }}>Same-day re-entry is blocked</div>
            <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.6 }}>
              If a symbol stops out during the session, autopilot will not re-enter that symbol for the rest of the day — even if a new signal fires. The loss is a signal that the setup isn't working in current conditions. Shadow trades still run so the learning loop continues.
            </div>
          </div>
        </div>

        {/* Auto-disable */}
        <div style={{ padding:'16px 18px', borderRadius:8, background:'rgba(248,113,113,0.05)', border:'0.5px solid rgba(248,113,113,0.22)', borderLeft:'3px solid #f87171', display:'flex', gap:14, alignItems:'flex-start' }}>
          <div style={{ width:34, height:34, borderRadius:8, background:'rgba(248,113,113,0.12)', border:'0.5px solid rgba(248,113,113,0.3)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:1 }}>
            <Ban size={16} style={{ color:'#f87171' }} />
          </div>
          <div>
            <div style={{ fontSize:13, fontWeight:700, color:'#f87171', marginBottom:6 }}>Auto-disable — losing buckets are switched off automatically</div>
            <div style={{ fontSize:12, color:T.fgSecondary, lineHeight:1.65 }}>
              If any bucket accumulates <strong style={{ color:T.fgPrimary }}>10 or more trades with a profit factor below 0.70</strong> — meaning losses outweigh wins by more than 30% — that strategy is automatically disabled for that stock class and stops trading entirely. This prevents a setup without edge from burning more capital. The Scorecard tab shows which buckets are active, limited, or disabled.
            </div>
          </div>
        </div>
      </Section>

    </div>
  )
}
