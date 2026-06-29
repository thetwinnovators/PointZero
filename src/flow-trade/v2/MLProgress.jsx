// src/flow-trade/v2/MLProgress.jsx
// Neural-network-style visualisation of the autopilot validation scorecard.
// Three layers: Market Regime → Strategy → Stock Class (bucket).
// Edge weight = trade count. Edge colour = expectancy (teal+/red−).
// Node ring = progress toward next tier threshold.
import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'
import { useV2 } from './FlowTradeV2Context.jsx'

// ── Static node definitions ───────────────────────────────────────────────────
const REGIMES = [
  { id: 'no_trade_chop',        label: 'Chop',    full: 'No-trade chop' },
  { id: 'range_mean_reversion', label: 'Range',   full: 'Range mean reversion' },
  { id: 'trend_expansion',      label: 'Trend↑',  full: 'Trend expansion' },
  { id: 'trend_pullback',       label: 'Pull',    full: 'Trend pullback' },
]
const STRATEGIES = [
  { id: 'failed_breakout_fade',  label: 'BK Fade', full: 'Failed breakout fade' },
  { id: 'pullback_continuation', label: 'PB Cont', full: 'Pullback continuation' },
  { id: 'vwap_reclaim',          label: 'VWP Rcl', full: 'VWAP reclaim' },
  { id: 'vwap_failure',          label: 'VWP Fail',full: 'VWAP failure' },
  { id: 'momentum_breakout',     label: 'Mom BK',  full: 'Momentum breakout' },
]
const BUCKETS = [
  { id: 'etf',       label: 'ETF',     full: 'ETFs — SPY · QQQ · IWM' },
  { id: 'mega_cap',  label: 'Mega',    full: 'Mega-cap — AAPL · NVDA · META' },
  { id: 'high_beta', label: 'Hi-Beta', full: 'High-beta — TSLA · HOOD · ASTS' },
  { id: 'other',     label: 'Other',   full: 'Mid / small cap' },
]

// Tier thresholds (trades needed to advance)
const T_LIMITED = 20
const T_FULL    = 50

