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
  { id: 'no_trade_chop',        label: 'Chop',     full: 'No-Trade Chop' },
  { id: 'range_mean_reversion', label: 'Range',    full: 'Range / Mean Reversion' },
  { id: 'trend_expansion',      label: 'Trend ↑',  full: 'Trend Expansion' },
  { id: 'trend_pullback',       label: 'Pullback', full: 'Trend Pullback' },
]
const STRATEGIES = [
  { id: 'failed_breakout_fade',  label: 'BK Fade',  full: 'Failed Breakout Fade' },
  { id: 'pullback_continuation', label: 'PB Cont',  full: 'Pullback Continuation' },
  { id: 'vwap_reclaim',          label: 'VWAP Rcl', full: 'VWAP Reclaim' },
  { id: 'vwap_failure',          label: 'VWAP Fail',full: 'VWAP Failure' },
  { id: 'momentum_breakout',     label: 'Mom BK',   full: 'Momentum Breakout' },
  { id: 'orb',                   label: 'ORB',      full: 'Opening Range Breakout' },
  { id: 'pattern_rejection',     label: 'Pattern',  full: 'Pattern Rejection (Plan B)' },
]
const BUCKETS = [
  { id: 'etf',       label: 'ETF',     full: 'ETFs (SPY · QQQ · IWM)' },
  { id: 'mega_cap',  label: 'Mega',    full: 'Mega-Cap (AAPL · NVDA · META)' },
  { id: 'high_beta', label: 'Hi-Beta', full: 'High-Beta (TSLA · HOOD)' },
  { id: 'other',     label: 'Other',   full: 'Mid & Small Cap' },
]

const LAYER_NAMES = ['Market Regime', 'Strategy', 'Stock Bucket']
const CARD_W = 168

// Plain-English explanations for novice traders
const NODE_INFO = {
  no_trade_chop:
    'Price moves sideways with no clear direction — up a bit, down a bit, going nowhere. Hard to profit here. Flow Trade mostly avoids entering trades in choppy markets to protect your capital.',
  range_mean_reversion:
    'The market bounces predictably between a clear high (resistance) and a low (support). Flow Trade buys near the bottom of the range and takes profit near the top.',
  trend_expansion:
    'The market is in a strong directional move — making higher highs and higher lows in an uptrend (or the opposite in a downtrend). The best conditions for momentum strategies.',
  trend_pullback:
    'The market is trending but taking a short breather, pulling back slightly before continuing. Flow Trade looks to enter in the direction of the main trend during these brief dips.',

  failed_breakout_fade:
    'When a stock bursts above a key price level but quickly reverses, the breakout was fake — buyers ran out of steam. Flow Trade fades (bets against) the move, expecting the price to snap back down.',
  pullback_continuation:
    'A trending stock dips to a support level, then resumes moving in the original direction. Flow Trade enters on the dip, expecting the trend to continue.',
  vwap_reclaim:
    'VWAP (Volume Weighted Average Price) is the average price weighted by how much was traded — the "fair value" for the day. When a stock dips below VWAP then climbs back above it, buyers are taking control. Flow Trade buys that recovery.',
  vwap_failure:
    'When a stock tries to break above VWAP but can\'t hold it, sellers are in control. Flow Trade takes a short position (betting the price will fall) after the failed attempt.',
  momentum_breakout:
    'A stock breaks above a key resistance level on strong volume — a sign of real buying conviction. Flow Trade buys the breakout expecting the price to continue running higher.',

  etf:
    'The big-four index ETFs: SPY (S&P 500), QQQ (Nasdaq 100), IWM (small caps), DIA (Dow). The core of the current tradeable universe — deep liquidity, tight spreads, predictable behaviour.',
  mega_cap:
    'The largest US companies by market value — Apple, Nvidia, Microsoft. DORMANT: no mega-cap symbols are in the current tradeable universe (restricted mode trades approved ETFs only), so this lane collects no new data.',
  high_beta:
    'Volatile single stocks that move far more than the market — Tesla, HOOD. DORMANT: no high-beta symbols are in the current tradeable universe, so this lane collects no new data.',
  other:
    'The approved ETF universe beyond the big four: VOO/IVV/QQQM index funds, gold (GLD, IAU, GLDM), oil (USO, UCO), and bitcoin (IBIT, FBTC, BITB, ARKB). Each family is risk-capped as its own correlation group.',
}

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
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 11 }}>
      <span style={{ color: 'rgba(255,255,255,0.40)' }}>{label}</span>
      <span style={{ fontWeight: 600, color: color ?? 'rgba(255,255,255,0.80)', fontFamily: 'monospace' }}>{value}</span>
    </div>
  )
}

// ── Layout computation ────────────────────────────────────────────────────────
const PAD_X = 0.14
const PAD_Y_TOP = 90
const PAD_Y_BOT = 100
const COLS_PCT = [PAD_X, 0.5, 1 - PAD_X]
// Minimum vertical center-to-center distance between cards in a column —
// cards are ~146px tall, so anything under this overlaps. When the tallest
// column needs more room than the viewport gives, the stage grows and the
// graph area scrolls instead of stacking cards on top of each other.
const MIN_ROW_SPACING = 158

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

