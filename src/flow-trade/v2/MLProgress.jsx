// src/flow-trade/v2/MLProgress.jsx
// Neural-network visualisation of the autopilot validation scorecard.
// Three layers: Market Regime → Strategy → Stock Class.
// Nodes = FlowRing cards showing win-rate %. Canvas = bezier edges + particles.
import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'
import { useV2 } from './FlowTradeV2Context.jsx'
import FlowRing from '../../components/moneyFlow/v2/FlowRing.jsx'

// ── Node definitions ──────────────────────────────────────────────────────────
const REGIMES = [
  { id: 'no_trade_chop',        label: 'Chop',     full: 'No-trade chop' },
  { id: 'range_mean_reversion', label: 'Range',    full: 'Range mean reversion' },
  { id: 'trend_expansion',      label: 'Trend ↑',  full: 'Trend expansion' },
  { id: 'trend_pullback',       label: 'Pullback', full: 'Trend pullback' },
]
const STRATEGIES = [
  { id: 'failed_breakout_fade',  label: 'BK Fade',  full: 'Failed breakout fade' },
  { id: 'pullback_continuation', label: 'PB Cont',  full: 'Pullback continuation' },
  { id: 'vwap_reclaim',          label: 'VWAP Rcl', full: 'VWAP reclaim' },
  { id: 'vwap_failure',          label: 'VWAP Fail',full: 'VWAP failure' },
  { id: 'momentum_breakout',     label: 'Mom BK',   full: 'Momentum breakout' },
]
const BUCKETS = [
  { id: 'etf',       label: 'ETF',     full: 'ETFs — SPY · QQQ · IWM' },
  { id: 'mega_cap',  label: 'Mega',    full: 'Mega-cap — AAPL · NVDA · META' },
  { id: 'high_beta', label: 'Hi-Beta', full: 'High-beta — TSLA · HOOD' },
  { id: 'other',     label: 'Other',   full: 'Mid / small cap' },
]

const T_LIMITED = 20
const T_FULL    = 50

function bestTier(es) {
  if (!es || !es.length) return 'shadow'
  if (es.some(e => e.status === 'full'))     return 'full'
  if (es.some(e => e.status === 'limited'))  return 'limited'
  if (es.some(e => e.status === 'disabled')) return 'disabled'
  return 'shadow'
}

function tierColor(tier) {
  if (tier === 'full')     return 'teal'
  if (tier === 'limited')  return '#fbbf24'
  if (tier === 'disabled') return '#f87171'
  return '#4b5563'
}

function bucketProgress(tier, sample) {
  if (tier === 'full' || tier === 'disabled') return 1
  if (tier === 'limited') return Math.min(1, sample / T_FULL)
  return Math.min(1, sample / T_LIMITED)
}

function pnlColor(avgPnl) {
  if (avgPnl >= 0) return '#2dd4bf'
  return '#f87171'
}

// Bezier point (horizontal S-curve, control points at midpoint x)
function bezierPt(ax, ay, bx, by, t) {
  const cpx = (ax + bx) / 2
  const mt = 1 - t
  return {
    x: mt*mt*mt*ax + 3*mt*mt*t*cpx + 3*mt*t*t*cpx + t*t*t*bx,
    y: mt*mt*mt*ay + 3*mt*mt*t*ay  + 3*mt*t*t*by  + t*t*t*by,
  }
}

// ── Layout computation ────────────────────────────────────────────────────────
const PAD_X = 0.14
const PAD_Y_TOP = 52
const PAD_Y_BOT = 44
const COLS_PCT = [PAD_X, 0.5, 1 - PAD_X]

function computePositions(W, H) {
  if (!W || !H) return {}
  const pos = {}
  const spanY = H - PAD_Y_TOP - PAD_Y_BOT
  function colY(list, i) {
    return PAD_Y_TOP + (list.length === 1 ? spanY / 2 : i * spanY / (list.length - 1))
  }
  REGIMES.forEach((r, i)    => { pos[r.id] = { x: COLS_PCT[0] * W, y: colY(REGIMES, i) } })
  STRATEGIES.forEach((s, i) => { pos[s.id] = { x: COLS_PCT[1] * W, y: colY(STRATEGIES, i) } })
  BUCKETS.forEach((b, i)    => { pos[b.id] = { x: COLS_PCT[2] * W, y: colY(BUCKETS, i) } })
  return pos
}

