import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { patternVerdict, sessionOf, sessionVerdict, strategyVerdict } from '../strategyLoop.js'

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
