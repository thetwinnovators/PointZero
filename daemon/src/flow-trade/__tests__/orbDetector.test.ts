import { describe, it } from 'vitest'
import assert from 'node:assert/strict'

import { OrbDetectorRule } from '../rules/orbDetector.js'
import type { Bar } from '../indicators.js'

// 2026-06-22 (Monday) 13:30Z == 9:30 ET (EDT) — the opening bell.
const OPEN_MS = Date.parse('2026-06-22T13:30:00Z')

function bar(minsFromOpen: number, o: number, h: number, l: number, c: number, volume = 1_000): Bar {
  return { symbol: 'SPY', open: o, high: h, low: l, close: c, volume, timestamp: OPEN_MS + minsFromOpen * 60_000 }
}

/** Six 5-minute bars inside 9:30–10:00 ET carving a 98.50 – 100.00 range. */
const WINDOW_BARS: Bar[] = [
  bar(0,  99.20, 99.40,  99.00, 99.30),
  bar(5,  99.30, 99.70,  99.20, 99.60),
  bar(10, 99.60, 100.00, 99.50, 99.90),
  bar(15, 99.90, 99.95,  99.40, 99.50),
  bar(20, 99.50, 99.60,  98.50, 98.70),
  bar(25, 98.70, 99.10,  98.60, 99.00),
]

/** Quiet bars after the window, holding inside the range. */
function fillerBars(): Bar[] {
  const out: Bar[] = []
  for (let i = 0; i < 19; i++) {
    const base = 99.0 + (i % 3) * 0.1
    out.push(bar(30 + i * 5, base, base + 0.15, base - 0.15, base + 0.05))
  }
  return out
}

/** The breakout bar: closes above the 100.00 ORB high on 3× volume. */
const TRIGGER = bar(130, 99.60, 100.10, 99.55, 100.05, 3_000)

/** Feed the window bars in, one completed bar at a time, under `regime`. */
function buildRange(rule: OrbDetectorRule, regime: 'no_trade_chop' | 'open_drive') {
  for (let i = 0; i < WINDOW_BARS.length; i++) {
    const slice = WINDOW_BARS.slice(0, i + 1)
    const sig = rule.evaluate(slice, 99.5, slice.at(-1)!.timestamp, regime)
    assert.equal(sig, null, 'nothing may fire while the range is still building')
  }
}

describe('OrbDetectorRule — the opening range is recorded regardless of regime', () => {
  // Root cause found 2026-07-31: range building sat behind the regime gate, so
  // on any morning the classifier called chop — in practice every morning, the
  // 10-bar warm-up guaranteed it — the range was never recorded and ORB could
  // never fire afterwards. ORB produced 0 signals across the regime-gated era.
  it('records the range through a chop-classified open, then breaks out later', () => {
    const rule = new OrbDetectorRule()
    buildRange(rule, 'no_trade_chop')

    assert.deepEqual(rule.getRange('SPY'), { high: 100.00, low: 98.50 },
      'the opening range must be recorded even when the regime is not tradeable')

    const bars = [...WINDOW_BARS, ...fillerBars(), TRIGGER]
    const sig  = rule.evaluate(bars, 99.5, TRIGGER.timestamp, 'trend_expansion')

    assert.ok(sig, 'a valid breakout of the recorded range must fire')
    assert.equal(sig!.setup_type, 'orb')
    assert.equal(sig!.direction, 'long')
    assert.ok(sig!.risk_reward >= 2.0, `R/R gate: got ${sig!.risk_reward}`)
  })

  it('firing stays regime-gated even when the range exists', () => {
    const rule = new OrbDetectorRule()
    buildRange(rule, 'open_drive')
    const bars = [...WINDOW_BARS, ...fillerBars(), TRIGGER]
    assert.equal(rule.evaluate(bars, 99.5, TRIGGER.timestamp, 'range_mean_reversion'), null)
  })

  it('no range recorded means no signal, however clean the breakout', () => {
    const rule = new OrbDetectorRule()   // never saw the opening window
    const bars = [...WINDOW_BARS, ...fillerBars(), TRIGGER]
    assert.equal(rule.evaluate(bars, 99.5, TRIGGER.timestamp, 'trend_expansion'), null)
  })
})
