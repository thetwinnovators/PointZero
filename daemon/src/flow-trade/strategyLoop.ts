// The evidence loop: strategies and candlestick patterns hold their place in
// the rotation only while their record justifies it.
//
//  - A strategy RETIRES when it has enough evidence (n ≥ 25 across all its
//    buckets), a clearly losing record (combined profit factor < 0.70), and
//    nothing promoted — no bucket currently at Limited/Full. Retired means
//    fully out of the scanner: no signals, no shadows, verdict frozen until a
//    human reinstates it.
//  - A pattern is BENCHED when it has n ≥ 10 resolved trades and a net
//    R-multiple ≤ 0. Benched patterns stop earning confirmation-score credit,
//    but signals still stamp them, so their ledger keeps filling and a
//    pattern that starts working earns its credit back automatically.
//
// Verdicts are computed from the live ledgers on demand — never stored as
// opinion, always derived from evidence.

export const RETIRE_RULE        = { minSample: 25, maxPF: 0.70 }
export const PATTERN_BENCH_RULE = { minSample: 10, maxNetR: 0 }

export interface StrategyRecordRow {
  strategy:    string
  n:           number
  grossWins:   number
  grossLosses: number
  /** Buckets currently at Limited or Full. */
  promoted:    number
}

export type StrategyVerdictKind = 'active_proven' | 'active_proving' | 'retired'

export interface StrategyVerdict {
  strategy: string
  n:        number
  pf:       number | null
  promoted: number
  verdict:  StrategyVerdictKind
  reason:   string
}

export function strategyVerdict(row: StrategyRecordRow, override?: 'reinstated'): StrategyVerdict {
  const pf = row.grossLosses > 0
    ? Math.round((row.grossWins / row.grossLosses) * 100) / 100
    : (row.grossWins > 0 ? Infinity : null)
  const base = { strategy: row.strategy, n: row.n, pf, promoted: row.promoted }

  if (row.promoted > 0) {
    return { ...base, verdict: 'active_proven', reason: `${row.promoted} promoted bucket(s) — earned real capital` }
  }
  const failing = row.n >= RETIRE_RULE.minSample && pf != null && pf < RETIRE_RULE.maxPF
  if (failing && override === 'reinstated') {
    return { ...base, verdict: 'active_proving', reason: 'manually reinstated — earning a fresh verdict' }
  }
  if (failing) {
    return {
      ...base,
      verdict: 'retired',
      reason: `PF ${pf!.toFixed(2)} < ${RETIRE_RULE.maxPF} over ${row.n} trades, nothing promoted — abandoned per the evidence loop`,
    }
  }
  return {
    ...base,
    verdict: 'active_proving',
    reason: row.n === 0 ? 'no evidence yet — every trade shadows until proven' : `still earning a verdict (${row.n} trades)`,
  }
}

export interface PatternRecordRow {
  pattern: string
  n:       number
  wins:    number
  /** Losing trades (pnl < 0); n − wins − losses = scratches. */
  losses?: number
  netR:    number
  /** Real-trade slice (rows from positions — credited to the balance);
   *  the shadow slice is the remainder. */
  realN?:      number
  realWins?:   number
  realLosses?: number
  realNetR?:   number
}

/** Rolling-window sizes: the verdict's basis once the window has enough
 *  samples, so ancient (often retired-era) history can't dominate forever —
 *  a pattern or hour that starts working un-benches on RECENT results. */
export const ROLLING_WINDOW = { pattern: 20, session: 50, sessionGroup: 30 }

export interface RecentRecord { n: number; netR: number }

/** Dynamic confidence (0–100): an empirical-Bayes estimate learned entirely
 *  from the live ledger — nothing about it is hand-set.
 *
 *    prior = system-wide average R per trade across ALL resolved pattern
 *            trades (learnedPatternPrior), re-estimated on every refresh
 *    avgR  = netR / n on the verdict basis (rolling window once it holds
 *            enough trades, all-time before that)
 *    raw   = 0.5 + avgR / 2, clamped to [0, 1]   (+1R/trade → 1.0, −1R → 0.0)
 *    conf  = (priorRaw × K + raw × n) / (K + n)
 *
 *  K is the bench rule's own sample floor: a pattern's personal record
 *  outweighs the population baseline exactly when it holds more evidence than
 *  the bench rule demands. With no trades a pattern sits AT the learned
 *  baseline — judged by what the whole system currently earns, then separated
 *  by its own results. Every resolved trade anywhere moves the anchor; every
 *  resolved trade on the pattern moves its score. Explainable end to end.
 */
