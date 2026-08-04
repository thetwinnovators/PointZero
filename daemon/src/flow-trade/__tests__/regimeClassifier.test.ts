import { describe, it } from 'vitest'
import assert from 'node:assert/strict'

import { RegimeClassifier } from '../regimeClassifier.js'
import type { Bar } from '../indicators.js'
import type { Tick } from '../types.js'

const BAR_MS = 5 * 60_000

// A fixed weekday afternoon anchor in ET (well outside the 9:30–10:00 ORB window
// and outside any market holiday) so the open_drive branch never fires.
// 2026-06-22 is a Monday. 18:00:00Z == 14:00 ET (EDT) — mid-afternoon.
const ANCHOR_MS = Date.parse('2026-06-22T18:00:00Z')

function mkBar(i: number, close: number, range: number): Bar {
  const high = close + range / 2
  const low = close - range / 2
  return {
    symbol: 'SPY',
    open: close,
    high,
    low,
    close,
    volume: 1_000,
    timestamp: ANCHOR_MS + i * BAR_MS,
  }
}

/** Dead-flat bars: identical closes ⇒ ADX 0, slope 0, no VWAP crossings.
 *  The genuinely-untradeable case → no_trade_chop (isTrending() === false). */
function chopBars(n: number): Bar[] {
  const out: Bar[] = []
  for (let i = 0; i < n; i++) out.push(mkBar(i, 400, 0.5))
  return out
}

/** Oscillation around the VWAP level: many crossings, weak ADX ⇒ range_mean_reversion.
 *  NOTE: per the classifier's back-compat contract, range_mean_reversion still counts
 *  as "trending enough" (isTrending() === true) — only chop/news are non-trending. */
function meanRevertBars(n: number): Bar[] {
  const out: Bar[] = []
  for (let i = 0; i < n; i++) {
    const close = 400 + Math.sin((i / 8) * Math.PI * 2) * 0.4
    out.push(mkBar(i, close, 1.0))
  }
  return out
}

/** Strong one-directional ramp — high ADX, large normalized slope, few VWAP crosses. */
function trendingBars(n: number): Bar[] {
  const out: Bar[] = []
  let close = 400
  for (let i = 0; i < n; i++) {
    close += 1.5 // monotonic up move each bar, large vs intrabar range
    out.push(mkBar(i, close, 0.3))
  }
  return out
}

