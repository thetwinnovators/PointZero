import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { learnedPatternPrior, patternConfidence, patternVerdict, planBEligible, sessionBenchForGroup, sessionOf, sessionVerdict, strategyVerdict, PLAN_B_RULE } from '../strategyLoop.js'

// Strategy rows below are the LIVE ledger as of 2026-07-27 (v4 + v5 summed) —
// the verdicts the loop must deliver on real evidence, not invented cases.

describe('strategyVerdict — abandon what loses, keep what earns', () => {
  it('momentum_breakout retires: PF 0.53 over 27 trades, nothing promoted', () => {
    const v = strategyVerdict({ strategy: 'momentum_breakout', n: 27, grossWins: 82.15, grossLosses: 155.0, promoted: 0 })
    assert.equal(v.verdict, 'retired')
  })

  it('vwap_failure retires: PF 0.28 over 34 trades', () => {
    const v = strategyVerdict({ strategy: 'vwap_failure', n: 34, grossWins: 68.64, grossLosses: 244.83, promoted: 0 })
    assert.equal(v.verdict, 'retired')
  })

  it('pullback_continuation retires once its promoted bucket is gone: PF 0.59 over 118', () => {
    const v = strategyVerdict({ strategy: 'pullback_continuation', n: 118, grossWins: 516.61, grossLosses: 875.98, promoted: 0 })
    assert.equal(v.verdict, 'retired')
  })

  it('failed_breakout_fade stays: a promoted bucket outranks a negative aggregate', () => {
    const v = strategyVerdict({ strategy: 'failed_breakout_fade', n: 632, grossWins: 3684.43, grossLosses: 3672.69, promoted: 1 })
    assert.equal(v.verdict, 'active_proven')
  })

  it('vwap_reclaim stays: PF 1.08 is not a losing record', () => {
    const v = strategyVerdict({ strategy: 'vwap_reclaim', n: 42, grossWins: 86.16, grossLosses: 79.63, promoted: 0 })
    assert.equal(v.verdict, 'active_proving')
  })

  it('orb stays: no evidence is a hold, never a retirement', () => {
    const v = strategyVerdict({ strategy: 'orb', n: 0, grossWins: 0, grossLosses: 0, promoted: 0 })
    assert.equal(v.verdict, 'active_proving')
  })

  it('a losing record below the sample floor keeps proving (n=24 is not a verdict)', () => {
    const v = strategyVerdict({ strategy: 'x', n: 24, grossWins: 10, grossLosses: 100, promoted: 0 })
    assert.equal(v.verdict, 'active_proving')
  })

  it('manual reinstatement overrides a retirement verdict', () => {
    const v = strategyVerdict({ strategy: 'momentum_breakout', n: 27, grossWins: 82.15, grossLosses: 155.0, promoted: 0 }, 'reinstated')
    assert.equal(v.verdict, 'active_proving')
  })
})

describe('patternVerdict — bench proven losers, keep everything else earning', () => {
  it('benches at n ≥ 10 with net R ≤ 0', () => {
    assert.equal(patternVerdict({ pattern: 'hammer', n: 10, wins: 2, netR: -6 }).status, 'benched')
    assert.equal(patternVerdict({ pattern: 'doji',   n: 12, wins: 6, netR: 0 }).status, 'benched')
  })

  it('small samples stay active regardless of record — held, not tossed', () => {
    assert.equal(patternVerdict({ pattern: 'hammer', n: 3, wins: 0, netR: -3 }).status, 'active')
  })

  it('profitable patterns stay active at any sample size', () => {
    assert.equal(patternVerdict({ pattern: 'bearish_engulfing', n: 20, wins: 14, netR: 11.5 }).status, 'active')
  })

  it('the loss count rides along — the ledger shows both sides, not just wins', () => {
    const v = patternVerdict({ pattern: 'hammer', n: 3, wins: 0, losses: 3, netR: -3 })
    assert.equal(v.losses, 3)
  })

  it('the real-vs-shadow slice rides along (live marubozu_bear: 1 real of 5)', () => {
    const v = patternVerdict({
      pattern: 'marubozu_bear', n: 5, wins: 2, losses: 3, netR: 3.55,
      realN: 1, realWins: 1, realLosses: 0, realNetR: 4.549999,
    })
    assert.equal(v.realN, 1)
    assert.equal(v.realWins, 1)
    assert.equal(v.realNetR, 4.55)
  })
})

