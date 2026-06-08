// src/flow-trade/ai/taStrategy.js
// Orchestrates the LLM call, enforces hard rejection gates, and computes
// execution plan (entry/stop/target) from JS-computed structural levels.
import { chatJson } from '../../lib/llm/ollama.js'
import { TA_CONSTANTS } from './taFeatures.js'

const { MIN_RR, SCORE_THRESHOLD } = TA_CONSTANTS

// ── Strategy system prompt (~500 tokens for small local models) ────────────

const STRATEGY_SYSTEM = `You are a technical analysis agent for paper day-trading. Evaluate structured OHLCV tokens.
Reject more than you accept. Zero tradable setups is a correct and common outcome.
Prices in your output must come only from the data provided — never invent levels.

HARD REJECTION GATES (apply in order):
GATE 3 — INDECISIVE: verdict must name ONE direction. "continuation or fakeout" → INDECISIVE.
GATE 4 — DIRECTION: direction must follow structure. Bearish structure + continuation → SHORT. Bullish + continuation → LONG. Fakeout reversal → direction of confirmed reversal candle.

QUANTIFIED DEFINITIONS:
- Energetic candle: range ≥ 1.5×ATR(14)
- Weak break: range < 0.8×ATR(14)
- Valid BOS: close beyond prior pivot ≥ 0.10×ATR (wick alone is not BOS)
- Equal highs/lows: within 0.05×ATR
- FVG mitigated: price has entered the FVG range since formation (not necessarily filled)
- FVG unmitigated: price has not yet touched the FVG
- Significant anchor: fractal pivot ≥2 bars each side, move ≥1.0×ATR

PROTOCOLS:
A — True Breakout: Energetic close through line → confirmed 2nd BOS → FVG/retest entry
B — Fakeout Reversal: Weak break sweeping equal highs/lows → sharp opposing engulfing + BOS → reversal FVG entry; stop beyond fakeout wick
C — Continuation Retest: Line as diagonal support; rejection + engulfing; new HH/LL confirmed; retest entry; direction = existing trend
D — Liquidity Hunt: Retail line as institutional trap; wait for sweep + FVG/OB tap; enter AFTER liquidity hunt only. Pre-sweep entries → INDUCEMENT

SCORING (additive 0–5, count ONLY met conditions):
1 = Valid trendline geometry (≥2 significant anchors, consistent wicks/bodies, ≥1 confirming touch)
2 = HTF trend alignment (LTF direction agrees with HTF structure in tokens)
3 = Liquidity sweep present (equal highs/lows taken before entry)
4 = FVG MITIGATED in entry zone (MITIGATED=1pt, UNMITIGATED=0pt)
5 = LTF confirmation: engulfing candle AND valid BOS (both required)
Score = exact count. Trade requires score ≥ 4.

SELF-CONSISTENCY before output:
- direction agrees with structure and protocol
- entry_candle description matches direction (bearish engulfing cannot justify LONG)
- verdict names one direction
- score = exact count (not an estimate)

Return ONLY valid JSON, one object, no prose, no markdown:
{"verdict_type":"TRADE|NO_SETUP|NO_DATA|INDECISIVE|DIRECTION_CONFLICT|LEVELS_INVALID|RR_TOO_LOW|SIZE_ZERO|INDUCEMENT","protocol":"A|B|C|D|NONE","direction":"LONG|SHORT|NONE","score":0,"structure":"one-line from data","trendline":{"type":"ASCENDING|DESCENDING|NONE","basis":"WICKS|BODIES|NONE","anchors":2,"touches":4},"confluence":{"sr_level":null,"fvg":{"range":[0,0],"mitigated":false,"timeframe":"LTF"},"liquidity_sweep":false,"fib_alignment":null},"entry_candle":"description matching direction","rejection_reason":null}`

// ── Gate 2: direction must match LTF structure ─────────────────────────────

function gateDirectionConflict(direction, ltfStructure) {
  const dir = direction?.toUpperCase()
  if (dir === 'LONG'  && ltfStructure === 'BEARISH') return 'LONG proposed against BEARISH LTF structure'
  if (dir === 'SHORT' && ltfStructure === 'BULLISH') return 'SHORT proposed against BULLISH LTF structure'
  return null
}

// ── Price anchoring from JS features ──────────────────────────────────────

function snapToJSLevels(direction, features) {
  const ltf = features.ltf
  const isLong = direction === 'LONG'
  if (isLong) {
    const fvgs = ltf.fvgs.filter(f => f.type === 'bullish')
    const entry = fvgs.length ? (fvgs[fvgs.length-1].low + fvgs[fvgs.length-1].high)/2 : ltf.bos?.level ?? null
    const pivotLows = ltf.pivots.filter(p => p.type === 'low')
    const stop = pivotLows.length ? pivotLows[pivotLows.length-1].price : null
    const target = ltf.liquidityZones.filter(z => z.type==='equal_highs' && !z.swept && z.price > (entry??0)).sort((a,b)=>a.price-b.price)[0]?.price ?? null
    return { entry, stop, target }
  }
  const fvgs = ltf.fvgs.filter(f => f.type === 'bearish')
  const entry = fvgs.length ? (fvgs[fvgs.length-1].low + fvgs[fvgs.length-1].high)/2 : ltf.bos?.level ?? null
  const pivotHighs = ltf.pivots.filter(p => p.type === 'high')
  const stop = pivotHighs.length ? pivotHighs[pivotHighs.length-1].price : null
  const target = ltf.liquidityZones.filter(z => z.type==='equal_lows' && !z.swept && z.price < (entry??Infinity)).sort((a,b)=>b.price-a.price)[0]?.price ?? null
  return { entry, stop, target }
}

