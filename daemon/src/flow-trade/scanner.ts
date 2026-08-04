import type { Tick, RawSignal } from './types.js'
import { BarAggregator, VwapCalc, atr, relVol } from './indicators.js'
import type { Bar } from './indicators.js'
import { MomentumBreakoutRule } from './rules/momentumBreakout.js'
import { VwapFamilyRule } from './rules/vwapFamily.js'
import { OrbDetectorRule } from './rules/orbDetector.js'
import { PullbackContinuationRule } from './rules/pullbackContinuation.js'
import { FailedBreakoutFadeRule } from './rules/failedBreakoutFade.js'
import { PatternRejectionRule } from './rules/patternRejection.js'
import { passesPreTradeFilters, passesStopDistanceFloor } from './preTradeFilters.js'
import { isMarketOpen } from './marketTime.js'
import type { SipVolumeCache } from './sipVolumeCache.js'
import type { RegimeClassifier } from './regimeClassifier.js'
import { arbitrate } from './signalArbiter.js'
import type { LevelDataService } from './levelDataService.js'
import { confirmSignal } from './signalConfirmationFilter.js'
import { classifyPattern } from './candlePatternEngine.js'
import { patternContext, type PatternRead } from './patternContext.js'
import { volumeProfile } from './volumeProfile.js'
import { buildZones } from './levelZoneManager.js'

/**
 * v4 Scanner — orchestrates 6 parallel strategy rules (7 setup types; the
 * VWAP family emits reclaim + failure), passes live regime to each, and
 * delegates dedup + correlation filtering to signalArbiter.
 *
 * Strategy dispatch per regime:
 *   trend_expansion      → breakout (primary), orb, vwap-family, pullback, pattern-rejection
 *   trend_pullback       → pullback (primary), vwap-family (selective), breakout (selective), pattern-rejection
 *   range_mean_reversion → fade (primary), vwap-family (selective), pattern-rejection
 *   open_drive           → orb (primary), breakout (selective), pattern-rejection
 *   news_distorted       → all suppressed (signalArbiter returns [])
 *   no_trade_chop        → fade (ETF bucket), pattern-rejection (for paper logging)
 *
 * Each strategy enforces its own ALLOWED_REGIMES gate, so the scanner just
 * runs them all and lets them self-select.
 */
export class Scanner {
  private readonly bars     = new BarAggregator()
  private readonly vwapMap  = new Map<string, VwapCalc>()
  private readonly momentum = new MomentumBreakoutRule()
  private readonly vwapFam  = new VwapFamilyRule()
  private readonly orb      = new OrbDetectorRule()
  private readonly pullback = new PullbackContinuationRule()
  private readonly fade     = new FailedBreakoutFadeRule()
  private readonly patternRej = new PatternRejectionRule()

  private readonly prevLastBarTs = new Map<string, number>()

  private paused            = false
  private sipCache:         SipVolumeCache    | null = null
  private regimeClassifier: RegimeClassifier  | null = null
  private levelDataSvc:     LevelDataService  | null = null
  private openSymbols:      Set<string>       = new Set()
  /** Evidence-loop state (index.ts refreshes from the ledgers). Retired
   *  strategies emit nothing — no signals, no shadows; benched patterns keep
   *  being stamped but earn no confirmation credit. */
  private retiredStrategies: ReadonlySet<string> = new Set()
  private benchedPatterns:   ReadonlySet<string> = new Set()
  /** Live pattern-ledger records with their stamped Plan B verdict — the
   *  Pattern Rejection rule's earned-trust gate. Refreshed with the bench sets. */
  private patternLedger: ReadonlyMap<string, { planB: boolean; confidence: number; n: number }> = new Map()