const CONFIDENCE_PRIOR_WEIGHT = PATTERN_BENCH_RULE.minSample

/** Population expectancy (avg R per trade) across every resolved pattern
 *  trade — the learned anchor new/thin patterns are shrunk toward. */
export function learnedPatternPrior(rows: ReadonlyArray<{ n: number; netR: number }>): number {
  let n = 0, netR = 0
  for (const r of rows) { n += r.n; netR += r.netR }
  return n > 0 ? netR / n : 0
}

export function patternConfidence(row: PatternRecordRow, recent?: RecentRecord, priorAvgR = 0): number {
  const priorRaw = Math.max(0, Math.min(1, 0.5 + priorAvgR / 2))
  const basis    = recent && recent.n >= PATTERN_BENCH_RULE.minSample ? recent : row
  if (basis.n === 0) return Math.round(priorRaw * 100)
  const avgR = basis.netR / basis.n
  const raw  = Math.max(0, Math.min(1, 0.5 + avgR / 2))
  const conf = (priorRaw * CONFIDENCE_PRIOR_WEIGHT + raw * basis.n) / (CONFIDENCE_PRIOR_WEIGHT + basis.n)
  return Math.round(conf * 100)
}

export interface PatternVerdict extends PatternRecordRow {
  status: 'active' | 'benched'
  /** Dynamic confidence 0–100 (see patternConfidence). */
  confidence: number
  /** Last-N window (most recent resolved trades) when available. */
  recentN?:    number
  recentNetR?: number
  /** Cleared to trigger the Pattern Rejection strategy directly (planBEligible). */
  planB?: boolean
}

// ── Plan B activation ────────────────────────────────────────────────────────
// The pattern-native strategy (Pattern Rejection) trades a pattern DIRECTLY,
// so a pattern must earn that seat. The bar is expressed as lift ABOVE the
// system's own learned baseline, never as an absolute score.
//
// Why relative: confidence is shrunk toward the population prior, so an
// absolute threshold silently drifts with the population. Live proof — with
// the prior at 34% (system expectancy −0.33R), `spinning_top` returned
// +1.39R/trade, the maximum the raw score can express, and still scored 53%
// against a fixed 55% bar. The better the pattern, the more obviously the
// gate was measuring the population rather than the pattern; and the bar rose
// exactly when the system needed its best pattern most. Lift is stable under
// that drift, and the shrinkage still does its job: a thin sample can't
// produce much lift, while more evidence earns the same lift at a calmer
// per-trade edge (≈ +0.39R at n=5, ≈ +0.15R at n=10).

export const PLAN_B_RULE = { minSample: 5, minConfidenceLift: 12 } as const

/** Is this pattern cleared to fire its own trades? Benched patterns never are,
 *  a losing net R never is, and the record must beat the learned baseline by
 *  the rule's margin. Capital is still gated afterwards: Pattern Rejection is
 *  born shadow-only and climbs the same ladder as every other strategy. */
export function planBEligible(
  row:                { confidence?: number; n?: number; netR?: number; status?: string } | null | undefined,
  baselineConfidence: number,
): boolean {
  if (!row || row.status === 'benched') return false
  return (row.n ?? 0)  >= PLAN_B_RULE.minSample
    &&   (row.netR ?? 0) > 0
    &&   (row.confidence ?? 0) >= baselineConfidence + PLAN_B_RULE.minConfidenceLift
}

export function patternVerdict(row: PatternRecordRow, recent?: RecentRecord, priorAvgR = 0): PatternVerdict {
  const basis   = recent && recent.n >= PATTERN_BENCH_RULE.minSample ? recent : row
  const benched = basis.n >= PATTERN_BENCH_RULE.minSample && basis.netR <= PATTERN_BENCH_RULE.maxNetR
  return {
    ...row,
    netR:       Math.round(row.netR * 100) / 100,
    realNetR:   row.realNetR == null ? undefined : Math.round(row.realNetR * 100) / 100,
    status:     benched ? 'benched' : 'active',
    confidence: patternConfidence(row, recent, priorAvgR),
    recentN:    recent?.n,
    recentNetR: recent ? Math.round(recent.netR * 100) / 100 : undefined,
  }
}

