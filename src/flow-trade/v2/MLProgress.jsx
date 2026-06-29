// src/flow-trade/v2/MLProgress.jsx
// Neural-network visualisation of the autopilot validation scorecard.
// Three layers: Market Regime → Strategy → Stock Class.
// Visual language copied from FlowGraph: radial-halo orbs, signal orbs,
// wave-ripple on active edges, labels below nodes, depth-of-field blur.
import { useEffect, useRef, useState, useMemo } from 'react'
import { useT } from './ui.jsx'
import { flowTradeApi } from '../api.js'
import { useV2 } from './FlowTradeV2Context.jsx'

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

// Per-tier RGB tuples (matches FlowGraph color system)
const TR = {
  shadow:   [100, 110, 130],
  limited:  [251, 191,  36],
  full:     [ 45, 212, 191],
  disabled: [248, 113, 113],
}
const MUTED = [80, 84, 96]

const T_LIMITED = 20
const T_FULL    = 50
const SAMPLES   = 40
const SPRING_K  = 80
const DAMP      = 7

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

function fmt(n, d = 2) { return n == null ? '—' : n.toFixed(d) }

function waveAmp(u, sigs, t) {
  let total = 0
  for (const s of sigs) {
    const peak = Math.exp(-((u - s.progress) ** 2) / 0.04)
    const osc  = Math.sin(u * 18 + t * 9) + Math.sin(u * 7.5 + t * 4.5) * 0.55
    total += peak * osc
  }
  return total * 18
}

