import type { SetupType, Regime, AutopilotTier, SymbolBucket } from './types.js'
import type { ScorecardEntry } from './validationScorecard.js'

// v4 (dollar-expectancy) thresholds
const LTD = { minSample: 20, minExpectancy: 0.10, maxDrawdownPct: 0.15 }
const FULL = { minSample: 50, minExpectancy: 0.15, maxDrawdownPct: 0.12, minPF: 1.3 }
// v5 (R-multiple) thresholds — mirrors validationScorecard.ts
// Kept in step with validationScorecard.ts — see the derivation there. 5R
// rejected 96% of ordinary 50-trade windows for this system's win-rate profile.
const LTD_V5  = { minSample: 20, minExpectancyR: 0.05, maxDDR: 14 }
const FULL_V5 = { minSample: 50, minExpectancyR: 0.10, maxDDR: 11, minPF: 1.3 }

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

/** The whole system's measured edge — see ValidationScorecard.getAggregateEdge. */
export interface AggregateEdge {
  samples: number
  meanR: number
  tStat: number
  qualifies: boolean
  minSample: number
}

/** A lane's record is only asked to DISQUALIFY. Proving a single lane good
 *  takes ~933 trades at this system's signal-to-noise; proving one bad takes
 *  far fewer, so that is the question the per-lane gates are given. */
export type LaneDisqualifier = (entry: ScorecardEntry) => string | null

/** Classify a symbol into its scorecard bucket. */
export function symbolBucket(symbol: string): SymbolBucket {
  if (['SPY', 'QQQ', 'IWM', 'DIA'].includes(symbol))                         return 'etf'
  if (['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA'].includes(symbol))    return 'mega_cap'
  if (['AMD', 'TSLA', 'GME', 'AMC', 'MARA', 'COIN', 'SOFI'].includes(symbol)) return 'high_beta'
  return 'other'
}

/**
 * Instruments approved for autopilot execution.
 * Covers: major S&P 500 / NASDAQ / Dow ETFs, gold ETFs, oil ETFs, and
 * spot-bitcoin ETFs. Equities only — the data stream and execution path are
 * equity-only, so a crypto pair (the old BTCUSD entry) could never receive a
 * tick, never fire a rule, and never trade. Bitcoin exposure comes via the
 * equity-listed BTC ETFs below. "Until further notice" gate — expand when
 * scope widens.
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
])

export function isApprovedSymbol(symbol: string): boolean {
  return APPROVED_SYMBOLS.has(symbol)
}

/** Correlated-exposure groups — at most ONE real position per group at a
 *  time. Three index-ETF shorts opened the same bar on 2026-07-24 were a
 *  single macro bet at 3× size (60% gross exposure carried into a weekend
 *  gap). Shadows are exempt: correlation risk is capital-only, and the
 *  scorecard still wants every bucket's rep. */
const CORRELATION_GROUPS: Record<string, readonly string[]> = {
  us_index: ['SPY', 'VOO', 'IVV', 'QQQ', 'QQQM', 'IWM', 'DIA'],
  gold:     ['GLD', 'IAU', 'GLDM'],
  oil:      ['USO', 'UCO'],
  bitcoin:  ['IBIT', 'FBTC', 'BITB', 'ARKB'],
}

export function correlationGroup(symbol: string): string | null {
  for (const [group, syms] of Object.entries(CORRELATION_GROUPS)) {
    if (syms.includes(symbol)) return group
  }
  return null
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
  aggregate?: AggregateEdge,
  isLaneDisqualified?: LaneDisqualifier,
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

  if (entry?.status === 'disabled') {
    return { tier: 'disabled', sizeMultiplier: 0, reason: 'Scorecard manually disabled' }
  }

  // ── Aggregate-first promotion ────────────────────────────────────────────
  //
  // The ladder used to demand each lane prove itself before placing anything.
  // At this system's signal-to-noise — sd 1.594R against a mean of 0.052R —
  // that needs about 933 trades in ONE lane, and at the 20-trade sample it
  // actually asked for, an average lane passed 48% of the time. So the gate was
  // deciding by coin flip while reading as evidence, and in practice nothing
  // was ever promoted at all.
  //
  // The system-wide record is a different quantity: enough trades for the mean
  // to carry information. So permission now starts from the aggregate, and a
  // lane's own record can only take it away. Full size still has to be earned
  // lane by lane — this changes what it takes to START, not what it takes to
  // size up.
  if (aggregate?.qualifies) {
    const disqualified = entry && isLaneDisqualified ? isLaneDisqualified(entry) : null
    if (disqualified) {
      return { tier: 'shadow', sizeMultiplier: 0, reason: disqualified }
    }
    // A lane may still earn FULL on its own record — checked below.
    if (!entry || entry.sample_size === 0) {
      return {
        tier: 'limited',
        sizeMultiplier: 0.35,
        reason: `System edge established (${aggregate.samples} trades, t=${aggregate.tStat}); lane unproven — limited size`,
      }
    }
  } else if (!entry || entry.sample_size === 0) {
    return {
      tier: 'shadow',
      sizeMultiplier: 0,
      reason: aggregate
        ? `System edge not yet established (${aggregate.samples}/${aggregate.minSample} trades) — shadow`
        : 'No scorecard data — shadow default',
    }
  }

  // v5 rows gate on R-multiple expectancy and cumulative-R drawdown; v4 rows on
  // the legacy dollar thresholds. The scorecard hands us v5 once a bucket has a
  // meaningful R sample, else v4 — so promotions carry through the cutover.
  if (entry.version === 'v5') {
    if (
      entry.sample_size     >= FULL_V5.minSample &&
      entry.expectancy_r    >= FULL_V5.minExpectancyR &&
      entry.max_dd_r        <= FULL_V5.maxDDR &&
      entry.profit_factor_r >= FULL_V5.minPF &&
      entry.status          === 'full'
    ) {
      return { tier: 'full', sizeMultiplier: 1.0, reason: 'Passed Full thresholds (R)' }
    }
    if (
      entry.sample_size  >= LTD_V5.minSample &&
      entry.expectancy_r >= LTD_V5.minExpectancyR &&
      entry.max_dd_r     <= LTD_V5.maxDDR
    ) {
      return { tier: 'limited', sizeMultiplier: 0.35, reason: 'Passed Limited thresholds (R)' }
    }
    // Not yet good enough for FULL. With the aggregate established and no
    // disqualifier above, the lane still trades at limited size — that is the
    // point of promoting on the aggregate.
    if (aggregate?.qualifies) {
      return {
        tier: 'limited',
        sizeMultiplier: 0.35,
        reason: `System edge established; lane not disqualified (${entry.expectancy_r.toFixed(3)}R over ${entry.sample_size}) — limited size`,
      }
    }
    return {
      tier: 'shadow',
      sizeMultiplier: 0,
      reason: entry.sample_size < LTD_V5.minSample
        ? `Insufficient sample (${entry.sample_size}/${LTD_V5.minSample})`
        : `Below R-expectancy threshold (${entry.expectancy_r.toFixed(3)} < ${LTD_V5.minExpectancyR})`,
    }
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