// ── Time-of-day loop ─────────────────────────────────────────────────────────
// The market behaves differently across the session (open drive, lunch chop,
// power hour) — classic day-trading practice, held to the same evidence
// standard as strategies and patterns. Each window keeps its own resolved-
// trade ledger; a window with n ≥ 15 and net R ≤ 0 is BENCHED: real fills are
// blocked during it while shadows keep trading, so the window can earn its
// way back. Capital gated, never data.

export type SessionWindow = 'open_drive' | 'morning' | 'lunch' | 'afternoon' | 'power_hour' | 'off_hours'

export const SESSION_ORDER: readonly SessionWindow[] = ['open_drive', 'morning', 'lunch', 'afternoon', 'power_hour']

export function sessionOf(iso: string): SessionWindow {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(iso))
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  const t = (h % 24) * 60 + m
  if (t < 9 * 60 + 30 || t >= 16 * 60) return 'off_hours'
  if (t < 10 * 60 + 30) return 'open_drive'
  if (t < 12 * 60)      return 'morning'
  if (t < 14 * 60)      return 'lunch'
  if (t < 15 * 60)      return 'afternoon'
  return 'power_hour'
}

/** Minutes since the 9:30 ET open (negative before it, > 390 after close). */
export function minutesSinceOpenET(iso: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(iso))
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  return (h % 24) * 60 + m - (9 * 60 + 30)
}

export const SESSION_BENCH_RULE = { minSample: 15, maxNetR: 0 }

/** Session × asset-group benching: the clock rule at the granularity where
 *  the evidence actually lives. A composite window verdict punished gold and
 *  oil for index losses (and everything for retired-era symbols that can no
 *  longer trade at all). Each (window, correlation-group) cell earns its own
 *  verdict once it holds SESSION_BENCH_RULE.minSample trades — preferring its
 *  rolling window — and a thin cell INHERITS the whole window's verdict until
 *  it has a record of its own. Capital gated, never data, as always. */
export function sessionBenchForGroup(
  cell:          { n: number; netR: number } | undefined,
  cellRecent:    RecentRecord | undefined,
  windowBenched: boolean,
): 'active' | 'benched' {
  const basis = cellRecent && cellRecent.n >= SESSION_BENCH_RULE.minSample
    ? cellRecent
    : cell
  if (basis && basis.n >= SESSION_BENCH_RULE.minSample) {
    return basis.netR <= SESSION_BENCH_RULE.maxNetR ? 'benched' : 'active'
  }
  return windowBenched ? 'benched' : 'active'
}

export interface SessionRecordRow {
  session: SessionWindow
  n:       number
  wins:    number
  /** Losing trades (pnl < 0); n − wins − losses = scratches. */
  losses?: number
  netR:    number
  /** Real-trade slice (rows from positions — credited to the balance);
   *  the shadow slice is the remainder. */
  realN?:      number
  realWins?:   number
  realLosses?: number
  realNetR?:   number
}

export interface SessionGroupCell {
  n:          number
  netR:       number
  recentN:    number
  recentNetR: number
  status:     'active' | 'benched'
}

export interface SessionVerdict extends SessionRecordRow {
  status: 'active' | 'benched'
  /** Last-N window (most recent resolved trades) when available. */
  recentN?:    number
  recentNetR?: number
  /** Per-asset-group verdicts inside this window (sessionBenchForGroup). */
  groups?:     Record<string, SessionGroupCell>
}

export function sessionVerdict(row: SessionRecordRow, recent?: RecentRecord): SessionVerdict {
  const basis   = recent && recent.n >= SESSION_BENCH_RULE.minSample ? recent : row
  const benched = basis.n >= SESSION_BENCH_RULE.minSample && basis.netR <= SESSION_BENCH_RULE.maxNetR
  return {
    ...row,
    netR:       Math.round(row.netR * 100) / 100,
    realNetR:   row.realNetR == null ? undefined : Math.round(row.realNetR * 100) / 100,
    status:     benched ? 'benched' : 'active',
    recentN:    recent?.n,
    recentNetR: recent ? Math.round(recent.netR * 100) / 100 : undefined,
  }
}
