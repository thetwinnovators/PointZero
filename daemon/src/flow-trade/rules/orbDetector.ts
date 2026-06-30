import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr } from '../indicators.js'
import { isOrbWindow } from '../marketTime.js'

// ── Constants ─────────────────────────────────────────────────────────────────
const COOLDOWN_MS     = 60 * 60 * 1000   // once per morning
const VOL_FACTOR      = 1.5              // ≥ 1.5× 20-bar avg
const EXPIRY_MS       = 60 * 60 * 1000
const SWEEP_BODY_MULT = 0.8              // body ≥ 0.8 × ATR

const ALLOWED_REGIMES: Regime[] = ['trend_expansion', 'open_drive']

interface OrbRange { high: number; low: number; locked: boolean }

/**
 * Strategy 3 — Opening Range Breakout (v3)
 *
 * Builds the ORB range (first 30 min, 9:30–10:00 ET) from completed bars.
 * Fires when a bar closes outside the locked range on volume ≥ 1.5× avg.
 * Target = measured move (ORB height projected from break).  R/R < 2.0 rejected.
 *
 * Evaluate is called once per completed bar close (not per tick).
 */
export class OrbDetectorRule {
  private ranges    = new Map<string, OrbRange>()
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], _vwap: number, nowMs: number, regime: Regime = 'trend_expansion'): RawSignal | null {
    if (!ALLOWED_REGIMES.includes(regime)) return null
    if (bars.length === 0) return null

    const lastBar = bars.at(-1)!
    const sym     = lastBar.symbol

    // ── Cooldown ──────────────────────────────────────────────────────────────
    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    const inOrb = isOrbWindow(new Date(nowMs))
    let range   = this.ranges.get(sym)

    if (inOrb) {
      // ── Building phase: track each completed bar's high/low ────────────────
      if (!range) {
        this.ranges.set(sym, { high: lastBar.high, low: lastBar.low, locked: false })
      } else if (!range.locked) {
        range.high = Math.max(range.high, lastBar.high)
        range.low  = Math.min(range.low,  lastBar.low)
      }
      return null
    }

    // ── Outside ORB window — range must exist ─────────────────────────────────
    if (!range) return null
    range.locked = true

    // ── Volume confirmation (20-bar avg) ──────────────────────────────────────
    const recent  = bars.slice(-20)
    const avgVol  = recent.reduce((s, b) => s + b.volume, 0) / recent.length
    if (avgVol === 0) return null
    const volMult = lastBar.volume / avgVol
    if (volMult < VOL_FACTOR) return null

    // ── Close-confirmed breakout of ORB range ─────────────────────────────────
    let direction: 'long' | 'short' | null = null
    if      (lastBar.close > range.high) direction = 'long'
    else if (lastBar.close < range.low)  direction = 'short'
    if (!direction) return null

    // ── Sweep / body filter ───────────────────────────────────────────────────
    const atrVal = atr(bars)
    const body   = Math.abs(lastBar.close - lastBar.open)
    if (body < SWEEP_BODY_MULT * atrVal) return null

    // ── Stop: just inside the range ───────────────────────────────────────────
    const stopLevel = direction === 'long'
      ? range.high * 0.995   // just below ORB high
      : range.low  * 1.005   // just above ORB low

    // ── Target: measured move (ORB height projected from close) ───────────────
    const rangeSize   = range.high - range.low
    const targetLevel = direction === 'long'
      ? lastBar.close + rangeSize
      : lastBar.close - rangeSize

    // ── R/R gate ──────────────────────────────────────────────────────────────
    const risk   = Math.abs(lastBar.close - stopLevel)
    if (risk <= 0) return null
    const reward = Math.abs(targetLevel - lastBar.close)
    const rr     = reward / risk
    if (rr < 2.0) return null

    this.cooldowns.set(sym, lastBar.timestamp)

    const levelLabel = direction === 'long'
      ? `ORB high $${range.high.toFixed(2)}`
      : `ORB low $${range.low.toFixed(2)}`
    const rationale =
      `${sym} bar-closed ${direction === 'long' ? 'above' : 'below'} ${levelLabel} ` +
      `at $${lastBar.close.toFixed(2)} — vol ${volMult.toFixed(1)}× avg; ` +
      `stop $${stopLevel.toFixed(2)}; measured-move target $${targetLevel.toFixed(2)} → R/R ${rr.toFixed(1)}`

    return {
      id:              randomUUID(),
      symbol:          sym,
      setup_type:      'orb',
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

  /** Returns the locked opening range for a symbol, or null if not yet built. */
  getRange(symbol: string): { high: number; low: number } | null {
    const r = this.ranges.get(symbol)
    return r ? { high: r.high, low: r.low } : null
  }

  resetCooldowns(): void {
    this.cooldowns.clear()
    this.ranges.clear()
  }
}