  setSipVolumeCache(cache: SipVolumeCache):       void { this.sipCache          = cache }
  setRegimeClassifier(rc: RegimeClassifier):       void { this.regimeClassifier  = rc }
  setLevelDataService(svc: LevelDataService):      void { this.levelDataSvc      = svc }
  /** Called by index.ts before each scanner cycle to skip signals for held symbols. */
  setOpenSymbols(symbols: Set<string>):            void { this.openSymbols       = symbols }
  setRetiredStrategies(s: ReadonlySet<string>):    void { this.retiredStrategies = s }
  setBenchedPatterns(s: ReadonlySet<string>):      void { this.benchedPatterns   = s }
  setPatternLedger(m: ReadonlyMap<string, { planB: boolean; confidence: number; n: number }>): void { this.patternLedger = m }

  /** Expose the opening range for a symbol (used by confirmation filter). */
  getOrbRange(symbol: string): { high: number; low: number } | null {
    return this.orb.getRange(symbol)
  }

  /**
   * Ingest a tick and, unless `skipSignals`, evaluate strategies on bar close.
   *
   * Ingestion (bars, VWAP, regime) runs on EVERY tick — including symbols with
   * an open position — so trailing stops, exit ATR, and the SPY regime never
   * compute on data frozen at entry time. `skipSignals: true` is the
   * held-symbol path: bars stay current, bar-close bookkeeping still advances,
   * but no new signals are generated.
   */
  onTick(tick: Tick, opts?: { skipSignals?: boolean }): RawSignal[] {
    if (!isMarketOpen() || this.paused) return []

    // ── 1. Accumulate tick into 1-min bar aggregator ──────────────────────────
    this.bars.tick(tick.symbol, tick.price, tick.volume, tick.timestamp)

    // ── 2. Feed SPY ticks to the regime classifier ────────────────────────────
    if (this.regimeClassifier) this.regimeClassifier.onTick(tick)

    // ── 3. Update rolling VWAP per symbol ────────────────────────────────────
    let vc = this.vwapMap.get(tick.symbol)
    if (!vc) { vc = new VwapCalc(); this.vwapMap.set(tick.symbol, vc) }
    const vwap = vc.update(tick.price, tick.volume)

    // ── 4. Bar-close detection — rules only fire on completed bars ────────────
    const completedBars = this.bars.getBars(tick.symbol)
    if (completedBars.length === 0) return []

    const lastBar = completedBars.at(-1)!
    const prevTs  = this.prevLastBarTs.get(tick.symbol) ?? 0
    if (lastBar.timestamp === prevTs) return []
    this.prevLastBarTs.set(tick.symbol, lastBar.timestamp)

    // Live pattern read — the SAME 35-pattern engine that gates entries runs
    // on every completed bar; each symbol keeps its latest read AND a rolling
    // sequence, so structure (continuation streaks, reversals) is measurable.
    // This stored read is context only (cards, sequence stamps) — the Pattern
    // Rejection rule re-runs the engine itself at evaluation time.
    if (completedBars.length >= 4) {
      const readAtr = atr(completedBars)
      if (readAtr > 0) {
        const read = classifyPattern(completedBars, readAtr)
        if (read) {
          const entry = { type: read.type, isBullish: read.isBullish, confirmed: !!read.confirmed, at: lastBar.timestamp }
          this.lastPatterns.set(tick.symbol, entry)
          const seq = this.recentPatterns.get(tick.symbol) ?? []
          if (seq.at(-1)?.at !== entry.at) seq.push(entry)
          if (seq.length > 6) seq.shift()
          this.recentPatterns.set(tick.symbol, seq)
        }
      }
    }

    // Held symbol: data is now current — stop before signal generation.
    if (opts?.skipSignals) return []

    // ── 5. Layer 0 pre-trade filters ─────────────────────────────────────────
    if (!passesPreTradeFilters(completedBars).pass) return []

    // ── 6. Determine regime — each strategy self-gates on ALLOWED_REGIMES ────
    const regime = this.regimeClassifier?.getRegime() ?? 'no_trade_chop'

    // news_distorted: no signals ever (return before evaluating strategies)
    if (regime === 'news_distorted') return []

    const nowMs    = tick.timestamp
    const evalBars = this.sipCache
      ? this.sipCache.overlay(tick.symbol, completedBars)
      : completedBars

    // ── 7. Evaluate all 5 strategies — each enforces its own regime gate ──────
    const candidates: RawSignal[] = []
    const m = this.momentum.evaluate(evalBars, vwap, nowMs, regime)
    if (m) candidates.push({ ...m, regime })

    const v = this.vwapFam.evaluate(evalBars, vwap, nowMs, regime)
    if (v) candidates.push({ ...v, regime })

    const o = this.orb.evaluate(evalBars, vwap, nowMs, regime)
    if (o) candidates.push({ ...o, regime })

    const p = this.pullback.evaluate(evalBars, vwap, nowMs, regime)
    if (p) candidates.push({ ...p, regime })

    const f = this.fade.evaluate(evalBars, vwap, nowMs, regime)
    if (f) candidates.push({ ...f, regime })

    // Plan B — Pattern Rejection: trades ledger-proven patterns at structure
    // directly. Zones are built lazily (only after its cheap gates pass) from
    // the same sources the confirmation filter uses, so the rule and the
    // 5-criteria scorer see identical structure.
    const pr = this.patternRej.evaluate(evalBars, vwap, nowMs, regime, {
      benchedPatterns: this.benchedPatterns,
      ledger:          this.patternLedger,
      getZones: () => {
        const levels = this.levelDataSvc?.getLevels(tick.symbol) ?? null
        const pm     = this.levelDataSvc?.getPremarket(tick.symbol) ?? null
        const range  = this.orb.getRange(tick.symbol)
        const prof   = volumeProfile(evalBars)
        return buildZones({
          pdh: levels?.pdh, pdl: levels?.pdl, pdc: levels?.pdc,
          pmh: pm?.pmh, pml: pm?.pml,
          vwap,
          orh: range?.high, orl: range?.low,
          poc: prof?.poc, vah: prof?.vah, val: prof?.val,
          bars: evalBars,
          currentPrice: evalBars.at(-1)!.close,
        })
      },
    })
    if (pr) candidates.push({ ...pr, regime })

    // ── 7b. Evidence loop: retired strategies emit nothing at all ────────────
    const surviving = candidates.filter((c) => !this.retiredStrategies.has(c.setup_type))

    // ── 8. Arbitration: one per symbol, correlation cap, skip open positions ──
    const arbitrated = arbitrate(surviving, this.openSymbols)

    // ── 9. Stop-distance floor + pattern confirmation (score 0–5) ────────────
    // Signals whose stop is tighter than max(0.15×ATR, 0.10% of price) are
    // dropped entirely — noise-level stops make R meaningless and force
    // notional-cap-bound share counts (see passesStopDistanceFloor).
    // Confirmation attaches pattern_type, level_type, level_price,
    // confirmation_score, and confirmation_reasons; scores gate
    // below_threshold vs active in index.ts. Non-blocking on missing data.
    const atrVal = atr(completedBars)
    const sized: RawSignal[] = []
    for (const signal of arbitrated) {
      const sigBars  = this.bars.getBars(signal.symbol)
      const sigVwap  = this.vwapMap.get(signal.symbol)?.get() ?? vwap
      const sigAtr   = sigBars.length >= 2 ? atr(sigBars) : atrVal
      if (!passesStopDistanceFloor(signal.trigger_price, signal.stop_level, sigAtr)) {
        console.log(`[scanner] ${signal.symbol} ${signal.setup_type}: stop too tight (${Math.abs(signal.trigger_price - signal.stop_level).toFixed(2)} < floor) — dropped`)
        continue
      }
      const orb      = this.orb.getRange(signal.symbol)
      const result   = confirmSignal({
        signal,
        bars:        sigBars,
        vwap:        sigVwap,
        atrVal:      sigAtr,
        priorLevels: this.levelDataSvc?.getLevels(signal.symbol) ?? null,
        orbHigh:     orb?.high,
        orbLow:      orb?.low,
        premarket:   this.levelDataSvc?.getPremarket(signal.symbol) ?? null,
        profile:     volumeProfile(sigBars),
        benchedPatterns: this.benchedPatterns,
      })
      signal.pattern_type          = result.pattern  ?? undefined
      signal.level_type            = result.levelType ?? undefined
      signal.level_price           = result.levelPrice ?? undefined
      signal.confirmation_score    = result.score
      signal.confirmation_reasons  = result.reasons
      // Context stamped at fire time so learning never re-derives it.
      signal.atr     = Math.round(sigAtr * 10000) / 10000
      signal.rel_vol = (() => { const rv = relVol(sigBars); return rv == null ? null : Math.round(rv * 100) / 100 })()
      // Multi-pattern structure: the read SEQUENCE leading into this signal
      // (continuation streak / reversal / single) — measured, never gating.
      const seqCtx = this.getPatternContext(signal.symbol, nowMs)
      signal.pattern_seq     = seqCtx?.seq  ?? null
      signal.pattern_context = seqCtx?.kind ?? null
      sized.push(signal)
    }

    return sized
  }

