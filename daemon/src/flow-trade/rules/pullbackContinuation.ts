import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime, Direction, StrategyDef } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance, nextSupport } from '../indicators.js'

const COOLDOWN_MS       = 30 * 60 * 1000
const EXPIRY_MS         = 30 * 60 * 1000
const IMPULSE_BODY_MULT = 1.4   // impulse body must be >= 1.4 × ATR
const IMPULSE_VOL_MULT  = 1.5   // impulse volume >= 1.5 × 20-bar avg
const ENTRY_BODY_MULT   = 0.5   // entry bar body >= 0.5 × ATR
const MIN_PB_BARS       = 2     // minimum retracement length
const MAX_PB_BARS       = 6     // maximum retracement length
const MIN_RETRACE_PCT   = 0.15  // retracement must be >= 15% of impulse move
const MAX_RETRACE_PCT   = 0.80  // retracement must not exceed 80% of impulse move
const MIN_RR            = 2.0

const ALLOWED_REGIMES: Regime[] = ['trend_expansion', 'trend_pullback']

/**
 * Strategy D — Pullback Continuation (v4)
 *
 * Fires when a strong impulse bar is followed by 2–6 bars of controlled retracement,
 * and the current bar closes back in the trend direction.
 *
 * Best in: trend_expansion, trend_pullback regimes.
 * Disabled in: range, chop, open_drive, news.
 */
export class PullbackContinuationRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], vwap: number, nowMs: number, regime: Regime): RawSignal | null {
    if (!ALLOWED_REGIMES.includes(regime)) return null
    if (bars.length < MAX_PB_BARS + 5) return null

    const last = bars.at(-1)!
    const sym  = last.symbol
    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    const atrVal = atr(bars)
    if (atrVal <= 0) return null

    const volWindow = bars.slice(-20)
    const avgVol    = volWindow.reduce((s, b) => s + b.volume, 0) / volWindow.length

    // Try each possible pullback length (prefer the cleanest / shortest)
    for (let k = MIN_PB_BARS; k <= MAX_PB_BARS; k++) {
      const impPosFromEnd = k + 2           // impulse bar is k+2 slots before current
      if (bars.length < impPosFromEnd + 1) break

      const impBar  = bars[bars.length - impPosFromEnd]!
      const body    = Math.abs(impBar.close - impBar.open)
      if (body < IMPULSE_BODY_MULT * atrVal) continue
      if (impBar.volume < IMPULSE_VOL_MULT * avgVol) continue

      const dir: Direction = impBar.close > impBar.open ? 'long' : 'short'

      // pullback window: bars strictly between impulse and current
      const pbStart = bars.length - impPosFromEnd + 1
      const pbSlice = bars.slice(pbStart, bars.length - 1)
      if (pbSlice.length !== k) continue

      const sig = dir === 'long'
        ? this.tryLong(last, impBar, pbSlice, atrVal, vwap, bars)
        : this.tryShort(last, impBar, pbSlice, atrVal, vwap, bars)

      if (!sig) continue

      this.cooldowns.set(sym, last.timestamp)
      return {
        id: randomUUID(), symbol: sym,
        setup_type: 'pullback_continuation', direction: sig.dir,
        trigger_price: last.close, trigger_volume: last.volume,
        entry_zone_low:  sig.dir === 'long' ? last.close         : last.close * 0.996,
        entry_zone_high: sig.dir === 'long' ? last.close * 1.004 : last.close,
        stop_level: sig.stop, target_level: sig.target,
        risk_reward: Math.round(sig.rr * 10) / 10,
        rationale:
          `${sym} pullback continuation ${sig.dir}: impulse @ $${impBar.close.toFixed(2)}, ` +
          `${pbSlice.length}-bar pb, entry $${last.close.toFixed(2)}; ` +
          `stop $${sig.stop.toFixed(2)}; tgt $${sig.target.toFixed(2)} → R/R ${sig.rr.toFixed(1)}`,
        fired_at:   new Date(last.timestamp).toISOString(),
        expires_at: new Date(last.timestamp + EXPIRY_MS).toISOString(),
        regime,
      }
    }
    return null
  }

  private tryLong(
    last: Bar, imp: Bar, pb: Bar[], atrVal: number, vwap: number, bars: Bar[],
  ): { dir: Direction; stop: number; target: number; rr: number } | null {
    // Entry bar must be bullish
    if (last.close <= last.open) return null
    if (Math.abs(last.close - last.open) < ENTRY_BODY_MULT * atrVal) return null

    const pbLow      = Math.min(...pb.map((b) => b.low))
    const impulseMove = imp.close - imp.open
    if (impulseMove <= 0) return null
    const retracement = imp.close - pbLow
    if (retracement < impulseMove * MIN_RETRACE_PCT) return null
    if (retracement > impulseMove * MAX_RETRACE_PCT + atrVal) return null

    // No bar in pullback extended beyond impulse close (would be a new breakout)
    if (pb.some((b) => b.close > imp.close * 1.005)) return null

    // Entry bar reclaims: closes above 40% retracement level
    const retLevel = imp.close - retracement * 0.4
    if (last.close < retLevel) return null

    const stop  = pbLow - 0.1 * atrVal
    const risk  = last.close - stop
    if (risk <= 0) return null
    const res   = nextResistance(bars, last.close)
    const tgt   = res !== null && res > last.close + risk * 2 ? res : last.close + 2.5 * risk
    const rr    = (tgt - last.close) / risk
    if (rr < MIN_RR) return null
    return { dir: 'long', stop, target: tgt, rr }
  }

  private tryShort(
    last: Bar, imp: Bar, pb: Bar[], atrVal: number, vwap: number, bars: Bar[],
  ): { dir: Direction; stop: number; target: number; rr: number } | null {
    if (last.close >= last.open) return null
    if (Math.abs(last.close - last.open) < ENTRY_BODY_MULT * atrVal) return null

    const pbHigh     = Math.max(...pb.map((b) => b.high))
    const impulseMove = imp.open - imp.close
    if (impulseMove <= 0) return null
    const retracement = pbHigh - imp.close
    if (retracement < impulseMove * MIN_RETRACE_PCT) return null
    if (retracement > impulseMove * MAX_RETRACE_PCT + atrVal) return null

    if (pb.some((b) => b.close < imp.close * 0.995)) return null

    const retLevel = imp.close + retracement * 0.4
    if (last.close > retLevel) return null

    const stop = pbHigh + 0.1 * atrVal
    const risk = stop - last.close
    if (risk <= 0) return null
    const sup  = nextSupport(bars, last.close)
    const tgt  = sup !== null && sup < last.close - risk * 2 ? sup : last.close - 2.5 * risk
    const rr   = (last.close - tgt) / risk
    if (rr < MIN_RR) return null
    return { dir: 'short', stop, target: tgt, rr }
  }

  resetCooldowns(): void { this.cooldowns.clear() }
}

