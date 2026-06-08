// src/flow-trade/ai/taStrategy.js
// Orchestrates the LLM call, enforces hard rejection gates, and computes
// execution plan (entry/stop/target) from JS-computed structural levels.
// Score is computed deterministically by JS (computeScore in taFeatures.js) —
// we only ask the model for direction and protocol classification.
import { chatJson } from '../../lib/llm/ollama.js'
import { TA_CONSTANTS, computeScore } from './taFeatures.js'

const { MIN_RR, SCORE_THRESHOLD } = TA_CONSTANTS

// ── Minimal model prompt — direction + protocol only ──────────────────────
// Scoring is now done in JS. The model only needs to:
//   1. Commit to a direction (LONG or SHORT) based on structure and trendline.
//   2. Classify the setup protocol (A/B/C/D) or NONE if no setup is forming.
//   3. Describe the entry candle and structure in one line each.
// Keeping this short (<200 tokens) so small Ollama models follow it reliably.

const STRATEGY_SYSTEM = `You are a technical analysis classifier for day-trading. Read OHLCV feature tokens and output JSON.

DIRECTION (required — always LONG or SHORT, never NONE unless there is zero trendline in the data):
- Descending trendline with confirmed bullish break/BOS → LONG
- Descending trendline with continuation or no break → SHORT
- Ascending trendline with confirmed bearish break/BOS → SHORT
- Ascending trendline with continuation or no break → LONG

PROTOCOL (pick the best match or NONE):
A — True Breakout: energetic close through trendline + 2nd BOS confirmed
B — Fakeout Reversal: weak break sweeping equal highs/lows + opposing engulfing
C — Continuation Retest: trendline as support/resistance + engulfing + new HH/LL
D — Liquidity Hunt: sweep of equal highs/lows + FVG tap entry after sweep

Return ONLY valid JSON, no prose:
{"direction":"SHORT","protocol":"D","structure":"one-line summary","trendline":{"type":"DESCENDING","basis":"WICKS","anchors":2,"touches":3},"confluence":{"sr_level":null,"fvg":{"range":[100.0,101.5],"mitigated":true,"timeframe":"LTF"},"liquidity_sweep":true,"fib_alignment":null},"entry_candle":"bearish engulfing at supply zone"}`

// ── Gate 2: direction vs protocol conflict (protocol-aware) ───────────────

function gateDirectionConflict(direction, protocol, ltfStructure) {
  const dir   = direction?.toUpperCase()
  const proto = protocol?.toUpperCase()
  // Only Protocol C (Continuation) must follow the trend.
  // Protocols A/B/D are explicitly counter-trend or post-sweep — no conflict.
  if (proto === 'C') {
    if (dir === 'LONG'  && ltfStructure === 'BEARISH')
      return 'Protocol C LONG proposed against BEARISH LTF structure'
    if (dir === 'SHORT' && ltfStructure === 'BULLISH')
      return 'Protocol C SHORT proposed against BULLISH LTF structure'
  }
  return null
}

// ── Helper: build a rejected idea object ─────────────────────────────────

function reject(base, code, detail, gate) {
  return {
    ...base,
    verdict_type:     code,
    protocol:         'NONE',
    direction:        'NONE',
    score:            0,
    score_breakdown:  [],
    failed_gate:      gate,
    rejection_reason: code,
    rejection_detail: detail,
    plan:             null,
    clientOrderId:    null,
  }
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
  const userMsg = `Classify ${symbol}. Current price: $${features.currentPrice.toFixed(2)}\n\n${tokens}`
  const messages = [
    { role: 'system', content: STRATEGY_SYSTEM },
    { role: 'user',   content: userMsg },
  ]

  let raw = null
  try { raw = await chatJson(messages) } catch { return null }

  // SCHEMA_ERROR — model returned nothing or missing required direction field
  if (!raw || typeof raw.direction !== 'string') {
    return {
      symbol, timestamp_utc: new Date().toISOString(),
      verdict_type: 'SCHEMA_ERROR', protocol: 'NONE', direction: 'NONE',
      score: 0, score_breakdown: [],
      structure: '', trendline: null, confluence: null, entry_candle: '',
      failed_gate: 'SCHEMA_ERROR',
      rejection_reason: 'SCHEMA_ERROR',
      rejection_detail: 'Model returned missing or malformed output',
      plan: null, clientOrderId: null, execution: null,
    }
  }

  const now       = new Date().toISOString()
  const direction = (raw.direction ?? '').toUpperCase()
  const protocol  = raw.protocol  ?? 'NONE'

  // Base idea — analysis text always preserved for UI display
  const base = {
    symbol,
    timestamp_utc:    now,
    verdict_type:     'NO_IDEA',
    protocol,
    direction,
    score:            0,
    score_breakdown:  [],
    structure:        raw.structure    ?? '',
    trendline:        raw.trendline    ?? { type: 'NONE', basis: 'NONE', anchors: 0, touches: 0 },
    confluence:       raw.confluence   ?? { sr_level: null, fvg: null, liquidity_sweep: false, fib_alignment: null },
    entry_candle:     raw.entry_candle ?? '',
    failed_gate:      null,
    rejection_reason: null,
    rejection_detail: null,
    plan:             null,
    clientOrderId:    null,
    execution:        null,
  }

  // Gate 3 — Indecisive
  if (!direction || direction === 'NONE') {
    return reject(base, 'INDECISIVE', 'Model could not commit to LONG or SHORT direction', 'GATE_3')
  }

  // Gate 2 — Direction vs Protocol conflict
  const dirConflict = gateDirectionConflict(direction, protocol, features.ltf?.structure)
  if (dirConflict) {
    return reject(base, 'DIRECTION_CONFLICT', dirConflict, 'GATE_2')
  }

  // Gates 4, 5, 6 — Levels, RR, Size (computed from JS price anchors)
  const planResult = computePlan(
    direction, features, features.currentPrice,
    settings.equity ?? 50000, settings.riskPct ?? 0.01,
  )
  if (planResult.verdict_type !== 'TRADE') {
    const gate = planResult.verdict_type === 'LEVELS_INVALID' ? 'GATE_4'
               : planResult.verdict_type === 'RR_TOO_LOW'     ? 'GATE_5'
               :                                                 'GATE_6'
    return reject(base, planResult.verdict_type, planResult.reason, gate)
  }

  // All hard gates passed — now compute score
  const { score, score_breakdown } = computeScore(features)

  if (score < SCORE_THRESHOLD) {
    return {
      ...base,
      verdict_type:     'NO_IDEA',
      score,
      score_breakdown,
      rejection_reason: 'NO_IDEA',
      rejection_detail: `Score ${score} < threshold ${SCORE_THRESHOLD}. Conditions met: ${score_breakdown.join(', ') || 'none'}`,
    }
  }

  return {
    ...base,
    verdict_type:    'TRADE',
    score,
    score_breakdown,
    plan:            planResult.plan,
    clientOrderId:   `smc-${symbol}-${protocol}-${Date.now()}`,
  }
}
