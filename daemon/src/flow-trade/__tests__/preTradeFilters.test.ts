import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { passesPreTradeFilters, passesStopDistanceFloor, tapePace, isThinTape, THIN_TAPE, VOLATILITY_FLOOR } from '../preTradeFilters.js'
import type { Bar } from '../indicators.js'

// Wednesday 2026-06-17 11:00 ET (15:00 UTC, EDT) — mid-session, not a holiday.
const MID_SESSION = new Date('2026-06-17T15:00:00Z')

/** n bars around `price` with a fixed high-low range (drives ATR ≈ range). */
function bars(n: number, price: number, range: number): Bar[] {
  return Array.from({ length: n }, (_, i) => ({
    symbol: 'SPY',
    open:  price,
    high:  price + range,
    low:   price,
    close: price + range * 0.4,
    volume: 1000,
    timestamp: 1_700_000_000_000 + i * 60_000,
  }))
}

describe('passesPreTradeFilters — volatility floor', () => {
  it('skips signal evaluation when ATR/price < 0.03% (dead tape)', () => {
    // Range 0.05 on a $500 symbol → ATR/price ≈ 0.01% — under the floor.
    const res = passesPreTradeFilters(bars(25, 500, 0.05), MID_SESSION)
    assert.equal(res.pass, false)
    assert.match(res.reason ?? '', /Volatility floor/)
  })

  it('passes normal tape well above the floor', () => {
    // Range 1.0 on a $500 symbol → ATR/price ≈ 0.2% — an order of magnitude clear.
    const res = passesPreTradeFilters(bars(25, 500, 1.0), MID_SESSION)
    assert.equal(res.pass, true)
  })

  it('floor sits at 0.03% exactly', () => {
    assert.equal(VOLATILITY_FLOOR, 0.0003)
  })

  it('still rejects zero-ATR tape with the illiquidity reason, not the floor', () => {
    const res = passesPreTradeFilters(bars(25, 500, 0), MID_SESSION)
    assert.equal(res.pass, false)
    assert.match(res.reason ?? '', /ATR is zero/)
  })
})

describe('passesStopDistanceFloor — stops must be wider than noise', () => {
  // The 2026-07-24 SPY fade: 56 cent stop on a $738 instrument. The percent
  // leg of the floor (0.10% of 739.11 = $0.74) rejects it.
  it('rejects the live SPY case — 56 cent stop on $739 (spread noise)', () => {
    assert.equal(passesStopDistanceFloor(739.11, 739.67, 1.5), false)
  })

  it('accepts a stop wider than both legs of the floor', () => {
    // floor = max(0.15 x 2 = 0.30, 0.10% x 100 = 0.10) = 0.30; dist 1.00
    assert.equal(passesStopDistanceFloor(100, 99, 2), true)
  })

  it('the ATR leg binds when ATR is large relative to price', () => {
    // floor = max(0.15 x 10 = 1.50, 0.10% x 100 = 0.10) = 1.50
    assert.equal(passesStopDistanceFloor(100, 99, 10), false)   // dist 1.00
    assert.equal(passesStopDistanceFloor(100, 98.4, 10), true)  // dist 1.60
  })

  it('the percent leg still applies when ATR is tiny or zero', () => {
    // floor = max(0, 0.10% x 700 = 0.70)
    assert.equal(passesStopDistanceFloor(700, 699.5, 0), false) // dist 0.50
    assert.equal(passesStopDistanceFloor(700, 699.2, 0), true)  // dist 0.80
  })

  it('degenerate inputs never pass', () => {
    assert.equal(passesStopDistanceFloor(100, 100, 2), false)   // zero distance
    assert.equal(passesStopDistanceFloor(0, 1, 2), false)       // no price
  })
})

describe('thin-tape guard — day volume vs the symbol\'s own 20-day pace', () => {
  const AVG = 10_000_000 // 20-day average daily volume

  it('unknowable inside the warm-up window or without a baseline', () => {
    assert.equal(tapePace(500_000, AVG, 20), null)      // < 30-min warmup
    assert.equal(tapePace(500_000, null, 120), null)    // no baseline loaded
    assert.equal(tapePace(500_000, 0, 120), null)
    assert.equal(isThinTape(null), false)               // unknown never blocks
  })

  it('half the normal pace at 11:00 (90 min in) reads thin', () => {
    // Expected by 90 min ≈ 10M × 90/390 ≈ 2.31M; actual 1.0M → pace ≈ 0.43.
    const pace = tapePace(1_000_000, AVG, 90)
    assert.ok(pace != null && pace < THIN_TAPE.minPace, `pace ${pace} below ${THIN_TAPE.minPace}`)
    assert.equal(isThinTape(pace), true)
  })

  it('normal tape passes', () => {
    const pace = tapePace(2_500_000, AVG, 90) // ≈ 1.08× pace
    assert.equal(isThinTape(pace), false)
  })

  it('late-day pace caps at the full-day expectation', () => {
    const pace = tapePace(9_000_000, AVG, 500) // past the close → expected = full day
    assert.ok(Math.abs(pace! - 0.9) < 1e-9)
  })
})
