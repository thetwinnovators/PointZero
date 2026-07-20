import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime, StrategyDef } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance, nextSupport, relVol } from '../indicators.js'

const COOLDOWN_MS     = 30 * 60 * 1000
const VOL_FACTOR      = 1.3    // rel_vol ≥ 1.3 (unified: SMA20 of prior bars, excluding trigger)
const MIN_BARS_FLIP   = 3      // consecutive bars on one side of VWAP before a signal
const EXPIRY_MS       = 30 * 60 * 1000
const BODY_MULT       = 0.8
const ATR_BUF         = 0.10

const RECLAIM_REGIMES: Regime[] = ['trend_expansion', 'trend_pullback', 'range_mean_reversion']
const FAILURE_REGIMES: Regime[] = ['trend_expansion', 'range_mean_reversion']

/**
 * Strategy C — VWAP Family (v4): VWAP Reclaim (long) + VWAP Failure (short).
 *
 * Reclaim: price spent ≥ 3 bars below VWAP, then closes back above on volume.
 * Failure: price spent ≥ 3 bars above VWAP, then closes back below on volume.
 *
 * Volume gate uses the unified rel_vol (trigger volume vs the SMA of up to 20
 * prior bars, excluding the trigger) — the old check compared against just the
 * previous single bar, a noisy baseline that one quiet bar could game.
 *
 * Both sides share the same cooldown namespace per symbol to avoid flip-flopping.
 */
export class VwapFamilyRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], vwap: number, nowMs: number, regime: Regime): RawSignal | null {
    return this.evalReclaim(bars, vwap, nowMs, regime)
        ?? this.evalFailure(bars, vwap, nowMs, regime)
  }

  private evalReclaim(bars: Bar[], vwap: number, nowMs: number, regime: Regime): RawSignal | null {
    if (!RECLAIM_REGIMES.includes(regime)) return null
    if (bars.length < MIN_BARS_FLIP + 2) return null

    const last = bars.at(-1)!
    const sym  = last.symbol
    const key  = `${sym}:r`
    if ((this.cooldowns.get(key) ?? 0) + COOLDOWN_MS > nowMs) return null

    if (last.close <= vwap) return null

    const prior      = bars.slice(-(MIN_BARS_FLIP + 1), -1)
    const belowCount = prior.filter((b) => b.close < vwap).length
    if (belowCount < MIN_BARS_FLIP) return null

    const volMult = relVol(bars)
    if (volMult === null || volMult < VOL_FACTOR) return null

    const atrVal = atr(bars)
    if (Math.abs(last.close - last.open) < BODY_MULT * atrVal) return null

    const stop  = Math.min(last.low, vwap - ATR_BUF * atrVal)
    const risk  = last.close - stop
    if (risk <= 0) return null
    const res   = nextResistance(bars, last.close)
    const tgt   = res !== null ? res : last.close + 2 * risk
    const rr    = (tgt - last.close) / risk
    if (rr < 2.0) return null

    this.cooldowns.set(key, last.timestamp)
    return {
      id: randomUUID(), symbol: sym,
      setup_type: 'vwap_reclaim', direction: 'long',
      trigger_price: last.close, trigger_volume: last.volume,
      entry_zone_low: last.close, entry_zone_high: last.close * 1.005,
      stop_level: stop, target_level: tgt,
      risk_reward: Math.round(rr * 10) / 10,
      rationale:
        `${sym} reclaimed VWAP ($${vwap.toFixed(2)}) at $${last.close.toFixed(2)} ` +
        `after ${belowCount} bars below — vol ${volMult.toFixed(1)}×; ` +
        `stop $${stop.toFixed(2)}; target $${tgt.toFixed(2)} → R/R ${rr.toFixed(1)}`,
      fired_at:   new Date(last.timestamp).toISOString(),
      expires_at: new Date(last.timestamp + EXPIRY_MS).toISOString(),
      regime,
    }
  }

  private evalFailure(bars: Bar[], vwap: number, nowMs: number, regime: Regime): RawSignal | null {
    if (!FAILURE_REGIMES.includes(regime)) return null
    if (bars.length < MIN_BARS_FLIP + 2) return null

    const last = bars.at(-1)!
    const sym  = last.symbol
    const key  = `${sym}:f`
    if ((this.cooldowns.get(key) ?? 0) + COOLDOWN_MS > nowMs) return null

    if (last.close >= vwap) return null

    const prior      = bars.slice(-(MIN_BARS_FLIP + 1), -1)
    const aboveCount = prior.filter((b) => b.close > vwap).length
    if (aboveCount < MIN_BARS_FLIP) return null

    const volMult = relVol(bars)
    if (volMult === null || volMult < VOL_FACTOR) return null

    const atrVal = atr(bars)
    if (Math.abs(last.close - last.open) < BODY_MULT * atrVal) return null

    const stop = Math.max(last.high, vwap + ATR_BUF * atrVal)
    const risk = stop - last.close
    if (risk <= 0) return null
    const sup  = nextSupport(bars, last.close)
    const tgt  = sup !== null ? sup : last.close - 2 * risk
    const rr   = (last.close - tgt) / risk
    if (rr < 2.0) return null

    this.cooldowns.set(key, last.timestamp)
    return {
      id: randomUUID(), symbol: sym,
      setup_type: 'vwap_failure', direction: 'short',
      trigger_price: last.close, trigger_volume: last.volume,
      entry_zone_low: last.close * 0.995, entry_zone_high: last.close,
      stop_level: stop, target_level: tgt,
      risk_reward: Math.round(rr * 10) / 10,
      rationale:
        `${sym} VWAP failure: closed below VWAP ($${vwap.toFixed(2)}) at $${last.close.toFixed(2)} ` +
        `after ${aboveCount} bars above — vol ${volMult.toFixed(1)}×; ` +
        `stop $${stop.toFixed(2)}; target $${tgt.toFixed(2)} → R/R ${rr.toFixed(1)}`,
      fired_at:   new Date(last.timestamp).toISOString(),
      expires_at: new Date(last.timestamp + EXPIRY_MS).toISOString(),
      regime,
    }
  }

  resetCooldowns(): void { this.cooldowns.clear() }
}

