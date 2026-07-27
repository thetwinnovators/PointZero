import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { classifyPattern, DETECTABLE_PATTERNS } from '../candlePatternEngine.js'
import type { Bar } from '../indicators.js'

// Bars are [p3, p2, p1, confirmation]; ATR fixed at 1.0. Each fixture is
// engineered so no earlier-priority branch catches it first.

const ATR = 1.0
let ts = 1_700_000_000_000
const bar = (o: number, h: number, l: number, c: number): Bar =>
  ({ symbol: 'TEST', open: o, high: h, low: l, close: c, volume: 10_000, timestamp: (ts += 60_000) })
const FILLER = bar(100, 100.6, 99.4, 100.1) // small body — never starts a 3-candle pattern

describe('candlePatternEngine — new two-candle patterns', () => {
  it('bullish kicker: bearish candle, then a strong bull opening above its open', () => {
    const r = classifyPattern([FILLER, bar(100, 100.2, 98.3, 98.5), bar(100.3, 102.1, 100.2, 102), bar(102, 102.6, 101.8, 102.4)], ATR)
    assert.equal(r?.type, 'bullish_kicker')
    assert.equal(r?.confirmed, true)
  })

  it('bearish kicker: bullish candle, then a strong bear opening below its open', () => {
    const r = classifyPattern([FILLER, bar(100, 101.7, 99.8, 101.5), bar(99.7, 99.8, 98, 98.2), bar(98.2, 98.3, 97.7, 97.9)], ATR)
    assert.equal(r?.type, 'bearish_kicker')
  })

  it('piercing line: opens at/below the prior close, closes above the body midpoint', () => {
    const r = classifyPattern([FILLER, bar(100, 100.5, 97.5, 98), bar(97.8, 99.4, 97.6, 99.2), bar(99.2, 99.7, 99.1, 99.5)], ATR)
    assert.equal(r?.type, 'piercing_line')
    assert.equal(r?.isBullish, true)
  })

  it('dark cloud cover: opens at/above the prior close, closes below the midpoint', () => {
    const r = classifyPattern([FILLER, bar(98, 100.4, 97.6, 100), bar(100.2, 100.4, 98.5, 98.7), bar(98.7, 98.8, 98.2, 98.4)], ATR)
    assert.equal(r?.type, 'dark_cloud_cover')
    assert.equal(r?.isBullish, false)
  })

  it('bullish harami: small body held inside a large bearish body', () => {
    const r = classifyPattern([FILLER, bar(100, 100.4, 96.8, 97), bar(97.8, 98.6, 97.6, 98.4), bar(98.4, 99, 98.3, 98.8)], ATR)
    assert.equal(r?.type, 'bullish_harami')
  })

  it('bearish harami: small body held inside a large bullish body', () => {
    const r = classifyPattern([FILLER, bar(97, 100.2, 96.8, 100), bar(98.5, 98.9, 98, 98.1), bar(98.1, 98.2, 97.7, 97.8)], ATR)
    assert.equal(r?.type, 'bearish_harami')
  })

  it('matching low: two bearish closes at the same level (support held twice)', () => {
    const r = classifyPattern([FILLER, bar(98.5, 98.6, 96.95, 97), bar(98.4, 98.5, 96.7, 97.005), bar(97.1, 97.6, 97, 97.5)], ATR)
    assert.equal(r?.type, 'matching_low')
    assert.equal(r?.isBullish, true)
  })

  it('matching high: two bullish closes at the same level (resistance held twice)', () => {
    const r = classifyPattern([FILLER, bar(96.5, 98.05, 96.4, 98), bar(96.6, 98.1, 96.5, 97.995), bar(97.9, 98, 97.4, 97.5)], ATR)
    assert.equal(r?.type, 'matching_high')
    assert.equal(r?.isBullish, false)
  })

  it('regression: a hammer still classifies as a hammer', () => {
    const r = classifyPattern([FILLER, bar(99.9, 100.1, 99.7, 100), bar(100, 100.07, 99, 100.06), bar(100.06, 100.5, 100, 100.4)], ATR)
    assert.equal(r?.type, 'hammer')
  })

  it('the detectable-pattern catalog covers every emittable type', () => {
    assert.equal(DETECTABLE_PATTERNS.length, 23)
    for (const t of ['bullish_kicker', 'dark_cloud_cover', 'matching_high', 'bullish_harami']) {
      assert.ok(DETECTABLE_PATTERNS.includes(t as any), `${t} missing from catalog`)
    }
  })
})
