// daemon/src/flow-trade/edgeLab.ts
//
// Edge Lab — dimensional slicing of REALIZED trade outcomes.
//
// Honesty constraints (non-negotiable):
//   • The recorded history has NO price paths — only entry/stop/target/outcome.
//     Alternate-exit hypotheticals ("smaller target", "wider stop") are NOT
//     computable from it and are never claimed here. What IS computed is the
//     realized edge of slices of the data that actually happened.
//   • Every slice carries its sample size; slices below MIN_SLICE_N are never
//     reported as findings.
//   • Edge is expressed in R-multiples: r = (pnl / quantity) / |entry − stop|.
//     At the system's 2:1 reward floor, ~33% win rate is breakeven.
//
// Data pool: resolved shadow_trades (paper-only validation trades) plus
// resolved positions that carry a signal_id (real/paper autopilot trades),
// both joined to signals for the signal-time dimensions (pattern, level,
// confirmation score, risk:reward). pattern/level/confirmation columns only
// exist on v6+ signals, so those dimensions stay honestly empty until new
// data accumulates — the parent baseline for each dimension is the population
// of trades where that dimension is actually defined.

import type Database from 'better-sqlite3'

export const MIN_SLICE_N  = 15    // minimum resolved trades before a slice may be reported
export const MIN_DELTA_R  = 0.15  // minimum |expectancy − parent expectancy| in R
export const MAX_FINDINGS = 12    // hard cap, sorted by |Δ| × √n

export interface EdgeFinding {
  dimension: string
  dimensionLabel: string
  slice: string
  n: number
  winRate: number            // 0..1 fraction of resolved trades with pnl > 0
  expectancyR: number        // mean R per trade in this slice
  parentExpectancyR: number  // mean R across all trades where this dimension is defined
  deltaR: number             // expectancyR − parentExpectancyR
  direction: 'exploit' | 'avoid'
}

export interface EdgeSliceStats {
  slice: string
  n: number
  winRate: number
  expectancyR: number
  totalR: number
}

export interface EdgeDimensionTable {
  dimension: string
  label: string
  /** Trades where this dimension is defined (the baseline population). */
  parentN: number
  parentExpectancyR: number
  slices: EdgeSliceStats[]
}

export interface EdgeOverall {
  n: number
  wins: number
  losses: number
  winRate: number
  expectancyR: number
  totalR: number
  shadowN: number
  realN: number
  /** Rows skipped because R was not computable (zero risk distance / quantity). */
  excluded: number
  firstOpenedAt: string | null
  lastOpenedAt: string | null
}

export interface EdgeSummary {
  overall: EdgeOverall
  dimensions: EdgeDimensionTable[]
}

// ── ET time extraction ────────────────────────────────────────────────────────
// marketTime.ts keeps its Intl part-plumbing private, so the two tiny lookups
// needed here are built on the same primitive: Intl with America/New_York.
// hourCycle 'h23' avoids the "24:xx at midnight" quirk of hour12:false.

const ET_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: 'numeric',
  weekday: 'short',
})

function etParts(iso: string): { hour: number; dow: string } | null {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const parts = ET_FMT.formatToParts(new Date(ms))
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? NaN)
  const dow  = parts.find((p) => p.type === 'weekday')?.value ?? ''
  if (!Number.isFinite(hour) || !dow) return null
  return { hour, dow }
}

/** Hour-of-day (0–23) in America/New_York for an ISO timestamp, or null. */
export function etHour(iso: string): number | null {
  return etParts(iso)?.hour ?? null
}

/** Short weekday name ('Mon'…) in America/New_York for an ISO timestamp, or null. */
export function etDayOfWeek(iso: string): string | null {
  return etParts(iso)?.dow ?? null
}

/** Risk:reward band used for slicing. rr < 2 shouldn't exist (2:1 floor) but is
 *  kept as its own defensive bucket rather than silently misfiled. */
export function rrBand(rr: number): string {
  if (!Number.isFinite(rr)) return ''
  if (rr < 2)   return '<2'
  if (rr < 2.5) return '2–2.5'
  if (rr < 3)   return '2.5–3'
  return '3+'
}

// ── Internal shapes ───────────────────────────────────────────────────────────

