// src/flow-trade/v2/ui.jsx
// Shared design-system components for the Flow Trade V2 preview.
// All values reference the V2 token set from §4 of the design spec.

import { ArrowUpRight, ArrowDownRight, CheckCircle2, XCircle, Minus } from 'lucide-react'

// ── Color tokens (§4.1 / §4.2) ──────────────────────────────────────────────
export const T = {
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
  short:        '#fb7185',    // coral-ish
  neutral:      'rgba(255,255,255,0.42)',
  conviction:   '#e879f9',
  trendline:    '#c084fc',
  liquidity:    '#fbbf24',
  fvg:          'rgba(45,212,191,0.22)',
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
              : 'rgba(255,255,255,0.12)',
          }}
        />
      ))}
      <span
        className="ml-1.5 font-mono font-medium"
        style={{ fontSize: 10, color: T.long }}
      >
        {value}/{max}
      </span>
    </div>
  )
}

// ── MiniStructure — real OHLC mini candlestick sparkline (§5) ────────────────
// Accepts `candles` — array of {o,h,l,c} objects (nulls = gap in data).
// Auto-normalises lo/hi so absolute price values don't matter.
// Falls back to old bar-chart style when candles is absent.
export function MiniStructure({ candles, direction = 'up' }) {
  const W = 100, H = 52, PAD = 2

  // ── Real OHLC path ───────────────────────────────────────────────────────
  if (candles && candles.length > 0) {
    const valid = candles.filter(Boolean)
    if (valid.length > 0) {
      const lo    = Math.min(...valid.map(d => d.l))
      const hi    = Math.max(...valid.map(d => d.h))
      const range = hi - lo || 1
      const py    = p => H - PAD - ((p - lo) / range) * (H - PAD * 2)
      const n     = candles.length
      const step  = n > 1 ? (W - PAD * 2) / (n - 1) : (W - PAD * 2) / 2
      const bw    = Math.max(1.2, step * 0.52)

      return (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none">
          {candles.map((d, i) => {
            if (!d) return null
            const x       = PAD + i * step
            const bullish = d.c >= d.o
            const col     = bullish ? T.long : T.short
            const bTop    = py(Math.max(d.o, d.c))
            const bBot    = py(Math.min(d.o, d.c))
            const bH      = Math.max(0.8, bBot - bTop)
            return (
              <g key={i}>
                <line x1={x} y1={py(d.h)} x2={x} y2={py(d.l)}
                  stroke={col} strokeWidth={0.65} strokeOpacity={0.65} />
                <rect x={x - bw / 2} y={bTop} width={bw} height={bH}
                  fill={col} fillOpacity={bullish ? 0.8 : 0.85} rx={0.4} />
              </g>
            )
          })}
        </svg>
      )
    }
  }

  // ── Fallback: bar-chart style ─────────────────────────────────────────────
  const c = direction === 'up' ? T.long : direction === 'down' ? T.short : T.neutral
  const bars = direction === 'up'
    ? [{ x: 2, y: 14, h: 5 }, { x: 11, y: 11, h: 6 }, { x: 20, y: 8, h: 7 }, { x: 29, y: 5, h: 8 }, { x: 38, y: 2, h: 9 }]
    : direction === 'down'
    ? [{ x: 2, y: 1, h: 9 }, { x: 11, y: 4, h: 8 }, { x: 20, y: 7, h: 7 }, { x: 29, y: 10, h: 6 }, { x: 38, y: 13, h: 5 }]
    : [{ x: 2, y: 6, h: 6 }, { x: 11, y: 4, h: 10 }, { x: 20, y: 7, h: 5 }, { x: 29, y: 5, h: 9 }, { x: 38, y: 6, h: 6 }]
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} fill="none">
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={b.y} width="5" height={b.h} rx="0.5"
          fill={c} fillOpacity={0.35 + i * 0.13}
          stroke={c} strokeWidth="0.4" strokeOpacity={0.6 + i * 0.08} />
      ))}
    </svg>
  )
}

// ── FeedHealthBadge (§5) ─────────────────────────────────────────────────────
export function FeedHealthBadge({ status = 'agree' }) {
  const cfg = {
    agree:       { label: 'Feeds agree',        dot: T.success, fg: T.success, bg: 'rgba(45,212,191,0.10)',  bd: 'rgba(45,212,191,0.22)' },
    disagree:    { label: 'Feeds disagree',      dot: T.danger,  fg: T.danger,  bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
    unavailable: { label: 'Cross-check n/a',     dot: T.fgTertiary, fg: T.fgTertiary, bg: 'rgba(255,255,255,0.04)', bd: 'rgba(255,255,255,0.10)' },
  }[status] ?? { label: status, dot: T.fgTertiary, fg: T.fgTertiary, bg: 'rgba(255,255,255,0.04)', bd: 'rgba(255,255,255,0.10)' }
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full flex-shrink-0"
      style={{ fontSize: 9, fontWeight: 500, color: cfg.fg, background: cfg.bg, border: `0.5px solid ${cfg.bd}`, padding: '2px 7px 2px 5px' }}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: cfg.dot }} />
      {cfg.label}
    </span>
  )
}

