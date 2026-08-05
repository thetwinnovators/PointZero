// src/flow-trade/v2/ui.jsx
// Shared design-system components for the Flow Trade V2 preview.
// All values reference the V2 token set from §4 of the design spec.
// Theme-aware: call useT() inside any component to get the current token set.

import { createContext, useContext, useState, useRef } from 'react'
import { TrendingUp, TrendingDown, CheckCircle2, XCircle, Minus, Pin } from 'lucide-react'

// ── Color tokens — dark (§4.1 / §4.2) ───────────────────────────────────────
export const DARK_T = {
  // Backgrounds
  bgPrimary:    '#090a0d',
  bgSecondary:  'rgba(255,255,255,0.035)',
  bgTertiary:   'rgba(255,255,255,0.018)',
  // Foreground
  fgPrimary:    'rgba(255,255,255,0.92)',
  fgSecondary:  'rgba(255,255,255,0.55)',
  fgTertiary:   'rgba(255,255,255,0.28)',
  // Borders
  borderDefault:'rgba(255,255,255,0.07)',
  borderStrong: 'rgba(255,255,255,0.16)',
  borderFocus:  'rgba(99,102,241,0.75)',
  // Feedback
  success:      '#2dd4bf',
  danger:       '#f87171',
  warning:      '#fbbf24',
  info:         '#60a5fa',
  // Domain — trading
  long:         '#2dd4bf',
  short:        '#fb7185',
  neutral:      'rgba(255,255,255,0.42)',
  conviction:   '#e879f9',
  trendline:    '#c084fc',
  liquidity:    '#fbbf24',
  fvg:          'rgba(45,212,191,0.22)',
}

// ── Color tokens — light ─────────────────────────────────────────────────────
export const LIGHT_T = {
  // Backgrounds
  bgPrimary:    '#f5f6f8',
  bgSecondary:  'rgba(0,0,0,0.045)',
  bgTertiary:   'rgba(0,0,0,0.022)',
  // Foreground
  fgPrimary:    'rgba(0,0,0,0.87)',
  fgSecondary:  'rgba(0,0,0,0.60)',
  fgTertiary:   'rgba(0,0,0,0.38)',
  // Borders
  borderDefault:'rgba(0,0,0,0.10)',
  borderStrong: 'rgba(0,0,0,0.18)',
  borderFocus:  'rgba(99,102,241,0.75)',
  // Feedback
  success:      '#0d9488',
  danger:       '#dc2626',
  warning:      '#b45309',
  info:         '#2563eb',
  // Domain — trading
  long:         '#0d9488',
  short:        '#e11d48',
  neutral:      'rgba(0,0,0,0.45)',
  conviction:   '#9333ea',
  trendline:    '#7c3aed',
  liquidity:    '#b45309',
  fvg:          'rgba(13,148,136,0.14)',
}

// Backward-compat static export (dark mode). Used by components that haven't
// migrated to useT() yet; also safe to import for non-React contexts.
export const T = DARK_T

// ── Theme context ─────────────────────────────────────────────────────────────
export const ThemeCtx = createContext({ theme: 'dark', toggleTheme: () => {} })
export const useTheme = () => useContext(ThemeCtx)
export const useT     = () => useContext(ThemeCtx).theme === 'light' ? LIGHT_T : DARK_T

export function ThemeProvider({ children }) {
  // Dark-only: light mode removed. ThemeCtx value is stable (no toggleTheme side-effects).
  return (
    <ThemeCtx.Provider value={{ theme: 'dark', toggleTheme: () => {} }}>
      {children}
    </ThemeCtx.Provider>
  )
}

// ── Conviction color ramp — dark teal → light teal (5 steps) ─────────────────
const CONVICTION_RAMP = [
  '#115e59',  // 1 — deep dark teal
  '#0f766e',  // 2 — dark teal
  '#14b8a6',  // 3 — mid teal
  '#2dd4bf',  // 4 — bright teal
  '#5eead4',  // 5 — light teal
]

