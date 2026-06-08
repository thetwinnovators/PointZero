import { describe, it, expect } from 'vitest'
import {
  atr, avgBody, relativeSize,
  swingPivots, marketStructure, detectBOS,
  detectTrendlines, energeticBreak,
  detectFVGs, detectOrderBlock, detectLiquidityZones, findEngulfing,
  fibRetracement, extractFeatures,
} from '../taFeatures.js'

const mkBar = (o, h, l, c) => ({ open: o, high: h, low: l, close: c })

describe('atr', () => {
  it('computes Wilder ATR for period=2', () => {
    // TR[1] = max(108-101, |108-103|, |101-103|) = max(7,5,2) = 7
    // TR[2] = max(110-104, |110-106|, |104-106|) = max(6,4,2) = 6
    // initial ATR(2) = (7+6)/2 = 6.5
    const bars = [mkBar(100,105,98,103), mkBar(103,108,101,106), mkBar(106,110,104,107)]
    expect(atr(bars, 2)).toBeCloseTo(6.5, 5)
  })
  it('returns positive for single TR period', () => {
    const bars = [mkBar(10,12,9,11), mkBar(11,13,10,12)]
    expect(atr(bars, 1)).toBeGreaterThan(0)
  })
})

describe('avgBody', () => {
  it('averages absolute body sizes of last N bars', () => {
    const bars = [
      mkBar(100, 105, 98, 103), // body = 3
      mkBar(103, 108, 101, 107), // body = 4
      mkBar(107, 110, 104, 106), // body = 1
    ]
    expect(avgBody(bars, 3)).toBeCloseTo((3 + 4 + 1) / 3, 5)
  })
})

describe('relativeSize', () => {
  it('returns both multipliers', () => {
    const bars = [mkBar(100,105,98,103), mkBar(103,108,101,107), mkBar(107,110,104,106)]
    const result = relativeSize(bars, atr(bars, 2))
    expect(result.relBody).toBeGreaterThan(0)
    expect(result.relATR).toBeGreaterThan(0)
  })
})

describe('swingPivots', () => {
  it('detects a pivot high with n=1', () => {
    const bars = [mkBar(98,100,96,99), mkBar(99,110,98,108), mkBar(108,105,102,103)]
    const pivots = swingPivots(bars, 1)
    const highs = pivots.filter(p => p.type === 'high')
    expect(highs).toHaveLength(1)
    expect(highs[0].price).toBe(110)
    expect(highs[0].index).toBe(1)
  })
  it('detects a pivot low with n=1', () => {
    const bars = [mkBar(108,110,102,105), mkBar(105,106,90,92), mkBar(92,100,91,98)]
    const pivots = swingPivots(bars, 1)
    const lows = pivots.filter(p => p.type === 'low')
    expect(lows).toHaveLength(1)
    expect(lows[0].price).toBe(90)
  })
})

describe('marketStructure', () => {
  it('returns BULLISH for HH/HL sequence', () => {
    const pivots = [
      { type: 'high', price: 100 }, { type: 'low', price: 95 },
      { type: 'high', price: 110 }, { type: 'low', price: 105 },
    ]
    expect(marketStructure(pivots)).toBe('BULLISH')
  })
  it('returns BEARISH for LH/LL sequence', () => {
    const pivots = [
      { type: 'high', price: 110 }, { type: 'low', price: 105 },
      { type: 'high', price: 100 }, { type: 'low', price:  95 },
    ]
    expect(marketStructure(pivots)).toBe('BEARISH')
  })
})

describe('detectBOS', () => {
  it('detects bullish BOS when last bar closes above last pivot high', () => {
    const pivots = [{ type: 'high', price: 100, index: 0 }, { type: 'low', price: 90, index: 1 }]
    const bars = [mkBar(98,100,96,99), mkBar(99,105,98,103)]
    const bos = detectBOS(pivots, bars)
    expect(bos).not.toBeNull()
    expect(bos.type).toBe('bullish_BOS')
    expect(bos.level).toBe(100)
  })
  it('returns null when no break', () => {
    const pivots = [{ type: 'high', price: 110 }, { type: 'low', price: 90 }]
    const bars = [mkBar(98,100,96,99), mkBar(99,101,98,100)]
    expect(detectBOS(pivots, bars)).toBeNull()
  })
})

describe('detectTrendlines', () => {
  it('finds a descending trendline from two wick pivot highs', () => {
    // bars 0-4; pivots at index 1 (high=110) and index 3 (high=105) → descending
    const bars = [
      mkBar(100,108,98,105), mkBar(105,110,104,108),
      mkBar(108,109,103,104), mkBar(104,105,101,102),
      mkBar(102,103,99,101),
    ]
    const pivots = [
      { type: 'high', price: 110, index: 1 },
      { type: 'high', price: 105, index: 3 },
    ]
    const lines = detectTrendlines(pivots, bars)
    const desc = lines.filter(l => l.type === 'descending')
    expect(desc.length).toBeGreaterThanOrEqual(1)
    expect(desc[0].touches).toBeGreaterThanOrEqual(2)
  })
})

