import { BarAggregator, VwapCalc } from './indicators.js'
import type { Bar } from './indicators.js'
import type { Tick, Regime } from './types.js'
import { isOrbWindow } from './marketTime.js'

const BAR_MS   = 5 * 60_000
const MAX_BARS = 60
const ADX_PERIOD = 14

interface AdxResult { adx: number; diPlus: number; diMinus: number }

function computeAdx(bars: Bar[]): AdxResult | null {
  if (bars.length < ADX_PERIOD * 2) return null

  let trS = 0, dpS = 0, dmS = 0
  for (let i = 1; i <= ADX_PERIOD && i < bars.length; i++) {
    const c = bars[i]!, p = bars[i - 1]!
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    const up = c.high - p.high; const dn = p.low - c.low
    trS += tr
    dpS += up > dn && up > 0 ? up : 0
    dmS += dn > up && dn > 0 ? dn : 0
  }
  if (trS === 0) return null

  let diP = (dpS / trS) * 100, diM = (dmS / trS) * 100
  let adx = diP + diM > 0 ? (Math.abs(diP - diM) / (diP + diM)) * 100 : 0
  let warmUp = 1

  for (let i = ADX_PERIOD + 1; i < bars.length; i++) {
    const c = bars[i]!, p = bars[i - 1]!
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    const up = c.high - p.high; const dn = p.low - c.low
    trS = trS - trS / ADX_PERIOD + tr
    dpS = dpS - dpS / ADX_PERIOD + (up > dn && up > 0 ? up : 0)
    dmS = dmS - dmS / ADX_PERIOD + (dn > up && dn > 0 ? dn : 0)
    if (trS === 0) continue
    diP = (dpS / trS) * 100; diM = (dmS / trS) * 100
    const s = diP + diM
    adx = (adx * (ADX_PERIOD - 1) + (s > 0 ? (Math.abs(diP - diM) / s) * 100 : 0)) / ADX_PERIOD
    warmUp++
  }
  return warmUp >= ADX_PERIOD ? { adx, diPlus: diP, diMinus: diM } : null
}

function vwapCrossings(bars: Bar[], vwap: number, lookback = 20): number {
  const slice = bars.slice(-lookback)
  let n = 0
  for (let i = 1; i < slice.length; i++) {
    if ((slice[i - 1]!.close > vwap) !== (slice[i]!.close > vwap)) n++
  }
  return n
}

function normalizedSlope(bars: Bar[], lookback = 10): number {
  if (bars.length < lookback + 2) return 0
  const current = bars.at(-1)!, past = bars.at(-lookback - 1)!
  const slice = bars.slice(-(lookback + 1))
  let sum = 0, count = 0
  for (let i = 1; i < slice.length; i++) {
    const c = slice[i]!, p = slice[i - 1]!
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    count++
  }
  const atrVal = count > 0 ? sum / count : 0
  return atrVal <= 0 ? 0 : (current.close - past.close) / atrVal
}

/**
 * Kaufman efficiency ratio over the supplied bars: net directional progress
 * divided by the total path travelled. 1.0 is a straight line (a drive),
 * near 0 is churn. Computable from three bars, which is what the opening
 * range actually has.
 */
function efficiencyRatio(bars: Bar[]): number {
  if (bars.length < 3) return 0
  let path = 0
  for (let i = 1; i < bars.length; i++) path += Math.abs(bars[i]!.close - bars[i - 1]!.close)
  if (path === 0) return 0
  return Math.abs(bars.at(-1)!.close - bars[0]!.close) / path
}

/** Open-drive thresholds. A drive needs BOTH qualities: it goes somewhere
 *  (net move ≥ one bar's typical range) and it goes there directly
 *  (efficiency ≥ 0.5). Either alone admits a flat tape or a violent chop. */
const OPEN_DRIVE = { minBars: 3, minEfficiency: 0.5, minNetAtr: 1.0 }

function quickAtr(bars: Bar[], period = 5): number {
  const slice = bars.slice(-(period + 1))
  if (slice.length < 2) return 0
  let sum = 0, count = 0
  for (let i = 1; i < slice.length; i++) {
    const c = slice[i]!, p = slice[i - 1]!
    sum += Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    count++
  }
  return count > 0 ? sum / count : 0
}

/**
 * v4 regime classifier — replaces the binary ADX gate with 6 named states.
 *
 * State machine driven by SPY 5-min bars:
 *   trend_expansion       → ADX high, strong directional slope, few VWAP crosses
 *   trend_pullback        → ADX moderate, clear direction, controlled crossings
 *   range_mean_reversion  → price oscillating around VWAP, ADX weak
 *   open_drive            → first 30 min + elevated volatility
 *   news_distorted        → set externally (earnings, macro events)
 *   no_trade_chop         → everything else
 */