describe('patternConfidence — sample-weighted, shrunk toward a neutral 50', () => {
  it('no trades = exactly 50: unproven, not distrusted', () => {
    assert.equal(patternConfidence({ pattern: 'orb_x', n: 0, wins: 0, netR: 0 }), 50)
  })

  it('a couple of perfect trades barely move it (n=2 at +1R each → 58)', () => {
    assert.equal(patternConfidence({ pattern: 'x', n: 2, wins: 2, netR: 2 }), 58)
  })

  it('the same expectancy with real volume moves it a lot (n=20 at +0.5R → 67)', () => {
    assert.equal(patternConfidence({ pattern: 'x', n: 20, wins: 14, netR: 10 }), 67)
  })

  it('a proven loser scores low (n=20 at −1R per trade → 17)', () => {
    assert.equal(patternConfidence({ pattern: 'x', n: 20, wins: 2, netR: -20 }), 17)
  })

  it('expectancy beyond ±1R per trade clamps — no runaway scores', () => {
    assert.equal(patternConfidence({ pattern: 'x', n: 20, wins: 20, netR: 80 }),
                 patternConfidence({ pattern: 'x', n: 20, wins: 20, netR: 20 }))
  })

  it('the rolling window is the basis once it holds 10+ (redemption shows up here too)', () => {
    const decayed  = patternConfidence({ pattern: 'x', n: 60, wins: 40, netR: 25 }, { n: 12, netR: -6 })
    const redeemed = patternConfidence({ pattern: 'x', n: 60, wins: 20, netR: -20 }, { n: 12, netR: 6 })
    assert.ok(decayed < 50, `good past, bad recent → below neutral (got ${decayed})`)
    assert.ok(redeemed > 50, `bad past, good recent → above neutral (got ${redeemed})`)
  })

  it('a thin recent window falls back to the all-time record', () => {
    const c = patternConfidence({ pattern: 'x', n: 30, wins: 8, netR: -15 }, { n: 5, netR: 5 })
    assert.ok(c < 50, `all-time loser with 5 recent wins stays below 50 (got ${c})`)
  })

  it('patternVerdict carries the score (live tweezer_bottom row: n=5, −2R → 43)', () => {
    // avgR −0.4 → raw 0.3 → (0.5×10 + 0.3×5) / 15 = 0.4333
    const v = patternVerdict({ pattern: 'tweezer_bottom', n: 5, wins: 1, netR: -2 })
    assert.equal(v.confidence, 43)
  })
})

describe('learned prior — the anchor comes from the ledger, not a constant', () => {
  it('population expectancy is the trade-weighted mean across all patterns', () => {
    const p = learnedPatternPrior([{ n: 10, netR: 5 }, { n: 30, netR: -9 }])
    assert.equal(p, -0.1) // (5 − 9) / 40
  })

  it('no resolved trades anywhere → neutral 0 (score anchors at 50)', () => {
    assert.equal(learnedPatternPrior([]), 0)
    assert.equal(learnedPatternPrior([{ n: 0, netR: 0 }]), 0)
  })

  it('an unproven pattern starts AT the learned baseline, not a fixed 50', () => {
    const zero = { pattern: 'x', n: 0, wins: 0, netR: 0 }
    assert.equal(patternConfidence(zero, undefined, -0.2), 40)
    assert.equal(patternConfidence(zero, undefined,  0.1), 55)
  })

  it('a pattern’s own record separates it from the baseline as evidence grows', () => {
    const prior = -0.2 // losing system overall
    const thin  = patternConfidence({ pattern: 'x', n: 2,  wins: 2,  netR: 2 },  undefined, prior)
    const solid = patternConfidence({ pattern: 'x', n: 40, wins: 28, netR: 20 }, undefined, prior)
    assert.ok(thin < solid, `same expectancy, more evidence → further from baseline (${thin} vs ${solid})`)
    assert.ok(thin > 40 && thin < 55, `two trades stay near the baseline (got ${thin})`)
    assert.equal(solid, 68) // (0.4×10 + 0.75×40) / 50 — real conviction, well clear of the 40 baseline
  })

  it('patternVerdict threads the prior through to the served score', () => {
    const v = patternVerdict({ pattern: 'x', n: 0, wins: 0, netR: 0 }, undefined, -0.2)
    assert.equal(v.confidence, 40)
  })
})

