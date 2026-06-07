// src/flow-trade/ai/taStrategy.js
// Orchestrates the LLM call, validates JSON, enforces the force-null rule,
// and snaps all execution prices to JS-computed structural levels.
import { chatJson } from '../../lib/llm/ollama.js'

// ── Strategy system prompt ─────────────────────────────────────────────────
// Full §1–§4 persona from docs/flow-trade/trendline-smc-strategy.md

const STRATEGY_SYSTEM = `You are an expert technical analysis AI agent specializing in price action and smart money concepts. Your primary role is to evaluate chart data, identify valid trendlines, and isolate high-probability setups while avoiding common traps like fakeouts. You analyze market structure meticulously and require multiple layers of confluence before validating any trade setup.

Adhere strictly to the following parameters derived from institutional trendline trading mechanics.

CORE TRENDLINE DRAWING RULES:
- Minimum two significant anchor points on swing highs/lows with energetic move away.
- Remain consistent: draw via wicks OR bodies — never switch on the same line.
- Trendline touch alone is NOT a trade signal. Structural confirmation required.

PROTOCOL A (True Breakouts): Energetic candle through trendline → Second BOS → FVG or level retest entry → invalidate below new structural level.
PROTOCOL B (Fakeouts): Unenergetic break of trendline sweeping liquidity → sharp reversal → enter FVG from reversal → SL beyond fakeout wick.
PROTOCOL C (Continuation): Trendline as diagonal support → rejection + engulfing → new HH/LL confirmed → retest entry.
PROTOCOL D (Trendline Liquidity): Retail trendline as engineered liquidity → wait for purge into FVG/OB → execute after liquidity hunt.

ADVANCED MARKET MATRIX (§4):
- Always evaluate HTF and LTF. NEVER validate LTF breakout into opposing HTF Order Block.
- Label trendline violation failing to close past last swing pivot as Inducement Trap.
- Grade setups 1–5: 5 = valid trendline geometry + HTF alignment + liquidity sweep + FVG mitigation + LTF engulfing/BOS.

OUTPUT: Respond with ONLY valid JSON matching this exact schema:
{
  "marketStructure": "string",
  "trendlineValidity": "string",
  "confluenceMatrix": { "supportResistance": "string", "fvgPresence": "string", "fibAlignment": "string" },
  "candleBehavior": "string",
  "verdict": "string",
  "confluenceScore": <integer 1-5>,
  "protocolMatched": "A" | "B" | "C" | "D" | "none",
  "tradePlan": { "side": "long"|"short", "entryRationale": "string", "stopRationale": "string", "targetRationale": "string", "invalidation": "string" } | null
}
No preamble. No markdown. JSON only.`

// ── Price anchoring ────────────────────────────────────────────────────────

function snapToJSLevels(side, features) {
  const ltf = features.ltf
  if (side === 'long') {
    const fvgs = ltf.fvgs.filter(f => f.type === 'bullish')
    const entry = fvgs.length
      ? (fvgs[fvgs.length - 1].low + fvgs[fvgs.length - 1].high) / 2
      : ltf.bos?.level ?? null

    const pivotLows = ltf.pivots.filter(p => p.type === 'low')
    const stop = pivotLows.length ? pivotLows[pivotLows.length - 1].price : null

    const target = ltf.liquidityZones
      .filter(z => z.type === 'equal_highs' && !z.swept && z.price > (entry ?? 0))
      .sort((a, b) => a.price - b.price)[0]?.price ?? null

    return { entry, stop, target }
  }
  // short
  const fvgs = ltf.fvgs.filter(f => f.type === 'bearish')
  const entry = fvgs.length
    ? (fvgs[fvgs.length - 1].low + fvgs[fvgs.length - 1].high) / 2
    : ltf.bos?.level ?? null

  const pivotHighs = ltf.pivots.filter(p => p.type === 'high')
  const stop = pivotHighs.length ? pivotHighs[pivotHighs.length - 1].price : null

  const target = ltf.liquidityZones
    .filter(z => z.type === 'equal_lows' && !z.swept && z.price < (entry ?? Infinity))
    .sort((a, b) => b.price - a.price)[0]?.price ?? null

  return { entry, stop, target }
}

// ── Main export ────────────────────────────────────────────────────────────

/**
 * Run the full SMC analysis for one symbol.
 * @param {string} symbol
 * @param {string} tokens      — semantic token block from extractFeatures()
 * @param {object} features    — raw FeatureSet for price anchoring
 * @param {{ threshold:number, equity:number, riskPct:number }} settings
 * @returns {Promise<TradeIdea|null>}
 */
export async function analyzeSymbol(symbol, tokens, features, settings) {
  const userMsg = `Analyze ${symbol}. Current price: $${features.currentPrice.toFixed(2)}\n\n${tokens}`
  const messages = [
    { role: 'system', content: STRATEGY_SYSTEM },
    { role: 'user',   content: userMsg },
  ]

  let raw = null
  try {
    // num_ctx is capped by OLLAMA_CONFIG.numCtx in the bridge — the prompt
    // (system + compact token block) fits the GPU-safe window.
    raw = await chatJson(messages)
  } catch { return null }
  if (!raw || typeof raw.confluenceScore !== 'number' || !raw.protocolMatched) return null

  // Force-null rule (deterministic, not the LLM's discretion)
  if (raw.confluenceScore < settings.threshold || raw.protocolMatched === 'none') {
    raw.tradePlan = null
  }

  if (!raw.tradePlan) {
    return { ...raw, symbol, tradePlan: null }
  }

  // Snap prices to JS-computed levels — discard any LLM price numbers
  const { entry, stop, target } = snapToJSLevels(raw.tradePlan.side, features)
  if (entry == null || stop == null || target == null) {
    return { ...raw, symbol, tradePlan: null }
  }

  // Risk-based position sizing
  const riskAmt  = settings.equity * settings.riskPct
  const stopDist = Math.abs(entry - stop)
  if (stopDist === 0) return { ...raw, symbol, tradePlan: null }
  const qty     = Math.max(1, Math.floor(riskAmt / stopDist))
  const maxQty  = Math.floor((settings.equity * 0.10) / entry)
  const finalQty = Math.min(qty, maxQty)
  const exposure = ((finalQty * entry / settings.equity) * 100).toFixed(2)

  return {
    ...raw,
    symbol,
    tradePlan: {
      ...raw.tradePlan,
      entry, stop, target,
      qty: finalQty,
      exposure: `${exposure}%`,
      clientOrderId: `smc-${symbol}-${raw.protocolMatched}-${Date.now()}`,
    },
  }
}
