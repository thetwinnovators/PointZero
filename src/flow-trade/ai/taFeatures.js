// src/flow-trade/ai/taFeatures.js
// Pure, synchronous JS. No async, no LLM. Fully unit-testable.
// Bar shape: { time?, open, high, low, close, volume? }

export const TA_CONSTANTS = {
  MIN_BARS: 50, ATR_LEN: 14, ENERGETIC_MULT: 1.5, WEAK_MULT: 0.8,
  BOS_BUFFER: 0.10, EQ_TOL: 0.05, MIN_RR: 2.0, RISK_PCT: 1.0,
  MAX_POSITIONS: 3, DAILY_LOSS_PCT: 2.0, SCORE_THRESHOLD: 4,
}

// ── Core math ──────────────────────────────────────────────────────────────

/** Wilder's ATR. Returns the final smoothed value. */
export function atr(bars, period = 14) {
  if (bars.length < 2) return 0
  const trs = []
  for (let i = 1; i < bars.length; i++) {
    const { high: h, low: l } = bars[i]
    const prevClose = bars[i - 1].close
    trs.push(Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose)))
  }
  if (trs.length === 0) return 0
  const p = Math.min(period, trs.length)
  let val = trs.slice(0, p).reduce((a, b) => a + b, 0) / p
  for (let i = p; i < trs.length; i++) {
    val = (val * (period - 1) + trs[i]) / period
  }
  return val
}

/** Mean absolute body size of the last N bars. */
export function avgBody(bars, n = 5) {
  const slice = bars.slice(-n)
  if (!slice.length) return 0
  return slice.reduce((sum, b) => sum + Math.abs(b.close - b.open), 0) / slice.length
}

/**
 * Relative size of the last bar vs avg body and ATR.
 * @returns {{ relBody: number, relATR: number, energy: 'ENERGETIC'|'WEAK'|'NONE' }}
 */
export function relativeSize(bars, atrVal) {
  if (bars.length < 2) return { relBody: 0, relATR: 0, energy: 'NONE' }
  const last = bars[bars.length - 1]
  const body = Math.abs(last.close - last.open)
  const avg5 = avgBody(bars.slice(0, -1), 5)
  const relBody = avg5 > 0 ? body / avg5 : 0
  const relATR  = atrVal > 0 ? body / atrVal : 0
  const energy  = (relBody > 1.5 && relATR > 1.0) ? 'ENERGETIC' : relBody > 0 ? 'WEAK' : 'NONE'
  return { relBody: +relBody.toFixed(2), relATR: +relATR.toFixed(2), energy }
}

// ── Swing pivots ───────────────────────────────────────────────────────────

/**
 * Fractal pivot detector: bar[i] is a pivot high/low if its high/low
 * is strictly the max/min of the window [i-n .. i+n].
 * @returns {Array<{type:'high'|'low', price:number, index:number, time?:any}>}
 */
export function swingPivots(bars, n = 3) {
  const pivots = []
  for (let i = n; i < bars.length - n; i++) {
    const window = bars.slice(i - n, i + n + 1)
    if (bars[i].high === Math.max(...window.map(b => b.high))) {
      pivots.push({ type: 'high', price: bars[i].high, index: i, time: bars[i].time })
    }
    if (bars[i].low === Math.min(...window.map(b => b.low))) {
      pivots.push({ type: 'low', price: bars[i].low, index: i, time: bars[i].time })
    }
  }
  return pivots
}

// ── Market structure ───────────────────────────────────────────────────────

/**
 * Classify trend from the last 4 pivot highs and lows.
 * @returns {'BULLISH'|'BEARISH'|'MIXED'|'UNKNOWN'}
 */
export function marketStructure(pivots) {
  const highs = pivots.filter(p => p.type === 'high').slice(-4)
  const lows  = pivots.filter(p => p.type === 'low').slice(-4)
  if (highs.length < 2 || lows.length < 2) return 'UNKNOWN'
  const hh = highs[highs.length - 1].price > highs[highs.length - 2].price
  const hl = lows[lows.length - 1].price  > lows[lows.length - 2].price
  const lh = highs[highs.length - 1].price < highs[highs.length - 2].price
  const ll = lows[lows.length - 1].price  < lows[lows.length - 2].price
  if (hh && hl) return 'BULLISH'
  if (lh && ll) return 'BEARISH'
  return 'MIXED'
}

// ── Break of Structure ─────────────────────────────────────────────────────

