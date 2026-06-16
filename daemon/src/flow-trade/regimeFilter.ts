import { BarAggregator } from './indicators.js'
import type { Bar } from './indicators.js'
import type { Tick } from './types.js'

const ADX_PERIOD    = 14
const ADX_THRESHOLD = 20   // ADX above this → trending market; below → choppy, suppress signals
const BAR_MS        = 5 * 60_000  // 5-minute bars for SPY regime
const MAX_BARS      = 40          // 40 × 5-min = 200 minutes of history

/** Wilder's 14-period ADX on the supplied bars.
 *  Returns null until enough bars are available for a stable value. */
function adx14(bars: Bar[]): number | null {
  if (bars.length < ADX_PERIOD * 2) return null

  let trS = 0, dpS = 0, dmS = 0

  // Phase 1: seed smoothers with the first ADX_PERIOD bars
  for (let i = 1; i <= ADX_PERIOD && i < bars.length; i++) {
    const c = bars[i]!, p = bars[i - 1]!
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    const up = c.high - p.high
    const dn = p.low  - c.low
    trS += tr
    dpS += up > dn && up > 0 ? up : 0
    dmS += dn > up && dn > 0 ? dn : 0
  }
  if (trS === 0) return null

  // Initial DX
  const diP0 = (dpS / trS) * 100
  const diM0 = (dmS / trS) * 100
  const s0   = diP0 + diM0
  let adx     = s0 > 0 ? (Math.abs(diP0 - diM0) / s0) * 100 : 0
  let warmUp  = 1

  // Phase 2: Wilder's smoothing for each additional bar
  for (let i = ADX_PERIOD + 1; i < bars.length; i++) {
    const c = bars[i]!, p = bars[i - 1]!
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close))
    const up = c.high - p.high
    const dn = p.low  - c.low
    trS = trS - trS / ADX_PERIOD + tr
    dpS = dpS - dpS / ADX_PERIOD + (up > dn && up > 0 ? up : 0)
    dmS = dmS - dmS / ADX_PERIOD + (dn > up && dn > 0 ? dn : 0)
    if (trS === 0) continue
    const diP = (dpS / trS) * 100
    const diM = (dmS / trS) * 100
    const s   = diP + diM
    const dx  = s > 0 ? (Math.abs(diP - diM) / s) * 100 : 0
    adx = (adx * (ADX_PERIOD - 1) + dx) / ADX_PERIOD
    warmUp++
  }

  // Only report once Wilder's ADX smoother has had ADX_PERIOD iterations
  return warmUp >= ADX_PERIOD ? adx : null
}

export class RegimeFilter {
  private readonly spyBars = new BarAggregator(MAX_BARS, BAR_MS)
  private lastAdx: number | null = null
  private lastBarTs = 0

  onTick(tick: Tick): void {
    if (tick.symbol !== 'SPY') return
    this.spyBars.tick('SPY', tick.price, tick.volume, tick.timestamp)
    const barTs = Math.floor(tick.timestamp / BAR_MS) * BAR_MS
    if (barTs !== this.lastBarTs) {
      this.lastBarTs = barTs
      this.lastAdx   = adx14(this.spyBars.getBars('SPY'))
    }
  }

  /** True when the market is trending (ADX ≥ threshold) or when there is not
   *  yet enough data to decide — conservative default is to allow trading. */
  isTrending(): boolean {
    return this.lastAdx === null || this.lastAdx >= ADX_THRESHOLD
  }

  getAdx(): number | null    { return this.lastAdx }
  getSpyBarCount(): number   { return this.spyBars.getBars('SPY').length }

  reset(): void {
    this.spyBars.reset()
    this.lastAdx  = null
    this.lastBarTs = 0
  }
}
