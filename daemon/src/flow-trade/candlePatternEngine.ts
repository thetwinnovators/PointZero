/**
 * Candle pattern engine — implements the 13 pattern definitions from the
 * Level-Based Day Trading Strategy v3 spec with exact mathematical thresholds.
 *
 * classifyPattern(bars, atrVal) inspects the last 4 completed bars:
 *   bars[-4], bars[-3], bars[-2]  = pattern candles (1, 2, or 3 bars)
 *   bars[-1]                      = confirmation candle (just closed)
 *
 * Returns the highest-priority matching pattern or null if none qualifies.
 */

import type { Bar } from './indicators.js'

export type PatternType =
  | 'hammer'
  | 'hanging_man'
  | 'inverted_hammer'
  | 'shooting_star'
  | 'doji'
  | 'dragonfly_doji'
  | 'gravestone_doji'
  | 'spinning_top'
  | 'marubozu_bull'
  | 'marubozu_bear'
  | 'inside_bar_bull'
  | 'inside_bar_bear'
  | 'bullish_engulfing'
  | 'bearish_engulfing'
  | 'bullish_kicker'
  | 'bearish_kicker'
  | 'piercing_line'
  | 'dark_cloud_cover'
  | 'bullish_harami'
  | 'bearish_harami'
  | 'on_neck'
  | 'in_neck'
  | 'matching_low'
  | 'matching_high'
  | 'tweezer_bottom'
  | 'tweezer_top'
  | 'morning_star'
  | 'evening_star'
  | 'three_white_soldiers'
  | 'three_black_crows'
  | 'three_inside_up'
  | 'three_inside_down'
  | 'three_outside_up'
  | 'three_outside_down'
  | 'stick_sandwich'

/** Every pattern the engine can emit — the pattern ledger shows this full
 *  catalog (zero-row entries for patterns with no resolved trades yet), so
 *  what the engine watches for is never invisible. */
export const DETECTABLE_PATTERNS: readonly PatternType[] = [
  'hammer', 'hanging_man', 'inverted_hammer', 'shooting_star',
  'doji', 'dragonfly_doji', 'gravestone_doji', 'spinning_top',
  'marubozu_bull', 'marubozu_bear',
  'inside_bar_bull', 'inside_bar_bear', 'bullish_engulfing', 'bearish_engulfing',
  'bullish_kicker', 'bearish_kicker', 'piercing_line', 'dark_cloud_cover',
  'bullish_harami', 'bearish_harami', 'on_neck', 'in_neck', 'matching_low', 'matching_high',
  'tweezer_bottom', 'tweezer_top', 'morning_star', 'evening_star',
  'three_white_soldiers', 'three_black_crows',
  'three_inside_up', 'three_inside_down', 'three_outside_up', 'three_outside_down',
  'stick_sandwich',
]

export interface PatternResult {
  type:      PatternType
  isBullish: boolean
  barCount:  1 | 2 | 3
  confirmed: boolean  // confirmation candle closed in expected direction
}

interface Metrics {
  body:            number
  range:           number
  upperWick:       number
  lowerWick:       number
  bodyRatio:       number   // body / range
  upperWickRatio:  number   // upperWick / range
  lowerWickRatio:  number   // lowerWick / range
  isBullish:       boolean
}

function metrics(bar: Bar): Metrics {
  const body         = Math.abs(bar.close - bar.open)
  const range        = bar.high - bar.low
  const upperWick    = bar.high - Math.max(bar.open, bar.close)
  const lowerWick    = Math.min(bar.open, bar.close) - bar.low
  const bodyRatio    = range > 0 ? body / range : 0
  const upperWickRatio = range > 0 ? upperWick / range : 0
  const lowerWickRatio = range > 0 ? lowerWick / range : 0
  const isBullish    = bar.close >= bar.open
  return { body, range, upperWick, lowerWick, bodyRatio, upperWickRatio, lowerWickRatio, isBullish }
}