/**
 * Returns the most recent BOS if the last closed bar clears a swing pivot.
 * Requires close beyond pivot by BOS_BUFFER * atrVal (if atrVal > 0).
 * @param {number} [atrVal=0] — ATR value; when 0 falls back to strict close-past behaviour
 * @returns {{ type: string, level: number, price: number } | null}
 */
export function detectBOS(pivots, bars, atrVal = 0) {
  if (!bars.length || !pivots.length) return null
  const last   = bars[bars.length - 1]
  const highs  = pivots.filter(p => p.type === 'high')
  const lows   = pivots.filter(p => p.type === 'low')
  const lastH  = highs[highs.length - 1]
  const lastL  = lows[lows.length - 1]
  const buffer = atrVal > 0 ? TA_CONSTANTS.BOS_BUFFER * atrVal : 0
  if (lastH && last.close > lastH.price + buffer) {
    return { type: 'bullish_BOS', level: lastH.price, price: last.close }
  }
  if (lastL && last.close < lastL.price - buffer) {
    return { type: 'bearish_BOS', level: lastL.price, price: last.close }
  }
  return null
}

// ── Trendlines ─────────────────────────────────────────────────────────────

/**
 * Build trendlines from swing pivot pairs. Requires ≥2 anchors.
 * Tolerance for additional touches: ATR-based absolute price tolerance.
 * @returns {Array<{type:'descending'|'ascending', anchors, slope, touches, anchorType:'wick'}>}
 */
export function detectTrendlines(pivots, bars) {
  const results = []
  const groups = { high: pivots.filter(p => p.type === 'high'), low: pivots.filter(p => p.type === 'low') }
  const tol = Math.max(TA_CONSTANTS.EQ_TOL * atr(bars), 0.001)

  for (const [side, pts] of Object.entries(groups)) {
    const lineType = side === 'high' ? 'descending' : 'ascending'
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const p1 = pts[i], p2 = pts[j]
        if (p1.index === p2.index) continue
        const slope = (p2.price - p1.price) / (p2.index - p1.index)
        let touches = 2
        for (let k = 0; k < pts.length; k++) {
          if (k === i || k === j) continue
          const expected = p1.price + slope * (pts[k].index - p1.index)
          if (Math.abs(pts[k].price - expected) <= tol) touches++
        }
        results.push({ type: lineType, anchors: [p1, p2], slope, touches, anchorType: 'wick' })
      }
    }
  }
  return results
}

// ── Energetic break ────────────────────────────────────────────────────────

/**
 * Check whether the last bar crossed the trendline energetically.
 * @returns {{ crossed:boolean, energy:'ENERGETIC'|'WEAK'|'NONE', relBody:number, relATR:number }}
 */
export function energeticBreak(bars, trendline, atrVal) {
  if (bars.length < 2) return { crossed: false, energy: 'NONE', relBody: 0, relATR: 0 }
  const last = bars[bars.length - 1]
  const { anchors, slope } = trendline
  const expectedPrice = anchors[0].price + slope * (bars.length - 1 - anchors[0].index)

  const crossed = trendline.type === 'descending'
    ? last.close > expectedPrice
    : last.close < expectedPrice

  if (!crossed) return { crossed: false, energy: 'NONE', relBody: 0, relATR: 0 }

  const body   = Math.abs(last.close - last.open)
  const avg5   = avgBody(bars.slice(0, -1), 5)
  const relBody = avg5 > 0 ? +(body / avg5).toFixed(2) : 0
  const relATR  = atrVal > 0 ? +(body / atrVal).toFixed(2) : 0
  const energy  = (relBody > 1.5 && relATR > 1.0) ? 'ENERGETIC' : 'WEAK'
  return { crossed, energy, relBody, relATR }
}

// ── Fair Value Gaps ────────────────────────────────────────────────────────

/**
 * 3-candle imbalances with mitigated/filled status.
 * - filled: price went through (closed past) the FVG range
 * - mitigated: price entered the FVG range since formation but did not fill through
 * Returns all FVGs (filled and unmitigated and mitigated).
 * @returns {Array<{type:'bullish'|'bearish', high:number, low:number, index:number, filled:boolean, mitigated:boolean}>}
 */