// ── Component ─────────────────────────────────────────────────────────────────
export function MLProgress() {
  const Th = useT()
  const { autopilot } = useV2()
  const canvasRef    = useRef(null)
  const containerRef = useRef(null)
  const stateRef     = useRef({ particles: [], pos: {} })
  const rafRef       = useRef(null)

  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [size,    setSize]    = useState({ W: 0, H: 0 })
  const [hovered, setHovered] = useState(null)

  // ── Load scorecard ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const data = await flowTradeApi.getScorecard()
        if (!cancelled) { setEntries(Array.isArray(data) ? data : []); setLoading(false) }
      } catch { if (!cancelled) setLoading(false) }
    }
    load()
    const id = setInterval(load, 30_000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  // ── Track container size ────────────────────────────────────────────────────
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setSize({ W: Math.round(width), H: Math.round(height) })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ── Graph data ──────────────────────────────────────────────────────────────
  const graph = useMemo(() => {
    if (!entries.length) return null
    function agg(keyFn) {
      const m = {}
      for (const e of entries) {
        const k = keyFn(e)
        if (!m[k]) m[k] = { entries: [], sample: 0, pnl: 0, wins: 0 }
        m[k].entries.push(e); m[k].sample += e.sample_size
        m[k].pnl += e.total_pnl; m[k].wins += e.wins
      }
      return m
    }
    const regimeData = agg(e => e.regime)
    const stratData  = agg(e => e.strategy)
    const bucketData = agg(e => e.symbol_bucket)

    const rsEdges = [], sbEdges = []
    for (const r of REGIMES) for (const s of STRATEGIES) {
      const es = entries.filter(e => e.regime === r.id && e.strategy === s.id)
      const sample = es.reduce((a, e) => a + e.sample_size, 0)
      if (sample > 0) rsEdges.push({ from: r.id, to: s.id, sample,
        avgPnl: es.reduce((a, e) => a + e.total_pnl, 0) / sample })
    }
    for (const s of STRATEGIES) for (const b of BUCKETS) {
      const es = entries.filter(e => e.strategy === s.id && e.symbol_bucket === b.id)
      const sample = es.reduce((a, e) => a + e.sample_size, 0)
      if (sample > 0) sbEdges.push({ from: s.id, to: b.id, sample,
        avgPnl: es.reduce((a, e) => a + e.total_pnl, 0) / sample })
    }

    const totalSample = entries.reduce((a, e) => a + e.sample_size, 0)
    const allEdges    = [...rsEdges, ...sbEdges]
    const maxSample   = Math.max(1, ...allEdges.map(e => e.sample))
    return { regimeData, stratData, bucketData, rsEdges, sbEdges, allEdges, totalSample, maxSample }
  }, [entries])

  // Node positions (recomputed on resize)
  const pos = useMemo(() => computePositions(size.W, size.H), [size])

  // ── Seed particles when graph or positions change ──────────────────────────
  useEffect(() => {
    if (!graph || !size.W) return
    const particles = []
    graph.allEdges.forEach((e, i) => {
      const n = Math.min(4, Math.max(1, Math.round(e.sample / 50)))
      for (let j = 0; j < n; j++) {
        particles.push({ ei: i, t: j / n, speed: 0.0020 + Math.random() * 0.0018 })
      }
    })
    stateRef.current.particles = particles
  }, [graph, size])

  // Sync pos into stateRef so canvas loop reads it without re-creating the effect
  useEffect(() => { stateRef.current.pos = pos }, [pos])

  // ── Canvas animation loop ───────────────────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !graph) return
    const { W, H } = size
    if (!W || !H) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(W * dpr)) {
      canvas.width  = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width  = `${W}px`
      canvas.style.height = `${H}px`
    }
    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const { pos: p, particles } = stateRef.current
    const maxS = graph.maxSample

    // Edges
    for (const edge of graph.allEdges) {
      const a = p[edge.from], b = p[edge.to]
      if (!a || !b) continue
      const cpx = (a.x + b.x) / 2
      const alpha = 0.08 + (edge.sample / maxS) * 0.40
      const lw    = 0.7 + (edge.sample / maxS) * 3.0
      const col   = edge.avgPnl >= 0 ? `rgba(45,212,191,${alpha})` : `rgba(248,113,113,${alpha})`
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.bezierCurveTo(cpx, a.y, cpx, b.y, b.x, b.y)
      ctx.strokeStyle = col
      ctx.lineWidth   = lw
      ctx.stroke()
    }

    // Particles
    for (const part of particles) {
      const edge = graph.allEdges[part.ei]
      if (!edge) continue
      const a = p[edge.from], b = p[edge.to]
      if (!a || !b) continue
      const pt    = bezierPt(a.x, a.y, b.x, b.y, part.t)
      const alpha = Math.sin(part.t * Math.PI) * 0.80
      const col   = edge.avgPnl >= 0 ? `rgba(45,212,191,${alpha})` : `rgba(248,113,113,${alpha})`
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2)
      ctx.fillStyle = col
      ctx.fill()
    }

    // Layer labels at top
    ctx.textAlign    = 'center'
    ctx.textBaseline = 'top'
    ctx.font         = '700 9px Montserrat, system-ui, sans-serif'
    ctx.fillStyle    = 'rgba(255,255,255,0.18)'
    ;[['REGIME', COLS_PCT[0]], ['STRATEGY', COLS_PCT[1]], ['BUCKET', COLS_PCT[2]]]
      .forEach(([lbl, pct]) => ctx.fillText(lbl, pct * W, 10))
  }, [graph, size])

  useEffect(() => {
    let prev = 0
    function loop(ts) {
      if (ts - prev >= 16) {
        prev = ts
        for (const p of stateRef.current.particles) {
          p.t += p.speed
          if (p.t > 1) p.t -= 1
        }
        draw()
      }
      rafRef.current = requestAnimationFrame(loop)
    }
    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [draw])

  // ── Derived node list for HTML overlay ─────────────────────────────────────
  const allNodes = useMemo(() => {
    if (!graph) return []
    return [
      ...REGIMES.map(n    => ({ ...n, layer: 0, data: graph.regimeData[n.id] })),
      ...STRATEGIES.map(n => ({ ...n, layer: 1, data: graph.stratData[n.id] })),
      ...BUCKETS.map(n    => ({ ...n, layer: 2, data: graph.bucketData[n.id] })),
    ]
  }, [graph])

  const totalTrades = entries.reduce((a, e) => a + e.sample_size, 0)
  const qualified   = autopilot?.eligibleBuckets ?? 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', padding: '22px 20px 16px' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 20, marginBottom: 12, flexShrink: 0 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: Th.fgPrimary, margin: 0, letterSpacing: '-0.02em' }}>
          ML Progress
        </h2>
        <div style={{ display: 'flex', gap: 20, fontSize: 11, color: Th.fgTertiary }}>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: Th.fgSecondary }}>{totalTrades}</span> shadow trades</span>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: qualified >= 4 ? '#2dd4bf' : '#fbbf24' }}>{qualified}/4</span> buckets qualified</span>
          <span>learning since Jun 23</span>
        </div>
      </div>

      {/* Graph area */}
      <div ref={containerRef} style={{ flex: 1, position: 'relative', minHeight: 0 }}>

        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: Th.fgTertiary, fontSize: 12, zIndex: 2 }}>
            Loading scorecard…
          </div>
        )}

        {/* Canvas — edges + particles only */}
        <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%' }} />

        {/* FlowRing node cards */}
        {allNodes.map(n => {
          const p = pos[n.id]
          if (!p) return null
          const d     = n.data
          const tier  = bestTier(d?.entries)
          const color = tierColor(tier)
          const wr    = d?.sample > 0 ? Math.round(d.wins / d.sample * 100) : null
          const isHov = hovered === n.id
          const prog  = n.layer === 2 && d ? Math.round(bucketProgress(tier, d.sample) * 100) : null

          return (
            <div
              key={n.id}
              onMouseEnter={() => setHovered(n.id)}
              onMouseLeave={() => setHovered(null)}
              style={{
                position: 'absolute',
                left: p.x, top: p.y,
                transform: 'translate(-50%, -50%)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4,
                zIndex: 1, cursor: 'default',
              }}
            >
              {/* Ring card */}
              <div style={{
                position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center',
                borderRadius: '50%', flexShrink: 0,
                transition: 'transform 0.15s',
                transform: isHov ? 'scale(1.12)' : 'scale(1)',
              }}>
                <FlowRing
                  value={wr ?? 0}
                  variant="full"
                  size="sm"
                  color={color}
                />
                {/* Centre value */}
                <div style={{
                  position: 'absolute', inset: 0,
                  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  lineHeight: 1.1,
                }}>
                  <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'monospace',
                    color: typeof color === 'string' && color.startsWith('#') ? color : '#2dd4bf' }}>
                    {wr != null ? `${wr}%` : '—'}
                  </span>
                </div>
              </div>

              {/* Label */}
              <span style={{
                fontSize: 9, fontWeight: isHov ? 600 : 500,
                color: isHov ? 'rgba(255,255,255,0.90)' : 'rgba(255,255,255,0.55)',
                textAlign: 'center', whiteSpace: 'nowrap',
                transition: 'color 0.15s',
              }}>
                {n.label}
              </span>

              {/* Hover tooltip */}
              {isHov && d && (
                <div style={{
                  position: 'absolute', top: '110%', left: '50%', transform: 'translateX(-50%)',
                  background: 'rgba(5,7,18,0.94)',
                  border: `0.5px solid ${typeof color === 'string' && color.startsWith('#') ? color : '#2dd4bf'}55`,
                  borderRadius: 7, padding: '8px 12px',
                  fontSize: 10, whiteSpace: 'nowrap', zIndex: 10,
                  display: 'flex', flexDirection: 'column', gap: 3,
                  pointerEvents: 'none',
                }}>
                  <span style={{ fontWeight: 700, fontSize: 9, letterSpacing: '0.07em',
                    color: typeof color === 'string' && color.startsWith('#') ? color : '#2dd4bf' }}>
                    {n.full.toUpperCase()}
                  </span>
                  <span style={{ color: 'rgba(255,255,255,0.70)' }}>Tier: <b style={{ color: '#fff' }}>{tier}</b></span>
                  <span style={{ color: 'rgba(255,255,255,0.70)' }}>Trades: <b style={{ color: '#fff' }}>{d.sample}</b></span>
                  <span style={{ color: 'rgba(255,255,255,0.70)' }}>Win rate: <b style={{ color: '#fff' }}>{wr != null ? `${wr}%` : '—'}</b></span>
                  <span style={{ color: 'rgba(255,255,255,0.70)' }}>Avg P&L: <b style={{ color: d.sample > 0 ? pnlColor(d.pnl / d.sample) : '#fff' }}>
                    {d.sample > 0 ? `$${(d.pnl / d.sample).toFixed(2)}` : '—'}
                  </b></span>
                  {n.layer === 2 && prog != null && prog < 100 && (
                    <span style={{ color: 'rgba(255,255,255,0.70)' }}>To next tier: <b style={{ color: '#fff' }}>{prog}%</b></span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 18, marginTop: 10, flexShrink: 0, fontSize: 10, color: Th.fgTertiary, flexWrap: 'wrap' }}>
        {[
          { color: '#4b5563', label: 'Shadow — building data' },
          { color: '#fbbf24', label: 'Auto · ½ (20+ trades)' },
          { color: '#2dd4bf', label: 'Auto · full (50+ trades)' },
          { color: '#f87171', label: 'Disabled (PF < 0.7)' },
        ].map(({ color, label }) => (
          <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: color,
              display: 'inline-block', boxShadow: `0 0 5px ${color}` }} />
            {label}
          </span>
        ))}
        <span style={{ marginLeft: 'auto', color: Th.fgTertiary, fontStyle: 'italic' }}>
          Ring = win rate · Arc = progress to next tier
        </span>
      </div>
    </div>
  )
}
