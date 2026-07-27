/**
 * Signal confirmation filter — scores a raw signal 0–5 using the five criteria
 * from Level-Based Day Trading Strategy v3:
 *
 *   1. Pattern forms at a key level zone            (+1)
 *   2. Pattern is mathematically valid              (+1)
 *   3. Confirmation candle closes in direction      (+1)
 *   4. Trade aligns with VWAP bias                  (+1)
 *   5. R/R ≥ 1.5 to Target 1                       (+1)
 *
 * Score ≥ 4 → isConfirmed = true (autopilot-eligible)
 * Score < 4 → below_threshold (paper/shadow only)
 */

import type { RawSignal } from './types.js'
import type { Bar } from './indicators.js'
import { classifyPattern } from './candlePatternEngine.js'
import type { PatternType } from './candlePatternEngine.js'
import { buildZones, nearestZoneForBar } from './levelZoneManager.js'
import type { LevelZone, LevelType } from './levelZoneManager.js'
import type { PriorDayLevels, PremarketLevels } from './levelDataService.js'
import type { VolumeProfileLevels } from './volumeProfile.js'

export type { PatternType, LevelType, LevelZone }

export interface ConfirmationResult {
  score:       number
  pattern:     PatternType | null
  levelType:   LevelType | null
  levelPrice:  number | null
  reasons:     string[]
  isConfirmed: boolean  // score >= 4
}

export function confirmSignal(params: {
  signal:      RawSignal
  bars:        Bar[]
  vwap:        number
  atrVal:      number
  priorLevels: PriorDayLevels | null
  orbHigh?:    number
  orbLow?:     number
  /** Today's premarket high/low — key levels per doc §2. */
  premarket?:  PremarketLevels | null
  /** Session volume profile (POC / value area) — key levels per doc §2. */
  profile?:    VolumeProfileLevels | null
  /** Patterns benched by their own track record (strategyLoop): still
   *  detected and stamped so their ledger keeps filling, but they earn no
   *  confirmation credit until the record turns. */
  benchedPatterns?: ReadonlySet<string>
}): ConfirmationResult {
  const { signal, bars, vwap, atrVal, priorLevels, orbHigh, orbLow, premarket, profile, benchedPatterns } = params

  const reasons:    string[] = []
  let   score       = 0
  let   pattern:    PatternType | null = null
  let   levelType:  LevelType | null   = null
  let   levelPrice: number | null      = null

  if (bars.length < 4) {
    return {
      score: 0, pattern, levelType, levelPrice,
      reasons: ['insufficient bars for pattern detection'],
      isConfirmed: false,
    }
  }

  const price = signal.trigger_price
  const zones = buildZones({
    pdh: priorLevels?.pdh,
    pdl: priorLevels?.pdl,
    pdc: priorLevels?.pdc,
    pmh: premarket?.pmh,
    pml: premarket?.pml,
    vwap,
    orh: orbHigh,
    orl: orbLow,
    poc: profile?.poc,
    vah: profile?.vah,
    val: profile?.val,
    bars,
    currentPrice: price,
  })

  // ── Criterion 1: Pattern forms at a key level zone ─────────────────────────
  // The pattern candle is bars[-2] — check if any of its extremes touched a zone.
  const patternBar = bars.at(-2)
  const zone       = patternBar ? nearestZoneForBar(patternBar, zones, 0.003) : null
  if (zone) {
    score++
    levelType  = zone.type
    levelPrice = zone.price
    reasons.push(`✓ at ${zone.label}`)
  } else {
    reasons.push(`✗ no key level within 0.3% of pattern candle`)
  }

  // ── Criterion 2: Valid candle pattern detected ─────────────────────────────
  // A benched pattern (losing record, n ≥ 10 — see strategyLoop) is still
  // stamped on the signal so its ledger keeps accumulating, but it earns no
  // score credit here or in criterion 3 until its record recovers.
  const detected = classifyPattern(bars, atrVal)
  const benched  = detected != null && (benchedPatterns?.has(detected.type) ?? false)
  if (detected && !benched) {
    score++
    pattern = detected.type
    reasons.push(`✓ ${detected.type} (${detected.barCount}-bar)`)
  } else if (detected && benched) {
    pattern = detected.type
    reasons.push(`✗ ${detected.type} benched — losing record, no credit until it recovers`)
  } else {
    reasons.push('✗ no valid candle pattern at signal bar')
  }

  // ── Criterion 3: Confirmation candle closes in expected direction ──────────
  if (detected?.confirmed && !benched) {
    score++
    reasons.push('✓ confirmation candle aligned')
  } else if (detected && benched) {
    reasons.push('✗ pattern benched — confirmation credit withheld')
  } else if (detected) {
    reasons.push('✗ confirmation candle did not close in expected direction')
  } else {
    reasons.push('✗ no pattern to confirm')
  }

  // ── Criterion 4: Trade aligns with VWAP bias ──────────────────────────────
  // Exception: reversal at a session extreme (PDH/PDL, ORH/ORL, premarket
  // high/low) is structurally valid even counter-VWAP.
  const vwapAligned =
    (signal.direction === 'long'  && price > vwap) ||
    (signal.direction === 'short' && price < vwap)
  const atExtremeLevel =
    levelType === 'pdl' || levelType === 'pdh' ||
    levelType === 'orl' || levelType === 'orh' ||
    levelType === 'pml' || levelType === 'pmh'
  if (vwapAligned || atExtremeLevel) {
    score++
    const reason = vwapAligned
      ? `✓ ${signal.direction} ${price > vwap ? 'above' : 'below'} VWAP $${vwap.toFixed(2)}`
      : `✓ extreme level reversal (${zone?.label}) — VWAP exception`
    reasons.push(reason)
  } else {
    reasons.push(`✗ counter-VWAP without extreme level context`)
  }

  // ── Criterion 5: R/R ≥ 1.5 ────────────────────────────────────────────────
  if (signal.risk_reward >= 1.5) {
    score++
    reasons.push(`✓ R/R ${signal.risk_reward.toFixed(1)} ≥ 1.5`)
  } else {
    reasons.push(`✗ R/R ${signal.risk_reward.toFixed(1)} < 1.5`)
  }

  return {
    score,
    pattern,
    levelType,
    levelPrice,
    reasons,
    isConfirmed: score >= 4,
  }
}