// Per-tier canvas colours
const TC = {
  shadow:   { fill: 'rgba(255,255,255,0.06)', ring: 'rgba(255,255,255,0.28)', glow: null,                      text: 'rgba(255,255,255,0.50)' },
  limited:  { fill: 'rgba(251,191,36,0.10)',  ring: '#fbbf24',               glow: 'rgba(251,191,36,0.18)',   text: '#fbbf24' },
  full:     { fill: 'rgba(45,212,191,0.12)',  ring: '#2dd4bf',               glow: 'rgba(45,212,191,0.22)',   text: '#2dd4bf' },
  disabled: { fill: 'rgba(248,113,113,0.08)', ring: '#f87171',               glow: 'rgba(248,113,113,0.14)',  text: '#f87171' },
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function bestTier(es) {
  if (!es || !es.length) return 'shadow'
  if (es.some(e => e.status === 'full'))     return 'full'
  if (es.some(e => e.status === 'limited'))  return 'limited'
  if (es.some(e => e.status === 'disabled')) return 'disabled'
  return 'shadow'
}

function bucketProgress(tier, sample) {
  if (tier === 'full' || tier === 'disabled') return 1
  if (tier === 'limited') return Math.min(1, sample / T_FULL)
  return Math.min(1, sample / T_LIMITED)
}

// Point on cubic bezier
function bezierPt(ax, ay, bx, by, t) {
  const cpx = (ax + bx) / 2
  const mt = 1 - t
  return {
    x: mt*mt*mt*ax + 3*mt*mt*t*cpx + 3*mt*t*t*cpx + t*t*t*bx,
    y: mt*mt*mt*ay + 3*mt*mt*t*ay  + 3*mt*t*t*by  + t*t*t*by,
  }
}

function pnlColor(avgPnl, a = 1) {
  if (avgPnl >= 1)   return `rgba(45,212,191,${a})`
  if (avgPnl >= 0)   return `rgba(45,212,191,${(a * 0.55).toFixed(2)})`
  if (avgPnl >= -1)  return `rgba(248,113,113,${(a * 0.55).toFixed(2)})`
  return `rgba(248,113,113,${a})`
}

function fmt(n, d = 2) { return n == null ? '—' : n.toFixed(d) }
function fmtPct(n) { return n == null ? '—' : `${(n * 100).toFixed(1)}%` }

// ── Main component ────────────────────────────────────────────────────────────
export function MLProgress() {
  const T         = useT()
  const { autopilot } = useV2()
  const canvasRef     = useRef(null)
  const containerRef  = useRef(null)
  const stateRef      = useRef({ particles: [], nodeBounds: {}, hovered: null })
  const rafRef        = useRef(null)

  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [hovered, setHovered] = useState(null) // node id string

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

  // ── Build graph ─────────────────────────────────────────────────────────────
  const graph = useMemo(() => {
    if (!entries.length) return null

    const byRegime   = {}
    const byStrategy = {}
    const byBucket   = {}
    for (const e of entries) {
      ;[byRegime,   e.regime        ].reduce((m, k) => { if (!m[k]) m[k] = []; m[k].push(e); return m }, byRegime,   e.regime)
      // simpler
    }
    // aggregate helpers
    function agg(keyFn) {
      const m = {}
      for (const e of entries) {
        const k = keyFn(e)
        if (!m[k]) m[k] = { entries: [], sample: 0, pnl: 0, wins: 0 }
        m[k].entries.push(e)
        m[k].sample += e.sample_size
        m[k].pnl    += e.total_pnl
        m[k].wins   += e.wins
      }
      return m
    }

    const regimeData   = agg(e => e.regime)
    const stratData    = agg(e => e.strategy)
    const bucketData   = agg(e => e.symbol_bucket)

    // Regime → Strategy edges
    const rsEdges = []
    for (const r of REGIMES) {
      for (const s of STRATEGIES) {
        const es = entries.filter(e => e.regime === r.id && e.strategy === s.id)
        const sample = es.reduce((a, e) => a + e.sample_size, 0)
        if (sample > 0) {
          rsEdges.push({ from: r.id, to: s.id, sample, avgPnl: es.reduce((a, e) => a + e.total_pnl, 0) / sample })
        }
      }
    }

    // Strategy → Bucket edges
    const sbEdges = []
    for (const s of STRATEGIES) {
      for (const b of BUCKETS) {
        const es = entries.filter(e => e.strategy === s.id && e.symbol_bucket === b.id)
        const sample = es.reduce((a, e) => a + e.sample_size, 0)
        if (sample > 0) {
          sbEdges.push({ from: s.id, to: b.id, sample, avgPnl: es.reduce((a, e) => a + e.total_pnl, 0) / sample, tier: bestTier(es) })
        }
      }
    }

    const totalSample = entries.reduce((a, e) => a + e.sample_size, 0)
    return { regimeData, stratData, bucketData, rsEdges, sbEdges, totalSample }
  }, [entries])

  // ── Canvas draw ─────────────────────────────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container || !graph) return

    const W = container.clientWidth
    const H = container.clientHeight
    if (!W || !H) return
    const dpr = window.devicePixelRatio || 1

    if (canvas.width !== Math.round(W * dpr)) {
      canvas.width        = Math.round(W * dpr)
      canvas.height       = Math.round(H * dpr)
      canvas.style.width  = `${W}px`
      canvas.style.height = `${H}px`
    }

    const ctx = canvas.getContext('2d')
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, W, H)

    const COL  = [W * 0.17, W * 0.50, W * 0.83]
    const NR   = Math.min(28, H / 14)
    const PAD  = 52

    function nodeY(list, i) {
      const usable = H - PAD * 2
      return PAD + (list.length === 1 ? usable / 2 : i * usable / (list.length - 1))
    }

    const pos = {}
    REGIMES.forEach((r, i)    => { pos[r.id] = { x: COL[0], y: nodeY(REGIMES, i) } })
    STRATEGIES.forEach((s, i) => { pos[s.id] = { x: COL[1], y: nodeY(STRATEGIES, i) } })
    BUCKETS.forEach((b, i)    => { pos[b.id] = { x: COL[2], y: nodeY(BUCKETS, i) } })

    const allEdges = [...graph.rsEdges, ...graph.sbEdges]
    const maxSample = Math.max(1, ...allEdges.map(e => e.sample))

    // ── Edges ─────────────────────────────────────────────────────────────────
    for (const edge of allEdges) {
      const a = pos[edge.from], b = pos[edge.to]
      if (!a || !b) continue
      const cpx = (a.x + b.x) / 2
      const alpha = 0.07 + (edge.sample / maxSample) * 0.45
      const lw    = 0.6 + (edge.sample / maxSample) * 3.4

      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.bezierCurveTo(cpx, a.y, cpx, b.y, b.x, b.y)
      ctx.strokeStyle = pnlColor(edge.avgPnl, alpha)
      ctx.lineWidth   = lw
      ctx.stroke()
    }

    // ── Particles ─────────────────────────────────────────────────────────────
    for (const p of stateRef.current.particles) {
      const edge = allEdges[p.ei]
      if (!edge) continue
      const a = pos[edge.from], b = pos[edge.to]
      if (!a || !b) continue
      const pt    = bezierPt(a.x, a.y, b.x, b.y, p.t)
      const alpha = Math.sin(p.t * Math.PI) * 0.75
      ctx.beginPath()
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2)
      ctx.fillStyle = pnlColor(edge.avgPnl, alpha)
      ctx.fill()
    }

    // ── Nodes ─────────────────────────────────────────────────────────────────
    const drawNode = (id, data, label, isBucket) => {
      const p = pos[id]
      if (!p) return
      const tier   = bestTier(data?.entries)
      const c      = TC[tier]
      const sample = data?.sample ?? 0
      const prog   = isBucket ? bucketProgress(tier, sample) : Math.min(1, sample / Math.max(1, graph.totalSample / 4))
      const isHov  = stateRef.current.hovered === id

      // Glow
      if (c.glow || isHov) {
        const glowColor = c.glow ?? 'rgba(255,255,255,0.08)'
        const grad = ctx.createRadialGradient(p.x, p.y, NR * 0.4, p.x, p.y, NR * 2.8)
        grad.addColorStop(0, glowColor)
        grad.addColorStop(1, 'transparent')
        ctx.beginPath()
        ctx.arc(p.x, p.y, NR * 2.8, 0, Math.PI * 2)
        ctx.fillStyle = grad
        ctx.fill()
      }

      // Fill
      ctx.beginPath()
      ctx.arc(p.x, p.y, NR, 0, Math.PI * 2)
      ctx.fillStyle = c.fill
      ctx.fill()

      // Track ring
      ctx.beginPath()
      ctx.arc(p.x, p.y, NR + 3, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(255,255,255,0.06)'
      ctx.lineWidth   = 2
      ctx.stroke()

      // Progress ring
      if (prog > 0) {
        ctx.beginPath()
        ctx.arc(p.x, p.y, NR + 3, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2)
        ctx.strokeStyle = isHov ? '#fff' : c.ring
        ctx.lineWidth   = 2
        ctx.stroke()
      }

      // Label
      ctx.textAlign    = 'center'
      ctx.textBaseline = 'middle'
      ctx.font         = `${isHov ? 700 : 500} 9px monospace`
      ctx.fillStyle    = isHov ? '#fff' : c.text
      ctx.fillText(label, p.x, p.y)

      stateRef.current.nodeBounds[id] = { x: p.x, y: p.y, r: NR + 4 }
    }

    REGIMES.forEach(r    => drawNode(r.id, graph.regimeData[r.id],   r.label, false))
    STRATEGIES.forEach(s => drawNode(s.id, graph.stratData[s.id],    s.label, false))
    BUCKETS.forEach(b    => drawNode(b.id, graph.bucketData[b.id],   b.label, true))

    // ── Layer headers ─────────────────────────────────────────────────────────
    ctx.textAlign    = 'center'
    ctx.textBaseline = 'top'
    ctx.font         = '600 9px monospace'
    ctx.fillStyle    = 'rgba(255,255,255,0.18)'
    ;[['REGIME', COL[0]], ['STRATEGY', COL[1]], ['STOCK CLASS', COL[2]]].forEach(([lbl, x]) => ctx.fillText(lbl, x, 10))

  }, [graph])

  // ── Particle init + rAF loop ────────────────────────────────────────────────
  useEffect(() => {
    if (!graph) return
    const allEdges = [...graph.rsEdges, ...graph.sbEdges]

    // Seed particles per edge proportional to sample count
    const particles = []
    allEdges.forEach((e, i) => {
      const n = Math.min(5, Math.max(1, Math.round(e.sample / 40)))
      for (let j = 0; j < n; j++) {
        particles.push({ ei: i, t: j / n, speed: 0.0025 + Math.random() * 0.002 })
      }
    })
    stateRef.current.particles = particles

    let prev = 0
    function loop(ts) {
      if (ts - prev >= 16) {
        prev = ts
        for (const p of stateRef.current.particles) { p.t += p.speed; if (p.t > 1) p.t -= 1 }
        draw()
      }
      rafRef.current = requestAnimationFrame(loop)
    }
    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [graph, draw])

  // ── Mouse interaction ───────────────────────────────────────────────────────
  const onMouseMove = useCallback(e => {
    const r = canvasRef.current?.getBoundingClientRect()
    if (!r) return
    const mx = e.clientX - r.left, my = e.clientY - r.top
    let found = null
    for (const [id, b] of Object.entries(stateRef.current.nodeBounds)) {
      if (Math.hypot(mx - b.x, my - b.y) <= b.r) { found = id; break }
    }
    if (found !== stateRef.current.hovered) { stateRef.current.hovered = found; setHovered(found) }
  }, [])

  const onMouseLeave = useCallback(() => { stateRef.current.hovered = null; setHovered(null) }, [])

  // ── Derive hovered node info for side panel ─────────────────────────────────
  const hovInfo = useMemo(() => {
    if (!hovered || !graph) return null
    const rDef = REGIMES.find(r => r.id === hovered)
    const sDef = STRATEGIES.find(s => s.id === hovered)
    const bDef = BUCKETS.find(b => b.id === hovered)
    const def  = rDef || sDef || bDef
    if (!def) return null

    const data = graph.regimeData[hovered] ?? graph.stratData[hovered] ?? graph.bucketData[hovered]
    if (!data) return null

    const tier   = bestTier(data.entries)
    const wr     = data.sample > 0 ? data.wins / data.sample : null
    const avgPnl = data.sample > 0 ? data.pnl / data.sample : null
    const pf     = (() => {
      const gw = data.entries.reduce((a, e) => a + (e.gross_wins ?? 0), 0)
      const gl = data.entries.reduce((a, e) => a + (e.gross_losses ?? 0), 0)
      return gl > 0 ? gw / gl : gw > 0 ? Infinity : null
    })()

    return { def, tier, sample: data.sample, wr, avgPnl, pf, isBucket: !!bDef }
  }, [hovered, graph])

  // ── Summary stats ───────────────────────────────────────────────────────────
  const totalTrades = entries.reduce((a, e) => a + e.sample_size, 0)
  const qualified   = autopilot?.eligibleBuckets ?? 0

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', padding: '24px 28px 20px' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 20, marginBottom: 20, flexShrink: 0 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: T.fgPrimary, margin: 0, letterSpacing: '-0.02em' }}>
          ML Progress
        </h2>
        <div style={{ display: 'flex', gap: 20, fontSize: 11, color: T.fgTertiary }}>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: T.fgSecondary }}>{totalTrades}</span> shadow trades</span>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: qualified >= 4 ? '#2dd4bf' : '#fbbf24' }}>{qualified}/4</span> buckets qualified</span>
          <span style={{ color: T.fgTertiary }}>proving setup since Jun 23</span>
        </div>
      </div>

      {/* Canvas + side panel */}
      <div style={{ display: 'flex', flex: 1, gap: 16, minHeight: 0 }}>

        {/* Canvas */}
        <div ref={containerRef} style={{ flex: 1, position: 'relative', minWidth: 0 }}>
          {loading && (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: T.fgTertiary, fontSize: 12 }}>
              Loading scorecard…
            </div>
          )}
          <canvas
            ref={canvasRef}
            onMouseMove={onMouseMove}
            onMouseLeave={onMouseLeave}
            style={{ display: 'block', width: '100%', height: '100%', cursor: hovered ? 'default' : 'default' }}
          />
        </div>

        {/* Side panel — node detail */}
        <div style={{
          width: 188, flexShrink: 0,
          borderLeft: `0.5px solid ${T.borderDefault}`,
          paddingLeft: 16,
          display: 'flex', flexDirection: 'column', justifyContent: 'center',
        }}>
          {hovInfo ? (
            <NodeDetail info={hovInfo} T={T} />
          ) : (
            <EmptyDetail T={T} />
          )}
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 20, marginTop: 14, flexShrink: 0, fontSize: 10, color: T.fgTertiary }}>
        {[
          { tier: 'shadow',   label: 'Shadow — building track record' },
          { tier: 'limited',  label: 'Auto · ½ — 20 trades + positive exp.' },
          { tier: 'full',     label: 'Auto · full — 50 trades + PF ≥ 1.3' },
          { tier: 'disabled', label: 'Disabled — PF < 0.7' },
        ].map(({ tier, label }) => (
          <div key={tier} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: TC[tier].ring, display: 'inline-block', flexShrink: 0 }} />
            {label}
          </div>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 20, height: 2, background: 'rgba(45,212,191,0.6)', display: 'inline-block' }} />positive expectancy
          </span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ width: 20, height: 2, background: 'rgba(248,113,113,0.6)', display: 'inline-block' }} />negative expectancy
          </span>
        </div>
      </div>
    </div>
  )
}