  /** Latest candle-pattern read per symbol (bar-close engine output). */
  private readonly lastPatterns = new Map<string, { type: string; isBullish: boolean; confirmed: boolean; at: number }>()
  /** Rolling recent reads per symbol (sequence context — max 6). */
  private readonly recentPatterns = new Map<string, PatternRead[]>()

  /** Latest read per symbol, enriched with its sequence context (streak,
   *  continuation/reversal kind, compact seq signature). */
  getPatternReads(): Record<string, { type: string; isBullish: boolean; confirmed: boolean; at: number; streak?: number; kind?: string; seq?: string }> {
    const out: Record<string, any> = {}
    const now = Date.now()
    for (const [sym, last] of this.lastPatterns) {
      const ctx = patternContext(this.recentPatterns.get(sym) ?? [], now)
      out[sym] = { ...last, streak: ctx?.streak, kind: ctx?.kind, seq: ctx?.seq }
    }
    return out
  }

  /** Sequence context for one symbol at signal time (stamped onto signals). */
  getPatternContext(symbol: string, nowMs = Date.now()) {
    return patternContext(this.recentPatterns.get(symbol) ?? [], nowMs)
  }

  /** Expose completed bars (used by exit manager in index.ts). */
  getBars(symbol: string): Bar[] {
    return this.bars.getBars(symbol)
  }

