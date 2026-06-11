import type { HTFBias } from './htfBias.js'

export interface ConvictionInput {
  closeConfirmed:     boolean  // bar closed beyond level (not an intrabar tick)
  volumeOk:           boolean  // volume threshold met on the feed
  htfBias:            HTFBias  // higher-timeframe directional bias
  direction:          'long' | 'short'
  riskReward:         number   // computed structural R/R
  noOpposingHTFLevel: boolean  // no HTF resistance/support blocking the target path
}

/**
 * Rebuilt v3 conviction score: additive 0–5.
 *
 * | Points | Condition |
 * |--------|-----------|
 * | 1      | Close-confirmed level break (not an intrabar tick) |
 * | 2      | Volume confirmation met |
 * | 3      | HTF bias aligned (or neutral) |
 * | 4      | Structural R/R ≥ 2.0 — actionable threshold |
 * | 5      | R/R ≥ 3.0 AND no opposing HTF level in target path |
 *
 * Counter-HTF signals are hard-capped at 3 (forming only, not auto-placed).
 * Below 4 → forming (dashboard display only).
 */
export function scoreSignal(input: ConvictionInput): number {
  let score = 0
  if (input.closeConfirmed) score += 1
  if (input.volumeOk)       score += 1

  const htfAligned =
    input.htfBias === 'neutral' ||
    (input.htfBias === 'bullish' && input.direction === 'long') ||
    (input.htfBias === 'bearish' && input.direction === 'short')

  if (!htfAligned) {
    // Counter-HTF: cap at 3 regardless of R/R
    return Math.min(score, 3)
  }

  score += 1  // HTF aligned / neutral bonus
  if (input.riskReward >= 2.0) score += 1
  if (input.riskReward >= 3.0 && input.noOpposingHTFLevel) score += 1

  return Math.min(score, 5)
}

/** Signal is actionable (conviction ≥ 4) — eligible for autopilot or approval queue. */
export function isActionable(score: number): boolean { return score >= 4 }
