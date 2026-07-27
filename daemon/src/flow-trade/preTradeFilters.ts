import { isPostOpen, isEodFlattenWindow } from './marketTime.js'
import { atr } from './indicators.js'
import type { Bar } from './indicators.js'

export interface FilterResult {
  pass: boolean
  reason?: string
}

/** Skip signal evaluation when ATR(14) / lastClose falls below this fraction
 *  (0.03%) — dead tape produces noise setups whose stops sit inside the spread.
 *  Bar/VWAP/regime INGESTION still runs; this only gates signal generation. */
export const VOLATILITY_FLOOR = 0.0003

/**
 * Layer 0 pre-trade filters — run before any scanner evaluates on a bar close.
 * All must pass; any failure → skip the bar for this symbol, no signal.
 *
 * Filters implemented here (pure, no DB access):
 *   1. Session window    — post-open (≥ 9:45) and not in EOD flat buffer (≥ 15:45)
 *   2. Bar history       — at least 20 completed bars for indicator calculation
 *   3. ATR band          — ATR > 0 (rejects illiquid / static symbols)
 *   4. Volatility floor  — ATR/price ≥ 0.03% (dead tape produces noise setups)
 *
 * Filters handled elsewhere:
 *   • Account state / cooldown  → riskEngine.canOpenSignal() in index.ts
 *   • Data integrity / feed     → FlowTradeV2Context feed-agreement badge
 *   • News blackout             → requires external data feed (deferred)
 *   • Spread / liquidity        → requires bid/ask quote feed (deferred — the
 *     IEX trades stream carries no quotes, so the spec's spread guard is skipped)
 */
export function passesPreTradeFilters(bars: Bar[], now = new Date()): FilterResult {
  if (!isPostOpen(now)) {
    return { pass: false, reason: 'Before post-open window (< 9:45 ET)' }
  }
  if (isEodFlattenWindow(now)) {
    return { pass: false, reason: 'EOD flatten window — no new signals after 15:45' }
  }
  if (bars.length < 20) {
    return { pass: false, reason: `Insufficient bar history (${bars.length} / 20)` }
  }
  const atrVal = atr(bars)
  if (atrVal <= 0) {
    return { pass: false, reason: 'ATR is zero — illiquid or no price movement' }
  }
  const lastClose = bars.at(-1)!.close
  if (lastClose > 0 && atrVal / lastClose < VOLATILITY_FLOOR) {
    return {
      pass: false,
      reason: `Volatility floor — ATR/price ${(atrVal / lastClose * 100).toFixed(3)}% < 0.03% (dead tape)`,
    }
  }
  return { pass: true }
}

/** Minimum meaningful stop distance: max(0.15 × ATR, 0.10% of entry price).
 *
 *  A stop tighter than this is spread noise. It breaks the system twice over:
 *  R-multiples become meaningless (slippage alone exceeds 1R, so the scorecard
 *  measures execution luck, not edge) and risk-based sizing explodes (a ~$500
 *  risk budget ÷ a 56¢ stop wanted ~890 SPY shares on 2026-07-24 — only the
 *  notional cap contained it, leaving $19k of gap exposure against $15 of
 *  intended stop-risk). Signals failing the floor are dropped before
 *  confirmation — no signal row, no shadow, no fill. */
export function passesStopDistanceFloor(
  entryPrice: number,
  stopLevel: number,
  atrVal: number,
): boolean {
  const dist = Math.abs(entryPrice - stopLevel)
  if (!(dist > 0) || !(entryPrice > 0)) return false
  const floor = Math.max(0.15 * (atrVal > 0 ? atrVal : 0), 0.001 * entryPrice)
  return dist >= floor
}
