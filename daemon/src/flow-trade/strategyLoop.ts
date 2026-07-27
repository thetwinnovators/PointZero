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
  netR:    number
}

export interface PatternVerdict extends PatternRecordRow {
  status: 'active' | 'benched'
}

export function patternVerdict(row: PatternRecordRow): PatternVerdict {
  const benched = row.n >= PATTERN_BENCH_RULE.minSample && row.netR <= PATTERN_BENCH_RULE.maxNetR
  return { ...row, netR: Math.round(row.netR * 100) / 100, status: benched ? 'benched' : 'active' }
}