// ── Node detail panel ─────────────────────────────────────────────────────────
function NodeDetail({ info, T }) {
  const { def, tier, sample, wr, avgPnl, pf, isBucket } = info
  const c = TC[tier]
  const nextThresh = tier === 'shadow' ? T_LIMITED : tier === 'limited' ? T_FULL : null
  const progress   = isBucket
    ? (tier === 'full' || tier === 'disabled' ? 1 : tier === 'limited' ? Math.min(1, sample / T_FULL) : Math.min(1, sample / T_LIMITED))
    : null

  return (
    <div>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.fgTertiary, marginBottom: 6 }}>
        {REGIMES.find(r => r.id === def.id) ? 'Market regime' : STRATEGIES.find(s => s.id === def.id) ? 'Strategy' : 'Stock class'}
      </div>
      <div style={{ fontSize: 14, fontWeight: 600, color: c.text, marginBottom: 12, lineHeight: 1.3 }}>{def.full}</div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Stat label="Tier"        value={
          <span style={{ color: c.text, fontWeight: 600 }}>
            {tier === 'shadow' ? 'Shadow' : tier === 'limited' ? 'Auto · ½' : tier === 'full' ? 'Auto · full' : 'Disabled'}
          </span>
        } />
        <Stat label="Trades"      value={sample} mono />
        <Stat label="Win rate"    value={wr != null ? `${(wr * 100).toFixed(1)}%` : '—'} />
        <Stat label="Avg P&L"     value={avgPnl != null ? `$${fmt(avgPnl)}` : '—'} color={avgPnl >= 0 ? '#2dd4bf' : '#f87171'} />
        <Stat label="Profit factor" value={pf != null ? (pf === Infinity ? '∞' : fmt(pf)) : '—'} />
        {isBucket && nextThresh && (
          <>
            <div style={{ height: 1, background: 'rgba(255,255,255,0.06)', margin: '4px 0' }} />
            <div style={{ fontSize: 10, color: T.fgTertiary, marginBottom: 3 }}>Progress to next tier</div>
            <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${(progress * 100).toFixed(1)}%`, background: c.ring, borderRadius: 2, transition: 'width 0.4s' }} />
            </div>
            <div style={{ fontSize: 10, color: T.fgTertiary, marginTop: 3 }}>{sample} / {nextThresh} trades</div>
          </>
        )}
      </div>
    </div>
  )
}

function Stat({ label, value, mono, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
      <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)' }}>{label}</span>
      <span style={{ fontSize: 11, fontFamily: mono ? 'monospace' : undefined, fontWeight: 500, color: color ?? 'rgba(255,255,255,0.75)' }}>
        {value}
      </span>
    </div>
  )
}

function EmptyDetail({ T }) {
  return (
    <div style={{ textAlign: 'center', color: T.fgTertiary }}>
      <div style={{ fontSize: 24, marginBottom: 8, opacity: 0.3 }}>◎</div>
      <div style={{ fontSize: 11, lineHeight: 1.5 }}>Hover a node to see its scorecard stats</div>
    </div>
  )
}