export class RegimeClassifier {
  private readonly spyBars = new BarAggregator(MAX_BARS, BAR_MS)
  private readonly spyVwap = new VwapCalc()
  private lastRegime: Regime = 'no_trade_chop'
  private lastBarTs  = 0
  private newsFlag   = false
  private lastAdx:   number | null = null
  private spyBarCount = 0
  private barCloseCallback?: (bar: Bar) => void

  setBarCloseCallback(cb: (bar: Bar) => void): void {
    this.barCloseCallback = cb
  }

  /** Pre-load completed bars saved from a prior session so the regime
   *  classifier doesn't need to re-warm from zero after a restart. */
  restore(bars: Bar[]): void {
    if (bars.length === 0) return
    this.spyBars.restore('SPY', bars)
    // Bootstrap VWAP from bar typical prices (approximation)
    this.spyVwap.reset()
    for (const bar of bars) {
      this.spyVwap.update((bar.high + bar.low + bar.close) / 3, bar.volume)
    }
    this.spyBarCount = bars.length
    this.lastBarTs   = bars.at(-1)!.timestamp
    const adxResult  = computeAdx(bars)
    this.lastAdx     = adxResult?.adx ?? null
    this.lastRegime  = this.classify(bars, bars.at(-1)!.timestamp)
  }

  onTick(tick: Tick): void {
    if (tick.symbol !== 'SPY') return
    this.spyBars.tick('SPY', tick.price, tick.volume, tick.timestamp)
    this.spyVwap.update(tick.price, tick.volume)
    const barTs = Math.floor(tick.timestamp / BAR_MS) * BAR_MS
    if (barTs !== this.lastBarTs) {
      this.lastBarTs = barTs
      const bars = this.spyBars.getBars('SPY')
      if (bars.length > 0) this.barCloseCallback?.(bars.at(-1)!)
      this.spyBarCount = bars.length
      const adxResult = computeAdx(bars)
      this.lastAdx = adxResult?.adx ?? null
      this.lastRegime = this.classify(bars, tick.timestamp)
    }
  }

  private classify(bars: Bar[], nowMs: number): Regime {
    if (this.newsFlag) return 'news_distorted'

    // Open drive is tested BEFORE the 10-bar history guard. The guard exists
    // for ADX/slope/crossings, which genuinely need history — but the ORB
    // window (9:30–10:00) is only six 5-minute bars long, so requiring ten
    // made this branch unreachable: open_drive was never once stamped in
    // production, and ORB, which requires it, produced zero signals in the
    // entire regime-gated era. Drive is now measured with what the young
    // session actually has — direction and distance — instead of a
    // recent-vs-session volatility ratio the first half hour cannot supply.
    if (isOrbWindow(new Date(nowMs)) && bars.length >= OPEN_DRIVE.minBars) {
      const atrVal = quickAtr(bars, Math.min(bars.length - 1, 6))
      const net    = Math.abs(bars.at(-1)!.close - bars[0]!.close)
      if (atrVal > 0 &&
          efficiencyRatio(bars) >= OPEN_DRIVE.minEfficiency &&
          net >= OPEN_DRIVE.minNetAtr * atrVal) return 'open_drive'
    }

    if (bars.length < 10) return 'no_trade_chop'

    const vwap   = this.spyVwap.get()
    const adxRes = computeAdx(bars)
    const adx    = adxRes?.adx ?? 0
    const cross  = vwapCrossings(bars, vwap, 20)
    const slope  = normalizedSlope(bars, 10)

    if (adx >= 25 && Math.abs(slope) >= 1.0) return 'trend_expansion'
    if (adx >= 18 && Math.abs(slope) >= 0.4 && cross <= 3) return 'trend_pullback'
    if (cross >= 4 && adx < 22) return 'range_mean_reversion'
    return 'no_trade_chop'
  }

  getRegime():   Regime         { return this.lastRegime }
  getAdx():      number | null  { return this.lastAdx }
  getSpyBarCount(): number      { return this.spyBarCount }
  setNewsFlag(on: boolean): void { this.newsFlag = on }

  /** Back-compat: any regime except no_trade_chop / news_distorted is "trending enough". */
  isTrending(): boolean {
    return this.lastRegime !== 'no_trade_chop' && this.lastRegime !== 'news_distorted'
  }

  reset(): void {
    this.spyBars.reset()
    this.spyVwap.reset()
    this.lastRegime  = 'no_trade_chop'
    this.lastBarTs   = 0
    this.lastAdx     = null
    this.spyBarCount = 0
    this.newsFlag    = false
  }
}
