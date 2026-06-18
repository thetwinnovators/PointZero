import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance, nextSupport } from '../indicators.js'

const ALLOWED_REGIMES: Regime[] = ['trend_expansion', 'open_drive']

// ── Constants ─────────────────────────────────────────────────────────────────
const COOLDOWN_MS      = 30 * 60 * 1000
const VOL_FACTOR       = 1.5    // trigger bar volume ≥ 1.5× 20-bar avg
const AVG_BARS         = 20     // lookback for volume average
const HIGH_BARS        = 5      // prior bars that define the level
const EXPIRY_MS        = 30 * 60 * 1000
const SWEEP_BODY_MULT  = 0.8   // body must be ≥ 0.8 × ATR (sweep/doji filter)
const ATR_STOP_BUFFER  = 0.10  // stop padded 0.10 × ATR beyond swing level

/**
 * Strategy 1 — Momentum Breakout (v3)
 *
 * Fires when a completed bar closes above the 5-bar high (long) or below the
 * 5-bar low (short) with volume ≥ 1.5× the 20-bar average.  A close-confirmed,
 * body-strength sweep filter removes doji/inducement bars.  Stops and targets
 * use structural swing levels; R/R < 2.0 is rejected at the rule level.
 *
 * Evaluate is called once per completed bar close (not per tick).
 */
export class MomentumBreakoutRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], _vwap: number, nowMs: number, regime: Regime = 'trend_expansion'): RawSignal | null {
    if (!ALLOWED_REGIMES.includes(regime)) return null
    if (bars.length < AVG_BARS + 1) return null  // need prior AVG_BARS + trigger

    const lastBar = bars.at(-1)!
    const sym     = lastBar.symbol

    // ── Cooldown ──────────────────────────────────────────────────────────────
    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    // ── Volume confirmation ───────────────────────────────────────────────────
    const priorForVol = bars.slice(-(AVG_BARS + 1), -1)
    const avgVol      = priorForVol.reduce((s, b) => s + b.volume, 0) / priorForVol.length
    if (avgVol === 0) return null
    const volMult = lastBar.volume / avgVol
    if (volMult < VOL_FACTOR) return null

    // ── 5-bar high/low from bars BEFORE the trigger ───────────────────────────
    const rangeBars = bars.slice(-(HIGH_BARS + 1), -1)
    if (rangeBars.length < HIGH_BARS) return null
    const barHigh = Math.max(...rangeBars.map((b) => b.high))
    const barLow  = Math.min(...rangeBars.map((b) => b.low))

    // ── Close-confirmed breakout ──────────────────────────────────────────────
    let direction: 'long' | 'short' | null = null
    if      (lastBar.close > barHigh) direction = 'long'
    else if (lastBar.close < barLow)  direction = 'short'
    if (!direction) return null

    // ── Sweep / body filter ───────────────────────────────────────────────────
    const atrVal = atr(bars)
    const body   = Math.abs(lastBar.close - lastBar.open)
    if (body < SWEEP_BODY_MULT * atrVal) return null   // weak candle — likely sweep

    // ── Structural stop (swing level ± ATR buffer) ────────────────────────────
    const atrBuf = ATR_STOP_BUFFER * atrVal
    let stopLevel: number
    if (direction === 'long') {
      const support = nextSupport(bars, lastBar.close)
      stopLevel     = support !== null ? support - atrBuf : barLow - atrBuf
    } else {
      const resist  = nextResistance(bars, lastBar.close)
      stopLevel     = resist  !== null ? resist  + atrBuf : barHigh + atrBuf
    }

    // ── Structural target (next swing level; fallback = measured move) ─────────
    const measuredMove = barHigh - barLow
    let targetLevel: number
    if (direction === 'long') {
      const resist    = nextResistance(bars, lastBar.close)
      targetLevel     = resist !== null ? resist : lastBar.close + measuredMove
    } else {
      const support   = nextSupport(bars, lastBar.close)
      targetLevel     = support !== null ? support : lastBar.close - measuredMove
    }

    // ── R/R gate — reject below actionable threshold ──────────────────────────
    const risk   = Math.abs(lastBar.close - stopLevel)
    if (risk <= 0) return null
    const reward = Math.abs(targetLevel - lastBar.close)
    const rr     = reward / risk
    if (rr < 2.0) return null

    this.cooldowns.set(sym, lastBar.timestamp)

    const refLevel = direction === 'long' ? barHigh : barLow
    const dirLabel = direction === 'long' ? 'above 5-bar high' : 'below 5-bar low'
    const rationale =
      `${sym} bar-closed ${dirLabel} $${refLevel.toFixed(2)} at $${lastBar.close.toFixed(2)} ` +
      `— vol ${volMult.toFixed(1)}× avg; stop $${stopLevel.toFixed(2)}; ` +
      `target $${targetLevel.toFixed(2)} → R/R ${rr.toFixed(1)}`

    return {
      id:              randomUUID(),
      symbol:          sym,
      setup_type:      'momentum_breakout',
      direction,
      trigger_price:   lastBar.close,
      trigger_volume:  lastBar.volume,
      entry_zone_low:  direction === 'long'  ? lastBar.close         : lastBar.close * 0.995,
      entry_zone_high: direction === 'long'  ? lastBar.close * 1.005 : lastBar.close,
      stop_level:      stopLevel,
      target_level:    targetLevel,
      risk_reward:     Math.round(rr * 10) / 10,
      rationale,
      fired_at:        new Date(lastBar.timestamp).toISOString(),
      expires_at:      new Date(lastBar.timestamp + EXPIRY_MS).toISOString(),
    }
  }

  resetCooldowns(): void { this.cooldowns.clear() }
}