// ── Plan computation + Gates 4, 5, 6 ─────────────────────────────────────

function computePlan(direction, features, currentPrice, equity, riskPct) {
  const { entry, stop, target } = snapToJSLevels(direction, features)
  if (entry == null || stop == null || target == null) return { verdict_type: 'LEVELS_INVALID', reason: 'JS price anchor returned null for entry/stop/target' }

  const isLong = direction === 'LONG'
  // Gate 4: level coherence
  if (isLong) {
    if (!(stop < entry && entry < target)) return { verdict_type: 'LEVELS_INVALID', reason: `LONG needs stop(${stop?.toFixed(2)}) < entry(${entry?.toFixed(2)}) < target(${target?.toFixed(2)})` }
    if (currentPrice >= target) return { verdict_type: 'LEVELS_INVALID', reason: `current price ${currentPrice.toFixed(2)} already past target ${target.toFixed(2)}` }
  } else {
    if (!(target < entry && entry < stop)) return { verdict_type: 'LEVELS_INVALID', reason: `SHORT needs target(${target?.toFixed(2)}) < entry(${entry?.toFixed(2)}) < stop(${stop?.toFixed(2)})` }
    if (currentPrice <= target) return { verdict_type: 'LEVELS_INVALID', reason: `current price ${currentPrice.toFixed(2)} already past target ${target.toFixed(2)}` }
  }

  // Gate 5: RR floor
  const risk   = Math.abs(entry - stop)
  const reward = Math.abs(target - entry)
  const rr     = risk > 0 ? reward / risk : 0
  if (rr < MIN_RR) return { verdict_type: 'RR_TOO_LOW', reason: `RR ${rr.toFixed(2)} < minimum ${MIN_RR}` }

  // Gate 6: size from risk budget
  const dollar_risk = equity * riskPct   // riskPct is fractional (0.01 = 1%)
  const shares = Math.floor(dollar_risk / risk)
  if (shares < 1) return { verdict_type: 'SIZE_ZERO', reason: `floor(${dollar_risk.toFixed(0)} / ${risk.toFixed(2)}) = 0 shares` }

  const exposure_pct = (shares * entry / equity) * 100
  return {
    verdict_type: 'TRADE',
    plan: { entry, stop, target, rr: +rr.toFixed(2), shares, dollar_risk: +dollar_risk.toFixed(2), exposure_pct: +exposure_pct.toFixed(2) },
  }
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * Run the full SMC analysis for one symbol.
 * @param {string} symbol
 * @param {string} tokens      — semantic token block from extractFeatures()
 * @param {object} features    — raw FeatureSet for price anchoring
 * @param {{ equity:number, riskPct:number }} settings
 * @returns {Promise<TradeIdea|null>}
 */
export async function analyzeSymbol(symbol, tokens, features, settings) {
  const userMsg = `Analyze ${symbol}. Current price: $${features.currentPrice.toFixed(2)}\n\n${tokens}`
  const messages = [
    { role: 'system', content: STRATEGY_SYSTEM },
    { role: 'user',   content: userMsg },
  ]

  let raw = null
  try { raw = await chatJson(messages) } catch { return null }
  if (!raw || typeof raw.verdict_type !== 'string') return null

  const now = new Date().toISOString()
  const baseIdea = {
    symbol,
    timestamp_utc: now,
    verdict_type:   raw.verdict_type,
    protocol:       raw.protocol  ?? 'NONE',
    direction:      raw.direction ?? 'NONE',
    score:          typeof raw.score === 'number' ? raw.score : 0,
    structure:      raw.structure  ?? '',
    trendline:      raw.trendline  ?? { type: 'NONE', basis: 'NONE', anchors: 0, touches: 0 },
    confluence:     raw.confluence ?? { sr_level: null, fvg: null, liquidity_sweep: false, fib_alignment: null },
    entry_candle:   raw.entry_candle ?? '',
    rejection_reason: raw.rejection_reason ?? null,
    plan:           null,
    clientOrderId:  null,
    execution:      null,
  }

  // Non-trade verdicts: pass through (model already decided)
  if (raw.verdict_type !== 'TRADE') return baseIdea

  // Score gate: ensure score meets threshold (deterministic override)
  if (baseIdea.score < SCORE_THRESHOLD) {
    return { ...baseIdea, verdict_type: 'NO_SETUP', rejection_reason: `score ${baseIdea.score} < threshold ${SCORE_THRESHOLD}` }
  }

  // Gate 2: direction conflict (code enforces)
  const dirConflict = gateDirectionConflict(baseIdea.direction, features.ltf?.structure)
  if (dirConflict) {
    return { ...baseIdea, verdict_type: 'DIRECTION_CONFLICT', score: 0, rejection_reason: dirConflict }
  }

  // Compute plan + Gates 4, 5, 6
  const planResult = computePlan(baseIdea.direction, features, features.currentPrice, settings.equity ?? 50000, settings.riskPct ?? 0.01)
  if (planResult.verdict_type !== 'TRADE') {
    return { ...baseIdea, verdict_type: planResult.verdict_type, score: 0, rejection_reason: planResult.reason }
  }

  return {
    ...baseIdea,
    plan: planResult.plan,
    clientOrderId: `smc-${symbol}-${baseIdea.protocol}-${Date.now()}`,
  }
}
