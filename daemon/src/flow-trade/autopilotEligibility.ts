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
 * Instruments approved for autopilot execution.
 * Covers: major S&P 500 / NASDAQ / Dow ETFs, gold ETFs, oil ETFs,
 * spot-bitcoin ETFs, and the Alpaca crypto symbol for BTC.
 * "Until further notice" gate — expand when scope widens.
 */
const APPROVED_SYMBOLS = new Set([
  // S&P 500
  'SPY', 'VOO', 'IVV',
  // NASDAQ 100
  'QQQ', 'QQQM',
  // Russell 2000 / Dow
  'IWM', 'DIA',
  // Gold
  'GLD', 'IAU', 'GLDM',
  // Oil
  'USO', 'UCO',
  // Bitcoin ETFs (equity-listed)
  'IBIT', 'FBTC', 'BITB', 'ARKB',
  // Bitcoin crypto (Alpaca crypto API)
  'BTCUSD',
])

export function isApprovedSymbol(symbol: string): boolean {
  return APPROVED_SYMBOLS.has(symbol)
}

/**
 * Returns the autopilot eligibility tier for a specific strategy-symbol-regime combination.
 *
 * Tier ladder: disabled → shadow → limited → full
 * Each tier gates whether an order is placed and at what size fraction.
 *
 * Sim and live both go through the same ladder. The old sim bypass let every
 * signal trade at full size on paper regardless of scorecard, defeating the
 * entire prove-first validation. Now the scorecard gates paper trades too.
 */
export function checkAutopilotEligibility(
  _strategy: SetupType,
  _symbol: string,
  regime: Regime,
  entry: ScorecardEntry | null,
  gates: AccountGates,
  environment: 'sim' | 'live' = 'live',
): EligibilityResult {
  // Account-level hard gates apply in every environment.
  if (gates.dailyLossBlocked || gates.consecLossBlocked) {
    return { tier: 'disabled', sizeMultiplier: 0, reason: 'Account-level halt active' }
  }

  // News-distorted tape is no-trade in all environments — erratic gap-driven
  // action that no strategy is designed for.
  if (regime === 'news_distorted') {
    return { tier: 'shadow', sizeMultiplier: 0, reason: `Regime ${regime} — autopilot suppressed` }
  }

  // Both sim and live go through the same prove-first validation ladder.
  // The old sim bypass (always full, sizeMultiplier 1.0) let every signal
  // trade at full size regardless of scorecard, which is why the paper
  // account kept losing — bad strategies were never gated out.
  // Live: prove-first validation ladder protects real capital.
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