// ── ConvictionMeter (§5) ─────────────────────────────────────────────────────
export function ConvictionMeter({ value = 0, max = 5, size = 'sm' }) {
  const T   = useT()
  const dim = size === 'lg' ? 10 : 8
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: max }).map((_, i) => (
        <span
          key={i}
          className="flex-shrink-0 rounded-full"
          style={{
            width: dim, height: dim,
            background: i < value
              ? (CONVICTION_RAMP[i] ?? T.long)
              : T.borderStrong,
          }}
        />
      ))}
      <span
        className="ml-1.5 font-mono font-medium"
        style={{ fontSize: 12, color: T.long }}
      >
        {value}/{max}
      </span>
    </div>
  )
}

// ── AI mode badge (shared by the header and the dashboard status bar) ─────────
export const MODE_META = {
  off:       { label: 'Off',            color: 'rgba(255,255,255,0.40)', bg: 'rgba(255,255,255,0.06)' },
  analyst:   { label: 'Analyst',        color: '#38bdf8',               bg: 'rgba(56,189,248,0.10)'  },
  approval:  { label: 'Approval-gated', color: '#a78bfa',               bg: 'rgba(167,139,250,0.10)' },
  autopilot: { label: 'Autopilot',      color: '#f87171',               bg: 'rgba(248,113,113,0.10)' },
}

export function ModeBadge({ mode }) {
  const meta = MODE_META[mode] || MODE_META.analyst
  return (
    <div
      className="flex items-center gap-1.5 rounded-full flex-shrink-0"
      style={{ padding: '3px 10px', fontSize: 11, background: meta.bg, border: `0.5px solid ${meta.color}44` }}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: meta.color }} />
      <span style={{ color: meta.color, fontWeight: 500 }}>{meta.label}</span>
    </div>
  )
}

// ── Autopilot eligibility tier badge ──────────────────────────────────────────
const TIER_META = {
  shadow:   { label: 'Shadow',   color: 'rgba(255,255,255,0.45)', note: 'Autopilot is shadowing this setup — scoring it but placing no order until the strategy earns a validated track record.' },
  limited:  { label: 'Auto · ½', color: '#fbbf24',                note: 'Autopilot auto-executes this setup at reduced size (Limited tier).' },
  full:     { label: 'Auto',     color: '#34d399',                note: 'Autopilot auto-executes this setup at full size (Full tier).' },
  disabled: { label: 'Disabled', color: '#f87171',                note: 'Autopilot is disabled for this setup.' },
}

export function AutopilotTierBadge({ tier }) {
  const m = TIER_META[tier]
  if (!m) return null
  return (
    <span
      className="inline-flex items-center gap-1 rounded flex-shrink-0"
      style={{ fontSize: 9, fontWeight: 600, padding: '1px 6px', color: m.color, background: 'rgba(255,255,255,0.05)' }}
      title={m.note}
    >
      <span className="rounded-full" style={{ width: 4, height: 4, background: m.color }} />
      {m.label}
    </span>
  )
}

// ── MiniStructure — OHLC candlestick sparkline (§5) ───────────────────────────
// Real data when available; falls back to direction-matched synthetic candles.
// Uses hardcoded chart colors — intentionally not theme-sensitive.
export function MiniStructure({ candles, direction = 'up' }) {
  const W = 100, H = 52, PAD = 2

  // Real candles only — no synthetic fallback (it renders identically across
  // same-direction cards and misleads). Render nothing when there's no data.
  const data = (candles && candles.length > 0) ? candles.filter(Boolean) : []
  if (data.length === 0) return null

  const lo    = Math.min(...data.map(d => d.l))
  const hi    = Math.max(...data.map(d => d.h))
  const range = hi - lo || 1
  const py    = p => H - PAD - ((p - lo) / range) * (H - PAD * 2)
  const n     = data.length
  const step  = n > 1 ? (W - PAD * 2) / (n - 1) : W / 2
  const bw    = Math.max(1.5, step * 0.55)

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none">
      {data.map((d, i) => {
        const x       = PAD + i * step
        const bullish = d.c >= d.o
        const col     = bullish ? '#26a69a' : '#ef5350'
        const bTop    = py(Math.max(d.o, d.c))
        const bBot    = py(Math.min(d.o, d.c))
        const bH      = Math.max(1, bBot - bTop)
        return (
          <g key={i}>
            {/* Wick */}
            <line x1={x} y1={py(d.h)} x2={x} y2={py(d.l)} stroke={col} strokeWidth={0.9} />
            {/* Body */}
            <rect x={x - bw / 2} y={bTop} width={bw} height={bH} fill={col} rx={0.3} />
          </g>
        )
      })}
    </svg>
  )
}

