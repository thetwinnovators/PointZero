import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { FailedBreakoutFadeRule } from '../rules/failedBreakoutFade.js'
import type { Bar } from '../indicators.js'

// The fade was narrowed to range-only after 405 'other'-bucket chop shadows
// lost at a 31% win rate — which collateral-banned the index-ETF bucket that
// had EARNED Full tier in chop (+$262 over 67 trades, PF 2.3). The gate now
// re-admits chop for the ETF bucket only. These tests pin that boundary.

function mkBars(symbol: string): Bar[] {
  const bars: Bar[] = []
  let ts = 1_700_000_000_000
  const push = (open: number, high: number, low: number, close: number) =>
    bars.push({ symbol, open, high, low, close, volume: 50_000, timestamp: (ts += 60_000) })
  // Range bars establish the 5-bar structural reference (high 101 / low 99)
  // and give ATR(14) enough history.
  for (let i = 0; i < 12; i++) push(100, 101, 99, 100)
  // Breakout window: one bar closes above the ref high, sweep to 103…
  push(100.5, 103, 100.4, 102.5)
  push(102.4, 102.6, 101.8, 102.0)
  push(102.0, 102.4, 101.6, 101.9)
  push(101.9, 102.2, 101.5, 101.8)
  // …and the trigger bar closes back inside with force — a failed breakout.
  push(102.0, 102.5, 99.7, 99.9)
  return bars
}

const NOW  = 1_700_000_000_000 + 60 * 60_000
const VWAP = 93 // far below price → short target = VWAP → R/R clears 2.0

describe('fade regime gate — chop is ETF-bucket-only', () => {
  it('baseline: the synthetic setup fires in range_mean_reversion for any symbol', () => {
    const sig = new FailedBreakoutFadeRule().evaluate(mkBars('USO'), VWAP, NOW, 'range_mean_reversion')
    assert.ok(sig, 'setup must fire in range — this validates the synthetic bars themselves')
    assert.equal(sig!.direction, 'short')
  })

  it('chop + index-ETF bucket (SPY) fires — the bucket that earned Full tier there', () => {
    const sig = new FailedBreakoutFadeRule().evaluate(mkBars('SPY'), VWAP, NOW, 'no_trade_chop')
    assert.ok(sig)
    assert.equal(sig!.setup_type, 'failed_breakout_fade')
    assert.equal(sig!.regime, 'no_trade_chop')
  })

  it("chop + 'other' bucket (USO) stays banned", () => {
    const sig = new FailedBreakoutFadeRule().evaluate(mkBars('USO'), VWAP, NOW, 'no_trade_chop')
    assert.equal(sig, null)
  })

  it('the chop exception does not leak into other regimes (trend_expansion + SPY)', () => {
    const sig = new FailedBreakoutFadeRule().evaluate(mkBars('SPY'), VWAP, NOW, 'trend_expansion')
    assert.equal(sig, null)
  })
})