interface TradeRow {
  source: 'shadow' | 'real'
  symbol: string
  direction: string
  setup_type: string | null
  regime: string | null
  pnl: number
  quantity: number
  entry_price: number
  stop_level: number
  opened_at: string
  pattern_type: string | null
  level_type: string | null
  confirmation_score: number | null
  risk_reward: number | null
}

interface Trade extends TradeRow {
  r: number
  win: boolean
  etHour: number | null
  etDow: string | null
}

interface DimensionDef {
  id: string
  label: string
  value: (t: Trade) => string | null
  /** Slice ordering for the UI table: fixed key order, else n desc. */
  order?: (slice: string) => number
}

const DOW_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const RR_ORDER  = ['<2', '2–2.5', '2.5–3', '3+']

const DIMENSIONS: DimensionDef[] = [
  {
    id: 'hour_et', label: 'Hour of day (ET)',
    value: (t) => (t.etHour == null ? null : `${String(t.etHour).padStart(2, '0')}:00`),
    order: (s) => Number(s.slice(0, 2)),
  },
  {
    id: 'dow_et', label: 'Day of week (ET)',
    value: (t) => t.etDow,
    order: (s) => { const i = DOW_ORDER.indexOf(s); return i === -1 ? 99 : i },
  },
  {
    id: 'setup_regime', label: 'Setup × regime',
    value: (t) => (t.setup_type && t.regime ? `${t.setup_type} × ${t.regime}` : null),
  },
  {
    id: 'pattern_type', label: 'Candle pattern',
    value: (t) => t.pattern_type || null,
  },
  {
    id: 'level_type', label: 'Key level',
    value: (t) => t.level_type || null,
  },
  {
    id: 'confirmation_score', label: 'Confirmation score',
    value: (t) => (t.confirmation_score == null ? null : String(t.confirmation_score)),
    order: (s) => Number(s),
  },
  {
    id: 'symbol', label: 'Symbol',
    value: (t) => t.symbol || null,
  },
  {
    id: 'direction', label: 'Direction',
    value: (t) => t.direction || null,
  },
  {
    id: 'rr_band', label: 'Risk:reward band',
    value: (t) => (t.risk_reward == null ? null : rrBand(t.risk_reward) || null),
    order: (s) => { const i = RR_ORDER.indexOf(s); return i === -1 ? 99 : i },
  },
]

const round3 = (x: number) => Math.round(x * 1000) / 1000

function stats(trades: Trade[]): { n: number; wins: number; winRate: number; expectancyR: number; totalR: number } {
  const n = trades.length
  let wins = 0
  let totalR = 0
  for (const t of trades) {
    if (t.win) wins++
    totalR += t.r
  }
  return {
    n,
    wins,
    winRate:     n > 0 ? round3(wins / n) : 0,
    expectancyR: n > 0 ? round3(totalR / n) : 0,
    totalR:      round3(totalR),
  }
}

// ── EdgeLab ───────────────────────────────────────────────────────────────────

/** Pure analysis over the flow-trade DB — no writes, no caching, no side
 *  effects. Construct with an open better-sqlite3 handle and call
 *  summary() / mineFindings(). */
export class EdgeLab {
  constructor(private readonly db: Database.Database) {}

  /** Resolved shadow trades + resolved signal-linked positions, with per-trade
   *  R computed as (pnl / quantity) / |entry − stop|. Rows where R is not
   *  computable (zero risk distance or quantity) are excluded and counted. */
  private loadTrades(): { trades: Trade[]; excluded: number } {
    const rows = this.db.prepare(`
      SELECT 'shadow' AS source, st.symbol, st.direction, st.setup_type, st.regime,
             st.pnl, st.quantity, st.entry_price, st.stop_level, st.opened_at,
             s.pattern_type, s.level_type, s.confirmation_score, s.risk_reward
        FROM shadow_trades st
        LEFT JOIN signals s ON s.id = st.signal_id
       WHERE st.status != 'open' AND st.pnl IS NOT NULL
      UNION ALL
      SELECT 'real' AS source, p.symbol, p.direction, s.setup_type, s.regime,
             p.pnl, COALESCE(p.initial_quantity, p.quantity), p.entry_price, p.stop_level, p.opened_at,
             s.pattern_type, s.level_type, s.confirmation_score, s.risk_reward
        FROM positions p
        JOIN signals s ON s.id = p.signal_id
       WHERE p.status != 'open' AND p.pnl IS NOT NULL
    `).all() as TradeRow[]

    const trades: Trade[] = []
    let excluded = 0
    for (const row of rows) {
      const risk = Math.abs(row.entry_price - row.stop_level)
      const qty  = Number(row.quantity)
      if (!(risk > 0) || !(qty > 0)) { excluded++; continue }
      const parts = etParts(row.opened_at)
      trades.push({
        ...row,
        r:      (row.pnl / qty) / risk,
        win:    row.pnl > 0,
        etHour: parts?.hour ?? null,
        etDow:  parts?.dow ?? null,
      })
    }
    return { trades, excluded }
  }

