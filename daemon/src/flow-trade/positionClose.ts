/**
 * Infer which bracket leg filled when a position disappears from the broker.
 *
 * A bracket's OCO pair fills EITHER the stop leg OR the target leg, so the
 * close price lands near one of those two levels. We classify by proximity
 * (robust to fill slippage): the closer level is the leg that filled. For a
 * correctly-placed bracket the stop sits on the loss side and the target on the
 * profit side, so this also keeps the reason consistent with the trade's P&L.
 *
 * The previous logic only tested the stop side — any close that wasn't on the
 * stop side was assumed `target_hit`, so a short that covered at a small loss
 * *between entry and stop* (never reaching either level) was mislabeled a
 * "target hit" even though it lost money.
 */
export function classifyBracketCloseReason(
  closePrice: number,
  stopLevel: number,
  targetLevel: number,
): 'stop_hit' | 'target_hit' {
  const distToStop   = Math.abs(closePrice - stopLevel)
  const distToTarget = Math.abs(closePrice - targetLevel)
  return distToStop <= distToTarget ? 'stop_hit' : 'target_hit'
}

/**
 * Should the broker-state sync treat this local open row as "closed at the
 * broker"? Only when the position is truly absent AND nothing about it is
 * still in flight:
 *
 *  - an open order on the symbol means the ENTRY may still be working (or the
 *    OCO cancel hasn't settled) — a limit entry that hasn't filled yet has no
 *    broker position to find, and closing the row at that moment orphans the
 *    eventual fill: local book says flat, broker holds the position, and
 *    missing-leg remediation (which only scans local OPEN rows) goes blind.
 *    Seen live 2026-07-24: a QQQ short ran with no stop leg for this reason.
 *  - a grace window absorbs pure fill/report lag right after submission.
 */
export function isSyncCloseCandidate(
  pos: { symbol: string; opened_at: string },
  liveSymbols: ReadonlySet<string>,
  workingOrderSymbols: ReadonlySet<string>,
  nowMs: number,
  graceMs: number,
): boolean {
  if (liveSymbols.has(pos.symbol)) return false
  if (workingOrderSymbols.has(pos.symbol)) return false
  return nowMs - new Date(pos.opened_at).getTime() >= graceMs
}

/**
 * Decide whether a tracked shadow trade has resolved at the given live price.
 * Returns the outcome, or null if neither the stop nor the target was reached.
 * Stop takes priority over target when a single price satisfies both (a
 * through-gap), matching the conservative real-fill assumption.
 */
export function shadowResolution(
  direction: 'long' | 'short',
  price: number,
  stopLevel: number,
  targetLevel: number,
): 'stop_hit' | 'target_hit' | null {
  const isLong = direction === 'long'
  const stopHit   = isLong ? price <= stopLevel   : price >= stopLevel
  const targetHit = isLong ? price >= targetLevel : price <= targetLevel
  if (stopHit)   return 'stop_hit'
  if (targetHit) return 'target_hit'
  return null
}
