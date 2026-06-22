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
  environment: 'sim' | 'live' = 'live',
): EligibilityResult {
  // Account-level hard gates always win, in every environment.
  if (gates.dailyLossBlocked || gates.consecLossBlocked) {
    return { tier: 'disabled', sizeMultiplier: 0, reason: 'Account-level halt active' }
  }

  // Paper (sim): trust the scanner's per-regime allow-list. The scanner only emits
  // a setup when its strategy is valid for the current regime (e.g. the failed-
  // breakout fade is *designed* for chop/reversion tape), so a second regime veto
  // here just blocks setups the scanner already approved. Autopilot places at full
  // size; account hard-gates above still apply. The Shadow→Limited→Full ladder and
  // the no-trade-regime veto below gate LIVE (real-money) only.
  if (environment === 'sim') {
    return { tier: 'full', sizeMultiplier: 1.0, reason: 'Paper (sim) — autopilot active' }
  }

  // ── Live: stricter than paper ───────────────────────────────────────────────
  // No-trade tape states never auto-place real money.
  if (regime === 'news_distorted' || regime === 'no_trade_chop') {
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
