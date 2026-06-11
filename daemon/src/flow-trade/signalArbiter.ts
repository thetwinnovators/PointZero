import type { RawSignal, Position } from './types.js'

/**
 * Cross-scanner arbitration: dedup and position-awareness.
 *
 * Rules:
 *   1. One signal per symbol per cycle — keep the one with the highest R/R.
 *   2. No signal for a symbol that already has an open position (any direction).
 *      (Prevents double-bracketing the same move; opposite-direction signals
 *       would contradict the held position's thesis.)
 *
 * Called in scanner.ts after all three rules evaluate the same bar close.
 */
export function arbitrate(signals: RawSignal[], openPositions: Position[]): RawSignal[] {
  const heldSymbols = new Set(
    openPositions
      .filter((p) => p.status === 'open')
      .map((p) => p.symbol),
  )

  const best = new Map<string, RawSignal>()
  for (const sig of signals) {
    if (heldSymbols.has(sig.symbol)) continue        // position-aware gate
    const prev = best.get(sig.symbol)
    if (!prev || sig.risk_reward > prev.risk_reward) {
      best.set(sig.symbol, sig)                       // keep highest R/R
    }
  }

  return [...best.values()]
}
