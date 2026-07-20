import type { RawSignal } from './types.js'

// Lower number = higher priority (tie-break when R/R is equal)
const STRATEGY_PRIORITY: Record<string, number> = {
  momentum_breakout:     1,
  orb:                   2,
  pullback_continuation: 3,
  vwap_reclaim:          4,
  vwap_failure:          4,
  failed_breakout_fade:  5,
}

/**
 * Signal arbiter — resolves conflicts from 5 parallel strategies per bar cycle.
 *
 * Rules applied in order:
 *   1. Drop signals for symbols that already have an open position.
 *   2. One signal per symbol: highest R/R wins; tie-break by strategy priority.
 *
 * (The old correlated-tech-name cap was removed: the scanner calls arbitrate
 * once per symbol's bar close, so the arbiter only ever sees ONE symbol's
 * candidates per cycle — the cross-symbol cap could never trigger.)
 */
export function arbitrate(candidates: RawSignal[], openSymbols: Set<string>): RawSignal[] {
  const eligible = candidates.filter((s) => !openSymbols.has(s.symbol))

  const best = new Map<string, RawSignal>()
  for (const sig of eligible) {
    const prev = best.get(sig.symbol)
    if (!prev) { best.set(sig.symbol, sig); continue }
    if (sig.risk_reward > prev.risk_reward) {
      best.set(sig.symbol, sig)
    } else if (sig.risk_reward === prev.risk_reward) {
      const pa = STRATEGY_PRIORITY[sig.setup_type]  ?? 99
      const pb = STRATEGY_PRIORITY[prev.setup_type] ?? 99
      if (pa < pb) best.set(sig.symbol, sig)
    }
  }

  return [...best.values()]
}
