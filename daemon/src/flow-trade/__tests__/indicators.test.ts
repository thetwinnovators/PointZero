import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { BarAggregator, relVol, REL_VOL_MIN_PRIOR, REL_VOL_WINDOW } from '../indicators.js'
import type { Bar } from '../indicators.js'

const T0 = 1_700_000_000_000 - (1_700_000_000_000 % 60_000)  // minute-aligned

function bar(i: number, volume: number): Bar {
  return {
    symbol: 'SPY', open: 100, high: 101, low: 99, close: 100.5,
    volume, timestamp: T0 + i * 60_000,
  }
}

describe('relVol — unified relative volume', () => {
  it('divides trigger volume by the prior-20 average, EXCLUDING the trigger bar', () => {
    // 20 prior bars at 1000 + trigger at 3000. Excluding the trigger the
    // baseline is exactly 1000 → rel_vol 3.0. (Including it — the old ORB
    // behavior — would self-dilute to 3000/1095 ≈ 2.74.)
    const bars = [...Array.from({ length: 20 }, (_, i) => bar(i, 1000)), bar(20, 3000)]
    assert.equal(relVol(bars), 3.0)
  })

  it('caps the baseline window at the most recent 20 prior bars', () => {
    // 10 ancient bars with huge volume must NOT leak into the baseline.
    const bars = [
      ...Array.from({ length: 10 }, (_, i) => bar(i, 999_999)),
      ...Array.from({ length: REL_VOL_WINDOW }, (_, i) => bar(10 + i, 1000)),
      bar(30, 1500),
    ]
    assert.equal(relVol(bars), 1.5)
  })

  it('uses what exists when fewer than 20 prior bars are available', () => {
    // 6 prior bars at 800 + trigger at 1600 → 2.0 on a 6-bar baseline.
    const bars = [...Array.from({ length: 6 }, (_, i) => bar(i, 800)), bar(6, 1600)]
    assert.equal(relVol(bars), 2.0)
  })

  it(`returns null with fewer than ${REL_VOL_MIN_PRIOR} prior bars (no baseline → no signal)`, () => {
    const four = [...Array.from({ length: 4 }, (_, i) => bar(i, 1000)), bar(4, 9000)]
    assert.equal(relVol(four), null)
    // Exactly REL_VOL_MIN_PRIOR prior bars is the minimum that yields a value.
    const five = [...Array.from({ length: 5 }, (_, i) => bar(i, 1000)), bar(5, 9000)]
    assert.equal(relVol(five), 9.0)
  })

  it('returns null when the prior-bar average volume is zero', () => {
    const bars = [...Array.from({ length: 10 }, (_, i) => bar(i, 0)), bar(10, 5000)]
    assert.equal(relVol(bars), null)
  })
})

describe('BarAggregator — 60 completed bars', () => {
  it('keeps at most 60 completed bars under live ticking', () => {
    const agg = new BarAggregator()
    // 70 minutes of ticks → 69 completed bars, capped at 60.
    for (let i = 0; i < 70; i++) agg.tick('SPY', 100 + i * 0.01, 500, T0 + i * 60_000)
    const bars = agg.getBars('SPY')
    assert.equal(bars.length, 60)
    // Oldest retained bar is minute 9 (0–8 evicted), newest completed is minute 68.
    assert.equal(bars[0]!.timestamp, T0 + 9 * 60_000)
    assert.equal(bars.at(-1)!.timestamp, T0 + 68 * 60_000)
  })

  it('restore() keeps only the most recent 60 bars', () => {
    const agg = new BarAggregator()
    agg.restore('SPY', Array.from({ length: 75 }, (_, i) => bar(i, 1000)))
    const bars = agg.getBars('SPY')
    assert.equal(bars.length, 60)
    assert.equal(bars.at(-1)!.timestamp, T0 + 74 * 60_000)
  })
})