describe('RegimeClassifier', () => {
  it('starts in no_trade_chop before any data', () => {
    const rc = new RegimeClassifier()
    assert.equal(rc.getRegime(), 'no_trade_chop')
    assert.equal(rc.getSpyBarCount(), 0)
    assert.equal(rc.getAdx(), null)
    assert.equal(rc.isTrending(), false)
  })

  it('stays no_trade_chop with fewer than 10 bars', () => {
    const rc = new RegimeClassifier()
    rc.restore(trendingBars(9))
    assert.equal(rc.getSpyBarCount(), 9)
    assert.equal(rc.getRegime(), 'no_trade_chop')
    assert.equal(rc.isTrending(), false)
  })

  it('restore() reflects the number of restored bars in getSpyBarCount', () => {
    const rc = new RegimeClassifier()
    rc.restore(chopBars(40))
    assert.equal(rc.getSpyBarCount(), 40)
  })

  it('classifies a strong directional series as a trending (non-chop) regime', () => {
    const rc = new RegimeClassifier()
    rc.restore(trendingBars(40)) // > ADX_PERIOD*2 (28) so ADX is defined
    const regime = rc.getRegime()
    assert.notEqual(regime, 'no_trade_chop')
    assert.notEqual(regime, 'news_distorted')
    assert.equal(rc.isTrending(), true)
    assert.ok(['trend_expansion', 'trend_pullback'].includes(regime), `expected a trend regime, got ${regime}`)
    assert.ok(rc.getAdx() !== null && rc.getAdx()! > 0, 'ADX should be computed with >=28 bars')
  })

  it('classifies a dead-flat series as no_trade_chop (not trending)', () => {
    const rc = new RegimeClassifier()
    rc.restore(chopBars(40))
    assert.equal(rc.getRegime(), 'no_trade_chop')
    assert.equal(rc.isTrending(), false)
  })

  it('classifies an oscillating series as range_mean_reversion', () => {
    const rc = new RegimeClassifier()
    rc.restore(meanRevertBars(40))
    assert.equal(rc.getRegime(), 'range_mean_reversion')
    // Back-compat contract: range_mean_reversion is still "trending enough".
    assert.equal(rc.isTrending(), true)
  })

  it('setNewsFlag(true) forces news_distorted on the next classification', () => {
    const rc = new RegimeClassifier()
    rc.restore(trendingBars(40))
    assert.equal(rc.isTrending(), true) // trending before the news flag
    rc.setNewsFlag(true)
    // Re-run classification by feeding a tick that closes a new bar.
    rc.onTick({ symbol: 'SPY', price: 470, volume: 1_000, vwap: 470, timestamp: ANCHOR_MS + 50 * BAR_MS })
    assert.equal(rc.getRegime(), 'news_distorted')
    assert.equal(rc.isTrending(), false)
  })

  it('ignores non-SPY ticks entirely', () => {
    const rc = new RegimeClassifier()
    rc.onTick({ symbol: 'AAPL', price: 180, volume: 1_000, vwap: 180, timestamp: ANCHOR_MS })
    rc.onTick({ symbol: 'QQQ', price: 380, volume: 1_000, vwap: 380, timestamp: ANCHOR_MS + BAR_MS })
    assert.equal(rc.getSpyBarCount(), 0)
    assert.equal(rc.getRegime(), 'no_trade_chop')
  })

  it('builds bars from a sequence of SPY ticks via onTick', () => {
    const rc = new RegimeClassifier()
    // One tick per 5-min bucket; a new bucket closes the prior bar and bumps the count.
    let close = 400
    for (let i = 0; i < 15; i++) {
      close += 1.5
      const tick: Tick = {
        symbol: 'SPY',
        price: close,
        volume: 1_000,
        vwap: close,
        timestamp: ANCHOR_MS + i * BAR_MS,
      }
      rc.onTick(tick)
    }
    // The in-progress bar is not counted as "completed", so count is i (15) - 1.
    assert.ok(rc.getSpyBarCount() >= 10, `expected >=10 completed bars, got ${rc.getSpyBarCount()}`)
  })

  // ── open_drive reachability (2026-07-31 diagnosis) ────────────────────────
  // open_drive had NEVER been stamped on a signal in production, and ORB —
  // which requires it — produced zero signals in the entire regime-gated era.
  // Cause: the 10-bar history guard returned before the open_drive branch, and
  // the 9:30–10:00 window is only six 5-minute bars long, so the branch could
  // not be reached. These tests pin the window open.
  // 2026-06-22 13:35Z == 9:35 ET (EDT); bars run 9:35 → 9:50, inside the window.
  const ORB_ANCHOR_MS = Date.parse('2026-06-22T13:35:00Z')

  function orbBar(i: number, close: number): Bar {
    return { symbol: 'SPY', open: close, high: close + 0.15, low: close - 0.15, close, volume: 1_000, timestamp: ORB_ANCHOR_MS + i * BAR_MS }
  }

  it('open_drive is reachable inside the ORB window on a driving open', () => {
    const rc = new RegimeClassifier()
    // Four bars, straight up: efficiency 1.0, net move well over one bar range.
    rc.restore([400, 401.5, 403, 404.5].map((c, i) => orbBar(i, c)))
    assert.equal(rc.getRegime(), 'open_drive')
    assert.equal(rc.isTrending(), true)
  })

  it('a churning open inside the window is NOT open_drive', () => {
    const rc = new RegimeClassifier()
    // Same span travelled, no net progress — efficiency below the bar.
    rc.restore([400, 400.4, 400.0, 400.4].map((c, i) => orbBar(i, c)))
    assert.equal(rc.getRegime(), 'no_trade_chop')
  })

  it('a flat open inside the window is NOT open_drive (efficiency without a move)', () => {
    const rc = new RegimeClassifier()
    // Perfectly efficient but going nowhere: net move under one bar range.
    rc.restore([400, 400.02, 400.04, 400.06].map((c, i) => orbBar(i, c)))
    assert.equal(rc.getRegime(), 'no_trade_chop')
  })

  it('the same driving series OUTSIDE the window still respects the 10-bar guard', () => {
    const rc = new RegimeClassifier()
    rc.restore(trendingBars(4))   // ANCHOR_MS = 14:00 ET
    assert.equal(rc.getRegime(), 'no_trade_chop')
  })

  it('reset() returns the classifier to its initial no_trade_chop state', () => {
    const rc = new RegimeClassifier()
    rc.restore(trendingBars(40))
    assert.equal(rc.isTrending(), true)
    rc.reset()
    assert.equal(rc.getRegime(), 'no_trade_chop')
    assert.equal(rc.getSpyBarCount(), 0)
    assert.equal(rc.getAdx(), null)
    assert.equal(rc.isTrending(), false)
  })
})