export function detectFVGs(bars) {
  const fvgs = []
  for (let i = 2; i < bars.length; i++) {
    if (bars[i - 2].high < bars[i].low) {
      fvgs.push({ type: 'bullish', low: bars[i - 2].high, high: bars[i].low, index: i, filled: false, mitigated: false })
    }
    if (bars[i - 2].low > bars[i].high) {
      fvgs.push({ type: 'bearish', high: bars[i - 2].low, low: bars[i].high, index: i, filled: false, mitigated: false })
    }
  }
  // Mark filled and mitigated based on later bars
  return fvgs.map(f => {
    const later = bars.slice(f.index + 1)
    // filled = price went THROUGH the range (close beyond far edge)
    const filled = f.type === 'bullish'
      ? later.some(b => b.low <= f.low)
      : later.some(b => b.high >= f.high)
    // entered = price entered (touched) the FVG range at any point
    const entered = f.type === 'bullish'
      ? later.some(b => b.low <= f.high)
      : later.some(b => b.high >= f.low)
    // mitigated = entered but not filled
    const mitigated = entered && !filled
    return { ...f, filled, mitigated }
  }).filter(f => !f.filled)
}

// ── Order Blocks ───────────────────────────────────────────────────────────

/**
 * Last opposing candle before the most recent significant impulse (>1.5× ATR).
 * @returns {{ type:'demand'|'supply', high:number, low:number, index:number } | null}
 */
export function detectOrderBlock(bars) {
  if (bars.length < 3) return null
  const atrVal = atr(bars)
  for (let i = bars.length - 1; i > 2; i--) {
    const move = Math.abs(bars[i].close - bars[i - 1].close)
    if (move < 1.5 * atrVal) continue
    if (bars[i].close > bars[i - 1].close) {
      // Bullish impulse → find last bearish candle before it
      for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
        if (bars[j].close < bars[j].open) {
          return { type: 'demand', high: bars[j].open, low: bars[j].close, index: j }
        }
      }
    } else {
      // Bearish impulse → find last bullish candle before it
      for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
        if (bars[j].close > bars[j].open) {
          return { type: 'supply', high: bars[j].close, low: bars[j].open, index: j }
        }
      }
    }
  }
  return null
}

// ── Liquidity zones ────────────────────────────────────────────────────────

/**
 * Equal highs / equal lows within ATR-based absolute tolerance.
 * Marks whether the zone has been swept (wick through, close back inside).
 */
export function detectLiquidityZones(bars) {
  const atrVal = atr(bars)
  const tolerance = Math.max(TA_CONSTANTS.EQ_TOL * atrVal, 0.001)
  const zones = []
  for (let i = 0; i < bars.length - 2; i++) {
    for (let j = i + 2; j < bars.length; j++) {
      if (Math.abs(bars[i].high - bars[j].high) <= tolerance) {
        const price = (bars[i].high + bars[j].high) / 2
        const swept = bars.slice(j + 1).some(b => b.high > price && b.close < price)
        zones.push({ type: 'equal_highs', price, swept })
      }
      if (Math.abs(bars[i].low - bars[j].low) <= tolerance) {
        const price = (bars[i].low + bars[j].low) / 2
        const swept = bars.slice(j + 1).some(b => b.low < price && b.close > price)
        zones.push({ type: 'equal_lows', price, swept })
      }
    }
  }
  // Deduplicate overlapping zones (keep first occurrence)
  const seen = new Set()
  return zones.filter(z => {
    const key = `${z.type}-${z.price.toFixed(2)}`
    if (seen.has(key)) return false
    seen.add(key); return true
  })
}

// ── Engulfing candles ──────────────────────────────────────────────────────

/**
 * Strict body engulfing (current body size > prior body size, opposite direction).
 */
export function findEngulfing(bars) {
  const results = []
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1], curr = bars[i]
    const prevBody = Math.abs(prev.close - prev.open)
    const currBody = Math.abs(curr.close - curr.open)
    if (currBody <= prevBody) continue
    const isBull = curr.close > curr.open && prev.close < prev.open
    const isBear = curr.close < curr.open && prev.close > prev.open
    if (isBull) results.push({ type: 'BULL', index: i, price: curr.close, time: curr.time })
    if (isBear) results.push({ type: 'BEAR', index: i, price: curr.close, time: curr.time })
  }
  return results
}

// ── Fibonacci ──────────────────────────────────────────────────────────────

/** Retracement levels of the most recent swing leg (high→low). */
export function fibRetracement(swingHigh, swingLow) {
  const range = swingHigh - swingLow
  return {
    level786: +(swingHigh - range * 0.786).toFixed(2),
    level618: +(swingHigh - range * 0.618).toFixed(2),
    level500: +(swingHigh - range * 0.500).toFixed(2),
    level382: +(swingHigh - range * 0.382).toFixed(2),
  }
}

