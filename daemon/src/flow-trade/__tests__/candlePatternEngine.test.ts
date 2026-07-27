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

  it('dragonfly doji: all lower wick — sellers rejected, reads bullish', () => {
    const r = classifyPattern([FILLER, bar(99.8, 100.3, 99.5, 100), bar(100.02, 100.06, 99, 100.04), bar(100.04, 100.5, 100, 100.4)], ATR)
    assert.equal(r?.type, 'dragonfly_doji')
    assert.equal(r?.isBullish, true)
  })

  it('gravestone doji: all upper wick — buyers rejected, reads bearish', () => {
    const r = classifyPattern([FILLER, bar(101.2, 101.5, 100.9, 101.05), bar(100.98, 102, 100.96, 101), bar(100.9, 101, 100.6, 100.7)], ATR)
    assert.equal(r?.type, 'gravestone_doji')
    assert.equal(r?.isBullish, false)
  })

  it('a balanced-wick doji still classifies as plain doji', () => {
    const r = classifyPattern([FILLER, bar(99.8, 100.3, 99.5, 100), bar(100, 100.5, 99.45, 100.02), bar(100.02, 100.4, 100, 100.3)], ATR)
    assert.equal(r?.type, 'doji')
  })

  it('the detectable-pattern catalog covers every emittable type', () => {
    assert.equal(DETECTABLE_PATTERNS.length, 35)
    for (const t of ['bullish_kicker', 'dark_cloud_cover', 'matching_high', 'bullish_harami',
                     'hanging_man', 'inverted_hammer', 'spinning_top', 'three_inside_up',
                     'three_outside_down', 'on_neck', 'in_neck', 'stick_sandwich']) {
      assert.ok(DETECTABLE_PATTERNS.includes(t as any), `${t} missing from catalog`)
    }
  })
})

describe('candlePatternEngine — trend-context and second-tranche patterns', () => {
  it('hanging man: hammer shape AFTER an up-move reads bearish', () => {
    const r = classifyPattern([
      bar(96, 96.5, 95.5, 96.2), bar(96.2, 97, 96, 96.8), bar(96.8, 97.5, 96.6, 97.3),
      bar(97.3, 98, 97.1, 97.8),
      bar(98.5, 98.57, 97.5, 98.56),         // hammer shape, close above the trend ref
      bar(98.5, 98.6, 98, 98.2),
    ], ATR)
    assert.equal(r?.type, 'hanging_man')
    assert.equal(r?.isBullish, false)
  })

  it('inverted hammer: star shape IN a down-move reads bullish', () => {
    const r = classifyPattern([
      bar(102, 102.5, 101.5, 102.2), bar(102.2, 102.4, 101.4, 101.6), bar(101.6, 101.8, 100.8, 101),
      bar(101, 101.2, 100.3, 100.5),
      bar(99.9, 101, 99.89, 99.94),          // star shape, close below the trend ref
      bar(100, 100.5, 99.9, 100.3),
    ], ATR)
    assert.equal(r?.type, 'inverted_hammer')
    assert.equal(r?.isBullish, true)
  })

  it('spinning top: small body, wicks both sides, direction from confirmation', () => {
    const r = classifyPattern([FILLER, bar(99.8, 100.3, 99.5, 100), bar(100, 100.4, 99.6, 100.12), bar(100.1, 100.4, 100, 100.3)], ATR)
    assert.equal(r?.type, 'spinning_top')
    assert.equal(r?.isBullish, true)
  })

  it('three inside up: harami plus a close above the first candle open', () => {
    const r = classifyPattern([bar(100, 100.4, 96.8, 97), bar(97.8, 98.6, 97.6, 98.4), bar(98.4, 100.6, 98.3, 100.4), bar(100.4, 100.9, 100.2, 100.7)], ATR)
    assert.equal(r?.type, 'three_inside_up')
  })

  it('three inside down: harami inside a bull body plus a lower close', () => {
    const r = classifyPattern([bar(97, 100.2, 96.8, 100), bar(98.5, 98.9, 98, 98.1), bar(98.1, 98.2, 96.5, 96.7), bar(96.7, 96.8, 96.2, 96.4)], ATR)
    assert.equal(r?.type, 'three_inside_down')
  })

  it('three outside up: engulfing plus follow-through', () => {
    const r = classifyPattern([bar(99.6, 99.9, 98.9, 99.1), bar(99, 100.2, 98.9, 100.1), bar(100.1, 100.8, 100, 100.6), bar(100.6, 101.1, 100.5, 100.9)], ATR)
    assert.equal(r?.type, 'three_outside_up')
  })

  it('three outside down: bearish engulfing plus follow-through', () => {
    const r = classifyPattern([bar(99.4, 100.1, 99.1, 99.9), bar(100, 100.1, 98.8, 98.9), bar(98.9, 99, 98.2, 98.4), bar(98.4, 98.5, 98, 98.1)], ATR)
    assert.equal(r?.type, 'three_outside_down')
  })

  it('on-neck: weak bounce dying exactly at the prior low — bearish continuation', () => {
    const r = classifyPattern([FILLER, bar(100, 100.3, 97.4, 97.6), bar(97.3, 97.65, 97.2, 97.405), bar(97.4, 97.5, 97.1, 97.2)], ATR)
    assert.equal(r?.type, 'on_neck')
    assert.equal(r?.isBullish, false)
  })

  it('in-neck: bounce poking barely into the prior body — bearish continuation', () => {
    const r = classifyPattern([FILLER, bar(100, 100.3, 97.4, 97.6), bar(97.3, 97.9, 97.2, 97.75), bar(97.7, 97.8, 97.3, 97.5)], ATR)
    assert.equal(r?.type, 'in_neck')
  })

  it('stick sandwich: two bearish closes at the same level around a solid bull', () => {
    const r = classifyPattern([bar(100, 100.2, 97.9, 98), bar(98.1, 99.6, 98, 99.4), bar(99.3, 99.5, 97.85, 98.005), bar(98.005, 98.6, 97.9, 98.4)], ATR)
    assert.equal(r?.type, 'stick_sandwich')
    assert.equal(r?.isBullish, true)
  })
})
