import type { Tick, RawSignal } from './types.js'
import { BarAggregator, VwapCalc } from './indicators.js'
import type { Bar } from './indicators.js'
import { MomentumBreakoutRule } from './rules/momentumBreakout.js'
import { VwapReclaimRule } from './rules/vwapReclaim.js'
import { OrbDetectorRule } from './rules/orbDetector.js'
import { passesPreTradeFilters } from './preTradeFilters.js'
import { isMarketOpen } from './marketTime.js'
import type { SipVolumeCache } from './sipVolumeCache.js'
import type { RegimeFilter } from './regimeFilter.js'

export class Scanner {
  private readonly bars     = new BarAggregator()
  private readonly vwapMap  = new Map<string, VwapCalc>()
  private readonly momentum = new MomentumBreakoutRule()
  private readonly vwap     = new VwapReclaimRule()
  private readonly orb      = new OrbDetectorRule()

  /** Last completed-bar timestamp per symbol — used for bar-close detection. */
  private readonly prevLastBarTs = new Map<string, number>()

  private paused       = false
  private sipCache:    SipVolumeCache | null = null
  private regimeFilter: RegimeFilter  | null = null

  setSipVolumeCache(cache: SipVolumeCache): void  { this.sipCache     = cache  }
  setRegimeFilter(filter: RegimeFilter):    void  { this.regimeFilter = filter }

  onTick(tick: Tick): RawSignal[] {
    if (!isMarketOpen() || this.paused) return []

    // ── 1. Accumulate the tick into the bar aggregator ─────────────────────
    this.bars.tick(tick.symbol, tick.price, tick.volume, tick.timestamp)

    // ── 1b. Feed the regime filter (SPY ticks build the ADX state) ────────
    if (this.regimeFilter) this.regimeFilter.onTick(tick)

    // ── 2. Update rolling VWAP ────────────────────────────────────────────
    let vc = this.vwapMap.get(tick.symbol)
    if (!vc) { vc = new VwapCalc(); this.vwapMap.set(tick.symbol, vc) }
    const vwap = vc.update(tick.price, tick.volume)

    // ── 3. Bar-close detection ─────────────────────────────────────────────
    // Rules only fire when a new bar has been completed (prevLastBarTs changes).
    // This ensures close-confirmation — no intrabar tick can trigger a signal.
    const completedBars = this.bars.getBars(tick.symbol)
    if (completedBars.length === 0) return []

    const lastBar = completedBars.at(-1)!
    const prevTs  = this.prevLastBarTs.get(tick.symbol) ?? 0
    if (lastBar.timestamp === prevTs) return []   // same bar — skip
    this.prevLastBarTs.set(tick.symbol, lastBar.timestamp)

    // ── 4. Layer 0 pre-trade filters ──────────────────────────────────────
    const filter = passesPreTradeFilters(completedBars)
    if (!filter.pass) return []

    // ── 4b. Market regime gate — suppress all signals in choppy conditions ─
    if (this.regimeFilter && !this.regimeFilter.isTrending()) return []

    // ── 5. Evaluate all three rules on the just-completed bar ──────────────
    // Overlay real SIP volume on IEX-derived bars so volume filters use full tape.
    const nowMs   = tick.timestamp
    const evalBars = this.sipCache
      ? this.sipCache.overlay(tick.symbol, completedBars)
      : completedBars
    const candidates: RawSignal[] = []

    const m = this.momentum.evaluate(evalBars, vwap, nowMs)
    if (m) candidates.push(m)

    const v = this.vwap.evaluate(evalBars, vwap, nowMs)
    if (v) candidates.push(v)

    const o = this.orb.evaluate(evalBars, vwap, nowMs)
    if (o) candidates.push(o)

    // ── 6. Intra-scanner dedup: one signal per symbol (highest R/R wins) ───
    // Position-aware dedup (no signal if symbol already held) is done in index.ts
    // because scanner has no DB access.
    const best = new Map<string, RawSignal>()
    for (const sig of candidates) {
      const prev = best.get(sig.symbol)
      if (!prev || sig.risk_reward > prev.risk_reward) {
        best.set(sig.symbol, sig)
      }
    }

    return [...best.values()]
  }

  /** Expose completed bars for a symbol (used by exit manager in index.ts). */
  getBars(symbol: string): Bar[] {
    return this.bars.getBars(symbol)
  }

  pause():  void { this.paused = true  }
  resume(): void { this.paused = false }

  dailyReset(): void {
    this.bars.reset()
    this.vwapMap.clear()
    this.prevLastBarTs.clear()
    this.momentum.resetCooldowns()
    this.vwap.resetCooldowns()
    this.orb.resetCooldowns()
    this.regimeFilter?.reset()
    this.paused = false
  }
}
