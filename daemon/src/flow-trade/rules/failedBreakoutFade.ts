import { randomUUID } from 'node:crypto'
import type { RawSignal, Regime, Direction, StrategyDef } from '../types.js'
import type { Bar } from '../indicators.js'
import { atr, nextResistance, nextSupport } from '../indicators.js'
import { symbolBucket } from '../autopilotEligibility.js'

const COOLDOWN_MS  = 30 * 60 * 1000
const EXPIRY_MS    = 30 * 60 * 1000
const REF_LOOKBACK = 5   // bars used to establish the prior structural level
const BRK_WINDOW   = 5   // bars in which we look for the breakout attempt
const BODY_MULT    = 0.5
const MIN_RR       = 2.0

// Primary regime: range for every symbol. Chop is allowed ONLY for the index-
// ETF bucket (SPY/QQQ/IWM/DIA): that bucket EARNED Full tier in chop (+$262
// over 67 trades, PF 2.3) before the regime was narrowed, and got collateral-
// banned when 405 'other'-bucket chop shadows showed 31% win rate / negative
// avg P&L. Evidence gates the exception per bucket — 'other' stays banned.
const ALLOWED_REGIMES: Regime[] = ['range_mean_reversion']
const CHOP_BUCKET = 'etf'

/**
 * Strategy E — Failed Breakout Fade (v4)
 *
 * Fires when:
 *   1. Price broke beyond a structural level (5-bar high/low) within the last BRK_WINDOW bars.
 *   2. The current bar closes BACK inside that level (rejection confirmed on close).
 *
 * Target: VWAP first; fallback to next structural level or 2× risk.
 * Best in: range_mean_reversion — exploits fake breaks and reversions to VWAP.
 */
export class FailedBreakoutFadeRule {
  private cooldowns = new Map<string, number>()

  evaluate(bars: Bar[], vwap: number, nowMs: number, regime: Regime): RawSignal | null {
    if (bars.length < REF_LOOKBACK + BRK_WINDOW + 3) return null

    const last = bars.at(-1)!
    const sym  = last.symbol

    const regimeOk = ALLOWED_REGIMES.includes(regime) ||
      (regime === 'no_trade_chop' && symbolBucket(sym) === CHOP_BUCKET)
    if (!regimeOk) return null

    if ((this.cooldowns.get(sym) ?? 0) + COOLDOWN_MS > nowMs) return null

    const atrVal = atr(bars)
    if (atrVal <= 0) return null

    // Structural reference: high/low from the bars BEFORE the breakout window
    const refSlice   = bars.slice(-(REF_LOOKBACK + BRK_WINDOW + 1), -(BRK_WINDOW + 1))
    const refHigh    = Math.max(...refSlice.map((b) => b.high))
    const refLow     = Math.min(...refSlice.map((b) => b.low))

    // Breakout window: bars between reference and current (not including current)
    const brkSlice   = bars.slice(-(BRK_WINDOW + 1), -1)

    // Find if any bar in the window broke out (close beyond the level)
    let breakDir: 'long' | 'short' | null = null
    let sweepExtreme = 0
    for (const b of brkSlice) {
      if (b.close > refHigh) {
        breakDir     = 'long'
        sweepExtreme = Math.max(sweepExtreme, b.high)
      } else if (b.close < refLow) {
        breakDir     = 'short'
        sweepExtreme = sweepExtreme === 0 ? b.low : Math.min(sweepExtreme, b.low)
      }
    }
    if (!breakDir) return null

    // Current bar must close back INSIDE the level (failure confirmed)
    if (breakDir === 'long'  && last.close >= refHigh) return null
    if (breakDir === 'short' && last.close <= refLow)  return null

    // Body filter
    if (Math.abs(last.close - last.open) < BODY_MULT * atrVal) return null

    // Fade direction is opposite to the failed breakout
    const dir: Direction = breakDir === 'long' ? 'short' : 'long'

    // Stop: beyond the sweep extreme + buffer
    const stop = dir === 'short'
      ? Math.max(sweepExtreme, last.high) + 0.1 * atrVal
      : Math.min(sweepExtreme, last.low)  - 0.1 * atrVal

    const risk = Math.abs(last.close - stop)
    if (risk <= 0) return null

    // Target: VWAP if in the right direction; fallback to structural level or 2× risk
    let tgt: number
    if (dir === 'short') {
      const sup = nextSupport(bars, last.close)
      tgt = last.close > vwap
        ? vwap
        : (sup !== null ? sup : last.close - 2 * risk)
      if (last.close - tgt < risk * MIN_RR) tgt = last.close - 2 * risk
    } else {
      const res = nextResistance(bars, last.close)
      tgt = last.close < vwap
        ? vwap
        : (res !== null ? res : last.close + 2 * risk)
      if (tgt - last.close < risk * MIN_RR) tgt = last.close + 2 * risk
    }

    const rr = Math.abs(tgt - last.close) / risk
    if (rr < MIN_RR) return null

    this.cooldowns.set(sym, last.timestamp)

    const levelLabel = breakDir === 'long'
      ? `high $${refHigh.toFixed(2)}`
      : `low $${refLow.toFixed(2)}`

    return {
      id: randomUUID(), symbol: sym,
      setup_type: 'failed_breakout_fade', direction: dir,
      trigger_price: last.close, trigger_volume: last.volume,
      entry_zone_low:  dir === 'long' ? last.close         : last.close * 0.995,
      entry_zone_high: dir === 'long' ? last.close * 1.005 : last.close,
      stop_level: stop, target_level: tgt,
      risk_reward: Math.round(rr * 10) / 10,
      rationale:
        `${sym} failed ${breakDir} break of ${levelLabel}: ` +
        `sweep to $${sweepExtreme.toFixed(2)}, rejected at $${last.close.toFixed(2)}; ` +
        `stop $${stop.toFixed(2)}; tgt $${tgt.toFixed(2)} → R/R ${rr.toFixed(1)}`,
      fired_at:   new Date(last.timestamp).toISOString(),
      expires_at: new Date(last.timestamp + EXPIRY_MS).toISOString(),
      regime,
    }
  }