describe('energeticBreak', () => {
  it('classifies large body crossing trendline as ENERGETIC', () => {
    // descending trendline sloping down from index 0; last bar is a big bull
    const trendline = {
      type: 'descending',
      anchors: [{ price: 110, index: 0 }, { price: 105, index: 4 }],
      slope: -1.25,
    }
    const bars = [
      mkBar(108,110,107,109), mkBar(107,108,106,107),
      mkBar(106,107,105,106), mkBar(105,106,104,105),
      // last bar: big bull candle blasting through; expected trendline at index 4 = 105
      mkBar(104,112,103,111),
    ]
    // avg of prev 5 bodies ≈ 1; last body = 7; relBody > 1.5
    const result = energeticBreak(bars, trendline, atr(bars, 2))
    expect(result.crossed).toBe(true)
    expect(result.energy).toBe('ENERGETIC')
    expect(result.relBody).toBeGreaterThan(1.5)
  })
  it('returns crossed=false when bar does not cross trendline', () => {
    const trendline = {
      type: 'descending',
      anchors: [{ price: 110, index: 0 }, { price: 105, index: 4 }],
      slope: -1.25,
    }
    const bars = [
      mkBar(108,110,107,109), mkBar(107,108,106,107),
      mkBar(106,107,105,106), mkBar(105,106,104,105),
      mkBar(104,106,103,104), // close=104 < expected trendline=105 → no cross
    ]
    const result = energeticBreak(bars, trendline, atr(bars, 2))
    expect(result.crossed).toBe(false)
  })
})

describe('detectFVGs', () => {
  it('detects a bullish FVG (gap up)', () => {
    const bars = [
      mkBar(100,102,99,101),  // [0] high=102
      mkBar(103,105,102,104), // [1] middle candle
      mkBar(104,107,103,106), // [2] low=103 > [0].high=102 → bullish FVG 102–103
    ]
    const fvgs = detectFVGs(bars)
    expect(fvgs.length).toBeGreaterThanOrEqual(1)
    const bull = fvgs.find(f => f.type === 'bullish')
    expect(bull).toBeDefined()
    expect(bull.low).toBe(102)
    expect(bull.high).toBe(103)
  })
  it('detects a bearish FVG (gap down)', () => {
    const bars = [
      mkBar(110,112,108,109), // [0] low=108
      mkBar(107,108,105,106), // [1] middle
      mkBar(104,107,103,104), // [2] high=107 < [0].low=108 → bearish FVG 107–108
    ]
    const fvgs = detectFVGs(bars)
    const bear = fvgs.find(f => f.type === 'bearish')
    expect(bear).toBeDefined()
    expect(bear.high).toBe(108)
    expect(bear.low).toBe(107)
  })
})

describe('detectOrderBlock', () => {
  it('finds demand OB (last bearish candle before bullish impulse)', () => {
    // bars[3] is a big bull impulse; bars[2] is bearish → demand OB
    const bars = [
      mkBar(100,105,98,103), mkBar(103,106,101,102),
      mkBar(102,103,100,101), // bearish OB candidate (close < open)
      mkBar(101,115,100,113), // big bull impulse
      mkBar(113,116,112,115),
    ]
    const ob = detectOrderBlock(bars)
    expect(ob).not.toBeNull()
    expect(ob.type).toBe('demand')
  })
})

describe('findEngulfing', () => {
  it('detects bullish engulfing', () => {
    const bars = [
      mkBar(105,106,102,103), // bearish (open>close)
      mkBar(102,108,101,107), // bullish body > prev body → engulfing
    ]
    const eng = findEngulfing(bars)
    expect(eng).toHaveLength(1)
    expect(eng[0].type).toBe('BULL')
    expect(eng[0].index).toBe(1)
  })
})

describe('detectLiquidityZones', () => {
  it('finds equal highs within 0.1% tolerance', () => {
    const bars = [
      mkBar(98, 100.0, 97, 99),
      mkBar(99, 102,   98, 101),
      mkBar(101,100.05,99, 100), // high ≈ first bar
    ]
    const zones = detectLiquidityZones(bars)
    const eqH = zones.filter(z => z.type === 'equal_highs')
    expect(eqH.length).toBeGreaterThanOrEqual(1)
  })
})

describe('fibRetracement', () => {
  it('computes levels from swing leg', () => {
    const levels = fibRetracement(110, 100)
    expect(levels.level618).toBeCloseTo(103.82, 1)
    expect(levels.level500).toBeCloseTo(105, 1)
    expect(levels.level382).toBeCloseTo(106.18, 1)
  })
})

describe('extractFeatures', () => {
  it('returns tokens string and features object', () => {
    // Build minimal realistic bar arrays
    const mkBars = (n, baseClose = 150) =>
      Array.from({ length: n }, (_, i) => ({
        open: baseClose + i * 0.1, high: baseClose + i * 0.1 + 1,
        low: baseClose + i * 0.1 - 1, close: baseClose + i * 0.1 + 0.05,
      }))
    const htfDaily = mkBars(60, 148)  // ≥ MIN_BARS(50) required
    const htf1h    = mkBars(48, 149)
    const ltf      = mkBars(60, 150)  // ≥ MIN_BARS(50) required
    const { tokens, features } = extractFeatures(htfDaily, htf1h, ltf)
    expect(typeof tokens).toBe('string')
    expect(tokens).toContain('HTF(1D)')
    expect(tokens).toContain('LTF(15M)')
    expect(features).toHaveProperty('ltf')
    expect(features).toHaveProperty('currentPrice')
  })
})