/** Fraction of the candle range the close occupies (0 = at low, 1 = at high). */
function closePct(bar: Bar): number {
  const range = bar.high - bar.low
  return range > 0 ? (bar.close - bar.low) / range : 0.5
}

/**
 * Returns the dominant candle pattern from the last 4 completed bars.
 * Priority: 3-candle → 2-candle → 1-candle.
 * Returns null when bars.length < 4 or no pattern qualifies.
 */
export function classifyPattern(bars: Bar[], atrVal: number): PatternResult | null {
  if (bars.length < 4) return null

  const conf = bars.at(-1)!  // confirmation candle (the bar that just closed)
  const p1   = bars.at(-2)!  // most recent pattern candle
  const p2   = bars.at(-3)!  // second pattern candle
  const p3   = bars.at(-4)!  // third pattern candle

  const m1 = metrics(p1)
  const m2 = metrics(p2)
  const m3 = metrics(p3)

  // Confirms direction: did the confirmation candle close as expected?
  const bull = () => conf.close > p1.close
  const bear = () => conf.close < p1.close

  // Same-level tolerance (tweezers, matching closes, neck lines, sandwiches):
  // smaller of 0.01% of price or 0.05 × ATR(14).
  const levelTol = Math.min(p1.close * 0.0001, 0.05 * atrVal)

  // Trend context for shape-identical candles (hammer vs hanging man,
  // shooting star vs inverted hammer): drift measured from four bars before
  // the pattern candle. Null when history is too short — shape defaults apply.
  const trendRef  = bars.length >= 6 ? bars.at(-6)!.close : null
  const upTrend   = trendRef != null && p1.close > trendRef
  const downTrend = trendRef != null && p1.close < trendRef

  // ── Three-candle patterns ────────────────────────────────────────────────

  // Three Outside Up: bearish candle, a bullish body that engulfs it, then a
  // third bullish candle closing higher still — engulfing plus follow-through.
  if (!m3.isBullish && m2.isBullish &&
      p2.open <= Math.min(p3.open, p3.close) && p2.close >= Math.max(p3.open, p3.close) &&
      m1.isBullish && p1.close > p2.close) {
    return { type: 'three_outside_up', isBullish: true, barCount: 3, confirmed: bull() }
  }

  // Three Outside Down: mirror — bullish candle, bearish engulfing, lower close.
  if (m3.isBullish && !m2.isBullish &&
      p2.open >= Math.max(p3.open, p3.close) && p2.close <= Math.min(p3.open, p3.close) &&
      !m1.isBullish && p1.close < p2.close) {
    return { type: 'three_outside_down', isBullish: false, barCount: 3, confirmed: bear() }
  }

  // Three Inside Up: large bearish body, small body held inside it (harami),
  // then a bullish candle closing above the first candle's open.
  if (!m3.isBullish && m3.bodyRatio >= 0.60 &&
      m2.body <= m3.body * 0.50 &&
      Math.max(p2.open, p2.close) <= p3.open && Math.min(p2.open, p2.close) >= p3.close &&
      m1.isBullish && p1.close > p3.open) {
    return { type: 'three_inside_up', isBullish: true, barCount: 3, confirmed: bull() }
  }

  // Three Inside Down: mirror inside a large bullish body.
  if (m3.isBullish && m3.bodyRatio >= 0.60 &&
      m2.body <= m3.body * 0.50 &&
      Math.max(p2.open, p2.close) <= p3.close && Math.min(p2.open, p2.close) >= p3.open &&
      !m1.isBullish && p1.close < p3.open) {
    return { type: 'three_inside_down', isBullish: false, barCount: 3, confirmed: bear() }
  }

  // Morning Star: large bearish → small body → bullish (body ≥ 75% of first)
  if (!m3.isBullish && m3.bodyRatio >= 0.60 &&
      m2.bodyRatio <= 0.30 &&
      m1.isBullish && m1.body >= m3.body * 0.75) {
    return { type: 'morning_star', isBullish: true, barCount: 3, confirmed: bull() }
  }

  // Evening Star: large bullish → small body → bearish (body ≥ 75% of first)
  if (m3.isBullish && m3.bodyRatio >= 0.60 &&
      m2.bodyRatio <= 0.30 &&
      !m1.isBullish && m1.body >= m3.body * 0.75) {
    return { type: 'evening_star', isBullish: false, barCount: 3, confirmed: bear() }
  }

  // Three White Soldiers: three bullish, each body/range ≥ 0.70, upper wick/range ≤ 0.10
  if (m3.isBullish && m2.isBullish && m1.isBullish &&
      m3.bodyRatio >= 0.70 && m2.bodyRatio >= 0.70 && m1.bodyRatio >= 0.70 &&
      m3.upperWickRatio <= 0.10 && m2.upperWickRatio <= 0.10 && m1.upperWickRatio <= 0.10) {
    return { type: 'three_white_soldiers', isBullish: true, barCount: 3, confirmed: bull() }
  }

  // Three Black Crows: three bearish, each body/range ≥ 0.70, lower wick/range ≤ 0.10
  if (!m3.isBullish && !m2.isBullish && !m1.isBullish &&
      m3.bodyRatio >= 0.70 && m2.bodyRatio >= 0.70 && m1.bodyRatio >= 0.70 &&
      m3.lowerWickRatio <= 0.10 && m2.lowerWickRatio <= 0.10 && m1.lowerWickRatio <= 0.10) {
    return { type: 'three_black_crows', isBullish: false, barCount: 3, confirmed: bear() }
  }

  // Stick Sandwich: bear, solid bull, bear — with the two bearish closes at
  // the same level. Support priced twice and held.
  if (!m3.isBullish && m2.isBullish && m2.bodyRatio >= 0.40 && !m1.isBullish &&
      Math.abs(p1.close - p3.close) <= levelTol) {
    return { type: 'stick_sandwich', isBullish: true, barCount: 3, confirmed: bull() }
  }

  // ── Two-candle patterns (p2 + p1) ───────────────────────────────────────

  // Kicker gap tolerance: intraday bars rarely gap, so a "kick" is an open
  // beyond the prior bar's OPEN by at least 0.05 × ATR.
  const kickTol = 0.05 * atrVal

  // Bullish Kicker: bearish candle, then a strong bullish candle that OPENS
  // above the prior open and never looks back.
  if (!m2.isBullish && m2.bodyRatio >= 0.50 &&
      m1.isBullish && m1.bodyRatio >= 0.60 &&
      p1.open >= p2.open + kickTol) {
    return { type: 'bullish_kicker', isBullish: true, barCount: 2, confirmed: bull() }
  }

  // Bearish Kicker: bullish candle, then a strong bearish candle opening below
  // the prior open.
  if (m2.isBullish && m2.bodyRatio >= 0.50 &&
      !m1.isBullish && m1.bodyRatio >= 0.60 &&
      p1.open <= p2.open - kickTol) {
    return { type: 'bearish_kicker', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Bullish Engulfing: p2 bearish, p1 bullish body fully engulfs p2 body
  if (!m2.isBullish && m1.isBullish &&
      p1.open  <= Math.min(p2.open, p2.close) &&
      p1.close >= Math.max(p2.open, p2.close)) {
    return { type: 'bullish_engulfing', isBullish: true, barCount: 2, confirmed: bull() }
  }

  // Bearish Engulfing: p2 bullish, p1 bearish body fully engulfs p2 body
  if (m2.isBullish && !m1.isBullish &&
      p1.open  >= Math.max(p2.open, p2.close) &&
      p1.close <= Math.min(p2.open, p2.close)) {
    return { type: 'bearish_engulfing', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Piercing Line: solid bearish candle, then a bullish candle opening at or
  // below its close and closing above the prior body midpoint (but not above
  // the prior open — that would be an engulfing, which is checked first).
  if (!m2.isBullish && m2.bodyRatio >= 0.50 && m1.isBullish) {
    const mid = (p2.open + p2.close) / 2
    if (p1.open <= p2.close && p1.close > mid && p1.close < p2.open) {
      return { type: 'piercing_line', isBullish: true, barCount: 2, confirmed: bull() }
    }
  }

  // Dark Cloud Cover: solid bullish candle, then a bearish candle opening at
  // or above its close and closing below the prior body midpoint.
  if (m2.isBullish && m2.bodyRatio >= 0.50 && !m1.isBullish) {
    const mid = (p2.open + p2.close) / 2
    if (p1.open >= p2.close && p1.close < mid && p1.close > p2.open) {
      return { type: 'dark_cloud_cover', isBullish: false, barCount: 2, confirmed: bear() }
    }
  }

  // On-Neck: solid bearish candle, then a weak bull whose close dies right AT
  // the prior LOW — the bounce failed at the floor; bearish continuation.
  if (!m2.isBullish && m2.bodyRatio >= 0.60 && m1.isBullish &&
      m1.body <= m2.body * 0.50 && p1.open <= p2.close &&
      Math.abs(p1.close - p2.low) <= levelTol) {
    return { type: 'on_neck', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // In-Neck: same setup, but the close pokes only barely into the prior body
  // (≤ 15% of it) — still a failed bounce; bearish continuation.
  if (!m2.isBullish && m2.bodyRatio >= 0.60 && m1.isBullish &&
      m1.body <= m2.body * 0.50 && p1.open <= p2.close &&
      p1.close > p2.close && p1.close - p2.close <= m2.body * 0.15) {
    return { type: 'in_neck', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Bullish Harami: large bearish body, then a small body held entirely
  // inside it — selling pressure stalling.
  if (!m2.isBullish && m2.bodyRatio >= 0.60 &&
      m1.body <= m2.body * 0.50 &&
      Math.max(p1.open, p1.close) <= p2.open &&
      Math.min(p1.open, p1.close) >= p2.close) {
    return { type: 'bullish_harami', isBullish: true, barCount: 2, confirmed: bull() }
  }

  // Bearish Harami: large bullish body, then a small body inside it.
  if (m2.isBullish && m2.bodyRatio >= 0.60 &&
      m1.body <= m2.body * 0.50 &&
      Math.max(p1.open, p1.close) <= p2.close &&
      Math.min(p1.open, p1.close) >= p2.open) {
    return { type: 'bearish_harami', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Tweezer Bottom: two consecutive lows within tolerance
  if (Math.abs(p1.low - p2.low) <= levelTol) {
    return { type: 'tweezer_bottom', isBullish: true, barCount: 2, confirmed: bull() }
  }

  // Tweezer Top: two consecutive highs within tolerance
  if (Math.abs(p1.high - p2.high) <= levelTol) {
    return { type: 'tweezer_top', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Matching Low: two bearish candles closing at the same level (support
  // holding twice). Checked after tweezers, so equal-LOW cases classify as
  // tweezer_bottom and equal-CLOSE-only cases land here.
  if (!m2.isBullish && !m1.isBullish && Math.abs(p1.close - p2.close) <= levelTol) {
    return { type: 'matching_low', isBullish: true, barCount: 2, confirmed: bull() }
  }

  // Matching High: two bullish candles closing at the same level (resistance
  // holding twice).
  if (m2.isBullish && m1.isBullish && Math.abs(p1.close - p2.close) <= levelTol) {
    return { type: 'matching_high', isBullish: false, barCount: 2, confirmed: bear() }
  }

  // Inside Bar: p1 entirely within p2 range — direction from confirmation break
  if (p1.high <= p2.high && p1.low >= p2.low) {
    const breaksUp   = conf.close > p1.high
    const breaksDown = conf.close < p1.low
    if (breaksUp)   return { type: 'inside_bar_bull', isBullish: true,  barCount: 2, confirmed: true }
    if (breaksDown) return { type: 'inside_bar_bear', isBullish: false, barCount: 2, confirmed: true }
    // Unbroken inside bar — no trade yet
  }

  // ── Single-candle patterns on p1 ────────────────────────────────────────

  // Marubozu Bull: body/range ≥ 0.80, wicks each ≤ 10% of range, bullish
  if (m1.isBullish && m1.bodyRatio >= 0.80 &&
      m1.upperWickRatio <= 0.10 && m1.lowerWickRatio <= 0.10) {
    return { type: 'marubozu_bull', isBullish: true, barCount: 1, confirmed: bull() }
  }

  // Marubozu Bear: same thresholds, bearish
  if (!m1.isBullish && m1.bodyRatio >= 0.80 &&
      m1.upperWickRatio <= 0.10 && m1.lowerWickRatio <= 0.10) {
    return { type: 'marubozu_bear', isBullish: false, barCount: 1, confirmed: bear() }
  }

  // Hammer-shape: lower wick ≥ 2× body, upper wick ≤ 0.5× body, close in top
  // 30% of range. In (or without) a downtrend it's a HAMMER — bullish
  // reversal; after an up-move the identical shape is a HANGING MAN — bearish.
  if (m1.body > 0 &&
      m1.lowerWick / m1.body >= 2.0 &&
      m1.upperWick / m1.body <= 0.5 &&
      closePct(p1) >= 0.70) {
    if (upTrend) return { type: 'hanging_man', isBullish: false, barCount: 1, confirmed: bear() }
    return { type: 'hammer', isBullish: true, barCount: 1, confirmed: bull() }
  }

  // Star-shape: upper wick ≥ 2× body, lower wick ≤ 0.5× body, close in bottom
  // 30% of range. After an up-move it's a SHOOTING STAR — bearish; in a
  // downtrend the identical shape is an INVERTED HAMMER — bullish reversal.
  if (m1.body > 0 &&
      m1.upperWick / m1.body >= 2.0 &&
      m1.lowerWick / m1.body <= 0.5 &&
      closePct(p1) <= 0.30) {
    if (downTrend) return { type: 'inverted_hammer', isBullish: true, barCount: 1, confirmed: bull() }
    return { type: 'shooting_star', isBullish: false, barCount: 1, confirmed: bear() }
  }

  // Spinning Top: small body with meaningful wicks BOTH sides — indecision;
  // direction taken from the confirmation candle (like doji).
  if (m1.range > 0 && m1.bodyRatio > 0.10 && m1.bodyRatio <= 0.35 &&
      m1.upperWick >= m1.body && m1.lowerWick >= m1.body) {
    return { type: 'spinning_top', isBullish: conf.close > p1.close, barCount: 1, confirmed: true }
  }

  // Doji family: body/range ≤ 0.10. The wick profile picks the subtype —
  // dragonfly (all lower wick — sellers rejected, bullish) and gravestone
  // (all upper wick — buyers rejected, bearish); anything else is a plain
  // doji whose direction comes from the confirmation candle.
  if (m1.bodyRatio <= 0.10 && m1.range > 0) {
    if (m1.lowerWickRatio >= 0.60 && m1.upperWickRatio <= 0.10) {
      return { type: 'dragonfly_doji', isBullish: true, barCount: 1, confirmed: bull() }
    }
    if (m1.upperWickRatio >= 0.60 && m1.lowerWickRatio <= 0.10) {
      return { type: 'gravestone_doji', isBullish: false, barCount: 1, confirmed: bear() }
    }
    const dojiIsBullish = conf.close > p1.close
    return { type: 'doji', isBullish: dojiIsBullish, barCount: 1, confirmed: true }
  }

  return null
}
