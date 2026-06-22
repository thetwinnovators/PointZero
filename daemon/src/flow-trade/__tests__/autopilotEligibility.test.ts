import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { checkAutopilotEligibility, symbolBucket } from '../autopilotEligibility.js'
import type { AccountGates } from '../autopilotEligibility.js'
import type { ScorecardEntry } from '../validationScorecard.js'
import type { SetupType, Regime } from '../types.js'

const STRATEGY: SetupType = 'momentum_breakout'
const SYMBOL = 'AAPL'
const OK_GATES: AccountGates = { dailyLossBlocked: false, consecLossBlocked: false }

// Build a ScorecardEntry inline. expectancy & profit_factor are fields on the
// object (normally SQL-computed), so callers set them directly here.
function entry(overrides: Partial<ScorecardEntry> = {}): ScorecardEntry {
  return {
    strategy: STRATEGY,
    symbol_bucket: 'mega_cap',
    regime: 'trend_expansion',
    version: 'v4',
    sample_size: 0,
    wins: 0,
    losses: 0,
    total_pnl: 0,
    gross_wins: 0,
    gross_losses: 0,
    max_drawdown: 0,
    status: 'shadow',
    updated_at: new Date().toISOString(),
    expectancy: 0,
    profit_factor: 0,
    ...overrides,
  }
}

describe('checkAutopilotEligibility account gates', () => {
  it('dailyLossBlocked forces tier "disabled" with sizeMultiplier 0', () => {
    const res = checkAutopilotEligibility(
      STRATEGY, SYMBOL, 'trend_expansion', entry({ sample_size: 100 }),
      { dailyLossBlocked: true, consecLossBlocked: false },
    )
    assert.equal(res.tier, 'disabled')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('consecLossBlocked forces tier "disabled" with sizeMultiplier 0', () => {
    const res = checkAutopilotEligibility(
      STRATEGY, SYMBOL, 'trend_expansion', entry({ sample_size: 100 }),
      { dailyLossBlocked: false, consecLossBlocked: true },
    )
    assert.equal(res.tier, 'disabled')
    assert.equal(res.sizeMultiplier, 0)
  })
})

describe('checkAutopilotEligibility regime suppression', () => {
  for (const regime of ['news_distorted', 'no_trade_chop'] as Regime[]) {
    it(`regime "${regime}" → shadow size 0 even with a strong scorecard`, () => {
      // A scorecard that would otherwise pass Full — regime still wins.
      const strong = entry({
        sample_size: 100, expectancy: 0.5, profit_factor: 2.0,
        gross_losses: 100, max_drawdown: 1, status: 'full',
      })
      const res = checkAutopilotEligibility(STRATEGY, SYMBOL, regime, strong, OK_GATES)
      assert.equal(res.tier, 'shadow')
      assert.equal(res.sizeMultiplier, 0)
    })
  }
})

describe('checkAutopilotEligibility no/zero-sample data', () => {
  it('null entry → shadow size 0', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('zero-sample entry → shadow size 0', () => {
    const res = checkAutopilotEligibility(
      STRATEGY, SYMBOL, 'trend_expansion', entry({ sample_size: 0 }), OK_GATES,
    )
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })
})

describe('checkAutopilotEligibility tier thresholds', () => {
  it('entry meeting Full thresholds (incl. status==="full") → full size 1.0', () => {
    // FULL: sample>=50, expectancy>=0.15, ddPct<=0.12, PF>=1.3, status==='full'.
    // ddPct = max_drawdown / gross_losses = 1 / 100 = 0.01 (<= 0.12).
    const full = entry({
      sample_size: 60,
      expectancy: 0.20,
      profit_factor: 1.5,
      gross_losses: 100,
      max_drawdown: 1,
      status: 'full',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', full, OK_GATES)
    assert.equal(res.tier, 'full')
    assert.equal(res.sizeMultiplier, 1.0)
  })

  it('meeting Full metrics but status!=="full" falls back to limited', () => {
    // Identical metrics to the Full case but status='limited' fails the
    // status==='full' gate, so it drops to the Limited tier.
    const e = entry({
      sample_size: 60,
      expectancy: 0.20,
      profit_factor: 1.5,
      gross_losses: 100,
      max_drawdown: 1,
      status: 'limited',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', e, OK_GATES)
    assert.equal(res.tier, 'limited')
    assert.equal(res.sizeMultiplier, 0.35)
  })

  it('entry meeting only Limited thresholds → limited size 0.35', () => {
    // LTD: sample>=20, expectancy>=0.10, ddPct<=0.15. Below FULL sample (50).
    // ddPct = 10 / 100 = 0.10 (<= 0.15).
    const ltd = entry({
      sample_size: 25,
      expectancy: 0.12,
      profit_factor: 1.1,
      gross_losses: 100,
      max_drawdown: 10,
      status: 'limited',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', ltd, OK_GATES)
    assert.equal(res.tier, 'limited')
    assert.equal(res.sizeMultiplier, 0.35)
  })
})

describe('paper (sim) bypass', () => {
  it('sim with no scorecard history still trades at full size', () => {
    // In live this exact case → shadow/0 (no validated history). In sim it places.
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES, 'sim')
    assert.equal(res.tier, 'full')
    assert.equal(res.sizeMultiplier, 1.0)
  })

  it('sim still honors account hard gates', () => {
    const res = checkAutopilotEligibility(
      STRATEGY, SYMBOL, 'trend_expansion', null,
      { dailyLossBlocked: true, consecLossBlocked: false }, 'sim',
    )
    assert.equal(res.tier, 'disabled')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('sim trusts the scanner allow-list — trades even in no_trade_chop (the fade regime)', () => {
    // The scanner only emits a setup when its strategy is valid for the regime,
    // so sim does not re-veto on regime. Live still does (next test).
    const chop = checkAutopilotEligibility(STRATEGY, SYMBOL, 'no_trade_chop', null, OK_GATES, 'sim')
    assert.equal(chop.tier, 'full')
    assert.equal(chop.sizeMultiplier, 1.0)
  })

  it('live still suppresses no-trade regimes regardless of scorecard strength', () => {
    const strong = entry({ sample_size: 100, expectancy: 0.5, profit_factor: 2, gross_losses: 100, max_drawdown: 1, status: 'full' })
    const chop = checkAutopilotEligibility(STRATEGY, SYMBOL, 'no_trade_chop', strong, OK_GATES, 'live')
    assert.equal(chop.tier, 'shadow')
    assert.equal(chop.sizeMultiplier, 0)
  })

  it('live default (no env arg) still gates on validation', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })
})

describe('symbolBucket', () => {
  it('maps representative symbols to their buckets', () => {
    assert.equal(symbolBucket('SPY'), 'etf')
    assert.equal(symbolBucket('AAPL'), 'mega_cap')
    assert.equal(symbolBucket('TSLA'), 'high_beta')
    assert.equal(symbolBucket('RANDOMTICKER'), 'other')
  })
})