// ── MiniLineChart — smooth area-chart sparkline (§5) ─────────────────────────
// Uses candle close prices; falls back to synthetic direction-matched data.
// Uses hardcoded chart colors — intentionally not theme-sensitive.
export function MiniLineChart({ candles, direction = 'up', id = 'chart', height = 64, entry, stop, target }) {
  const W = 200, H = 64, PAD = 4

  const closes = (candles && candles.length >= 2)
    ? candles.map(c => c.c).filter(v => v != null)
    : []

  // No real price history (pre-market, or the data feed returned nothing) —
  // render an explicit empty state. Never synthesize a curve: a canned series
  // looks identical across every same-direction card and misleads.
  if (closes.length < 2) {
    return (
      <div style={{ position: 'relative', lineHeight: 0 }}>
        <svg width="100%" height={height} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" fill="none">
          <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="rgba(128,128,128,0.18)" strokeWidth={1} strokeDasharray="5 5" />
        </svg>
        <span style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)',
          fontSize: 9, fontFamily: 'monospace', color: 'rgba(255,255,255,0.30)',
          pointerEvents: 'none', whiteSpace: 'nowrap', textShadow: '0 0 3px rgba(8,12,18,1)',
        }}>
          no chart data
        </span>
      </div>
    )
  }

  // Scale y-range to close prices only — keeps price action dynamic.
  // Level lines (stop/target/entry) are drawn at their computed y; SVG viewBox clips any
  // that fall outside [0, H]. HTML labels are clamped so they stay on-screen.
  const loRaw  = Math.min(...closes)
  const hiRaw  = Math.max(...closes)
  const pad    = (hiRaw - loRaw || 1) * 0.15
  const lo     = loRaw - pad
  const hi     = hiRaw + pad
  const range  = hi - lo
  const n      = closes.length
  const xStep  = W / (n - 1)
  const py     = v => H - PAD - ((v - lo) / range) * (H - PAD * 2)
  const pts   = closes.map((c, i) => [i * xStep, py(c)])

  // Catmull-Rom → cubic bezier for smooth line
  function buildPath(points) {
    if (points.length < 2) return `M 0 ${H}`
    let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[Math.max(0, i - 1)]
      const p1 = points[i]
      const p2 = points[i + 1]
      const p3 = points[Math.min(points.length - 1, i + 2)]
      const cp1x = p1[0] + (p2[0] - p0[0]) * 0.2
      const cp1y = p1[1] + (p2[1] - p0[1]) * 0.2
      const cp2x = p2[0] - (p3[0] - p1[0]) * 0.2
      const cp2y = p2[1] - (p3[1] - p1[1]) * 0.2
      d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)} ${cp2x.toFixed(1)} ${cp2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`
    }
    return d
  }

  const isLong   = direction !== 'down'
  const color    = isLong ? '#2dd4bf' : '#fb7185'
  const gradId   = `mlc-${id}`
  const linePath = buildPath(pts)
  const areaPath = `${linePath} L ${W} ${H} L 0 ${H} Z`
  const refY     = py(closes[0]).toFixed(1)

  // Convert SVG Y coordinate → CSS top% for HTML overlay labels.
  // Clamped to [2%, 96%] so labels for out-of-range levels stay on-screen.
  const labelTop = svgY => `${Math.max(2, Math.min(96, svgY / H * 100)).toFixed(1)}%`
  const TEXT_OUTLINE = '0 0 3px rgba(8,12,18,1), 1px 1px 0 rgba(8,12,18,0.9), -1px -1px 0 rgba(8,12,18,0.9), 1px -1px 0 rgba(8,12,18,0.9), -1px 1px 0 rgba(8,12,18,0.9)'
  const labelStyle = (clr) => ({
    position: 'absolute', right: 3,
    transform: 'translateY(-50%)',
    fontSize: 9, fontFamily: 'monospace', lineHeight: 1,
    color: clr, pointerEvents: 'none', whiteSpace: 'nowrap',
    textShadow: TEXT_OUTLINE,
  })
  const currentClose = closes[closes.length - 1]

  return (
    <div style={{ position: 'relative', lineHeight: 0 }}>
      <svg
        width="100%"
        height={height}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%"   stopColor={color} stopOpacity={0.32} />
            <stop offset="100%" stopColor={color} stopOpacity={0}    />
          </linearGradient>
        </defs>
        {/* Dashed reference baseline at first close price */}
        <line
          x1={0} y1={refY} x2={W} y2={refY}
          stroke="rgba(128,128,128,0.20)"
          strokeWidth={1}
          strokeDasharray="5 5"
        />
        {/* Stop loss — red dashed */}
        {stop   != null && <line x1={0} y1={py(stop).toFixed(1)}   x2={W} y2={py(stop).toFixed(1)}   stroke="rgba(251,113,133,0.70)" strokeWidth={1} strokeDasharray="4 3" />}
        {/* Take profit — muted teal dashed */}
        {target != null && <line x1={0} y1={py(target).toFixed(1)} x2={W} y2={py(target).toFixed(1)} stroke="rgba(45,212,191,0.45)"  strokeWidth={1} strokeDasharray="4 3" />}
        {/* Entry — white dashed */}
        {entry  != null && <line x1={0} y1={py(entry).toFixed(1)}  x2={W} y2={py(entry).toFixed(1)}  stroke="rgba(255,255,255,0.40)" strokeWidth={1} strokeDasharray="3 4" />}
        {/* Gradient area fill */}
        <path d={areaPath} fill={`url(#${gradId})`} />
        {/* Smooth line */}
        <path
          d={linePath}
          stroke={color}
          strokeWidth={1.8}
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        {/* Current price dot */}
        <circle
          cx={pts[pts.length - 1][0].toFixed(1)}
          cy={pts[pts.length - 1][1].toFixed(1)}
          r={2.5}
          fill={color}
        />
      </svg>

      {/* ── Price labels overlaid on reference lines ─────────────────────── */}
      {stop   != null && <span style={{ ...labelStyle('rgba(251,113,133,0.90)'), top: labelTop(py(stop))   }}>{stop.toFixed(2)}</span>}
      {target != null && <span style={{ ...labelStyle('rgba(45,212,191,0.80)'),  top: labelTop(py(target)) }}>{target.toFixed(2)}</span>}
      {entry  != null && <span style={{ ...labelStyle('rgba(255,255,255,0.55)'), top: labelTop(py(entry))  }}>{entry.toFixed(2)}</span>}
      {/* Current price at the dot — left side so it doesn't collide with level labels */}
      <span style={{
        position: 'absolute', left: 3,
        top: labelTop(pts[pts.length - 1][1]),
        transform: 'translateY(-50%)',
        fontSize: 9, fontFamily: 'monospace', lineHeight: 1,
        color, fontWeight: 600, pointerEvents: 'none',
        textShadow: TEXT_OUTLINE,
      }}>
        {currentClose.toFixed(2)}
      </span>
    </div>
  )
}

