import { describe, it } from 'vitest'
import assert from 'node:assert/strict'
import { PatternRejectionRule, MIN_CONFIDENCE, MIN_LEDGER_TRADES } from '../rules/patternRejection.js'
import { classifyPattern } from '../candlePatternEngine.js'
import { atr } from '../indicators.js'
import type { Bar } from '../indicators.js'
import type { LevelZone } from '../levelZoneManager.js'

const T0 = 1_700_000_000_000

function bar(i: number, o: number, h: number, l: number, c: number, vol = 1000): Bar {
  return { symbol: 'TEST', open: o, high: h, low: l, close: c, volume: vol, timestamp: T0 + i * 60_000 }
}

/** Downtrend into a hammer-shaped rejection candle at ~99.40, then a bullish
 *  confirmation candle. classifyPattern must read this as a confirmed bullish
 *  pattern — the sanity test locks that in so engine-priority changes surface
 *  here as a fixture failure, not a mystery null. */
function hammerAtSupportBars(): Bar[] {
  return [
    bar(0, 103.00, 103.20, 102.50, 102.60),
    bar(1, 102.60, 102.80, 102.00, 102.10),
    bar(2, 102.10, 102.30, 101.50, 101.60),
    bar(3, 101.60, 101.80, 101.00, 101.10),
    bar(4, 101.10, 101.30, 100.60, 100.70),
    bar(5, 100.70, 100.90, 100.20, 100.35),
    bar(6, 100.35, 100.45, 100.00, 100.10),
    bar(7, 100.10, 100.16,  99.72,  99.88),
    // Hammer: body 0.08, lower wick 0.42 (5.2× body), upper wick 0.02, close in top of range.
    bar(8,  99.82,  99.92,  99.40,  99.90),
    // Confirmation candle closes above the pattern close.
    bar(9,  99.90, 100.20,  99.85, 100.15, 1500),
  ]
}

const SUPPORT_ZONE: LevelZone[] = [{ price: 99.42, type: 'pdl', label: 'PDL $99.42' }]

function readType(bars: Bar[]): string {
  const read = classifyPattern(bars, atr(bars))
  assert.ok(read, 'fixture must classify as a pattern')
  return read!.type
}

function ctx(over: Partial<{ benched: string[]; ledger: Map<string, { confidence: number; n: number }>; zones: LevelZone[] }> = {}) {
  return {
    benchedPatterns: new Set(over.benched ?? []),
    ledger:          over.ledger ?? new Map(),
    getZones:        () => over.zones ?? SUPPORT_ZONE,
  }
}

function provenLedger(type: string) {
  return new Map([[type, { confidence: 62, n: 8 }]])
}

describe('PatternRejectionRule — fixture sanity', () => {
  it('the fixture classifies as a confirmed bullish pattern', () => {
    const bars = hammerAtSupportBars()
    const read = classifyPattern(bars, atr(bars))
    assert.ok(read)
    assert.equal(read!.isBullish, true)
    assert.equal(read!.confirmed, true)
  })
})

describe('PatternRejectionRule — fires on proven pattern at structure', () => {
  it('confirmed bullish pattern + earned ledger + zone touch → long signal', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    const sig  = rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion', ctx({ ledger: provenLedger(type) }))

    assert.ok(sig, 'expected a signal')
    assert.equal(sig!.setup_type, 'pattern_rejection')
    assert.equal(sig!.direction, 'long')
    assert.equal(sig!.trigger_price, 100.15)

    // Stop beyond the pattern-structure extreme (pattern + confirmation bars), padded 0.1× ATR.
    const barCount  = classifyPattern(bars, atr(bars))!.barCount
    const spanLow   = Math.min(...bars.slice(-(barCount + 1)).map((b) => b.low))
    const expected  = spanLow - 0.1 * atr(bars)
    assert.ok(Math.abs(sig!.stop_level - expected) < 1e-9, `stop ${sig!.stop_level} != ${expected}`)
    assert.ok(sig!.stop_level < 99.40)

    assert.ok(sig!.risk_reward >= 2.0)
    assert.match(sig!.rationale, new RegExp(type))
    assert.equal(sig!.expires_at, new Date(bars.at(-1)!.timestamp + 30 * 60_000).toISOString())
  })

  it('cooldown: the same symbol cannot fire twice within 30 minutes', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    const c    = ctx({ ledger: provenLedger(type) })
    assert.ok(rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion', c))
    assert.equal(rule.evaluate(bars, 100.5, T0 + 12 * 60_000, 'range_mean_reversion', c), null)
    rule.resetCooldowns()
    assert.ok(rule.evaluate(bars, 100.5, T0 + 13 * 60_000, 'range_mean_reversion', c))
  })
})

describe('PatternRejectionRule — earned-trust gates', () => {
  it('benched pattern never fires, whatever its confidence', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion',
        ctx({ ledger: provenLedger(type), benched: [type] })),
      null,
    )
  })

  it(`confidence below ${MIN_CONFIDENCE} does not fire`, () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion',
        ctx({ ledger: new Map([[type, { confidence: MIN_CONFIDENCE - 1, n: 20 }]]) })),
      null,
    )
  })

  it(`fewer than ${MIN_LEDGER_TRADES} resolved trades does not fire, even at high confidence`, () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion',
        ctx({ ledger: new Map([[type, { confidence: 90, n: MIN_LEDGER_TRADES - 1 }]]) })),
      null,
    )
  })

  it('a pattern with no ledger record does not fire', () => {
    const bars = hammerAtSupportBars()
    readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion', ctx({ ledger: new Map() })),
      null,
    )
  })
})

describe('PatternRejectionRule — structure and confirmation gates', () => {
  it('no key-level zone near the pattern → no trade (nothing in the middle of nowhere)', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion',
        ctx({ ledger: provenLedger(type), zones: [{ price: 105, type: 'pdh', label: 'PDH $105.00' }] })),
      null,
    )
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 11 * 60_000, 'range_mean_reversion',
        ctx({ ledger: provenLedger(type), zones: [] })),
      null,
    )
  })

  it('unconfirmed pattern (confirmation candle closed against it) → no trade', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    // Same pattern candles, but the confirmation bar closes BELOW the pattern close.
    bars[9] = bar(9, 99.90, 99.95, 99.60, 99.70)
    const read = classifyPattern(bars, atr(bars))
    assert.ok(read && !read.confirmed, 'fixture: confirmation must now fail')
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion', ctx({ ledger: provenLedger(type) })),
      null,
    )
  })

  it('news_distorted regime never fires', () => {
    const bars = hammerAtSupportBars()
    const type = readType(bars)
    const rule = new PatternRejectionRule()
    assert.equal(
      rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'news_distorted', ctx({ ledger: provenLedger(type) })),
      null,
    )
  })

  it('zones are built lazily — never when the ledger gate already failed', () => {
    const bars = hammerAtSupportBars()
    readType(bars)
    const rule = new PatternRejectionRule()
    let zoneCalls = 0
    rule.evaluate(bars, 100.5, T0 + 10 * 60_000, 'range_mean_reversion', {
      benchedPatterns: new Set(),
      ledger:          new Map(),
      getZones:        () => { zoneCalls++; return SUPPORT_ZONE },
    })
    assert.equal(zoneCalls, 0)
  })
})