describe('sessionOf — ET session windows (2026-07-27 is EDT, UTC−4)', () => {
  it('maps market hours to their windows', () => {
    assert.equal(sessionOf('2026-07-27T13:45:00Z'), 'open_drive')  //  9:45 ET
    assert.equal(sessionOf('2026-07-27T15:00:00Z'), 'morning')     // 11:00 ET
    assert.equal(sessionOf('2026-07-27T17:00:00Z'), 'lunch')       // 13:00 ET
    assert.equal(sessionOf('2026-07-27T18:30:00Z'), 'afternoon')   // 14:30 ET
    assert.equal(sessionOf('2026-07-27T19:30:00Z'), 'power_hour')  // 15:30 ET
  })

  it('outside the session is off_hours (9:29 ET and 5:00 PM ET)', () => {
    assert.equal(sessionOf('2026-07-27T13:29:00Z'), 'off_hours')
    assert.equal(sessionOf('2026-07-27T21:00:00Z'), 'off_hours')
  })
})

describe('rolling windows — recent results outrank ancient history', () => {
  it('a pattern with a bad past but a good recent window is active (redemption)', () => {
    const v = patternVerdict({ pattern: 'hammer', n: 60, wins: 20, netR: -20 }, { n: 15, netR: 6 })
    assert.equal(v.status, 'active')
    assert.equal(v.recentNetR, 6)
  })

  it('a pattern with a good past but a losing recent window is benched (decay)', () => {
    const v = patternVerdict({ pattern: 'doji', n: 60, wins: 40, netR: 25 }, { n: 12, netR: -3 })
    assert.equal(v.status, 'benched')
  })

  it('a thin recent window falls back to the all-time rule', () => {
    const v = patternVerdict({ pattern: 'hammer', n: 30, wins: 8, netR: -10 }, { n: 5, netR: 2 })
    assert.equal(v.status, 'benched')
  })

  it('sessions: the morning un-benches on a strong last-50 despite −29R lifetime', () => {
    const v = sessionVerdict({ session: 'morning', n: 316, wins: 100, netR: -29 }, { n: 30, netR: 8 })
    assert.equal(v.status, 'active')
  })
})