  /** Warm-start: pre-load completed 1-min bars for a symbol (fetched from the
   *  data feed on boot) so the scanner doesn't re-accumulate from zero after a
   *  restart. Also seeds the intraday VWAP from those bars so VWAP-based rules
   *  aren't cold, and marks the last bar as already-seen so the next evaluation
   *  waits for a fresh live bar close rather than firing on the stale seed. */
  restoreBars(symbol: string, bars: Bar[]): void {
    if (bars.length === 0) return
    this.bars.restore(symbol, bars)
    let vc = this.vwapMap.get(symbol)
    if (!vc) { vc = new VwapCalc(); this.vwapMap.set(symbol, vc) }
    vc.reset()
    for (const b of bars) vc.update((b.high + b.low + b.close) / 3, b.volume)
    this.prevLastBarTs.set(symbol, bars.at(-1)!.timestamp)
  }

  pause():  void { this.paused = true  }
  resume(): void { this.paused = false }

  dailyReset(): void {
    this.bars.reset()
    this.vwapMap.clear()
    this.prevLastBarTs.clear()
    this.momentum.resetCooldowns()
    this.vwapFam.resetCooldowns()
    this.orb.resetCooldowns()
    this.pullback.resetCooldowns()
    this.fade.resetCooldowns()
    this.patternRej.resetCooldowns()
    this.regimeClassifier?.reset()
    this.lastPatterns.clear()
    this.recentPatterns.clear()
    this.paused = false
  }
}