// ── Component ─────────────────────────────────────────────────────────────────
export function MLProgress() {
  const Th = useT()
  const { autopilot } = useV2()
  const canvasRef   = useRef(null)
  const containerRef = useRef(null)

  // Mutable render state — lives outside React to avoid re-renders
  const stateRef = useRef({
    sigs: [], lastSigSpawn: 0,
    bounce: new Map(),
    hoverId: null,
    pos: {},
    graph: null,
  })

  const [entries,  setEntries]  = useState([])
  const [loading,  setLoading]  = useState(true)
  const [hoverId,  setHoverId]  = useState(null)  // only drives cursor CSS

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

  // ── Build graph data ────────────────────────────────────────────────────────
  const graph = useMemo(() => {
    if (!entries.length) return null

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

    const regimeData = agg(e => e.regime)
    const stratData  = agg(e => e.strategy)
    const bucketData = agg(e => e.symbol_bucket)

    const rsEdges = [], sbEdges = []
    for (const r of REGIMES) {
      for (const s of STRATEGIES) {
        const sample = entries.filter(e => e.regime === r.id && e.strategy === s.id)
          .reduce((a, e) => a + e.sample_size, 0)
        if (sample > 0) rsEdges.push({ from: r.id, to: s.id, sample })
      }
    }
    for (const s of STRATEGIES) {
      for (const b of BUCKETS) {
        const sample = entries.filter(e => e.strategy === s.id && e.symbol_bucket === b.id)
          .reduce((a, e) => a + e.sample_size, 0)
        if (sample > 0) sbEdges.push({ from: s.id, to: b.id, sample })
      }
    }

    const allEdges   = [...rsEdges, ...sbEdges]
    const totalSample = entries.reduce((a, e) => a + e.sample_size, 0)
    const allNodes   = [
      ...REGIMES.map(n    => ({ ...n, data: regimeData[n.id],  layer: 0 })),
      ...STRATEGIES.map(n => ({ ...n, data: stratData[n.id],   layer: 1 })),
      ...BUCKETS.map(n    => ({ ...n, data: bucketData[n.id],  layer: 2 })),
    ]
    return { regimeData, stratData, bucketData, allEdges, allNodes, totalSample,
             maxSamp: Math.max(1, ...allEdges.map(e => e.sample)) }
  }, [entries])

  // Keep stateRef.graph in sync without re-running the canvas effect
  useEffect(() => { stateRef.current.graph = graph }, [graph])

  // ── Canvas loop ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas    = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const ctx = canvas.getContext('2d')
    let rafId, W = 0, H = 0
    const dpr = window.devicePixelRatio || 1

    function resize() {
      const r = container.getBoundingClientRect()
      W = r.width; H = r.height
      canvas.width  = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width  = `${W}px`
      canvas.style.height = `${H}px`
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(container)

    const state = stateRef.current

    function buildPos() {
      const g = state.graph
      if (!g || !W || !H) return {}
      const PAD_X = 0.14
      const COLS  = [PAD_X * W, 0.5 * W, (1 - PAD_X) * W]
      const TOP = 44, BOT = 40
      function colY(list, i) {
        const span = H - TOP - BOT
        return TOP + (list.length === 1 ? span / 2 : i * span / (list.length - 1))
      }
      const pos = {}
      REGIMES.forEach((r, i)    => { pos[r.id] = { x: COLS[0], y: colY(REGIMES, i) } })
      STRATEGIES.forEach((s, i) => { pos[s.id] = { x: COLS[1], y: colY(STRATEGIES, i) } })
      BUCKETS.forEach((b, i)    => { pos[b.id] = { x: COLS[2], y: colY(BUCKETS, i) } })
      state.pos = pos
      return pos
    }

    function spawnSig(g) {
      const e   = g.allEdges[Math.floor(Math.random() * g.allEdges.length)]
      const dat = g.regimeData[e.from] ?? g.stratData[e.from]
      const rgb = TR[bestTier(dat?.entries)] ?? MUTED
      state.sigs.push({ fromId: e.from, toId: e.to, progress: 0,
        speed: 0.40 + Math.random() * 0.30, rgb, bounced: false })
    }

    function impactBounce(toId, fromId) {
      const t0 = state.bounce.get(toId)   || { amp: 0, vel: 0 }; t0.vel += 4.5; state.bounce.set(toId, t0)
      const f0 = state.bounce.get(fromId) || { amp: 0, vel: 0 }; f0.vel += 0.5; state.bounce.set(fromId, f0)
    }

    let lastT = performance.now()

    function frame(now) {
      rafId = requestAnimationFrame(frame)
      const dt = Math.min(0.05, (now - lastT) / 1000)
      lastT = now
      const t = now / 1000
      const g = state.graph

      if (!W || !H || !g) return

      const pos    = buildPos()
      const maxS   = g.maxSamp

      // Spawn signals
      if (state.sigs.length < 20 && now - state.lastSigSpawn > 850) {
        spawnSig(g); state.lastSigSpawn = now
      }

      // Bounce springs
      for (const [, b] of state.bounce) {
        b.vel += -SPRING_K * b.amp * dt
        b.vel *= Math.exp(-DAMP * dt)
        b.amp += b.vel * dt
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)

      // Advance signals
      const sigsByEdge = new Map()
      for (let i = state.sigs.length - 1; i >= 0; i--) {
        const s = state.sigs[i]
        if (!pos[s.fromId] || !pos[s.toId]) { state.sigs.splice(i, 1); continue }
        s.progress += dt * s.speed
        if (s.progress >= 0.92 && !s.bounced) { s.bounced = true; impactBounce(s.toId, s.fromId) }
        if (s.progress >= 1) { state.sigs.splice(i, 1); continue }
        const key = `${s.fromId}__${s.toId}`
        if (!sigsByEdge.has(key)) sigsByEdge.set(key, [])
        sigsByEdge.get(key).push(s)
      }

      // ── Edges ──────────────────────────────────────────────────────────────
      for (const edge of g.allEdges) {
        const a = pos[edge.from], b = pos[edge.to]
        if (!a || !b) continue
        const fDat = g.regimeData[edge.from] ?? g.stratData[edge.from]
        const tDat = g.stratData[edge.to]   ?? g.bucketData[edge.to]
        const fRgb = TR[bestTier(fDat?.entries)] ?? MUTED
        const tRgb = TR[bestTier(tDat?.entries)] ?? MUTED
        const wt   = 0.6 + (edge.sample / maxS) * 1.8
        const key  = `${edge.from}__${edge.to}`
        const eSigs = sigsByEdge.get(key)
        const active = !!eSigs
        const alpha  = active ? 0.55 : 0.15 + (edge.sample / maxS) * 0.12

        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y)
        grad.addColorStop(0, `rgba(${fRgb},${alpha})`)
        grad.addColorStop(1, `rgba(${tRgb},${alpha})`)
        ctx.strokeStyle = grad
        ctx.lineWidth   = wt * (active ? 2.2 : 1.2)
        ctx.beginPath()

        if (active) {
          const dx = b.x - a.x, dy = b.y - a.y
          const len = Math.sqrt(dx * dx + dy * dy) || 1
          const nx = -dy / len, ny = dx / len
          for (let i = 0; i <= SAMPLES; i++) {
            const u = i / SAMPLES
            const amp = waveAmp(u, eSigs, t)
            const x = a.x + dx * u + nx * amp
            const y = a.y + dy * u + ny * amp
            i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
          }
        } else {
          ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y)
        }
        ctx.stroke()
      }

      // ── Signal orbs ────────────────────────────────────────────────────────
      for (const s of state.sigs) {
        const a = pos[s.fromId], b = pos[s.toId]
        if (!a || !b) continue
        const dx = b.x - a.x, dy = b.y - a.y
        const len = Math.sqrt(dx * dx + dy * dy) || 1
        const nx = -dy / len, ny = dx / len
        const key  = `${s.fromId}__${s.toId}`
        const eSigs = sigsByEdge.get(key) || [s]
        const amp = waveAmp(s.progress, eSigs, t)
        const x = a.x + dx * s.progress + nx * amp
        const y = a.y + dy * s.progress + ny * amp
        ctx.fillStyle = `rgba(${s.rgb},0.92)`
        ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill()
      }

      // ── Nodes ──────────────────────────────────────────────────────────────
      for (const n of g.allNodes) {
        const p = pos[n.id]
        if (!p) continue
        const tier  = bestTier(n.data?.entries)
        const rgb   = TR[tier] ?? MUTED
        const bObj  = state.bounce.get(n.id) || { amp: 0, vel: 0 }
        // subtle per-node y-float (like FlowGraph's wobble)
        const wobY  = Math.sin(t * 0.52 + (p.x * 0.003 + p.y * 0.007)) * 3.0
        const sx = p.x, sy = p.y + wobY
        const baseR = 5.5 + (n.data?.sample || 0) / maxS * 5.0
        const r     = baseR * (1 + bObj.amp * 0.4)
        const isHov = state.hoverId === n.id

        // Halo glow — same as FlowGraph
        ctx.filter = `blur(${isHov ? 7 : 4}px)`
        const haloR = r * (isHov ? 4.8 : 3.4)
        const halo  = ctx.createRadialGradient(sx, sy, 0, sx, sy, haloR)
        halo.addColorStop(0, `rgba(${rgb},${isHov ? 0.68 : 0.48})`)
        halo.addColorStop(1, `rgba(${rgb},0)`)
        ctx.fillStyle = halo
        ctx.beginPath(); ctx.arc(sx, sy, haloR, 0, Math.PI * 2); ctx.fill()
        ctx.filter = 'none'

        // Core orb — same gradient formula as FlowGraph
        const core = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.35, 0, sx, sy, r)
        core.addColorStop(0,   `rgba(255,255,255,${isHov ? 0.72 : 0.52})`)
        core.addColorStop(0.4, `rgba(${rgb},1)`)
        core.addColorStop(1,   `rgba(${rgb},0.72)`)
        ctx.fillStyle = core
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill()

        // Hover ring
        if (isHov) {
          ctx.strokeStyle = 'rgba(255,255,255,0.50)'
          ctx.lineWidth   = 1
          ctx.beginPath(); ctx.arc(sx, sy, r + 4.5, 0, Math.PI * 2); ctx.stroke()
        }

        // Progress arc (bucket layer only)
        if (n.layer === 2 && n.data) {
          const prog = bucketProgress(tier, n.data.sample)
          if (prog > 0 && prog < 1) {
            ctx.strokeStyle = 'rgba(255,255,255,0.20)'
            ctx.lineWidth   = 2
            ctx.beginPath(); ctx.arc(sx, sy, r + 5.5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2); ctx.stroke()
            ctx.strokeStyle = `rgba(${rgb},0.88)`
            ctx.beginPath(); ctx.arc(sx, sy, r + 5.5, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke()
          }
        }

        // Label BELOW node — same as FlowGraph
        const fs = 9.5
        ctx.fillStyle  = isHov ? 'rgba(255,255,255,0.95)' : `rgba(${rgb},0.78)`
        ctx.font       = `${isHov ? 600 : 500} ${fs}px Montserrat, system-ui, sans-serif`
        ctx.textAlign  = 'center'
        ctx.fillText(n.label, sx, sy + r + fs * 1.7)
      }

      // ── Hover tooltip — same style as FlowGraph ─────────────────────────────
      if (state.hoverId) {
        const hNode = g.allNodes.find(n => n.id === state.hoverId)
        const hPos  = pos[state.hoverId]
        if (hNode && hPos && hNode.data) {
          const d    = hNode.data
          const tier = bestTier(d.entries)
          const rgb  = TR[tier] ?? MUTED
          const wr   = d.sample > 0 ? (d.wins / d.sample * 100).toFixed(1) + '%' : '—'
          const avgP = d.sample > 0 ? '$' + fmt(d.pnl / d.sample) : '—'
          const wobY = Math.sin(t * 0.52 + (hPos.x * 0.003 + hPos.y * 0.007)) * 3.0
          const sy   = hPos.y + wobY
          const baseR = 5.5 + (hNode.data?.sample || 0) / maxS * 5.0
          const tw = 210, th = 5 * 17 + 14
          let tx = hPos.x + baseR + 16
          if (tx + tw > W - 8) tx = hPos.x - baseR - tw - 16

          ctx.fillStyle   = 'rgba(5,7,18,0.92)'
          ctx.strokeStyle = `rgba(${rgb},0.55)`
          ctx.lineWidth   = 1
          ctx.beginPath()
          if (ctx.roundRect) ctx.roundRect(tx, sy - th / 2, tw, th, 7)
          else ctx.rect(tx, sy - th / 2, tw, th)
          ctx.fill(); ctx.stroke()

          const ty = sy - th / 2
          ctx.fillStyle  = `rgba(${rgb},1)`
          ctx.font       = `700 9px Montserrat, system-ui, sans-serif`
          ctx.textAlign  = 'left'
          ctx.fillText(hNode.full.toUpperCase(), tx + 10, ty + 14)

          const lines = [
            `Tier: ${tier}`,
            `Trades: ${d.sample}`,
            `Win rate: ${wr}`,
            `Avg P&L: ${avgP}`,
          ]
          ctx.fillStyle = 'rgba(255,255,255,0.80)'
          ctx.font      = `500 10px Montserrat, system-ui, sans-serif`
          lines.forEach((l, i) => ctx.fillText(l, tx + 10, ty + 14 + (i + 1) * 17))
        }
      }

      // Layer header text
      const COLS_X = [W * 0.14, W * 0.50, W * 0.86]
      const LAYERS = ['REGIME', 'STRATEGY', 'BUCKET']
      ctx.fillStyle  = 'rgba(255,255,255,0.18)'
      ctx.font       = '700 8.5px Montserrat, system-ui, sans-serif'
      ctx.textAlign  = 'center'
      LAYERS.forEach((l, i) => ctx.fillText(l, COLS_X[i], 14))
    }

    rafId = requestAnimationFrame(frame)

    // Mouse
    function onMove(e) {
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left, my = e.clientY - rect.top
      const pos = state.pos
      let found = null
      for (const [id, p] of Object.entries(pos)) {
        if (Math.hypot(mx - p.x, my - p.y) <= 22) { found = id; break }
      }
      if (found !== state.hoverId) { state.hoverId = found; setHoverId(found) }
    }
    function onLeave() { state.hoverId = null; setHoverId(null) }
    canvas.addEventListener('mousemove', onMove)
    canvas.addEventListener('mouseleave', onLeave)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      canvas.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('mouseleave', onLeave)
    }
  }, []) // runs once; reads graph via stateRef

  const totalTrades = entries.reduce((a, e) => a + e.sample_size, 0)
  const qualified   = autopilot?.eligibleBuckets ?? 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', padding: '22px 20px 16px' }}>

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

      <div ref={containerRef} style={{ flex: 1, position: 'relative', minHeight: 0 }}>
        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: Th.fgTertiary, fontSize: 12 }}>
            Loading scorecard…
          </div>
        )}
        <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', cursor: hoverId ? 'pointer' : 'default' }} />
      </div>

      <div style={{ display: 'flex', gap: 18, marginTop: 10, flexShrink: 0, fontSize: 10, color: Th.fgTertiary, flexWrap: 'wrap' }}>
        {[
          { rgb: TR.shadow,   label: 'Shadow' },
          { rgb: TR.limited,  label: 'Auto · ½ (20+ trades)' },
          { rgb: TR.full,     label: 'Auto · full (50+ trades)' },
          { rgb: TR.disabled, label: 'Disabled' },
        ].map(({ rgb, label }) => (
          <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: `rgb(${rgb})`,
              display: 'inline-block', boxShadow: `0 0 6px rgb(${rgb})` }} />
            {label}
          </span>
        ))}
        <span style={{ marginLeft: 'auto', color: Th.fgTertiary, fontStyle: 'italic' }}>
          Orb size = trade volume · Arc = next-tier progress
        </span>
      </div>
    </div>
  )
}