// ── Edge Lab ──────────────────────────────────────────────────────────────────
// Dimensional slices of REALIZED shadow/real outcomes, in R-multiples. Honest by
// construction: history has no price paths, so only outcomes that actually
// happened are sliced — no alternate-exit hypotheticals. Findings need n ≥ 15
// and |Δ expectancy| ≥ 0.15R vs the dimension baseline.
const EXPLOIT_HEX = '#2dd4bf'
const AVOID_HEX   = '#f87171'

const fmtR  = (x) => `${x >= 0 ? '+' : ''}${Number(x).toFixed(2)}R`
const fmtWr = (x) => `${Math.round(Number(x) * 100)}%`

function EdgeLabPanel({ Th, onClose }) {
  const [data, setData]       = useState(null)
  const [err, setErr]         = useState(null)
  const [narr, setNarr]       = useState(null)   // { text, model, ms }
  const [narrErr, setNarrErr] = useState(null)
  const [narrBusy, setNarrBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    flowTradeApi.getEdgeLab()
      .then(d => { if (!cancelled) setData(d) })
      .catch(e => {
        if (cancelled) return
        const msg = String(e?.message ?? e)
        // Old daemon builds 404 this route — expected until the daemon restarts
        // on the new code. Fastify's 404 body surfaces as "Not Found" via api.js.
        setErr(/404|not found/i.test(msg)
          ? 'This daemon build predates the Edge Lab — restart the daemon to activate it.'
          : msg)
      })
    return () => { cancelled = true }
  }, [])

  const narrate = async () => {
    setNarrBusy(true); setNarrErr(null); setNarr(null)
    try { setNarr(await flowTradeApi.narrateEdgeLab()) }
    catch (e) { setNarrErr(String(e?.message ?? e)) }
    finally { setNarrBusy(false) }
  }

  const o        = data?.overall
  const findings = data?.findings ?? []
  const thStyle  = { textAlign: 'left', fontWeight: 600, color: 'rgba(255,255,255,0.38)', padding: '3px 10px 5px 0', whiteSpace: 'nowrap' }
  const tdStyle  = { padding: '4px 10px 4px 0', color: 'rgba(255,255,255,0.78)', whiteSpace: 'nowrap' }
  const mono     = { fontFamily: 'monospace' }

  return (
    <div style={{
      position: 'absolute', left: 20, bottom: 44, width: 720, maxWidth: 'calc(100% - 40px)',
      maxHeight: 'calc(100% - 70px)', overflowY: 'auto', zIndex: 30,
      background: 'rgba(10,12,18,0.97)', border: '0.5px solid rgba(255,255,255,0.14)',
      borderRadius: 10, padding: '16px 18px', boxShadow: '0 12px 48px rgba(0,0,0,0.65)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#fff' }}>Edge Lab</span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.45)', fontSize: 14, cursor: 'pointer', lineHeight: 1 }}>×</button>
      </div>
      <div style={{ fontSize: 9.5, color: Th.fgTertiary, fontStyle: 'italic', marginBottom: 10 }}>
        slices of realized outcomes only — no alternate-exit hypotheticals · finding bar: n ≥ 15 and |Δ| ≥ 0.15R
      </div>

      {err && <div style={{ fontSize: 11, color: '#fbbf24', lineHeight: 1.5 }}>{err}</div>}
      {!err && !data && <div style={{ fontSize: 11, color: Th.fgTertiary }}>Mining slices…</div>}

      {o && (
        <>
          {/* Overall stats line */}
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.60)', marginBottom: 12, ...mono }}>
            {o.n} resolved trades ({o.shadowN} shadow · {o.realN} real)
            {' · '}WR <span style={{ color: '#fff' }}>{fmtWr(o.winRate)}</span>
            {' · '}expectancy <span style={{ color: o.expectancyR >= 0 ? EXPLOIT_HEX : AVOID_HEX }}>{fmtR(o.expectancyR)}</span>
            {' · '}total <span style={{ color: o.totalR >= 0 ? EXPLOIT_HEX : AVOID_HEX }}>{fmtR(o.totalR)}</span>
            {o.excluded > 0 && <span style={{ color: 'rgba(255,255,255,0.35)' }}> · {o.excluded} excluded (no computable R)</span>}
            <span style={{ color: 'rgba(255,255,255,0.35)', fontFamily: 'inherit' }}> — breakeven ≈ 33% WR at the 2:1 floor</span>
          </div>

          {/* Findings table */}
          {findings.length === 0 ? (
            <div style={{ fontSize: 11, color: Th.fgTertiary, lineHeight: 1.6, padding: '6px 0 2px' }}>
              No slice clears the statistical bar yet (n ≥ 15 and |Δ| ≥ 0.15R) — keep collecting shadow trades.
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5 }}>
              <thead>
                <tr>
                  <th style={thStyle}></th>
                  <th style={thStyle}>Dimension</th>
                  <th style={thStyle}>Slice</th>
                  <th style={{ ...thStyle, ...mono }}>n</th>
                  <th style={{ ...thStyle, ...mono }}>WR</th>
                  <th style={{ ...thStyle, ...mono }}>Exp</th>
                  <th style={{ ...thStyle, ...mono }}>Δ vs base</th>
                </tr>
              </thead>
              <tbody>
                {findings.map((f, i) => {
                  const hex = f.direction === 'exploit' ? EXPLOIT_HEX : AVOID_HEX
                  return (
                    <tr key={i} style={{ borderTop: '0.5px solid rgba(255,255,255,0.07)' }}>
                      <td style={{ ...tdStyle, paddingRight: 8 }}>
                        <span style={{
                          fontSize: 8.5, fontWeight: 700, letterSpacing: '0.06em', color: hex,
                          border: `1px solid ${hex}55`, borderRadius: 4, padding: '1px 5px',
                        }}>
                          {f.direction === 'exploit' ? 'EXPLOIT' : 'AVOID'}
                        </span>
                      </td>
                      <td style={tdStyle}>{f.dimensionLabel ?? f.dimension}</td>
                      <td style={{ ...tdStyle, color: '#fff' }}>{f.slice}</td>
                      <td style={{ ...tdStyle, ...mono }}>{f.n}</td>
                      <td style={{ ...tdStyle, ...mono }}>{fmtWr(f.winRate)}</td>
                      <td style={{ ...tdStyle, ...mono }}>{fmtR(f.expectancyR)}</td>
                      <td style={{ ...tdStyle, ...mono, color: hex, fontWeight: 600 }}>{fmtR(f.deltaR)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}

          {/* AI narration — garnish over the deterministic findings */}
          <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              onClick={narrate}
              disabled={narrBusy}
              style={{
                background: 'rgba(255,255,255,0.06)', border: '0.5px solid rgba(255,255,255,0.14)',
                borderRadius: 6, color: 'rgba(255,255,255,0.75)', fontSize: 10, fontWeight: 600,
                padding: '4px 10px', cursor: narrBusy ? 'wait' : 'pointer', opacity: narrBusy ? 0.6 : 1,
              }}
            >
              {narrBusy ? 'Narrating…' : '✦ Narrate'}
            </button>
            {narrErr && <span style={{ fontSize: 10, color: AVOID_HEX }}>AI bridge failed: {narrErr}</span>}
          </div>
          {narr?.text && (
            <div style={{
              marginTop: 8, fontSize: 11, color: 'rgba(255,255,255,0.72)', lineHeight: 1.65,
              borderLeft: `2px solid ${EXPLOIT_HEX}55`, paddingLeft: 10, fontStyle: 'italic',
            }}>
              {narr.text}
            </div>
          )}

          {/* All-dimension browser */}
          <div style={{ marginTop: 12, borderTop: '0.5px solid rgba(255,255,255,0.08)', paddingTop: 8 }}>
            {(data.dimensions ?? []).map(dim => (
              <details key={dim.dimension} style={{ marginBottom: 4 }}>
                <summary style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.55)', cursor: 'pointer' }}>
                  {dim.label}
                  <span style={{ ...mono, color: 'rgba(255,255,255,0.32)' }}>
                    {' '}— {dim.parentN} trades · base {fmtR(dim.parentExpectancyR)}
                  </span>
                </summary>
                {dim.slices.length === 0 ? (
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.32)', padding: '4px 0 4px 16px' }}>
                    no data recorded for this dimension yet
                  </div>
                ) : (
                  <table style={{ borderCollapse: 'collapse', fontSize: 10, margin: '4px 0 6px 16px' }}>
                    <tbody>
                      {dim.slices.map(s => (
                        <tr key={s.slice}>
                          <td style={{ ...tdStyle, color: 'rgba(255,255,255,0.65)', paddingRight: 14 }}>{s.slice}</td>
                          <td style={{ ...tdStyle, ...mono }}>n={s.n}</td>
                          <td style={{ ...tdStyle, ...mono }}>WR {fmtWr(s.winRate)}</td>
                          <td style={{ ...tdStyle, ...mono, color: s.expectancyR >= 0 ? EXPLOIT_HEX : AVOID_HEX }}>{fmtR(s.expectancyR)}</td>
                          <td style={{ ...tdStyle, ...mono, color: 'rgba(255,255,255,0.40)' }}>Σ {fmtR(s.totalR)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </details>
            ))}
          </div>

          {/* Footnote */}
          <div style={{ marginTop: 10, fontSize: 9.5, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic', lineHeight: 1.5 }}>
            path capture (MFE/MAE) recording since today — exit experiments unlock as data accumulates
            {data.generatedAt && <span> · computed {new Date(data.generatedAt).toLocaleTimeString()}</span>}
          </div>
        </>
      )}
    </div>
  )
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
  const [uni,     setUni]     = useState(null)   // current-era universe stats + ladder (null on older daemons)
  const [loop,    setLoop]    = useState(null)   // evidence-loop verdicts (null on older daemons)
  const [loading, setLoading] = useState(true)
  const [size,    setSize]    = useState({ W: 0, H: 0 })
  const [hovered, setHovered] = useState(null)
  const [showHow, setShowHow] = useState(false)
  const [showLab, setShowLab] = useState(false)

  // ── Load scorecard ──────────────────────────────────────────────────────────
  // Prefer the version-true endpoint (the same rows eligibility acts on: v5
  // R-ledger once a combo has 20 R samples, else v4) so displayed tiers can't
  // drift from enforced tiers. Falls back to the legacy v4 endpoint on old
  // daemon builds that 404 it.
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        let data = null
        try { data = await flowTradeApi.getScorecardEffective() } catch { /* old daemon build */ }
        if (!Array.isArray(data)) data = await flowTradeApi.getScorecard()
        if (!cancelled) { setEntries(Array.isArray(data) ? data : []); setLoading(false) }
        // Current-era universe stats + qualification ladder — card numbers
        // come from here so this page reports only what the engine can trade.
        try { const u = await flowTradeApi.getMlProgress(); if (!cancelled) setUni(u) } catch { /* older daemon */ }
        // Evidence-loop verdicts — retired strategies render frozen, not climbing.
        try { const lp = await flowTradeApi.getStrategyLoop(); if (!cancelled) setLoop(lp) } catch { /* older daemon */ }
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
  // Tier chips always come from the enforcement rows (`entries`). Card
  // STATISTICS prefer the current-era universe payload — the same
  // dead-symbols-gate-nothing rule as the time-of-day ledger — falling back to
  // raw scorecard aggregates only on older daemons without the route.
  const graph = useMemo(() => {
    if (!entries.length) return null
    function entriesBy(keyFn) {
      const m = {}
      for (const e of entries) {
        const k = keyFn(e)
        if (!m[k]) m[k] = { entries: [], v5: 0 }
        m[k].entries.push(e)
        if (e.version === 'v5') m[k].v5++
      }
      return m
    }
    const tiers = {
      regime:   entriesBy(e => e.regime),
      strategy: entriesBy(e => e.strategy),
      bucket:   entriesBy(e => e.symbol_bucket),
    }

    function fromUniverse(dim, statMap) {
      const out = {}
      for (const [k, t] of Object.entries(tiers[dim])) {
        const s = statMap?.[k]
        out[k] = { ...t, sample: s?.sample ?? 0, pnl: s?.pnl ?? 0, wins: s?.wins ?? 0, dormant: (s?.sample ?? 0) === 0 }
      }
      return out
    }
    function fromEntries(dim, keyFn) {
      const out = {}
      for (const [k, t] of Object.entries(tiers[dim])) {
        const es = t.entries
        out[k] = {
          ...t,
          sample: es.reduce((a, e) => a + e.sample_size, 0),
          pnl:    es.reduce((a, e) => a + e.total_pnl, 0),
          wins:   es.reduce((a, e) => a + e.wins, 0),
          dormant: false,
        }
      }
      return out
    }

    const u = uni?.universe
    const regimeData = u ? fromUniverse('regime',   u.regimes)    : fromEntries('regime')
    const stratData  = u ? fromUniverse('strategy', u.strategies) : fromEntries('strategy')
    const bucketData = u ? fromUniverse('bucket',   u.buckets)    : fromEntries('bucket')

    let rsEdges = [], sbEdges = []
    if (u) {
      rsEdges = (u.rsEdges ?? []).filter(e => e.sample > 0)
      sbEdges = (u.sbEdges ?? []).filter(e => e.sample > 0)
    } else {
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
    }

    const totalSample = u?.totalSample ?? entries.reduce((a, e) => a + e.sample_size, 0)
    const allEdges    = [...rsEdges, ...sbEdges]
    const maxSample   = Math.max(1, ...allEdges.map(e => e.sample))
    return { regimeData, stratData, bucketData, rsEdges, sbEdges, allEdges, totalSample, maxSample }
  }, [entries, uni])

  // Stage height: the measured viewport, or taller when the biggest column
  // (7 strategies since Plan B) needs the room — the graph area then scrolls.
  const stageH = useMemo(() => {
    const maxLen = Math.max(REGIMES.length, STRATEGIES.length, BUCKETS.length)
    const needed = PAD_Y_TOP + PAD_Y_BOT + (maxLen - 1) * MIN_ROW_SPACING
    return Math.max(size.H || 0, needed)
  }, [size])

  // Node positions (recomputed on resize)
  const pos = useMemo(() => computePositions(size.W, stageH), [size, stageH])

  // Sync pos into stateRef so canvas draw reads it without re-creating the effect
  useEffect(() => { stateRef.current.pos = pos }, [pos])

  // ── Canvas animation loop ───────────────────────────────────────────────────
  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !graph) return
    const W = size.W, H = stageH
    if (!W || !H) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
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

    // Edges — start at right card edge, end at left card edge to avoid overlap
    const hw = CARD_W / 2
    for (const edge of graph.allEdges) {
      const a = p[edge.from], b = p[edge.to]
      if (!a || !b) continue
      const sx = a.x + hw, ex = b.x - hw
      const cpx = (sx + ex) / 2
      const alpha = 0.08 + (edge.sample / maxS) * 0.40
      const lw    = 0.7 + (edge.sample / maxS) * 3.0
      const col   = edge.avgPnl >= 0 ? `rgba(45,212,191,${alpha})` : `rgba(248,113,113,${alpha})`
      ctx.beginPath()
      ctx.moveTo(sx, a.y)
      ctx.bezierCurveTo(cpx, a.y, cpx, b.y, ex, b.y)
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
  }, [graph, size, stageH])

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

  const hovNode = allNodes.find(n => n.id === hovered) ?? null

  const totalTrades = uni?.universe?.totalSample ?? entries.reduce((a, e) => a + e.sample_size, 0)
  const qualified   = autopilot?.eligibleBuckets ?? 0

  // "How close is real capital to coming back" — non-promoted combos ranked by
  // distance to the Limited gate (the scorecard's own constants), plus combos
  // locked behind the sticky auto-disable that need a manual re-enable first.
  const nextUp = useMemo(() => {
    const l = uni?.ladder ?? []
    const live = l
      .filter(c => !c.manualReenableRequired && c.status !== 'limited' && c.status !== 'full' && c.samples > 0)
      .map(c => ({
        ...c,
        closeness: Math.min(1, c.samples / c.gate.minSample) * 0.7
                 + Math.min(1, Math.max(0, c.expectancyR / c.gate.minExpectancyR)) * 0.3,
      }))
      .sort((a, b) => b.closeness - a.closeness)
      .slice(0, 3)
    const locked = l
      .filter(c => c.manualReenableRequired && c.samples >= 10)
      .sort((a, b) => b.samples - a.samples)
      .slice(0, 2)
    return { live, locked }
  }, [uni])

  const comboName = c => `${(STRATEGIES.find(s => s.id === c.strategy)?.label ?? c.strategy)} × ${c.bucket} × ${(REGIMES.find(r => r.id === c.regime)?.label ?? c.regime)}`

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden', padding: '22px 20px 16px', position: 'relative' }}>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 20, marginBottom: 12, flexShrink: 0 }}>
        <h2 style={{ fontSize: 18, fontWeight: 600, color: Th.fgPrimary, margin: 0, letterSpacing: '-0.02em' }}>
          ML Progress
        </h2>
        <span style={{ fontSize: 10, color: Th.fgTertiary, fontStyle: 'italic' }}>
          statistical validation ladder — outcomes gate autopilot tiers
        </span>
        <div style={{ display: 'flex', gap: 20, fontSize: 11, color: Th.fgTertiary }}>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: Th.fgSecondary }}>{totalTrades}</span> shadow trades</span>
          <span><span style={{ fontFamily: 'monospace', fontWeight: 600, color: qualified >= 4 ? '#2dd4bf' : '#fbbf24' }}>{qualified}/4</span> buckets qualified</span>
          <span>learning since Jun 23</span>
          {(loop?.retired?.length ?? 0) > 0 && (
            <span
              title={`Retired by the evidence loop (losing record — no signals, no shadows): ${loop.retired.join(', ')}. Their lanes below are frozen history.`}
              style={{ color: '#f87171' }}
            >
              <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{loop.retired.length}</span> strategies retired
            </span>
          )}
        </div>
      </div>

      {/* Next to qualify — the page's actual question: how close is real capital? */}
      {uni && (nextUp.live.length > 0 || nextUp.locked.length > 0) && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 12, flexShrink: 0, fontSize: 10.5, color: Th.fgTertiary }}>
          <span style={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', fontSize: 9, color: 'rgba(255,255,255,0.35)' }}>
            Next to qualify
          </span>
          {nextUp.live.map(c => (
            <span
              key={`${c.strategy}|${c.bucket}|${c.regime}`}
              title={`Limited tier (0.35× size) needs ${c.gate.minSample}+ R-scored trades, expectancy ≥ +${c.gate.minExpectancyR}R, drawdown ≤ ${c.gate.maxDDR}R. Now: ${c.samples} samples, ${c.expectancyR >= 0 ? '+' : ''}${c.expectancyR}R expectancy, ${c.maxDdR}R max drawdown.`}
              style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(255,255,255,0.04)', border: '0.5px solid rgba(255,255,255,0.10)' }}
            >
              <span style={{ color: Th.fgSecondary, fontWeight: 600 }}>{comboName(c)}</span>
              {' '}·{' '}
              <span style={{ fontFamily: 'monospace', color: c.gates.samples ? '#2dd4bf' : Th.fgSecondary }}>{c.samples}/{c.gate.minSample}</span>
              {' '}·{' '}
              <span style={{ fontFamily: 'monospace', color: c.gates.expectancy ? '#2dd4bf' : '#fbbf24' }}>
                {c.expectancyR >= 0 ? '+' : ''}{c.expectancyR}R
              </span>
            </span>
          ))}
          {nextUp.locked.map(c => (
            <span
              key={`lk-${c.strategy}|${c.bucket}|${c.regime}`}
              title={`Auto-disabled after a losing record (PF < 0.7 at 10+ trades). Auto-disable is sticky by design — this combo cannot re-promote on new data until it is manually re-enabled, no matter how its shadows perform.`}
              style={{ padding: '2px 8px', borderRadius: 4, background: 'rgba(248,113,113,0.06)', border: '0.5px solid rgba(248,113,113,0.25)', color: 'rgba(252,165,165,0.75)' }}
            >
              🔒 {comboName(c)} — manual re-enable required
            </span>
          ))}
        </div>
      )}

      {/* Graph area — scrolls when the tallest column outgrows the viewport */}
      <div ref={containerRef} style={{ flex: 1, position: 'relative', minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>

        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: Th.fgTertiary, fontSize: 12, zIndex: 2 }}>
            Loading scorecard…
          </div>
        )}

        {/* Stage — full computed height; cards + edges position inside it */}
        <div style={{ position: 'relative', width: '100%', height: stageH }}>

        {/* Canvas — edges + particles only */}
        <canvas ref={canvasRef} style={{ position: 'absolute', left: 0, top: 0, display: 'block' }} />

        {/* Node cards — glass-panel with corner FlowRing */}
        {allNodes.map(n => {
          const p      = pos[n.id]
          if (!p) return null
          const d      = n.data
          const tier   = bestTier(d?.entries)
          // Dormant: this lane exists in the ladder but has ZERO trades in the
          // current tradeable universe (e.g. mega-cap under ETF-only mode) — a
          // red DISABLED chip over dead-era stats misrepresents the system.
          const dormant = !!d?.dormant
          const color  = dormant ? '#4b5563' : tierColor(tier)
          // Evidence loop: a retired strategy's lane is frozen history — no new
          // samples flow, so its card must stop reading as "climbing".
          const isRetired = n.layer === 1 && (loop?.retired ?? []).includes(n.id)
          const hex    = isRetired ? '#f87171' : (color === 'teal' ? '#2dd4bf' : color)
          const wr     = d?.sample > 0 ? Math.round(d.wins / d.sample * 100) : null
          const avgPnl = d?.sample > 0 ? d.pnl / d.sample : null
          const isHov  = hovered === n.id
          const prog   = n.layer === 2 && d && !dormant ? bucketProgress(tier, d.sample) : null

          return (
            <div
              key={n.id}
              className="glass-panel relative overflow-hidden"
              onMouseEnter={() => setHovered(n.id)}
              onMouseLeave={() => setHovered(null)}
              title={isRetired
                ? 'Retired by the evidence loop — losing record; no signals, no shadows, frozen until reinstated'
                : dormant
                  ? 'Dormant — no symbols in the current tradeable universe, so this lane collects no data and gates nothing'
                  : undefined}
              style={{
                position: 'absolute',
                left: p.x, top: p.y,
                transform: 'translate(-50%, -50%)',
                width: 168,
                padding: '10px 14px 12px 16px',
                zIndex: isHov ? 10 : 1,
                cursor: 'default',
                transition: 'border-color 0.2s',
                opacity: isRetired || dormant ? 0.45 : 1,
                backgroundImage: 'linear-gradient(135deg,rgba(255,255,255,0.05),rgba(255,255,255,0) 62%)',
              }}
            >
              {/* Left accent bar */}
              <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 2, background: hex, borderRadius: '1px 0 0 1px' }} />

              {/* Tier badge + scoring basis (R-ledger v5 vs legacy $ v4) */}
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 3 }}>
                <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.07em', color: hex, opacity: 0.9 }}>
                  {isRetired ? 'RETIRED' : dormant ? 'DORMANT' : tier.toUpperCase()}
                </span>
                {d && (
                  <span
                    title={d.v5 === d.entries.length
                      ? 'Judged on the R-multiple ledger (v5)'
                      : d.v5 > 0
                        ? 'Mixed: some combos judged on R-multiples, some on the legacy $ ledger'
                        : 'Judged on the legacy $ ledger until 20 R-scored trades accumulate'}
                    style={{ fontSize: 8.5, fontWeight: 600, letterSpacing: '0.05em', color: 'rgba(255,255,255,0.30)' }}
                  >
                    {d.v5 === d.entries.length ? 'R' : d.v5 > 0 ? 'R/$' : '$'}
                  </span>
                )}
              </div>

              {/* Win rate — big */}
              <div style={{ fontSize: 26, fontWeight: 700, fontFamily: 'monospace', color: '#fff', lineHeight: 1, marginBottom: 3 }}>
                {wr != null ? `${wr}%` : '—'}
              </div>

              {/* Node label */}
              <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', lineHeight: 1 }}>
                {n.label}
              </div>

              {/* Always-visible stats */}
              {d && (
                <div style={{ marginTop: 8, paddingTop: 7, borderTop: '0.5px solid rgba(255,255,255,0.08)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <NodeStat label="Trades"  value={d.sample} />
                  <NodeStat label="Avg P&L" value={avgPnl != null ? `$${avgPnl.toFixed(2)}` : '—'} color={avgPnl != null ? pnlColor(avgPnl) : undefined} />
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

        {/* Hover tooltip — plain-English explanation */}
        {hovNode && pos[hovNode.id] && NODE_INFO[hovNode.id] && (() => {
          const tp    = pos[hovNode.id]
          const onRight = hovNode.layer < 2
          // Strategy nodes carry an evidence-proof block — give them room.
          const verdict = hovNode.layer === 1 ? (loop?.strategies?.find(s => s.strategy === hovNode.id) ?? null) : null
          const TIPW  = verdict ? 340 : 260
          const tipLeft  = onRight ? tp.x + CARD_W / 2 + 12 : tp.x - CARD_W / 2 - 12 - TIPW
          const tipTop   = Math.max(10, tp.y - 74)
          const hovTier  = bestTier(hovNode.data?.entries)
          const hovHex   = tierColor(hovTier) === 'teal' ? '#2dd4bf' : tierColor(hovTier)

          // Proof: this strategy's best and worst bucket×regime records — the
          // receipts behind the verdict, not just the verdict.
          const stratRows = verdict ? entries.filter(e => e.strategy === hovNode.id && e.sample_size > 0) : []
          const worked  = [...stratRows].filter(e => e.total_pnl > 0).sort((a, b) => b.total_pnl - a.total_pnl).slice(0, 2)
          const failed  = [...stratRows].filter(e => e.total_pnl < 0).sort((a, b) => a.total_pnl - b.total_pnl).slice(0, 2)
          const vColor  = verdict?.verdict === 'retired' ? '#f87171' : verdict?.verdict === 'active_proven' ? '#2dd4bf' : 'rgba(255,255,255,0.55)'
          const comboLine = (e) => `${e.symbol_bucket.replace(/_/g, ' ')} × ${e.regime.replace(/_/g, ' ')}: ${e.total_pnl >= 0 ? '+' : '−'}$${Math.abs(e.total_pnl).toFixed(0)} over ${e.sample_size} (${e.status})`

          return (
            <div
              style={{
                position: 'absolute',
                left: tipLeft,
                top: tipTop,
                width: TIPW,
                zIndex: 20,
                pointerEvents: 'none',
                background: 'rgba(10,12,18,0.96)',
                border: `0.5px solid rgba(255,255,255,0.12)`,
                borderLeft: `2px solid ${verdict ? vColor : hovHex}`,
                borderRadius: 8,
                padding: '12px 14px',
                boxShadow: '0 8px 32px rgba(0,0,0,0.60)',
              }}
            >
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', color: hovHex, marginBottom: 4, opacity: 0.85 }}>
                {LAYER_NAMES[hovNode.layer].toUpperCase()}
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#fff', marginBottom: 8, lineHeight: 1.25 }}>
                {hovNode.full}
              </div>
              <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.68)', lineHeight: 1.6 }}>
                {NODE_INFO[hovNode.id]}
              </div>

              {verdict && (
                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '0.5px solid rgba(255,255,255,0.10)' }}>
                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.07em', color: vColor, marginBottom: 4 }}>
                    {verdict.verdict === 'retired' ? 'WHY RETIRED' : verdict.verdict === 'active_proven' ? 'WHY PROVEN' : 'STILL PROVING'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.70)', lineHeight: 1.55, marginBottom: 8 }}>
                    {verdict.reason}
                  </div>

                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', color: '#2dd4bf', marginBottom: 3 }}>WHAT WORKED</div>
                  {worked.length > 0
                    ? worked.map(e => (
                        <div key={`${e.symbol_bucket}-${e.regime}-${e.version}`} style={{ fontSize: 12, fontFamily: 'monospace', color: 'rgba(255,255,255,0.82)', lineHeight: 1.55 }}>
                          {comboLine(e)}
                        </div>
                      ))
                    : <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', lineHeight: 1.55 }}>no combination made money</div>}

                  <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em', color: '#f87171', marginTop: 6, marginBottom: 3 }}>WHAT DIDN'T</div>
                  {failed.length > 0
                    ? failed.map(e => (
                        <div key={`${e.symbol_bucket}-${e.regime}-${e.version}`} style={{ fontSize: 12, fontFamily: 'monospace', color: 'rgba(255,255,255,0.82)', lineHeight: 1.55 }}>
                          {comboLine(e)}
                        </div>
                      ))
                    : <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', lineHeight: 1.55 }}>no losing combination on record</div>}
                </div>
              )}
            </div>
          )
        })()}
        </div>
      </div>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 18, marginTop: 10, flexShrink: 0, fontSize: 10, color: Th.fgTertiary, flexWrap: 'wrap', alignItems: 'center' }}>
        {[
          { color: '#4b5563', label: 'Shadow — building data' },
          { color: '#fbbf24', label: 'Auto · 0.35× size (20+ trades)' },
          { color: '#2dd4bf', label: 'Auto · full size (50+ trades)' },
          { color: '#f87171', label: 'Disabled (PF < 0.7)' },
        ].map(({ color, label }) => (
          <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: color,
              display: 'inline-block', boxShadow: `0 0 5px ${color}` }} />
            {label}
          </span>
        ))}
        <button
          onClick={() => setShowHow(s => !s)}
          style={{
            background: showHow ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.05)',
            border: '0.5px solid rgba(255,255,255,0.12)', borderRadius: 6,
            color: 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: 600,
            padding: '3px 9px', cursor: 'pointer',
          }}
        >
          ⓘ How tiers work
        </button>
        <button
          onClick={() => { setShowLab(s => !s); setShowHow(false) }}
          style={{
            background: showLab ? 'rgba(45,212,191,0.14)' : 'rgba(255,255,255,0.05)',
            border: `0.5px solid ${showLab ? 'rgba(45,212,191,0.40)' : 'rgba(255,255,255,0.12)'}`,
            borderRadius: 6,
            color: showLab ? '#2dd4bf' : 'rgba(255,255,255,0.65)', fontSize: 10, fontWeight: 600,
            padding: '3px 9px', cursor: 'pointer',
          }}
        >
          ◈ Edge Lab
        </button>
        <span style={{ marginLeft: 'auto', color: Th.fgTertiary, fontStyle: 'italic' }}>
          Ring = win rate · Arc = progress to next tier · stats count the tradeable universe only (same rule as the time-of-day ledger)
        </span>
      </div>

      {/* ── Edge Lab — dimensional slices of realized outcomes ── */}
      {showLab && <EdgeLabPanel Th={Th} onClose={() => setShowLab(false)} />}

      {/* ── Explainer: what the % means + the tier ladder ── */}
      {showHow && (
        <div style={{
          position: 'absolute', right: 20, bottom: 44, width: 560, maxWidth: 'calc(100% - 40px)', zIndex: 30,
          background: 'rgba(10,12,18,0.97)', border: '0.5px solid rgba(255,255,255,0.14)',
          borderRadius: 10, padding: '16px 18px', boxShadow: '0 12px 48px rgba(0,0,0,0.65)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: '#fff' }}>How the validation ladder works</span>
            <button onClick={() => setShowHow(false)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.45)', fontSize: 14, cursor: 'pointer', lineHeight: 1 }}>×</button>
          </div>

          {/* Tier ladder diagram */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {[
              { name: 'SHADOW',  color: '#4b5563', sub: 'paper-only, size 0' },
              { arrow: '20 trades · ≥ +0.05R avg · drawdown ≤ 5R' },
              { name: 'LIMITED', color: '#fbbf24', sub: 'trades at 0.35× size' },
              { arrow: '50 trades · ≥ +0.10R avg · PF ≥ 1.3 · DD ≤ 4R' },
              { name: 'FULL',    color: '#2dd4bf', sub: 'trades at full size' },
            ].map((step, i) => step.arrow ? (
              <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 88, flex: 1 }}>
                <span style={{ fontSize: 8.5, color: 'rgba(255,255,255,0.40)', textAlign: 'center', lineHeight: 1.5 }}>{step.arrow}</span>
                <span style={{ color: 'rgba(255,255,255,0.30)', fontSize: 12 }}>⟶</span>
              </div>
            ) : (
              <div key={i} style={{
                border: `1px solid ${step.color}55`, borderLeft: `3px solid ${step.color}`,
                borderRadius: 7, padding: '6px 10px', minWidth: 86,
              }}>
                <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: step.color }}>{step.name}</div>
                <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.50)', marginTop: 2 }}>{step.sub}</div>
              </div>
            ))}
          </div>
          <div style={{
            border: '1px solid #f8717155', borderLeft: '3px solid #f87171', borderRadius: 7,
            padding: '6px 10px', marginBottom: 12, display: 'flex', gap: 10, alignItems: 'baseline',
          }}>
            <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', color: '#f87171' }}>DISABLED</span>
            <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.50)' }}>
              profit factor &lt; 0.7 after 10+ trades — proven loser in this context, locked out of trading
            </span>
          </div>

          {/* % semantics */}
          <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.62)', lineHeight: 1.65 }}>
            <p style={{ margin: '0 0 6px' }}>
              <strong style={{ color: 'rgba(255,255,255,0.85)' }}>The big % is win rate</strong> — winners ÷ resolved trades.
              It can reach 100%, but that's not the goal: every setup targets ≥ 2:1 reward-to-risk, so
              <strong style={{ color: 'rgba(255,255,255,0.85)' }}> ~33% is breakeven</strong> and anything sustainably above it
              with positive avg P&L makes money. Win rate alone never promotes a bucket — expectancy (avg R per trade) does.
            </p>
            <p style={{ margin: 0 }}>
              Ring = win rate. Arc/bar = trade-count progress toward the next tier. A card shows the <em>best</em> tier any
              strategy-regime combo inside it has reached. The small <span style={{ fontFamily: 'monospace' }}>R</span> / <span style={{ fontFamily: 'monospace' }}>$</span> chip
              marks the scoring ledger: <span style={{ fontFamily: 'monospace' }}>R</span> = new R-multiple scoring, <span style={{ fontFamily: 'monospace' }}>$</span> = legacy
              dollar scoring until that combo banks 20 R-scored trades.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