// ── FeedHealthBadge (§5) ─────────────────────────────────────────────────────
export function FeedHealthBadge({ status = 'agree' }) {
  const T   = useT()
  const cfg = {
    agree:            { label: 'Feeds agree',       dot: T.success,    fg: T.success,    bg: 'rgba(45,212,191,0.10)',   bd: 'rgba(45,212,191,0.22)',
                        feeds: 'Alpaca  ·  Yahoo Finance',   note: 'Both feeds agree within 0.5% — price is verified'              },
    disagree:         { label: 'Feeds disagree',    dot: T.danger,     fg: T.danger,     bg: 'rgba(248,113,113,0.10)',  bd: 'rgba(248,113,113,0.22)',
                        feeds: 'Alpaca  ·  Yahoo Finance',   note: 'Prices diverge >0.5% — entry leaf paused until feeds agree'    },
    agree_polygon:    { label: 'Polygon verified',  dot: '#2dd4bf',    fg: '#2dd4bf',    bg: 'rgba(45,212,191,0.10)',   bd: 'rgba(45,212,191,0.22)',
                        feeds: 'Alpaca  ·  Polygon.io',      note: 'Yahoo Finance unavailable — Polygon fallback agrees within 0.5%' },
    disagree_polygon: { label: 'Polygon disagree',  dot: '#f87171',    fg: '#f87171',    bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)',
                        feeds: 'Alpaca  ·  Polygon.io',      note: 'Yahoo Finance unavailable — Polygon fallback diverges >0.5%, entry paused' },
    unavailable:      { label: 'Single feed',       dot: T.fgTertiary, fg: T.fgTertiary, bg: T.bgTertiary,             bd: T.borderDefault,
                        feeds: 'Alpaca only',                note: 'Yahoo Finance & Polygon.io both unavailable — price unverified' },
  }[status] ?? { label: status, dot: T.fgTertiary, fg: T.fgTertiary, bg: T.bgTertiary, bd: T.borderDefault, feeds: null, note: null }
  // JS-driven tooltip with position:fixed — CSS hover tooltips get clipped by
  // overflow ancestors (status strip, card grid), fixed positioning never does.
  const ref = useRef(null)
  const [tip, setTip] = useState(null)
  const showTip = () => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setTip({ x: r.left + r.width / 2, y: r.top - 6 })
  }

  return (
    <span
      ref={ref}
      onMouseEnter={showTip}
      onMouseLeave={() => setTip(null)}
      className="inline-flex items-center gap-1 rounded-full flex-shrink-0"
      style={{ fontSize: 11, fontWeight: 500, color: cfg.fg, background: cfg.bg, border: `0.5px solid ${cfg.bd}`, padding: '3px 8px 3px 6px' }}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: cfg.dot }} />
      {cfg.label}
      {tip && cfg.feeds && (
        <div
          style={{
            position: 'fixed',
            left: tip.x,
            top: tip.y,
            transform: 'translate(-50%, -100%)',
            zIndex: 1000,
            pointerEvents: 'none',
            background: 'rgba(12,12,18,0.97)',
            border: '0.5px solid rgba(255,255,255,0.12)',
            borderRadius: 7,
            padding: '8px 11px',
            minWidth: 220,
            boxShadow: '0 6px 20px rgba(0,0,0,0.5)',
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.88)', marginBottom: 3, whiteSpace: 'nowrap' }}>
            {cfg.feeds}
          </div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.45)', lineHeight: 1.5 }}>
            {cfg.note}
          </div>
        </div>
      )}
    </span>
  )
}