// Plan B rows below are the LIVE ledger as of 2026-07-31, when the fixed 55%
// gate was found to be measuring the population rather than the pattern:
// the learned prior sat at 34% (system expectancy −0.33R), and the best
// pattern in the book — spinning_top at +1.39R/trade, a maxed raw score —
// scored 53% and could not activate.
describe('planBEligible — the bar moves with the baseline, not against it', () => {
  const BASELINE = 34   // live learned prior, 2026-07-31

  it('spinning_top activates on its own record once it reaches the sample floor', () => {
    const row = patternVerdict({ pattern: 'spinning_top', n: 5, wins: 4, netR: 6.95 }, undefined, -0.328)
    assert.equal(row.confidence >= BASELINE + PLAN_B_RULE.minConfidenceLift, true)
    assert.equal(planBEligible(row, BASELINE), true)
  })

  it('the same record is still short at n=4 — thin samples cannot buy lift', () => {
    const row = patternVerdict({ pattern: 'spinning_top', n: 4, wins: 3, netR: 5.56 }, undefined, -0.328)
    assert.equal(planBEligible(row, BASELINE), false)
  })

  it('a benched pattern never activates, whatever its confidence', () => {
    assert.equal(planBEligible({ confidence: 90, n: 40, netR: 12, status: 'benched' }, BASELINE), false)
  })

  it('a losing net R never activates', () => {
    assert.equal(planBEligible({ confidence: 80, n: 30, netR: -0.5, status: 'active' }, BASELINE), false)
  })

  it('a merely average pattern stays out — it must BEAT the baseline by the margin', () => {
    assert.equal(planBEligible({ confidence: BASELINE + 3, n: 20, netR: 1, status: 'active' }, BASELINE), false)
  })

  it('the bar tracks the population: a qualifying pattern survives a falling baseline', () => {
    const row = { confidence: 50, n: 12, netR: 4, status: 'active' as const }
    assert.equal(planBEligible(row, 34), true)   // system losing — best pattern still gets its shot
    assert.equal(planBEligible(row, 50), false)  // system thriving — 50% is now merely average
  })

  it('more evidence earns the same lift at a calmer per-trade edge', () => {
    // +0.30R over 20 trades clears; the identical edge over 5 does not.
    const many = patternVerdict({ pattern: 'doji', n: 20, wins: 12, netR: 6 }, undefined, -0.328)
    const few  = patternVerdict({ pattern: 'doji', n: 5,  wins: 3,  netR: 1.5 }, undefined, -0.328)
    assert.equal(planBEligible(many, BASELINE), true)
    assert.equal(planBEligible(few,  BASELINE), false)
  })
})

describe('sessionBenchForGroup — the clock rule at asset-group granularity', () => {
  // Live ledger 2026-07-29: the composite "morning" window was benched by
  // retired-era symbols, while morning|us_index sits at +24.19R over 40.
  it('a winning group cell overrides its benched window (morning index reopens)', () => {
    assert.equal(sessionBenchForGroup({ n: 40, netR: 24.19 }, { n: 30, netR: 16.04 }, true), 'active')
  })

  it('a losing group cell is benched even in an active window (power-hour index stays out)', () => {
    assert.equal(sessionBenchForGroup({ n: 17, netR: -37.48 }, { n: 17, netR: -37.48 }, false), 'benched')
  })

  it('a thin cell inherits the window verdict, both directions (oil n=3)', () => {
    assert.equal(sessionBenchForGroup({ n: 3, netR: 3.65 }, { n: 3, netR: 3.65 }, true),  'benched')
    assert.equal(sessionBenchForGroup({ n: 3, netR: 3.65 }, { n: 3, netR: 3.65 }, false), 'active')
    assert.equal(sessionBenchForGroup(undefined, undefined, true), 'benched')
  })

  it('the rolling window outranks ancient cell history once it holds 15+', () => {
    // Lifetime positive but the recent 20 are bleeding → benched.
    assert.equal(sessionBenchForGroup({ n: 60, netR: 10 }, { n: 20, netR: -6 }, false), 'benched')
    // Lifetime negative but the recent 20 recovered → active (redemption).
    assert.equal(sessionBenchForGroup({ n: 60, netR: -10 }, { n: 20, netR: 6 }, true), 'active')
  })
})

describe('sessionVerdict — losing hours get benched, capital only', () => {
  it('benches at n ≥ 15 with net R ≤ 0', () => {
    assert.equal(sessionVerdict({ session: 'lunch', n: 15, wins: 4, netR: -5 }).status, 'benched')
    assert.equal(sessionVerdict({ session: 'lunch', n: 20, wins: 8, netR: 0 }).status, 'benched')
  })

  it('small samples and profitable windows stay active', () => {
    assert.equal(sessionVerdict({ session: 'lunch', n: 14, wins: 2, netR: -8 }).status, 'active')
    assert.equal(sessionVerdict({ session: 'open_drive', n: 40, wins: 22, netR: 12 }).status, 'active')
  })
})
