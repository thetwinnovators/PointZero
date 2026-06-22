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
