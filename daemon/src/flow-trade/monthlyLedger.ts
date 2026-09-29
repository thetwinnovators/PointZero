/**
 * Month by month, behind the three evidence-loop ledgers.
 *
 * The tables on the Strategies page are all-time totals with a rolling window
 * beside them. That answers "what is this worth" and not "when was it worth
 * it" — a strategy that made everything it has in one good March and has bled
 * since reads identically to one that earns steadily.
 *
 * ── Three rules this follows, because a chart that disagrees with the table
 *    above it is worse than no chart ───────────────────────────────────────
 *
 *  1. Same filters. Strategy rows count only the tradeable universe
 *     (correlationGroup != null) exactly as computeStrategyLoop does; pattern
 *     rows do not filter by group, because the pattern ledger does not either;
 *     session rows drop off_hours and ungrouped symbols. Copying the filters
 *     is the whole point — totals here must add up to the totals there.
 *
 *  2. Same currency. Strategies are measured in money, because the rows behind
 *     them carry no risk column and so have no R. Patterns and sessions are
 *     measured in R, which is what their tables show. Nothing is converted.
 *
 *  3. Months with no trades are months with no trades. The range is
 *     continuous from the first resolved trade to the last, so a gap is drawn
 *     as a gap. Dropping empty months would slide a quiet summer up against a
 *     busy autumn and make a decline look like a plateau.
 *
 * Bucketed by `closed_at` in Eastern time — the month a result was realised,
 * and the same timezone the session ledger already reasons in. A trade opened
 * on the 31st and closed on the 1st belongs to the month it paid out in.
 */

import { correlationGroup } from './autopilotEligibility.js'
import { sessionOf, SESSION_ORDER } from './strategyLoop.js'

/** What a single month holds for one series. */
export interface MonthPoint {
  month: string
  n: number
  wins: number
  losses: number
  /** Net R for patterns and sessions, net money for strategies. */
  value: number
  grossWin: number
  grossLoss: number
}

export interface MonthlySeries {
  key: string
  points: MonthPoint[]
  total: { n: number; wins: number; losses: number; value: number; grossWin: number; grossLoss: number }
}

export interface MonthlyGroup {
  /** 'R' or 'usd' — what `value` is counted in. */
  metric: 'R' | 'usd'
  series: MonthlySeries[]
  /** Series with no resolved trades at all, named rather than dropped silently. */
  empty: string[]
}

export interface MonthlyLedger {
  months: string[]
  strategies: MonthlyGroup
  patterns: MonthlyGroup
  sessions: MonthlyGroup
}

interface DbLike { prepare(sql: string): { all(...args: unknown[]): unknown[] } }

const ET_MONTH = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
})

/** 'YYYY-MM' in Eastern time, or null if the timestamp will not parse. */
export function monthOfET(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const parts = ET_MONTH.formatToParts(d)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  return y && m ? `${y}-${m}` : null
}

