import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime, Direction, StrategyDef } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance, nextSupport } from '../indicators.js'
import { classifyPattern } from '../candlePatternEngine.js'
import { nearestZoneForBar, type LevelZone } from '../levelZoneManager.js'
import { PLAN_B_RULE } from '../strategyLoop.js'

const COOLDOWN_MS = 30 * 60 * 1000
const EXPIRY_MS   = 30 * 60 * 1000
const MIN_RR      = 2.0

/** Ledger gate — the pattern must have EARNED its seat before it can trigger.
 *  Eligibility is decided ONCE per refresh by planBEligible() in
 *  strategyLoop.ts (record beats the learned baseline by PLAN_B_RULE's margin,
 *  positive net R, enough samples, not benched) and arrives here stamped, so
 *  the engine, the API and every page read the same verdict — no drift.
 *  A pattern below the bar still gets stamped on other strategies' signals and
 *  keeps accruing evidence; it just can't be the trigger. */

/** Regime-agnostic by hypothesis: a proven rejection pattern at structure is
 *  the trade, whatever the tape looks like. Born shadow-only, so the per-
 *  regime scorecard buckets, auto-disable, and session cells prune whichever
 *  regimes it turns out not to earn. news_distorted stays excluded scanner-
 *  wide (arbiter suppresses everything). */
const ALLOWED_REGIMES: Regime[] = [
  'trend_expansion', 'trend_pullback', 'range_mean_reversion', 'open_drive', 'no_trade_chop',
]

/** Evidence-loop context injected by the scanner per evaluation. Zones are a
 *  lazy thunk — built only after the cheap gates (regime, cooldown, pattern,
 *  ledger) pass, since zone construction runs volume-profile + swing scans. */
export interface PatternRejectionCtx {
  benchedPatterns: ReadonlySet<string>
  ledger:          ReadonlyMap<string, { planB: boolean; confidence: number; n: number }>
  getZones:        () => LevelZone[]
}

/**
 * Strategy G — Pattern Rejection (Plan B).
 *
 * The pattern ledger as a strategy factory: instead of waiting for one of the
 * six structural setups, trade the candle patterns that have PROVEN themselves
 * in the live ledger — directly, at structure.
 *
 * Fires when, on bar close:
 *   1. The 35-pattern engine reads a pattern with its confirmation candle
 *      closed in the pattern's direction (engine `confirmed`).
 *   2. That pattern is Plan B eligible: not benched, positive net R, and a
 *      confidence record that beats the system's learned baseline by the
 *      PLAN_B_RULE margin over enough samples.
 *   3. A pattern candle interacted with a key-level zone (±0.3%, wick touches
 *      count) — rejection means nothing in the middle of nowhere.
 *
 * Direction follows the pattern. Stop beyond the pattern-structure extreme
 * padded 0.1× ATR. Target: next structural level, else 2× risk — forced ≥ 2R.
 *
 * Born shadow-only like every strategy: no scorecard history → shadow tier,
 * and it climbs the same prove-first ladder or gets retired by the same rule.
 */
export class PatternRejectionRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], _vwap: number, nowMs: number, regime: Regime, ctx: PatternRejectionCtx): RawSignal | null {
    // 6 bars minimum: 4 for the engine, 6 so trend-context patterns
    // (hammer vs hanging man) classify with real drift instead of defaults.
    if (bars.length < 6) return null
    if (!ALLOWED_REGIMES.includes(regime)) return null

    const last = bars.at(-1)!
    const sym  = last.symbol
    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    const atrVal = atr(bars)
    if (atrVal <= 0) return null

    const read = classifyPattern(bars, atrVal)
    if (!read || !read.confirmed) return null
    if (ctx.benchedPatterns.has(read.type)) return null

    const record = ctx.ledger.get(read.type)
    if (!record?.planB) return null

    // Structure gate: any candle of the pattern (not the confirmation bar)
    // must have touched a key-level zone. First pattern candle checked first —
    // it's the rejection candle whose wick swept the level.
    const zones = ctx.getZones()
    if (zones.length === 0) return null
    let zone: LevelZone | null = null
    for (let i = 2; i <= read.barCount + 1; i++) {
      zone = nearestZoneForBar(bars.at(-i)!, zones)
      if (zone) break
    }
    if (!zone) return null

    const dir: Direction = read.isBullish ? 'long' : 'short'

