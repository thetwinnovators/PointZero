import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { patternVerdict, strategyVerdict } from '../strategyLoop.js'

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