  resetCooldowns(): void { this.cooldowns.clear() }
}

/** Machine-readable definition of the logic implemented above (spec §3.5).
 *  Honest omission: the fade has NO volume gate — rejection quality is judged
 *  on close-back-inside + body strength alone. */
export const STRATEGY_DEF: StrategyDef = {
  id:           'failed_breakout_fade',
  label:        'Failed Breakout Fade',
  direction:    'long_short',
  regimes:      [...ALLOWED_REGIMES, 'no_trade_chop'],
  regime_notes: 'Chop applies to the index-ETF bucket only (SPY/QQQ/IWM/DIA) — the bucket that earned Full tier there (+$262 over 67 trades, PF 2.3). All other symbols stay range-only after 405 chop shadows lost at a 31% win rate.',
  cooldown_min: COOLDOWN_MS / 60_000,
  expiry_min:   EXPIRY_MS / 60_000,
  entry: {
    all: [
      { ind: 'breakout_close', op: 'beyond', ref: 'ref_level_5bar', window: BRK_WINDOW,
        desc: 'Within the last 5 bars, a bar closed beyond the prior 5-bar high/low reference level' },
      { ind: 'close', op: 'back_inside', ref: 'ref_level_5bar',
        desc: 'Trigger bar closes back inside that level — the breakout failed' },
      { ind: 'body_atr', op: '>=', value: BODY_MULT,
        desc: 'Trigger-bar body ≥ 0.5× ATR(14) — the rejection has force behind it' },
    ],
  },
  stop: {
    base: 'sweep_extreme', atr_buffer: -0.10,
    desc: 'Beyond the sweep extreme (or trigger-bar extreme if wider), padded 0.1× ATR',
  },
  target: {
    base: 'vwap', fallback: 'structure_or_2R',
    desc: 'VWAP when it lies on the profitable side; else next swing level or 2× risk — forced to at least 2R',
  },
  veto: [{ ind: 'risk_reward', op: '<', value: MIN_RR, desc: 'Rejected when reward/risk < 2.0' }],
}
