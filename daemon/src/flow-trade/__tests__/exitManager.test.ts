import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { checkPositionExit } from '../exitManager.js'
import { atr } from '../indicators.js'
import type { Bar } from '../indicators.js'
import type { Position } from '../types.js'

// CHANDELIER_MULT is a private const in exitManager.ts (= 2.5). Mirror it so the
// trailing-stop tests can assert the exact newStop the module computes.
const CHANDELIER_MULT = 2.5

// ── time fixtures ─────────────────────────────────────────────────────────────
// checkPositionExit takes `now` (defaults to new Date()), and the EOD gate runs
// through isEodFlattenWindow() which reads NY-local wall-clock parts. We pin
// `now` to explicit UTC instants so the branch is deterministic on any host TZ.
//
// 14:00 UTC → 10:00 EDT / 09:00 EST — both < 15:45 ET, so NOT in the flatten
// window (a normal mid-session tick).
const NOT_EOD = new Date('2026-06-19T14:00:00Z')
// 21:00 UTC → 17:00 EDT / 16:00 EST — both >= 15:45 ET, and still the same NY
// calendar day, so isEodFlattenWindow() is true under either DST offset.
const EOD = new Date('2026-06-19T21:00:00Z')

function position(overrides: Partial<Position> = {}): Position {
  return {
    id: 'pos-1',
    signal_id: 'sig-1',
    symbol: 'AAPL',
    direction: 'long',
    entry_price: 100,
    stop_level: 98,
    target_level: 106,
    quantity: 10,
    status: 'open',
    close_price: null,
    pnl: null,
    opened_at: '2026-06-19T13:35:00Z',
    closed_at: null,
    scaled: 0,
    trail_stop: null,
    alpaca_order_id: null,
    ...overrides,
  }
}

function bar(high: number, low: number, close: number): Bar {
  return { symbol: 'AAPL', open: close, high, low, close, volume: 1_000, timestamp: 0 }
}

describe('checkPositionExit — EOD flatten window', () => {
  it('flattens unconditionally once inside the 15:45 ET window', () => {
    // Even a brand-new, in-profit, un-scaled long flattens — EOD has top priority.
    const res = checkPositionExit(position(), 105, [], EOD)
    assert.equal(res.action, 'flatten')
    assert.equal(res.reason, 'EOD flatten at 15:45 ET')
  })

  it('does not flatten outside the EOD window', () => {
    // Same position, mid-session, sitting between entry and 1R → plain hold.
    const res = checkPositionExit(position(), 100.5, [], NOT_EOD)
    assert.equal(res.action, 'hold')
  })
})

describe('checkPositionExit — degenerate risk', () => {
  it('holds when entry == stop (risk <= 0) regardless of price', () => {
    const res = checkPositionExit(
      position({ entry_price: 100, stop_level: 100 }),
      150, // would be deep in profit if risk were positive
      [],
      NOT_EOD,
    )
    assert.equal(res.action, 'hold')
  })
})

describe('checkPositionExit — 1R partial scale (fires once)', () => {
  it('long reaching 1R while un-scaled → partial_scale, stop to break-even', () => {
    // entry 100, stop 98 → risk 2 → 1R target = 102.
    const pos = position({ entry_price: 100, stop_level: 98, direction: 'long', scaled: 0 })
    const res = checkPositionExit(pos, 102, [], NOT_EOD)
    assert.equal(res.action, 'partial_scale')
    if (res.action === 'partial_scale') {
      assert.equal(res.newStop, 100) // break-even = entry_price
    }
  })

  it('short reaching 1R while un-scaled → partial_scale, stop to break-even', () => {
    // short entry 100, stop 102 → risk 2 → 1R target = 98 (price falls to it).
    const pos = position({ entry_price: 100, stop_level: 102, direction: 'short', scaled: 0 })
    const res = checkPositionExit(pos, 98, [], NOT_EOD)
    assert.equal(res.action, 'partial_scale')
    if (res.action === 'partial_scale') {
      assert.equal(res.newStop, 100)
    }
  })

  it('does not scale a second time once scaled=1 (no bars → hold)', () => {
    // At/above 1R but already scaled, and no bars for the trail branch → hold.
    const pos = position({ entry_price: 100, stop_level: 98, direction: 'long', scaled: 1 })
    const res = checkPositionExit(pos, 103, [], NOT_EOD)
    assert.equal(res.action, 'hold')
  })
})