/** Every month from first to last inclusive, so gaps stay visible. */
export function monthRange(first: string, last: string): string[] {
  const out: string[] = []
  const [fy, fm] = first.split('-').map(Number)
  const [ly, lm] = last.split('-').map(Number)
  if (fy == null || fm == null || ly == null || lm == null) return out
  if (Number.isNaN(fy) || Number.isNaN(fm) || Number.isNaN(ly) || Number.isNaN(lm)) return out

  let y = fy
  let m = fm
  // Bounded rather than `while`: a reversed or malformed pair should give back
  // nothing, not spin.
  for (let i = 0; i < 600 && (y < ly || (y === ly && m <= lm)); i++) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

type Bucket = { n: number; wins: number; losses: number; value: number; grossWin: number; grossLoss: number }
const newBucket = (): Bucket => ({ n: 0, wins: 0, losses: 0, value: 0, grossWin: 0, grossLoss: 0 })

function tally(b: Bucket, pnl: number, value: number): void {
  b.n++
  if (pnl > 0) { b.wins++; b.grossWin += pnl }
  else if (pnl < 0) { b.losses++; b.grossLoss += Math.abs(pnl) }
  b.value += value
}

const round2 = (n: number): number => Math.round(n * 100) / 100

/** Turn a key -> month -> bucket map into aligned, gap-filled series. */
function toGroup(
  agg: Map<string, Map<string, Bucket>>,
  months: string[],
  universe: string[] | null,
  metric: 'R' | 'usd',
): MonthlyGroup {
  const keys = universe ?? [...agg.keys()].sort()
  const series: MonthlySeries[] = []
  const empty: string[] = []

  for (const key of keys) {
    const byMonth = agg.get(key)
    if (!byMonth || byMonth.size === 0) { empty.push(key); continue }
    const total = newBucket()
    const points = months.map((month) => {
      const b = byMonth.get(month) ?? newBucket()
      total.n += b.n; total.wins += b.wins; total.losses += b.losses
      total.value += b.value; total.grossWin += b.grossWin; total.grossLoss += b.grossLoss
      return {
        month, n: b.n, wins: b.wins, losses: b.losses,
        value: round2(b.value), grossWin: round2(b.grossWin), grossLoss: round2(b.grossLoss),
      }
    })
    series.push({
      key,
      points,
      total: {
        n: total.n, wins: total.wins, losses: total.losses,
        value: round2(total.value), grossWin: round2(total.grossWin), grossLoss: round2(total.grossLoss),
      },
    })
  }

  // Busiest first; a series nobody traded is not the headline.
  series.sort((a, b) => b.total.n - a.total.n)
  return { metric, series, empty }
}

/** Every strategy the evidence-loop table lists, in its order. */
const STRATEGY_UNIVERSE = [
  'momentum_breakout', 'vwap_reclaim', 'vwap_failure', 'orb',
  'pullback_continuation', 'failed_breakout_fade', 'pattern_rejection',
]

export function computeMonthlyLedger(db: DbLike): MonthlyLedger {
  // ── Strategies: money, because these rows carry no risk column ───────────
  const stratRows = db.prepare(`
    SELECT t.symbol, t.pnl, t.closed_at, COALESCE(t.setup, s.setup_type) AS strategy FROM (
      SELECT symbol, pnl, closed_at, setup_type AS setup, signal_id FROM shadow_trades WHERE pnl IS NOT NULL
      UNION ALL
      SELECT symbol, pnl, closed_at, NULL AS setup, signal_id FROM positions WHERE pnl IS NOT NULL
    ) t LEFT JOIN signals s ON s.id = t.signal_id
  `).all() as Array<{ symbol: string; pnl: number; closed_at: string | null; strategy: string | null }>

  // ── Patterns: R, and no group filter — the pattern ledger has none ───────
  const patRows = db.prepare(`
    SELECT s.pattern_type AS pattern, t.pnl, t.risk, t.closed_at FROM (
      SELECT signal_id, pnl, closed_at, quantity * ABS(entry_price - stop_level) AS risk FROM shadow_trades WHERE pnl IS NOT NULL
      UNION ALL
      SELECT signal_id, pnl, closed_at, quantity * ABS(entry_price - stop_level) AS risk FROM positions WHERE pnl IS NOT NULL
    ) t JOIN signals s ON s.id = t.signal_id
    WHERE s.pattern_type IS NOT NULL
  `).all() as Array<{ pattern: string; pnl: number; risk: number; closed_at: string | null }>

  // ── Sessions: R, bucketed by the ET window it OPENED in ──────────────────
  const sessRows = db.prepare(`
    SELECT symbol, opened_at, closed_at, pnl, quantity * ABS(entry_price - stop_level) AS risk FROM (
      SELECT symbol, opened_at, closed_at, pnl, quantity, entry_price, stop_level FROM shadow_trades WHERE pnl IS NOT NULL
      UNION ALL
      SELECT symbol, opened_at, closed_at, pnl, quantity, entry_price, stop_level FROM positions WHERE pnl IS NOT NULL
    )
  `).all() as Array<{ symbol: string; opened_at: string; closed_at: string | null; pnl: number; risk: number }>

  // The span is taken from every row that will be counted, so the axis covers
  // all three ledgers and they can be read against each other.
  const allMonths = new Set<string>()
  const note = (m: string | null): void => { if (m) allMonths.add(m) }

  const stratAgg = new Map<string, Map<string, Bucket>>()
  for (const t of stratRows) {
    if (!t.strategy || correlationGroup(t.symbol) == null) continue
    const m = monthOfET(t.closed_at)
    if (!m) continue
    note(m)
    const byMonth = stratAgg.get(t.strategy) ?? new Map<string, Bucket>()
    const b = byMonth.get(m) ?? newBucket()
    tally(b, t.pnl, t.pnl)
    byMonth.set(m, b); stratAgg.set(t.strategy, byMonth)
  }

  const patAgg = new Map<string, Map<string, Bucket>>()
  for (const t of patRows) {
    const m = monthOfET(t.closed_at)
    if (!m) continue
    note(m)
    const byMonth = patAgg.get(t.pattern) ?? new Map<string, Bucket>()
    const b = byMonth.get(m) ?? newBucket()
    tally(b, t.pnl, t.risk > 0 ? t.pnl / t.risk : 0)
    byMonth.set(m, b); patAgg.set(t.pattern, byMonth)
  }

  const sessAgg = new Map<string, Map<string, Bucket>>()
  for (const t of sessRows) {
    const s = sessionOf(t.opened_at)
    if (s === 'off_hours' || correlationGroup(t.symbol) == null) continue
    const m = monthOfET(t.closed_at)
    if (!m) continue
    note(m)
    const byMonth = sessAgg.get(s) ?? new Map<string, Bucket>()
    const b = byMonth.get(m) ?? newBucket()
    tally(b, t.pnl, t.risk > 0 ? t.pnl / t.risk : 0)
    byMonth.set(m, b); sessAgg.set(s, byMonth)
  }

  const sorted = [...allMonths].sort()
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const months = first && last ? monthRange(first, last) : []

  return {
    months,
    strategies: toGroup(stratAgg, months, STRATEGY_UNIVERSE, 'usd'),
    // No universe for patterns: the full catalogue is 20-odd rows, and listing
    // every pattern that has never resolved a trade would bury the handful
    // that have. The table above still shows them all.
    patterns: toGroup(patAgg, months, null, 'R'),
    // SESSION_ORDER is already the five tradeable windows; off_hours is not one
    // of them, and the loop above drops it from the rows too.
    sessions: toGroup(sessAgg, months, [...SESSION_ORDER], 'R'),
  }
}
