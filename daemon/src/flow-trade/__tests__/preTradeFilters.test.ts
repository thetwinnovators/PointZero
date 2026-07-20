import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { passesPreTradeFilters, VOLATILITY_FLOOR } from '../preTradeFilters.js'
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
