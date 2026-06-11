import type { Position } from './types.js'
import { atr } from './indicators.js'
import type { Bar } from './indicators.js'
import { isEodFlattenWindow } from './marketTime.js'

export type ExitAction =
  | { action: 'hold' }
  | { action: 'flatten';       reason: string }
  | { action: 'move_stop';     newStop: number; reason: string }
  | { action: 'partial_scale'; newStop: number; reason: string }

/** Chandelier multiplier: trail stop = 5-bar high − MULT × ATR (long). */
const CHANDELIER_MULT = 2.5

/**
 * On each tick for an open position, decide what exit action to take.
 * Called from handleTick after the stop/target check confirms position is still open.
 *
 * Priority order:
 *   1. EOD flatten     — no exceptions; flattens at 15:45 ET
 *   2. Partial scale   — take 50% off at 1R and move stop to break-even
 *   3. Trailing stop   — chandelier trail after scale-out
 *   4. Hold            — nothing to do this tick
 *
 * Alpaca stop amendment is NOT handled here — caller logs the action and updates
 * the local DB. Full stop-amendment integration requires order-ID tracking (deferred).
 */
export function checkPositionExit(
  position: Position,
  currentPrice: number,
  bars: Bar[],
  now = new Date(),
): ExitAction {
  // ── 1. EOD flatten ────────────────────────────────────────────────────────
  if (isEodFlattenWindow(now)) {
    return { action: 'flatten', reason: 'EOD flatten at 15:45 ET' }
  }

  const { entry_price, stop_level, direction, scaled, trail_stop } = position
  const isLong = direction === 'long'
  const risk   = Math.abs(entry_price - stop_level)
  if (risk <= 0) return { action: 'hold' }

  // ── 2. Break-even + partial scale at 1R (fires once) ─────────────────────
  const profit1R = isLong ? entry_price + risk : entry_price - risk
  const reached1R = isLong ? currentPrice >= profit1R : currentPrice <= profit1R

  if (reached1R && !scaled) {
    return {
      action: 'partial_scale',
      newStop: entry_price,  // break-even stop on the remaining 50%
      reason: `1R reached ($${profit1R.toFixed(2)}) — scale 50% off, stop → break-even`,
    }
  }

  // ── 3. Chandelier trailing stop (active once scaled) ─────────────────────
  if (scaled && bars.length >= 5) {
    const atrVal = atr(bars)
    if (atrVal > 0) {
      const lookback = bars.slice(-5)
      const chandelierStop = isLong
        ? Math.max(...lookback.map((b) => b.high)) - CHANDELIER_MULT * atrVal
        : Math.min(...lookback.map((b) => b.low))  + CHANDELIER_MULT * atrVal

      const currentTrail = trail_stop ?? stop_level
      const improved     = isLong
        ? chandelierStop > currentTrail
        : chandelierStop < currentTrail

      if (improved) {
        return {
          action: 'move_stop',
          newStop: chandelierStop,
          reason: `Chandelier trail → $${chandelierStop.toFixed(2)}`,
        }
      }
    }
  }

  return { action: 'hold' }
}