/** Machine-readable definition of the logic implemented above (spec §3.5).
 *  The impulse-bar volume check is a property of a HISTORICAL bar (k+2 back),
 *  not the trigger — so it keeps its own 20-bar average rather than the shared
 *  trigger-bar rel_vol helper. */
export const STRATEGY_DEF: StrategyDef = {
  id:           'pullback_continuation',
  label:        'Pullback Continuation',
  direction:    'long_short',
  regimes:      ALLOWED_REGIMES,
  cooldown_min: COOLDOWN_MS / 60_000,
  expiry_min:   EXPIRY_MS / 60_000,
  entry: {
    all: [
      { ind: 'impulse_body_atr', op: '>=', value: IMPULSE_BODY_MULT,
        desc: 'An impulse bar with body ≥ 1.4× ATR(14) starts the pattern' },
      { ind: 'impulse_volume', op: '>=', value: IMPULSE_VOL_MULT,
        desc: 'Impulse-bar volume ≥ 1.5× the 20-bar average volume' },
      { ind: 'pullback_bars', op: 'between', value: [MIN_PB_BARS, MAX_PB_BARS],
        desc: '2–6 bars of controlled retracement follow the impulse' },
      { ind: 'retrace_pct', op: 'between', value: [MIN_RETRACE_PCT, MAX_RETRACE_PCT],
        desc: 'Retracement spans 15–80% of the impulse move (upper bound +1 ATR tolerance), with no pullback close beyond the impulse close' },
      { ind: 'entry_body_atr', op: '>=', value: ENTRY_BODY_MULT,
        desc: 'Trigger bar closes back in the trend direction with body ≥ 0.5× ATR' },
      { ind: 'close', op: '>=', ref: 'retrace_40pct',
        desc: 'Trigger close reclaims at least 40% of the retracement' },
    ],
  },
  stop: {
    base: 'pullback_extreme', atr_buffer: -0.10,
    desc: 'Pullback low (long) / pullback high (short) padded 0.1× ATR beyond',
  },
  target: {
    base: 'next_swing_level', fallback: '2.5R',
    desc: 'Next swing level when it sits beyond 2× risk; otherwise 2.5× risk',
  },
  veto: [{ ind: 'risk_reward', op: '<', value: MIN_RR, desc: 'Rejected when reward/risk < 2.0' }],
}