describe('checkPositionExit — chandelier trailing stop (after scale-out)', () => {
  // A rising 6-bar series. Last 5 bars' highs peak at 110.
  // TRs (period 14 → uses all available bars): bars[1..5].
  const longBars: Bar[] = [
    bar(102, 100, 101),
    bar(104, 101, 103),
    bar(106, 103, 105),
    bar(108, 105, 107),
    bar(110, 107, 109),
    bar(110, 108, 109),
  ]

  it('long: moves stop up to chandelier level when it improves on the trail', () => {
    const atrVal = atr(longBars)
    assert.ok(atrVal > 0, 'precondition: ATR must be positive for the trail branch')
    const fiveBarHigh = Math.max(...longBars.slice(-5).map((b) => b.high)) // 110
    const expectedStop = fiveBarHigh - CHANDELIER_MULT * atrVal

    // scaled=1, trail_stop well below expectedStop so `improved` is true.
    const pos = position({
      entry_price: 100, stop_level: 98, direction: 'long',
      scaled: 1, trail_stop: 99,
    })
    const res = checkPositionExit(pos, 109, longBars, NOT_EOD)
    assert.equal(res.action, 'move_stop')
    if (res.action === 'move_stop') {
      assert.equal(res.newStop, expectedStop)
      assert.ok(res.newStop > 99, 'new stop must be above the prior trail')
    }
  })

  it('long: holds when the chandelier stop would not improve the existing trail', () => {
    // Same bars, but the current trail is already above the chandelier level.
    const atrVal = atr(longBars)
    const fiveBarHigh = Math.max(...longBars.slice(-5).map((b) => b.high))
    const chandelier = fiveBarHigh - CHANDELIER_MULT * atrVal
    const pos = position({
      entry_price: 100, stop_level: 98, direction: 'long',
      scaled: 1, trail_stop: chandelier + 5, // already tighter than chandelier
    })
    const res = checkPositionExit(pos, 109, longBars, NOT_EOD)
    assert.equal(res.action, 'hold')
  })

  it('short: moves stop down to chandelier level when it improves on the trail', () => {
    // A falling 6-bar series. Last 5 bars' lows bottom at 90.
    const shortBars: Bar[] = [
      bar(100, 98, 99),
      bar(98, 95, 96),
      bar(96, 93, 94),
      bar(94, 91, 92),
      bar(92, 90, 91),
      bar(91, 90, 90),
    ]
    const atrVal = atr(shortBars)
    assert.ok(atrVal > 0, 'precondition: ATR must be positive for the trail branch')
    const fiveBarLow = Math.min(...shortBars.slice(-5).map((b) => b.low)) // 90
    const expectedStop = fiveBarLow + CHANDELIER_MULT * atrVal

    // short, scaled=1, trail_stop well above expectedStop so `improved` is true.
    const pos = position({
      entry_price: 100, stop_level: 102, direction: 'short',
      scaled: 1, trail_stop: 101,
    })
    const res = checkPositionExit(pos, 91, shortBars, NOT_EOD)
    assert.equal(res.action, 'move_stop')
    if (res.action === 'move_stop') {
      assert.equal(res.newStop, expectedStop)
      assert.ok(res.newStop < 101, 'new stop must be below the prior trail')
    }
  })

  it('holds when scaled but fewer than 5 bars are available', () => {
    const pos = position({
      entry_price: 100, stop_level: 98, direction: 'long',
      scaled: 1, trail_stop: 99,
    })
    const res = checkPositionExit(pos, 109, longBars.slice(0, 4), NOT_EOD)
    assert.equal(res.action, 'hold')
  })
})