// ── RejectionBadge (§5) ──────────────────────────────────────────────────────
export function RejectionBadge({ code }) {
  const T      = useT()
  const REJ_CFG = {
    inducement:        { label: 'Inducement trap',    fg: T.danger,      bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
    rr_too_low:        { label: 'R/R too low',         fg: T.warning,     bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)'  },
    no_data:           { label: 'No data',             fg: T.fgTertiary,  bg: T.bgTertiary,             bd: T.borderDefault          },
    no_setup:          { label: 'No setup',            fg: T.fgTertiary,  bg: T.bgTertiary,             bd: T.borderDefault          },
    indecisive:        { label: 'Indecisive',          fg: T.warning,     bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)'  },
    direction_conflict:{ label: 'Direction conflict',  fg: T.danger,      bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
    in_position:       { label: 'In position',         fg: T.success,     bg: 'rgba(45,212,191,0.10)',  bd: 'rgba(45,212,191,0.22)'  },
    feed_disagreement: { label: 'Feed disagreement',   fg: T.info,        bg: 'rgba(96,165,250,0.10)',  bd: 'rgba(96,165,250,0.22)'  },
    below_threshold:   { label: 'Below threshold',     fg: T.warning,     bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)'  },
    levels_invalid:    { label: 'Invalid levels',      fg: T.danger,      bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
  }
  const cfg = REJ_CFG[code] ?? { label: code, fg: T.fgTertiary, bg: T.bgTertiary, bd: T.borderDefault }
  return (
    <span
      className="inline-flex items-center rounded-full flex-shrink-0"
      style={{ fontSize: 9, fontWeight: 500, color: cfg.fg, background: cfg.bg, border: `0.5px solid ${cfg.bd}`, padding: '2px 8px' }}
    >
      {cfg.label}
    </span>
  )
}

// ── DirectionChip ─────────────────────────────────────────────────────────────
export function DirectionChip({ direction, size = 'sm' }) {
  const T     = useT()
  if (!direction) return <span style={{ color: T.fgTertiary, fontSize: 11 }}>—</span>
  const isLong = direction === 'long'
  const color  = isLong ? T.long : T.short
  const Icon   = isLong ? TrendingUp : TrendingDown
  return (
    <span className="inline-flex items-center gap-0.5" style={{ color, fontSize: size === 'lg' ? 13 : 12, fontWeight: 500 }}>
      <Icon size={size === 'lg' ? 14 : 11} />
      {direction}
    </span>
  )
}

// ── LevelChips (§5) — entry / stop / target / R:R row ────────────────────────
export function LevelChips({ entry, stop, target, rr }) {
  const T     = useT()
  const chips = [
    { label: 'Entry',  value: entry  ? `$${entry.toFixed(2)}`  : '—', color: T.fgSecondary },
    { label: 'Stop',   value: stop   ? `$${stop.toFixed(2)}`   : '—', color: T.danger },
    { label: 'Target', value: target ? `$${target.toFixed(2)}` : '—', color: T.success },
    { label: 'R/R',    value: rr     ? `${rr}:1`               : '—', color: T.conviction },
  ]
  return (
    <div className="flex gap-2 flex-wrap">
      {chips.map(({ label, value, color }) => (
        <div
          key={label}
          className="flex flex-col gap-0.5 px-3 py-2 rounded-lg flex-1 min-w-[80px]"
          style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
        >
          <span style={{ fontSize: 9, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
          <span style={{ fontSize: 13, fontWeight: 500, fontFamily: 'monospace', color }}>{value}</span>
        </div>
      ))}
    </div>
  )
}

// ── ScoreBreakdown (§5) ──────────────────────────────────────────────────────
export function ScoreBreakdown({ conditions }) {
  const T   = useT()
  const met = conditions.filter(c => c.met).length
  return (
    <div className="space-y-1.5">
      <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
        Score breakdown — {met}/{conditions.length} conditions met
      </div>
      {conditions.map((c, i) => (
        <div key={i} className="flex items-center gap-2">
          {c.met
            ? <CheckCircle2 size={12} style={{ color: T.success, flexShrink: 0 }} />
            : <XCircle      size={12} style={{ color: T.danger,  flexShrink: 0 }} />
          }
          <span style={{ fontSize: 12, color: c.met ? T.fgSecondary : T.fgTertiary }}>{c.label}</span>
        </div>
      ))}
    </div>
  )
}

// ── Generic Card shell ────────────────────────────────────────────────────────
export function Card({ children, interactive = false, className = '' }) {
  const T = useT()
  return (
    <div
      className={`rounded-lg ${interactive ? 'cursor-pointer transition-colors duration-150' : ''} ${className}`}
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, padding: 16 }}
    >
      {children}
    </div>
  )
}

// ── Section header ────────────────────────────────────────────────────────────
export function SectionLabel({ children }) {
  const T = useT()
  return (
    <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>
      {children}
    </div>
  )
}

// ── Metric card ───────────────────────────────────────────────────────────────
export function MetricCard({ label, value, sub, valueColor, progress }) {
  const T = useT()
  return (
    <div
      className="rounded-lg p-4 flex-1 min-w-[120px]"
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 500, fontFamily: 'monospace', color: valueColor ?? T.fgPrimary, lineHeight: 1.2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: T.fgTertiary, marginTop: 3 }}>{sub}</div>}
      {progress != null && (
        <div className="mt-2 h-1 rounded-full overflow-hidden" style={{ background: T.borderDefault }}>
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, progress * 100)}%`, background: progress > 0.7 ? T.danger : T.warning }} />
        </div>
      )}
    </div>
  )
}

// ── Outcome chip for journal entries ─────────────────────────────────────────
export function OutcomeChip({ outcome }) {
  const T   = useT()
  const cfg = {
    target_hit: { label: 'Target hit',   color: T.success,    bg: 'rgba(45,212,191,0.10)',  bd: 'rgba(45,212,191,0.22)'  },
    stopped:    { label: 'Stopped out',  color: T.danger,     bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
    manual:     { label: 'Manual close', color: T.warning,    bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)'  },
    expired:    { label: 'Expired',      color: T.fgTertiary, bg: T.bgTertiary,             bd: T.borderDefault          },
  }[outcome] ?? { label: outcome, color: T.fgTertiary, bg: T.bgTertiary, bd: T.borderDefault }
  return (
    <span
      className="inline-flex items-center rounded-full flex-shrink-0"
      style={{ fontSize: 9, fontWeight: 500, color: cfg.color, background: cfg.bg, border: `0.5px solid ${cfg.bd}`, padding: '2px 8px' }}
    >
      {cfg.label}
    </span>
  )
}

// ── Empty state ───────────────────────────────────────────────────────────────
export function EmptyState({ icon: Icon, title, body, action }) {
  const T = useT()
  return (
    <div className="flex flex-col items-center justify-center gap-4 text-center py-16 px-8">
      {Icon && (
        <div className="rounded-2xl p-4" style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}>
          <Icon size={24} style={{ color: T.fgTertiary }} />
        </div>
      )}
      <div>
        <div style={{ fontSize: 15, fontWeight: 500, color: T.fgSecondary, marginBottom: 4 }}>{title}</div>
        {body && <div style={{ fontSize: 13, color: T.fgTertiary, lineHeight: 1.6, maxWidth: 320 }}>{body}</div>}
      </div>
      {action}
    </div>
  )
}

// ── Watchlist symbol card — SHARED between Add Symbols and the Dashboard ─────
// One component so the two views can't drift: price, % change, sparkline, and
// scan state, with optional slots for page-specific chrome (rejection badge on
// the dashboard, pause toggle on Add Symbols).
const CARD_SHEEN = 'linear-gradient(135deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 62%)'
const CARD_WASH = {
  positive: 'radial-gradient(90% 72% at 0% 0%, rgba(45,212,191,0.12), rgba(45,212,191,0) 55%)',
  negative: 'radial-gradient(90% 72% at 0% 0%, rgba(248,113,113,0.10), rgba(248,113,113,0) 55%)',
}
const CARD_ACCENT = { positive: '#2dd4bf', negative: '#fb7185' }

export function SymbolCard({
  ticker, name, price, changePct, candles,
  onRemove, onClick,
  badge = null,            // page-specific chip rendered beside the ticker (e.g. rejection reason)
  footerNote,              // overrides the default scan-state line
  showToggle = true,       // Add Symbols keeps its pause toggle; the dashboard hides it
  chartId = 'sc',          // unique per page so SVG gradient ids never collide
  pinned = false,          // seat is protected — swap proposals skip it
  onTogglePin,             // omit to hide the pin control entirely
}) {
  const T = useT()
  const [active, setActive] = useState(true)
  const priceUp   = changePct != null ? changePct >= 0 : true
  const accent    = active ? CARD_ACCENT[priceUp ? 'positive' : 'negative'] : 'rgba(255,255,255,0.12)'
  const direction = priceUp ? 'up' : 'down'

  return (
    <div
      className="glass-panel relative overflow-hidden p-4 flex flex-col gap-3 transition-[border-color,opacity] duration-200 hover:border-[rgba(255,255,255,0.16)]"
      onClick={onClick}
      style={{
        backgroundImage: active ? `${CARD_WASH[priceUp ? 'positive' : 'negative']}, ${CARD_SHEEN}` : CARD_SHEEN,
        opacity: active ? 1 : 0.55,
        cursor: onClick ? 'pointer' : 'default',
      }}
    >
      {active && (
        <div style={{ position: 'absolute', right: 0, bottom: 0, width: 80, height: 44, pointerEvents: 'none', opacity: 0.55 }}>
          <MiniLineChart candles={candles} direction={direction} id={`${chartId}-${ticker}`} height={44} />
        </div>
      )}
      {onRemove && (
        <button
          onClick={e => { e.stopPropagation(); onRemove(ticker) }}
          className="absolute top-2 right-2 p-1 rounded transition-colors duration-120"
          style={{ color: T.fgTertiary, background: 'transparent', border: 'none', cursor: 'pointer', zIndex: 1 }}
          onMouseEnter={e => { e.currentTarget.style.color = T.danger; e.currentTarget.style.background = 'rgba(248,113,113,0.10)' }}
          onMouseLeave={e => { e.currentTarget.style.color = T.fgTertiary; e.currentTarget.style.background = 'transparent' }}
          title={`Remove ${ticker}`}
        >
          <XCircle size={12} />
        </button>
      )}
      <div className="flex gap-3 flex-1">
        <span className="w-0.5 shrink-0 self-stretch rounded-full transition-colors duration-200" style={{ background: accent }} />
        <div className="min-w-0 flex-1 flex flex-col gap-2.5">
          {/* flex-wrap: long pattern chips drop to their own row instead of
              overlapping the ticker on narrow cards */}
          <div className="flex items-center gap-2 flex-wrap" style={{ rowGap: 6 }}>
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="flex items-center gap-1.5">
                <span style={{ fontSize: 17, fontWeight: 600, fontFamily: 'monospace', color: T.fgPrimary, lineHeight: 1 }}>{ticker}</span>
                {onTogglePin && (
                  <button
                    onClick={e => { e.stopPropagation(); onTogglePin(ticker) }}
                    title={pinned
                      ? `${ticker} is pinned — it keeps its watchlist seat however quiet it goes, and swap suggestions never offer it for removal. Click to unpin.`
                      : `${ticker} is unpinned — if it stops producing signals it can be suggested for removal (you still approve every swap). Click to pin.`}
                    style={{
                      background: 'transparent', border: 'none', padding: 0, lineHeight: 0,
                      cursor: 'pointer', flexShrink: 0,
                      color: pinned ? '#2dd4bf' : 'rgba(255,255,255,0.22)',
                      transition: 'color 0.15s',
                    }}
                    onMouseEnter={e => { e.currentTarget.style.color = pinned ? '#5eead4' : 'rgba(255,255,255,0.5)' }}
                    onMouseLeave={e => { e.currentTarget.style.color = pinned ? '#2dd4bf' : 'rgba(255,255,255,0.22)' }}
                  >
                    <Pin size={11} fill={pinned ? '#2dd4bf' : 'none'} />
                  </button>
                )}
              </span>
              {name && (
                <span style={{ fontSize: 10, color: T.fgTertiary, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 120 }}>{name}</span>
              )}
            </div>
            {badge && <span style={{ marginLeft: 'auto', marginRight: onRemove ? 26 : 0, flexShrink: 0 }}>{badge}</span>}
            {showToggle && (
              <div
                className="w-7 h-4 rounded-full cursor-pointer flex-shrink-0"
                onClick={e => { e.stopPropagation(); setActive(v => !v) }}
                title={active ? 'Pause scan' : 'Resume scan'}
                style={{
                  // Pinned top-right, just left of the remove button — out of
                  // the header row, so ticker + pattern chips keep the width.
                  position: 'absolute', top: 10, right: onRemove ? 34 : 8, zIndex: 1,
                  transition: 'background 0.2s, border-color 0.2s',
                  background: active ? 'rgba(45,212,191,0.45)' : 'rgba(255,255,255,0.12)',
                  border: `0.5px solid ${active ? 'rgba(45,212,191,0.55)' : 'rgba(255,255,255,0.18)'}`,
                }}
              >
                <span className="absolute top-0.5 w-3 h-3 rounded-full bg-white" style={{ left: active ? 14 : 2, transition: 'left 0.18s ease' }} />
              </div>
            )}
          </div>
          {price != null ? (
            <div className="flex items-baseline gap-2">
              <span style={{ fontSize: 14, fontFamily: 'monospace', fontWeight: 500, color: T.fgPrimary }}>${price.toFixed(2)}</span>
              <span style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 500, color: priceUp ? T.success : T.danger }}>
                {priceUp ? '+' : ''}{changePct?.toFixed(2)}%
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 11, color: T.fgTertiary }}>No price data</span>
          )}
          {/* paddingRight clears the 80px chart overlay in the bottom-right
              corner so long why-lines wrap instead of running under it */}
          <span style={{ fontSize: 10, color: active ? T.fgTertiary : 'rgba(255,255,255,0.25)', transition: 'color 0.2s', paddingRight: 78, lineHeight: 1.45 }}>
            {footerNote ?? (active ? 'In scan' : 'Paused')}
          </span>
        </div>
      </div>
    </div>
  )
}