    // Stop: beyond the extreme of the whole pattern structure (pattern candles
    // + confirmation candle), padded 0.1× ATR — the level the rejection defended.
    const span = bars.slice(-(read.barCount + 1))
    const stop = dir === 'long'
      ? Math.min(...span.map((b) => b.low))  - 0.1 * atrVal
      : Math.max(...span.map((b) => b.high)) + 0.1 * atrVal

    const risk = Math.abs(last.close - stop)
    if (risk <= 0) return null

    // Target: next structural level in the profit direction; else 2× risk.
    // No VWAP-first branch — rejections often fire AT VWAP, which would make
    // it a zero-distance target. Forced to ≥ 2R either way.
    let tgt: number
    if (dir === 'long') {
      const res = nextResistance(bars, last.close)
      tgt = res !== null ? res : last.close + 2 * risk
      if (tgt - last.close < risk * MIN_RR) tgt = last.close + 2 * risk
    } else {
      const sup = nextSupport(bars, last.close)
      tgt = sup !== null ? sup : last.close - 2 * risk
      if (last.close - tgt < risk * MIN_RR) tgt = last.close - 2 * risk
    }

    const rr = Math.abs(tgt - last.close) / risk
    if (rr < MIN_RR) return null

    this.cooldowns.set(sym, last.timestamp)

    return {
      id: randomUUID(), symbol: sym,
      setup_type: 'pattern_rejection', direction: dir,
      trigger_price: last.close, trigger_volume: last.volume,
      entry_zone_low:  dir === 'long' ? last.close         : last.close * 0.995,
      entry_zone_high: dir === 'long' ? last.close * 1.005 : last.close,
      stop_level: stop, target_level: tgt,
      risk_reward: Math.round(rr * 10) / 10,
      rationale:
        `${sym} ${read.type} (ledger confidence ${record.confidence}%, ${record.n} trades) ` +
        `confirmed at ${zone.label}; ` +
        `stop $${stop.toFixed(2)}; tgt $${tgt.toFixed(2)} → R/R ${rr.toFixed(1)}`,
      fired_at:   new Date(last.timestamp).toISOString(),
      expires_at: new Date(last.timestamp + EXPIRY_MS).toISOString(),
      regime,
    }
  }

  resetCooldowns(): void { this.cooldowns.clear() }
}

/** Machine-readable definition of the logic implemented above (spec §3.5).
 *  Honest omissions: no volume gate and no VWAP-bias gate — pattern quality is
 *  judged by the ledger record and the structure touch alone; the downstream
 *  5-criteria confirmation filter still scores VWAP bias on every signal. */
export const STRATEGY_DEF: StrategyDef = {
  id:           'pattern_rejection',
  label:        'Pattern Rejection',
  direction:    'long_short',
  regimes:      ALLOWED_REGIMES,
  regime_notes: 'Plan B — the pattern ledger as a strategy factory. Regime-agnostic by hypothesis: born shadow-only, so per-regime scorecard buckets and auto-disable prune whichever regimes it fails to earn.',
  cooldown_min: COOLDOWN_MS / 60_000,
  expiry_min:   EXPIRY_MS / 60_000,
  entry: {
    all: [
      { ind: 'pattern', op: 'confirmed', ref: 'candle_engine',
        desc: 'The 35-pattern engine reads a pattern whose confirmation candle closed in the pattern direction' },
      { ind: 'pattern_ledger', op: '>=', value: PLAN_B_RULE.minConfidenceLift,
        desc: `Ledger confidence ≥ ${PLAN_B_RULE.minConfidenceLift} points above the system's learned baseline, over ≥ ${PLAN_B_RULE.minSample} resolved trades with positive net R, and the pattern is not benched` },
      { ind: 'pattern_candle', op: 'at_zone', ref: 'key_level',
        desc: 'A pattern candle touched a key-level zone (PDH/PDL/PDC, PMH/PML, VWAP, ORH/ORL, POC/VAH/VAL, swings; ±0.3%, wicks count)' },
    ],
  },
  stop: {
    base: 'pattern_extreme', atr_buffer: -0.10,
    desc: 'Beyond the extreme of the pattern structure (pattern + confirmation candles), padded 0.1× ATR',
  },
  target: {
    base: 'structure', fallback: '2R',
    desc: 'Next swing level in the profit direction, else 2× risk — forced to at least 2R (no VWAP target: rejections often fire at VWAP itself)',
  },
  veto: [{ ind: 'risk_reward', op: '<', value: MIN_RR, desc: 'Rejected when reward/risk < 2.0' }],
}