// ── RejectionBadge (§5) ──────────────────────────────────────────────────────
const REJ_CFG = {
  inducement:        { label: 'Inducement trap',    fg: T.danger,   bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
  rr_too_low:        { label: 'R/R too low',         fg: T.warning,  bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)' },
  no_data:           { label: 'No data',             fg: 'rgba(255,255,255,0.38)', bg: 'rgba(255,255,255,0.05)', bd: 'rgba(255,255,255,0.10)' },
  no_setup:          { label: 'No setup',            fg: 'rgba(255,255,255,0.38)', bg: 'rgba(255,255,255,0.05)', bd: 'rgba(255,255,255,0.10)' },
  indecisive:        { label: 'Indecisive',          fg: T.warning,  bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)' },
  direction_conflict:{ label: 'Direction conflict',  fg: T.danger,   bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
  in_position:       { label: 'In position',         fg: T.success,  bg: 'rgba(45,212,191,0.10)',  bd: 'rgba(45,212,191,0.22)' },
  feed_disagreement: { label: 'Feed disagreement',   fg: T.info,     bg: 'rgba(96,165,250,0.10)',  bd: 'rgba(96,165,250,0.22)' },
  below_threshold:   { label: 'Below threshold',     fg: T.warning,  bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)' },
  levels_invalid:    { label: 'Invalid levels',      fg: T.danger,   bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
}

export function RejectionBadge({ code }) {
  const cfg = REJ_CFG[code] ?? { label: code, fg: T.fgTertiary, bg: 'rgba(255,255,255,0.04)', bd: 'rgba(255,255,255,0.10)' }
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
  if (!direction) return <span style={{ color: T.fgTertiary, fontSize: 11 }}>—</span>
  const isLong = direction === 'long'
  const color  = isLong ? T.long : T.short
  const Icon   = isLong ? ArrowUpRight : ArrowDownRight
  return (
    <span className="inline-flex items-center gap-0.5" style={{ color, fontSize: size === 'lg' ? 13 : 11, fontWeight: 500 }}>
      <Icon size={size === 'lg' ? 14 : 11} />
      {direction}
    </span>
  )
}

// ── LevelChips (§5) — entry / stop / target / R:R row ────────────────────────
export function LevelChips({ entry, stop, target, rr }) {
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
  const met   = conditions.filter(c => c.met).length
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
          <span style={{ fontSize: 12, color: c.met ? T.fgSecondary : 'rgba(255,255,255,0.30)' }}>{c.label}</span>
        </div>
      ))}
    </div>
  )
}

// ── Generic Card shell ────────────────────────────────────────────────────────
export function Card({ children, interactive = false, className = '' }) {
  return (
    <div
      className={`rounded-lg ${interactive ? 'cursor-pointer hover:bg-white/[0.04] transition-colors duration-150' : ''} ${className}`}
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}`, padding: 16 }}
    >
      {children}
    </div>
  )
}

// ── Section header ────────────────────────────────────────────────────────────
export function SectionLabel({ children }) {
  return (
    <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 }}>
      {children}
    </div>
  )
}

// ── Metric card ───────────────────────────────────────────────────────────────
export function MetricCard({ label, value, sub, valueColor, progress }) {
  return (
    <div
      className="rounded-lg p-4 flex-1 min-w-[120px]"
      style={{ background: T.bgSecondary, border: `0.5px solid ${T.borderDefault}` }}
    >
      <div style={{ fontSize: 10, fontWeight: 500, color: T.fgTertiary, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 500, fontFamily: 'monospace', color: valueColor ?? T.fgPrimary, lineHeight: 1.2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: T.fgTertiary, marginTop: 3 }}>{sub}</div>}
      {progress != null && (
        <div className="mt-2 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.08)' }}>
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, progress * 100)}%`, background: progress > 0.7 ? T.danger : T.warning }} />
        </div>
      )}
    </div>
  )
}

// ── Outcome chip for journal entries ─────────────────────────────────────────
export function OutcomeChip({ outcome }) {
  const cfg = {
    target_hit: { label: 'Target hit',  color: T.success, bg: 'rgba(45,212,191,0.10)',  bd: 'rgba(45,212,191,0.22)' },
    stopped:    { label: 'Stopped out', color: T.danger,  bg: 'rgba(248,113,113,0.10)', bd: 'rgba(248,113,113,0.22)' },
    manual:     { label: 'Manual close',color: T.warning, bg: 'rgba(251,191,36,0.10)',  bd: 'rgba(251,191,36,0.22)' },
    expired:    { label: 'Expired',     color: T.fgTertiary, bg: 'rgba(255,255,255,0.05)', bd: 'rgba(255,255,255,0.10)' },
  }[outcome] ?? { label: outcome, color: T.fgTertiary, bg: 'rgba(255,255,255,0.05)', bd: 'rgba(255,255,255,0.10)' }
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
  return (
    <div className="flex flex-col items-center justify-center gap-4 text-center py-16 px-8">
      {Icon && (
        <div className="rounded-2xl p-4" style={{ background: 'rgba(255,255,255,0.04)', border: `0.5px solid ${T.borderDefault}` }}>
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