/** Machine-readable definition of the logic implemented above (spec §3.5).
 *  One def covers both family members: vwap_reclaim (long) and vwap_failure
 *  (short) — same mechanics mirrored around VWAP. */
export const STRATEGY_DEF: StrategyDef = {
  id:           'vwap_family',
  label:        'VWAP Reclaim / Failure',
  direction:    'long_short',
  regimes:      RECLAIM_REGIMES,
  regime_notes: 'Reclaim (long): trend_expansion, trend_pullback, range_mean_reversion. Failure (short): trend_expansion, range_mean_reversion only.',
  cooldown_min: COOLDOWN_MS / 60_000,
  expiry_min:   EXPIRY_MS / 60_000,
  entry: {
    all: [
      { ind: 'prior_closes_beyond_vwap', op: '>=', value: MIN_BARS_FLIP,
        desc: '≥ 3 of the prior bars closed on the far side of VWAP (below for reclaim, above for failure)' },
      { ind: 'close', op: 'crosses', ref: 'vwap',
        desc: 'Trigger bar closes back across VWAP — above it = reclaim long, below it = failure short' },
      { ind: 'rel_vol', op: '>=', value: VOL_FACTOR,
        desc: 'Trigger volume ≥ 1.3× the average of up to 20 prior bars (trigger bar excluded)' },
      { ind: 'body_atr', op: '>=', value: BODY_MULT,
        desc: 'Candle body ≥ 0.8× ATR(14)' },
    ],
  },
  stop: {
    base: 'vwap', fallback: 'trigger_bar_extreme', atr_buffer: -ATR_BUF,
    desc: 'Long: min(bar low, VWAP − 0.1×ATR). Short: max(bar high, VWAP + 0.1×ATR)',
  },
  target: {
    base: 'next_swing_level', fallback: '2R',
    desc: 'Next swing high (long) / swing low (short); falls back to 2× risk',
  },
  veto: [{ ind: 'risk_reward', op: '<', value: 2.0, desc: 'Rejected when reward/risk < 2.0' }],
}