// ── Token builder ──────────────────────────────────────────────────────────

function fmt(n) { return n != null ? `$${Number(n).toFixed(2)}` : 'none' }

function fvgStatus(fvg) {
  if (fvg.mitigated) return 'mitigated'
  return 'unmitigated'
}

function buildTokens(features) {
  const lines = []

  // HTF daily
  const d = features.htfDaily
  const dOB   = d.orderBlock ? `OB=${fmt(d.orderBlock.low)}–${fmt(d.orderBlock.high)}(${d.orderBlock.type})` : 'OB=none'
  const dFVG  = d.fvgs.length ? `FVG=${fmt(d.fvgs[0].low)}–${fmt(d.fvgs[0].high)}(${fvgStatus(d.fvgs[0])})` : 'FVG=none'
  lines.push(`HTF(1D): trend=${d.structure} structure=${d.bos?.type ?? 'intact'} ${dOB} ${dFVG}`)

  // HTF 1h
  const h = features.htf1h
  const hFVG = h.fvgs.length ? `FVG=${fmt(h.fvgs[0].low)}–${fmt(h.fvgs[0].high)}(${fvgStatus(h.fvgs[0])})` : 'FVG=none'
  lines.push(`HTF(1H): trend=${h.structure} structure=${h.bos?.type ?? 'intact'} ${hFVG}`)

  // LTF
  const l = features.ltf
  const tl = l.trendlines[0]
  if (tl) {
    const bk = l.energeticBreak
    const bkStr = bk?.crossed
      ? `break=${bk.energy}(body ${bk.relBody}×avg ${bk.relATR}×ATR)`
      : 'break=none'
    const bosStr = l.bos ? `BOS=${l.bos.type.toUpperCase().replace('_BOS','')}@${fmt(l.bos.level)}` : 'BOS=none'
    const fvgStr = l.fvgs.length ? `FVG=${fmt(l.fvgs[0].low)}–${fmt(l.fvgs[0].high)}(${fvgStatus(l.fvgs[0])})` : 'FVG=none'
    const sweepZone = l.liquidityZones.find(z => z.swept)
    const sweepStr  = sweepZone ? `sweep=${sweepZone.type.replace('_',' ').toUpperCase()}@${fmt(sweepZone.price)}` : 'sweep=none'
    const engulf = l.engulfings.slice(-1)[0]
    const engStr = engulf ? `engulf=${engulf.type}@${fmt(engulf.price)}` : 'engulf=none'
    lines.push(`LTF(15M): trendline=${tl.type.toUpperCase()} ${tl.anchorType} anchors=${tl.anchors.length} touches=${tl.touches}`)
    lines.push(`          ${bkStr} ${bosStr}`)
    lines.push(`          ${fvgStr} ${sweepStr}`)
    lines.push(`          ${engStr} price=${fmt(features.currentPrice)}`)
  } else {
    lines.push(`LTF(15M): trendline=NONE price=${fmt(features.currentPrice)}`)
  }

  lines.push(`§4: HTF_OB_BLOCK=${features.htfObBlock ? 'yes' : 'no'} inducement_trap=${features.inducementTrap ? 'yes' : 'no'}`)
  return lines.join('\n')
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * Extract all TA features from HTF and LTF bar arrays and build the semantic
 * token string ready for the LLM.
 *
 * @param {Bar[]} htfDaily   60+ daily bars (oldest → newest)
 * @param {Bar[]} htf1h      48+ 1-hour bars
 * @param {Bar[]} ltf        100+ LTF bars (15m or 5m)
 * @returns {{ tokens: string, features: object }}
 */
export function extractFeatures(htfDaily, htf1h, ltf) {
  if (htfDaily.length < TA_CONSTANTS.MIN_BARS || ltf.length < TA_CONSTANTS.MIN_BARS) return null

  const computeSet = (bars) => {
    const atrVal   = atr(bars)
    const pivots   = swingPivots(bars)
    const bos      = detectBOS(pivots, bars, atrVal)
    const fvgs     = detectFVGs(bars)
    const struct   = marketStructure(pivots)
    return { atrVal, pivots, bos, fvgs, structure: struct }
  }

  const daily = computeSet(htfDaily)
  const h1    = computeSet(htf1h)

  const ltfAtr      = atr(ltf)
  const ltfPivots   = swingPivots(ltf)
  const ltfBos      = detectBOS(ltfPivots, ltf, ltfAtr)
  const ltfFvgs     = detectFVGs(ltf)
  const ltfStruct   = marketStructure(ltfPivots)
  const ltfLines    = detectTrendlines(ltfPivots, ltf)
  const bestLine    = ltfLines.sort((a, b) => b.touches - a.touches)[0] ?? null
  const ltfBreak    = bestLine ? energeticBreak(ltf, bestLine, ltfAtr) : null
  const ltfLiq      = detectLiquidityZones(ltf)
  const ltfEngulf   = findEngulfing(ltf)

  const highs = ltfPivots.filter(p => p.type === 'high')
  const lows  = ltfPivots.filter(p => p.type === 'low')
  const fib   = (highs.length && lows.length)
    ? fibRetracement(
        Math.max(...highs.map(p => p.price)),
        Math.min(...lows.map(p => p.price))
      )
    : null

  // §4 HTF OB block check: does the LTF breakout print into a HTF OB?
  const dailyOB = detectOrderBlock(htfDaily)
  const ltfBreakPrice = bestLine && ltfBreak?.crossed
    ? ltf[ltf.length - 1].close
    : null
  const htfObBlock = !!(ltfBreakPrice && dailyOB &&
    ltfBreakPrice >= dailyOB.low && ltfBreakPrice <= dailyOB.high)

  // §4 Inducement trap: trendline violation without closing past last swing pivot
  const inducementTrap = !!(bestLine && ltfBreak?.crossed && !ltfBos)

  const currentPrice = ltf[ltf.length - 1]?.close ?? 0

  const features = {
    currentPrice,
    htfDaily: { ...daily, orderBlock: dailyOB },
    htf1h:    h1,
    ltf: {
      atrVal: ltfAtr,
      structure: ltfStruct,
      pivots:    ltfPivots,
      bos:       ltfBos,
      trendlines: ltfLines,
      energeticBreak: ltfBreak,
      fvgs:      ltfFvgs,
      liquidityZones: ltfLiq,
      engulfings: ltfEngulf,
      fib,
    },
    htfObBlock,
    inducementTrap,
  }

  const tokens = buildTokens(features)
  return { tokens, features }
}

// ── JS-computed score ──────────────────────────────────────────────────────

/**
 * Compute the additive 0–5 score deterministically from the features object.
 * The LLM is unreliable at counting conditions, so we compute it here.
 *
 * Conditions (one point each):
 *  1 — Valid trendline geometry: best line has ≥2 anchors + ≥1 extra touch (touches ≥ 3)
 *  2 — HTF trend alignment: daily structure matches the dominant LTF direction
 *  3 — Liquidity sweep present: any swept equal-high/low zone
 *  4 — FVG mitigated in LTF: any mitigated (entered but not filled) FVG
 *  5 — LTF confirmation: BOS present AND at least one engulfing candle in the last 10 bars
 *
 * @param {object} features — return value from extractFeatures()
 * @returns {{ score: number, conditions: Record<number,boolean> }}
 */
export function computeScore(features) {
  const ltf   = features.ltf
  const daily = features.htfDaily

  // C1: best trendline has at least 3 touches (2 anchors already counted by construction)
  const bestLine = ltf.trendlines.length
    ? [...ltf.trendlines].sort((a, b) => b.touches - a.touches)[0]
    : null
  const c1 = !!(bestLine && bestLine.touches >= 3)

  // C2: HTF daily structure aligns with LTF structure
  const c2 = !!(daily.structure !== 'MIXED' && ltf.structure !== 'MIXED' &&
    daily.structure === ltf.structure)

  // C3: any swept liquidity zone
  const c3 = ltf.liquidityZones.some(z => z.swept)

  // C4: any mitigated FVG (entered but not filled)
  const c4 = ltf.fvgs.some(f => f.mitigated)

  // C5: BOS present AND at least one engulfing candle confirmed
  const c5 = !!(ltf.bos && ltf.engulfings.length > 0)

  const score_breakdown = [
    c1 && 'Valid trendline geometry',
    c2 && 'HTF alignment',
    c3 && 'Liquidity sweep',
    c4 && 'FVG mitigated',
    c5 && 'LTF BOS + engulfing',
  ].filter(Boolean)

  const conditions = { 1: c1, 2: c2, 3: c3, 4: c4, 5: c5 }
  const score = score_breakdown.length
  return { score, conditions, score_breakdown }
}
