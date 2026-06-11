import { randomUUID } from 'node:crypto'
import type { RawSignal } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance } from '../indicators.js'

// ── Constants ─────────────────────────────────────────────────────────────────
const COOLDOWN_MS     = 30 * 60 * 1000
const VOL_FACTOR      = 1.3    // trigger bar volume ≥ 1.3× prior bar
const MIN_BARS_BELOW  = 3      // prior bars that closed below VWAP
const EXPIRY_MS       = 30 * 60 * 1000
const SWEEP_BODY_MULT = 0.8    // body ≥ 0.8 × ATR
const ATR_STOP_BUFFER = 0.10   // stop padded 0.10 × ATR below the reference

/**
 * Strategy 2 — VWAP Reclaim (v3)
 *
 * Fires when a completed bar closes back above VWAP after ≥ 3 consecutive bars
 * that closed below, with volume ≥ 1.3× the prior bar's volume.  Long-only.
 * Close-confirmed, body-strength sweep filter, structural target.  R/R < 2.0 rejected.
 *
 * Evaluate is called once per completed bar close (not per tick).
 */
export class VwapReclaimRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], vwap: number, nowMs: number): RawSignal | null {
    if (bars.length < MIN_BARS_BELOW + 2) return null

    const lastBar = bars.at(-1)!
    const sym     = lastBar.symbol

    // ── Cooldown ──────────────────────────────────────────────────────────────
    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    // ── Trigger bar must close above VWAP ─────────────────────────────────────
    if (lastBar.close <= vwap) return null

    // ── Prior bars must have closed below VWAP ────────────────────────────────
    const priorBars  = bars.slice(-(MIN_BARS_BELOW + 1), -1)
    const belowCount = priorBars.filter((b) => b.close < vwap).length
    if (belowCount < MIN_BARS_BELOW) return null

    // ── Volume: trigger bar ≥ 1.3× volume of the bar before it ───────────────
    const prevBar    = bars.at(-2)
    const prevBarVol = prevBar?.volume ?? 1
    const volMult    = prevBarVol > 0 ? lastBar.volume / prevBarVol : 0
    if (volMult < VOL_FACTOR) return null

    // ── Sweep / body filter ───────────────────────────────────────────────────
    const atrVal = atr(bars)
    const body   = Math.abs(lastBar.close - lastBar.open)
    if (body < SWEEP_BODY_MULT * atrVal) return null

    // ── Stop: below reclaim bar low OR VWAP − 0.10 × ATR (whichever lower) ───
    const atrBuf    = ATR_STOP_BUFFER * atrVal
    const stopLevel = Math.min(lastBar.low, vwap - atrBuf)

    // ── Target: next resistance; fallback = +2 × risk ─────────────────────────
    const risk        = Math.abs(lastBar.close - stopLevel)
    if (risk <= 0) return null
    const resistLevel = nextResistance(bars, lastBar.close)
    const targetLevel = resistLevel !== null ? resistLevel : lastBar.close + 2 * risk

    // ── R/R gate ──────────────────────────────────────────────────────────────
    const reward = Math.abs(targetLevel - lastBar.close)
    const rr     = reward / risk
    if (rr < 2.0) return null

    this.cooldowns.set(sym, lastBar.timestamp)

    const rationale =
      `${sym} reclaimed VWAP ($${vwap.toFixed(2)}) at bar close $${lastBar.close.toFixed(2)} ` +
      `after ${belowCount} bars below — vol ${volMult.toFixed(1)}× prior; ` +
      `stop $${stopLevel.toFixed(2)}; target $${targetLevel.toFixed(2)} → R/R ${rr.toFixed(1)}`

    return {
      id:              randomUUID(),
      symbol:          sym,
      setup_type:      'vwap_reclaim',
      direction:       'long',
      trigger_price:   lastBar.close,
      trigger_volume:  lastBar.volume,
      entry_zone_low:  lastBar.close,
      entry_zone_high: lastBar.close * 1.005,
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
