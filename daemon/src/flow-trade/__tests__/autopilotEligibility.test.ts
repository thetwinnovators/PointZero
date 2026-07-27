import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { checkAutopilotEligibility, correlationGroup, symbolBucket } from '../autopilotEligibility.js'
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
    total_r: 0,
    gross_win_r: 0,
    gross_loss_r: 0,
    peak_r: 0,
    max_dd_r: 0,
    expectancy: 0,
    profit_factor: 0,
    expectancy_r: 0,
    profit_factor_r: 0,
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
  it('regime "news_distorted" → shadow size 0 even with a strong scorecard', () => {
    // News-distorted is genuinely no-trade — the regime veto wins over any record.
    const strong = entry({
      sample_size: 100, expectancy: 0.5, profit_factor: 2.0,
      gross_losses: 100, max_drawdown: 1, status: 'full',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'news_distorted', strong, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('regime "no_trade_chop" is NOT vetoed — a validated bucket trades (scanner owns the regime call)', () => {
    // The failed-breakout fade is designed for chop; we trust the scanner and
    // gate on the validation ladder, not a blanket regime veto.
    const strong = entry({
      sample_size: 100, expectancy: 0.5, profit_factor: 2.0,
      gross_losses: 100, max_drawdown: 1, status: 'full',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'no_trade_chop', strong, OK_GATES)
    assert.equal(res.tier, 'full')
    assert.equal(res.sizeMultiplier, 1.0)
  })

  it('regime "no_trade_chop" with no record → shadow (the ladder gates it, not the regime)', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'no_trade_chop', null, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })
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

describe('sim environment — same prove-first ladder as live (bypass removed)', () => {
  it('sim with no scorecard history → shadow (the ladder gates paper too)', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES, 'sim')
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('sim chop with no record → shadow (ladder gates it, not the regime)', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'no_trade_chop', null, OK_GATES, 'sim')
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('sim still honors account hard gates', () => {
    const res = checkAutopilotEligibility(
      STRATEGY, SYMBOL, 'trend_expansion', null,
      { dailyLossBlocked: true, consecLossBlocked: false }, 'sim',
    )
    assert.equal(res.tier, 'disabled')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('sim still suppresses news_distorted', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'news_distorted', null, OK_GATES, 'sim')
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('live with no scorecard → shadow (prove-first protects real capital)', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES, 'live')
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('live still suppresses news_distorted regardless of scorecard strength', () => {
    const strong = entry({ sample_size: 100, expectancy: 0.5, profit_factor: 2, gross_losses: 100, max_drawdown: 1, status: 'full' })
    const nd = checkAutopilotEligibility(STRATEGY, SYMBOL, 'news_distorted', strong, OK_GATES, 'live')
    assert.equal(nd.tier, 'shadow')
    assert.equal(nd.sizeMultiplier, 0)
  })

  it('default env (no arg) falls through to live prove-first', () => {
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', null, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })
})

describe('checkAutopilotEligibility v5 (R-multiple) thresholds', () => {
  it('v5 entry meeting Full-R thresholds (incl. status==="full") → full', () => {
    // FULL_V5: sample>=50, expectancy_r>=0.10, max_dd_r<=4, PF_r>=1.3.
    const full = entry({
      version: 'v5', sample_size: 60, expectancy_r: 0.15,
      profit_factor_r: 1.6, max_dd_r: 3, status: 'full',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', full, OK_GATES)
    assert.equal(res.tier, 'full')
    assert.equal(res.sizeMultiplier, 1.0)
  })

  it('v5 entry meeting only Limited-R thresholds → limited 0.35', () => {
    // LTD_V5: sample>=20, expectancy_r>=0.05, max_dd_r<=5.
    const ltd = entry({
      version: 'v5', sample_size: 25, expectancy_r: 0.07,
      profit_factor_r: 1.1, max_dd_r: 4.5, status: 'limited',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', ltd, OK_GATES)
    assert.equal(res.tier, 'limited')
    assert.equal(res.sizeMultiplier, 0.35)
  })

  it('v5 entry with excessive cumulative-R drawdown stays shadow', () => {
    const risky = entry({
      version: 'v5', sample_size: 30, expectancy_r: 0.20,
      profit_factor_r: 1.4, max_dd_r: 6, status: 'shadow',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', risky, OK_GATES)
    assert.equal(res.tier, 'shadow')
    assert.equal(res.sizeMultiplier, 0)
  })

  it('v4 entry is still judged on dollar thresholds (no-cliff fallback)', () => {
    const v4 = entry({
      sample_size: 25, expectancy: 0.12, profit_factor: 1.1,
      gross_losses: 100, max_drawdown: 10, status: 'limited',
    })
    const res = checkAutopilotEligibility(STRATEGY, SYMBOL, 'trend_expansion', v4, OK_GATES)
    assert.equal(res.tier, 'limited')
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

describe('correlationGroup — one macro bet per group', () => {
  it('maps every index ETF to us_index (the 2026-07-24 triple-short trio included)', () => {
    for (const sym of ['SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'IVV', 'QQQM']) {
      assert.equal(correlationGroup(sym), 'us_index')
    }
  })

  it('maps commodity and bitcoin ETFs to their groups', () => {
    assert.equal(correlationGroup('IAU'),  'gold')
    assert.equal(correlationGroup('UCO'),  'oil')
    assert.equal(correlationGroup('ARKB'), 'bitcoin')
  })

  it('ungrouped symbols return null (no cap applies)', () => {
    assert.equal(correlationGroup('AAPL'), null)
    assert.equal(correlationGroup('TSLA'), null)
  })
})
