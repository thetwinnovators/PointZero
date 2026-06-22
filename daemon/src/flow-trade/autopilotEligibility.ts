import type { SetupType, Regime, AutopilotTier, SymbolBucket } from './types.js'
import type { ScorecardEntry } from './validationScorecard.js'

// Shadow → Limited thresholds
const LTD = { minSample: 20, minExpectancy: 0.10, maxDrawdownPct: 0.15 }
// Limited → Full thresholds
const FULL = { minSample: 50, minExpectancy: 0.15, maxDrawdownPct: 0.12, minPF: 1.3 }

export interface EligibilityResult {
  tier: AutopilotTier
  /** 0 = don't place; 0.35 = limited; 1.0 = full */
  sizeMultiplier: number
  reason: string
}

export interface AccountGates {
  dailyLossBlocked: boolean
  consecLossBlocked: boolean
}

/** Classify a symbol into its scorecard bucket. */
export function symbolBucket(symbol: string): SymbolBucket {
  if (['SPY', 'QQQ', 'IWM', 'DIA'].includes(symbol))                         return 'etf'
  if (['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA'].includes(symbol))    return 'mega_cap'
  if (['AMD', 'TSLA', 'GME', 'AMC', 'MARA', 'COIN', 'SOFI'].includes(symbol)) return 'high_beta'
  return 'other'
}

/**
 * Returns the autopilot eligibility tier for a specific strategy-symbol-regime combination.
 *
 * Tier ladder: disabled → shadow → limited → full
 * Each tier gates whether an order is placed and at what size fraction.
 */
export function checkAutopilotEligibility(
  _strategy: SetupType,
  _symbol: string,
  regime: Regime,
  entry: ScorecardEntry | null,
  gates: AccountGates,
  _environment: 'sim' | 'live' = 'live',
): EligibilityResult {
  // Account-level hard gates always win.
  if (gates.dailyLossBlocked || gates.consecLossBlocked) {
    return { tier: 'disabled', sizeMultiplier: 0, reason: 'Account-level halt active' }
  }

  // Prove-first: paper (sim) is gated by the SAME validation ladder as live.
  // Autopilot only auto-places once a strategy-symbol-regime has a proven track
  // record; unproven setups stay shadow (size 0). This stops paper autopilot
  // from trading every signal at full size with no demonstrated edge.
  // (_environment is retained for callers / future sim-specific policy but no
  // longer relaxes the gate.)

  // News-distorted tape is genuinely no-trade — erratic, gap-driven, no strategy
  // is designed for it. Chop is deliberately NOT vetoed here: the scanner emits
  // the failed-breakout fade *because* the tape is choppy, so we trust its
  // regime selection and let the validation ladder below gate placement (an
  // unproven chop fade stays shadow; a proven one trades).
  if (regime === 'news_distorted') {
    return { tier: 'shadow', sizeMultiplier: 0, reason: `Regime ${regime} — autopilot suppressed` }
  }

  // Require a validated track record.
  // No scorecard entry yet → shadow (new combination)
  if (!entry || entry.sample_size === 0) {
    return { tier: 'shadow', sizeMultiplier: 0, reason: 'No scorecard data — shadow default' }
  }

  if (entry.status === 'disabled') {
    return { tier: 'disabled', sizeMultiplier: 0, reason: 'Scorecard manually disabled' }
  }

  const ddPct = entry.gross_losses > 0 ? entry.max_drawdown / entry.gross_losses : 0

  if (
    entry.sample_size   >= FULL.minSample &&
    entry.expectancy    >= FULL.minExpectancy &&
    ddPct               <= FULL.maxDrawdownPct &&
    entry.profit_factor >= FULL.minPF &&
    entry.status        === 'full'
  ) {
    return { tier: 'full', sizeMultiplier: 1.0, reason: 'Passed Full thresholds' }
  }

  if (
    entry.sample_size >= LTD.minSample &&
    entry.expectancy  >= LTD.minExpectancy &&
    ddPct             <= LTD.maxDrawdownPct
  ) {
    return { tier: 'limited', sizeMultiplier: 0.35, reason: 'Passed Limited thresholds' }
  }

  return {
    tier: 'shadow',
    sizeMultiplier: 0,
    reason: entry.sample_size < LTD.minSample
      ? `Insufficient sample (${entry.sample_size}/${LTD.minSample})`
      : `Below expectancy threshold (${entry.expectancy.toFixed(3)} < ${LTD.minExpectancy})`,
  }
}