  /** Overall stats + a per-dimension slice table for the UI. */
  summary(): EdgeSummary {
    const { trades, excluded } = this.loadTrades()
    const o = stats(trades)
    let first: string | null = null
    let last:  string | null = null
    for (const t of trades) {
      if (first === null || t.opened_at < first) first = t.opened_at
      if (last  === null || t.opened_at > last)  last  = t.opened_at
    }
    const overall: EdgeOverall = {
      n: o.n, wins: o.wins, losses: o.n - o.wins,
      winRate: o.winRate, expectancyR: o.expectancyR, totalR: o.totalR,
      shadowN: trades.filter((t) => t.source === 'shadow').length,
      realN:   trades.filter((t) => t.source === 'real').length,
      excluded,
      firstOpenedAt: first,
      lastOpenedAt:  last,
    }
    return { overall, dimensions: this.dimensionTables(trades) }
  }

  private dimensionTables(trades: Trade[]): EdgeDimensionTable[] {
    return DIMENSIONS.map((def) => {
      const bySlice = new Map<string, Trade[]>()
      const parentPool: Trade[] = []
      for (const t of trades) {
        const v = def.value(t)
        if (v == null || v === '') continue
        parentPool.push(t)
        const list = bySlice.get(v)
        if (list) list.push(t)
        else bySlice.set(v, [t])
      }
      const parent = stats(parentPool)
      const slices: EdgeSliceStats[] = [...bySlice.entries()].map(([slice, ts]) => {
        const s = stats(ts)
        return { slice, n: s.n, winRate: s.winRate, expectancyR: s.expectancyR, totalR: s.totalR }
      })
      if (def.order) slices.sort((a, b) => def.order!(a.slice) - def.order!(b.slice))
      else           slices.sort((a, b) => b.n - a.n)
      return {
        dimension: def.id,
        label: def.label,
        parentN: parent.n,
        parentExpectancyR: parent.expectancyR,
        slices,
      }
    })
  }

  /** A finding = a slice with n ≥ MIN_SLICE_N whose expectancy differs from its
   *  parent dimension's overall expectancy by ≥ MIN_DELTA_R — better OR worse.
   *  Both directions are edges: 'exploit' (do more) and 'avoid' (stop doing).
   *  Sorted by |Δ| × √n (effect size weighted by evidence), capped at
   *  MAX_FINDINGS. */
  mineFindings(): EdgeFinding[] {
    const { trades } = this.loadTrades()
    const findings: EdgeFinding[] = []
    for (const table of this.dimensionTables(trades)) {
      for (const s of table.slices) {
        if (s.n < MIN_SLICE_N) continue
        const delta = round3(s.expectancyR - table.parentExpectancyR)
        if (Math.abs(delta) < MIN_DELTA_R) continue
        findings.push({
          dimension: table.dimension,
          dimensionLabel: table.label,
          slice: s.slice,
          n: s.n,
          winRate: s.winRate,
          expectancyR: s.expectancyR,
          parentExpectancyR: table.parentExpectancyR,
          deltaR: delta,
          direction: delta > 0 ? 'exploit' : 'avoid',
        })
      }
    }
    findings.sort((a, b) => Math.abs(b.deltaR) * Math.sqrt(b.n) - Math.abs(a.deltaR) * Math.sqrt(a.n))
    return findings.slice(0, MAX_FINDINGS)
  }
}
