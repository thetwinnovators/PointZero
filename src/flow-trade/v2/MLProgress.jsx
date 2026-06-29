// src/flow-trade/v2/MLProgress.jsx
// Neural-network visualisation of the autopilot validation scorecard.
// Three layers: Market Regime → Strategy → Stock Class.
// Nodes = FlowRing cards showing win-rate %. Canvas = bezier edges + particles.
import { useEffect, useRef, useState, useMemo, useCallback } from 'react' // useCallback kept for draw memoisation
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

function NodeStat({ label, value, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 9 }}>
      <span style={{ color: 'rgba(255,255,255,0.40)' }}>{label}</span>
      <span style={{ fontWeight: 600, color: color ?? 'rgba(255,255,255,0.80)', fontFamily: 'monospace' }}>{value}</span>
    </div>
  )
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
  const stateRef     = useRef({ pos: {} })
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

  // Sync pos into stateRef so canvas draw reads it without re-creating the effect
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

    const { pos: p } = stateRef.current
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

    // Layer labels at top
    ctx.textAlign    = 'center'
    ctx.textBaseline = 'top'
    ctx.font         = '700 9px Montserrat, system-ui, sans-serif'
    ctx.fillStyle    = 'rgba(255,255,255,0.18)'
    ;[['REGIME', COLS_PCT[0]], ['STRATEGY', COLS_PCT[1]], ['BUCKET', COLS_PCT[2]]]
      .forEach(([lbl, pct]) => ctx.fillText(lbl, pct * W, 10))
  }, [graph, size])

  useEffect(() => {
    rafRef.current = requestAnimationFrame(draw)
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

        {/* Node cards — glass-panel with corner FlowRing */}
        {allNodes.map(n => {
          const p      = pos[n.id]
          if (!p) return null
          const d      = n.data
          const tier   = bestTier(d?.entries)
          const color  = tierColor(tier)
          const hex    = color === 'teal' ? '#2dd4bf' : color
          const wr     = d?.sample > 0 ? Math.round(d.wins / d.sample * 100) : null
          const avgPnl = d?.sample > 0 ? d.pnl / d.sample : null
          const isHov  = hovered === n.id
          const prog   = n.layer === 2 && d ? bucketProgress(tier, d.sample) : null

          return (
            <div
              key={n.id}
              className="glass-panel relative overflow-hidden"
              onMouseEnter={() => setHovered(n.id)}
              onMouseLeave={() => setHovered(null)}
              style={{
                position: 'absolute',
                left: p.x, top: p.y,
                transform: 'translate(-50%, -50%)',
                width: 108,
                padding: '7px 10px 8px 12px',
                zIndex: isHov ? 10 : 1,
                cursor: 'default',
                transition: 'border-color 0.2s',
                backgroundImage: 'linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0) 62%)',
              }}
            >
              {/* Left accent bar */}
              <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, background: hex, borderRadius: '1px 0 0 1px' }} />

              {/* Tier badge */}
              <div style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.07em', color: hex, marginBottom: 2, opacity: 0.9 }}>
                {tier.toUpperCase()}
              </div>

              {/* Win rate — big */}
              <div style={{ fontSize: 18, fontWeight: 700, fontFamily: 'monospace', color: '#fff', lineHeight: 1, marginBottom: 2 }}>
                {wr != null ? `${wr}%` : '—'}
              </div>

              {/* Node label */}
              <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.52)', lineHeight: 1 }}>
                {n.label}
              </div>

              {/* Hover: extra stats inline */}
              {isHov && d && (
                <div style={{ marginTop: 8, paddingTop: 7, borderTop: '0.5px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <NodeStat label="Trades"      value={d.sample} />
                  <NodeStat label="Avg P&L"     value={avgPnl != null ? `$${avgPnl.toFixed(2)}` : '—'} color={avgPnl != null ? pnlColor(avgPnl) : undefined} />
                  {prog != null && prog < 1 && (
                    <>
                      <NodeStat label="Next tier" value={`${Math.round(prog * 100)}%`} />
                      <div style={{ height: 3, borderRadius: 2, background: 'rgba(255,255,255,0.10)', marginTop: 1 }}>
                        <div style={{ height: '100%', width: `${prog * 100}%`, background: hex, borderRadius: 2 }} />
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* FlowRing tucked into bottom-right corner */}
              <FlowRing value={wr ?? 0} variant="corner" size="sm" color={color} corner="br" />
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
