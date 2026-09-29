// daemon/src/flow-trade/index.ts
//
// ── This is the largest and most-changed file in the repository ─────────────
//
// 3,352 lines and 110 commits in six months. Both figures are the highest here
// by a wide margin — the next most-changed file has 74 commits and the next
// largest that anybody touches has 2,454 lines. A Flow Reports scan flagged 27
// files over 800 lines; measured against its own criterion, "is the largest
// file one somebody changes often", this is the one that qualifies.
//
// It has not been split, and the reasons are written down here so the question
// does not have to be re-answered from scratch every time somebody opens it.
//
// ── Where the seam is ───────────────────────────────────────────────────────
//
// `registerRoutes` at the bottom is 1,427 lines, about 43% of the file, and is
// the obvious candidate: HTTP handlers rather than trading logic. But it makes
// 157 references to `this`, reaching into `bridge`, `scorecard`, `db`,
// `executionRouter`, `regimeClassifier` and `setupRequired` — all private.
//
// Moving it therefore costs one of: making that state public, which removes the
// encapsulation from the module that places orders; designing an internal
// interface for it, which is real work and a real decision; or calling it with
// `.call(this)` from another file, which moves the lines and separates nothing.
//
// Everything else is entangled too. Exactly three methods in the class touch no
// instance state at all — `isTickStale`, `etDate`, `shapeOrderError` — and they
// total 21 lines.
//
// ── Why not yet ─────────────────────────────────────────────────────────────
//
// This module places trades. Of the 27 test files under `flow-trade`, one
// imports this class, so a refactor here would be carried out over almost no
// safety net, in code where a changed order of operations or a lost `this`
// binding is a money outcome rather than a rendering one.
//
// The finding that prompted this says it best: not a refactor for its own sake.
// The length is a real cost and it is paid every time this file is opened; it
// is simply not worth paying down blind. Doing it properly means covering
// `registerRoutes` with tests first, then extracting behind an interface
// designed on purpose — its own piece of work, not a tidy-up.

import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type Database from 'better-sqlite3'
import { openFlowTradeDb, sweepExpiredSignals, createShadowPathRecorder } from './db.js'
import { EdgeLab } from './edgeLab.js'
import { ollamaClient } from '../ai/ollamaClient.js'
import { SseHub } from './sseHub.js'
import { Scheduler } from './scheduler.js'
import { AlpacaBridge, saveAlpacaCredentials } from './alpacaBridge.js'
import { Scanner } from './scanner.js'
import { RiskEngine, lossCooldownUntil, currentRNet, TRADE_COSTS } from './riskEngine.js'
import { activeBlackout, type BlackoutEvent } from './newsBlackout.js'
import { canRequestClose, type CloseGuardRow, type CloseSource } from './positionCloseFsm.js'
import { checkPositionExit } from './exitManager.js'
import { classifyBracketCloseReason, isSyncCloseCandidate, shadowResolution } from './positionClose.js'
import { getNextRecapMs, getNextResetMs, getNextSweepMs, getTradeDateNY, isMarketOpen, isTradingDayNY } from './marketTime.js'
import { learnedPatternPrior, minutesSinceOpenET, patternVerdict, planBEligible, sessionBenchForGroup, sessionOf, sessionVerdict, strategyVerdict, PLAN_B_RULE, ROLLING_WINDOW, SESSION_ORDER, type PatternVerdict, type SessionGroupCell, type SessionVerdict, type SessionWindow, type StrategyVerdict } from './strategyLoop.js'
import { DETECTABLE_PATTERNS } from './candlePatternEngine.js'
import { SipVolumeCache } from './sipVolumeCache.js'
import { RegimeClassifier } from './regimeClassifier.js'
import { ValidationScorecard } from './validationScorecard.js'
import { checkAutopilotEligibility, correlationGroup, symbolBucket, isApprovedSymbol } from './autopilotEligibility.js'
import { computeMonthlyLedger } from './monthlyLedger.js'
import { ExecutionRoutingService } from './services/executionRoutingService.js'
import { ReconciliationService } from './execution/reconciliation/reconcileExecutionState.js'
import { LevelDataService } from './levelDataService.js'
import { STRATEGY_DEF as MOMENTUM_BREAKOUT_DEF } from './rules/momentumBreakout.js'
import { STRATEGY_DEF as VWAP_FAMILY_DEF } from './rules/vwapFamily.js'
import { STRATEGY_DEF as ORB_DEF } from './rules/orbDetector.js'
import { STRATEGY_DEF as PULLBACK_DEF } from './rules/pullbackContinuation.js'
import { STRATEGY_DEF as FADE_DEF } from './rules/failedBreakoutFade.js'
import { STRATEGY_DEF as PATTERN_REJECTION_DEF } from './rules/patternRejection.js'
import { VOLATILITY_FLOOR, tapePace, isThinTape } from './preTradeFilters.js'
import { proposeSwaps, SWAP_RULE } from './watchlistSwaps.js'
import type { RawSignal, Signal, Position, SetupType, Regime, PositionStatus, AutopilotTier, ShadowTrade, ShadowTradeStatus } from './types.js'
import type { Bar } from './indicators.js'
import type { CanonicalOrderIntent } from './execution/models/CanonicalOrderIntent.js'

// A trade tick older than this (vs. wall clock, during market hours) means the
// feed is delayed/backlogged — its price is not safe to trade on. Connection
// liveness is a separate concern handled by the bridge's stale timer.
const FRESH_TRADE_MS = 20_000

/** The free market-data feed drops ALL subscriptions above this count (live
 *  incident 2026-07-29: 32 active → WS 405 "symbol limit exceeded"). Every
 *  path that can add a symbol enforces it. */
const WATCHLIST_CAP = 30

export class FlowTradeModule {
  private readonly db:              Database.Database
  private readonly hub:             SseHub
  private readonly scheduler:       Scheduler
  private readonly scanner:         Scanner
  private readonly riskEngine:      RiskEngine
  private readonly sipVolumeCache    = new SipVolumeCache()
  private readonly regimeClassifier  = new RegimeClassifier()
  private readonly levelDataSvc      = new LevelDataService()
  private readonly scorecard:        ValidationScorecard
  private bridge:               AlpacaBridge | null = null
  private setupRequired = false
  /** Broker equity; the initial value is only a fallback until the first
   *  successful /v2/account fetch (refreshAccountBalance). */
  private accountBalance = 100_000
  private lastEquityFetchAt = 0
  private aiModeCache:          string | null = null
  private _paused = false
  private sipRefreshTimer:        ReturnType<typeof setInterval> | null = null
  private livenessTimer:          ReturnType<typeof setInterval> | null = null
  private closeSyncTimer:         ReturnType<typeof setInterval> | null = null
  /** False once the SIP bars feed returns an entitlement error (free tier) —
   *  volume gating then runs on IEX-only volume. Surfaced in /status. */
  private sipVolumeAvailable = true
  private lastLivenessReconnectAt = 0
  private readonly executionRouter: ExecutionRoutingService
  private readonly reconciler:      ReconciliationService
  /** Guarded per-tick MFE/MAE write for open shadow trades (R-multiples). */
  private readonly recordShadowPath: ReturnType<typeof createShadowPathRecorder>
  /** Broker symbols already alarmed as orphans (once per symbol per boot). */
  private orphanNotified = new Set<string>()
  /** Evidence loop: strategies currently retired by their record. */
  private retiredStrategies = new Set<string>()
  /** Evidence loop: session windows benched by their record (real fills
   *  blocked during them; shadows continue so the window can redeem). */
  private benchedSessions = new Set<string>()
  /** session|group → benched (thin cells already carry the inherited window
   *  verdict — see sessionBenchForGroup). */
  private benchedSessionCells = new Map<string, boolean>()
  /** Notification sink injected by server.ts (NotificationService.emit). */
  private notifier: ((n: {
    eventType: string
    severity: 'info' | 'warning' | 'success'
    title: string
    body?: string
    sourceLabel: string
    deepLink?: string
  }) => void) | null = null

  constructor(dbPath: string) {
    this.db           = openFlowTradeDb(dbPath)
    this.recordShadowPath = createShadowPathRecorder(this.db)
    this.hub          = new SseHub()
    this.scheduler    = new Scheduler()
    this.scanner      = new Scanner()
    this.riskEngine   = new RiskEngine(this.db)
    this.scorecard    = new ValidationScorecard(this.db)
    this.scorecard.recomputeAllStatuses()  // apply auto-disable to existing data on startup
    this.executionRouter = new ExecutionRoutingService(
      this.db, this.hub, (path, opts) => this.alpacaFetch(path, opts),
    )
    this.reconciler      = new ReconciliationService(this.db, this.hub)
    // Reconciliation halt is a hard pre-submit gate: if local and broker state
    // can't be verified, no new orders go out until it clears.
    this.executionRouter.setHaltCheck(() =>
      this.reconciler.isBlocked()
        ? 'Reconciliation halt — position/order state could not be verified; new orders are blocked until it clears'
        : null,
    )
    this.scanner.setSipVolumeCache(this.sipVolumeCache)
    this.scanner.setRegimeClassifier(this.regimeClassifier)
    this.scanner.setLevelDataService(this.levelDataSvc)
  }

  /** A trade tick whose exchange timestamp lags wall clock past FRESH_TRADE_MS
   *  during market hours — the feed is delayed, so the price must not drive
   *  exits or new entries. (Sparse-but-live symbols still arrive fresh.) */
  private isTickStale(tick: { timestamp?: number }): boolean {
    const ts = Number(tick.timestamp) || 0
    if (ts === 0) return false
    return isMarketOpen() && (Date.now() - ts) > FRESH_TRADE_MS
  }

  /** Single trading-halt gate used by every order entry point (kill switch +
   *  reconciliation). Throws if new orders are not currently allowed. */
  private assertTradingAllowed(): void {
    this.executionRouter.killSwitch.enforce()
    if (this.reconciler.isBlocked()) {
      throw new Error('Reconciliation halt — position/order state could not be verified; new orders are blocked until it clears')
    }
  }

  private restoreRegimeFromDb(): void {
    const cutoff = Date.now() - 8 * 60 * 60_000  // last 8 hours = one market session
    const rows = this.db.prepare(
      'SELECT ts, open, high, low, close, volume FROM spy_bars WHERE ts >= ? ORDER BY ts ASC LIMIT 60'
    ).all(cutoff) as Array<{ ts: number; open: number; high: number; low: number; close: number; volume: number }>
    if (rows.length > 0) {
      const bars: Bar[] = rows.map(r => ({
        symbol: 'SPY', open: r.open, high: r.high, low: r.low, close: r.close,
        volume: r.volume, timestamp: r.ts,
      }))
      this.regimeClassifier.restore(bars)
      console.log(`[flow-trade] regime restored from ${bars.length} persisted SPY bars`)
    }
    this.regimeClassifier.setBarCloseCallback((bar) => {
      this.db.prepare(
        'INSERT OR REPLACE INTO spy_bars (ts, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(bar.timestamp, bar.open, bar.high, bar.low, bar.close, bar.volume)
      this.db.prepare(
        'DELETE FROM spy_bars WHERE ts < ?'
      ).run(Date.now() - 8 * 60 * 60_000)
    })
  }

  /** Warm-start the scanner + regime classifier from the data feed on boot so a
   *  mid-session restart doesn't blind the system for ~20–70 min while bars
   *  rebuild from live ticks (the DB restore only covers SPY, and its 8-hour
   *  cutoff misses the prior session at the open). Best-effort: any failure
   *  leaves the normal cold-start (live-tick) path intact. */
  private async warmStartFromFeed(): Promise<void> {
    if (!isMarketOpen()) return
    const base  = { base: 'https://data.alpaca.markets' }
    const toBar = (symbol: string, b: any): Bar => ({
      symbol, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v, timestamp: Date.parse(b.t),
    })

    // SPY 5-min → regime classifier. ADX needs ~28 bars, so span ~30h to cross
    // the prior session (today alone is too few bars at the open).
    try {
      const start = new Date(Date.now() - 30 * 60 * 60_000).toISOString()
      const res   = await this.alpacaFetch(`/v2/stocks/bars?symbols=SPY&timeframe=5Min&start=${start}&feed=iex&limit=1000`, base)
      const raw   = (res?.bars?.SPY ?? []) as any[]
      if (raw.length >= 10) {
        this.regimeClassifier.restore(raw.map(b => toBar('SPY', b)))
        console.log(`[flow-trade] warm-start: regime seeded from ${raw.length} SPY 5-min bars → ${this.regimeClassifier.getRegime()} (ADX ${this.regimeClassifier.getAdx()?.toFixed(1) ?? 'n/a'})`)
      }
    } catch (e: any) {
      console.warn('[flow-trade] warm-start SPY/regime failed:', String(e?.message ?? e))
    }

    // Watchlist 1-min → scanner per-symbol bars + VWAP. A 90-min window keeps the
    // multi-symbol payload to one page, well under the 10k-bar cap, while giving
    // each liquid symbol the ≥20 bars the pre-trade filter and rules need.
    try {
      const symbols = this.activeSymbols()
      const start   = new Date(Date.now() - 90 * 60_000).toISOString()
      const qs      = `symbols=${symbols.join(',')}&timeframe=1Min&start=${start}&feed=iex&limit=10000`
      const res     = await this.alpacaFetch(`/v2/stocks/bars?${qs}`, base)
      const barsObj = (res?.bars ?? {}) as Record<string, any[]>
      let seeded = 0
      for (const [sym, raw] of Object.entries(barsObj)) {
        if (!raw?.length) continue
        this.scanner.restoreBars(sym, raw.map(b => toBar(sym, b)))
        seeded++
      }
      console.log(`[flow-trade] warm-start: scanner seeded 1-min bars for ${seeded}/${symbols.length} symbols`)
    } catch (e: any) {
      console.warn('[flow-trade] warm-start scanner bars failed:', String(e?.message ?? e))
    }
  }

  async start(): Promise<void> {
    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) { this.setupRequired = true; return }

    this.restoreRegimeFromDb()
    this.loadSettings()
    this.bridge = bridge
    bridge.start(this.activeSymbols())
    // Fresher than the DB restore — fetch recent bars and seed scanner + regime.
    this.warmStartFromFeed().catch(() => {})
    // Fetch prior-day levels (PDH/PDL/PDC) for all active symbols.
    this.levelDataSvc.refresh(this.activeSymbols(), (p, o) => this.alpacaFetch(p, o)).catch(() => {})
    this.executionRouter.start()
    const cfg = this.executionRouter.getConfig()
    if (cfg.provider !== 'local') {
      this.reconciler.start(this.executionRouter.getProvider())
    }
    this.refreshAccountBalance().catch(() => {})
    this.scheduleReset()
    this.scheduleSweep()
    this.scheduleRecap()
    // Evidence loop: apply retired-strategy / benched-pattern verdicts from
    // the ledgers before the first tick is scanned.
    this.refreshStrategyLoop()
    // Seed SIP volumes immediately, then refresh every 60 s during market hours.
    // The signal-expiry sweep piggybacks this timer (it must run even when the
    // market is closed, so it lives outside refreshSipVolumes' market-open gate).
    this.refreshSipVolumes().catch(() => {})
    this.sipRefreshTimer = setInterval(() => {
      this.refreshSipVolumes().catch(() => {})
      try { sweepExpiredSignals(this.db) } catch { /* sweep is best-effort */ }
    }, 60_000)
    // Liveness guard: reconnect if trade ticks go silent for > 90 s during market hours
    this.livenessTimer = setInterval(() => { this.checkFeedLiveness() }, 60_000)
    // Alpaca state sync: detect broker-side fills (close local rows at the real
    // exit price) and remediate any position missing its bracket protection
    // (no-op for the local sim provider).
    this.closeSyncTimer = setInterval(() => {
      this.syncAlpacaState().catch(() => {})
      this.refreshAccountBalance().catch(() => {})  // internally cached to 60 s
    }, 10_000)
  }

  stop(): void {
    this.bridge?.stop()
    this.scheduler.clear()
    this.executionRouter.stop()
    this.reconciler.stop()
    if (this.sipRefreshTimer) { clearInterval(this.sipRefreshTimer); this.sipRefreshTimer = null }
    if (this.livenessTimer)   { clearInterval(this.livenessTimer);   this.livenessTimer   = null }
    if (this.closeSyncTimer)  { clearInterval(this.closeSyncTimer);  this.closeSyncTimer  = null }
  }

  /** Version-preferred scorecard rows, for readers outside the module. Same
   *  rows the verdict and the promotion gate use — a second reader computing
   *  its own view is how the v4/v5 contradiction happened. */
  getScorecardEntries() {
    return this.scorecard.getEffectiveEntries()
  }

  /** Refresh broker equity — it drives position sizing and the daily-loss
   *  breaker. Cached 60 s; on failure the last known value stands (never
   *  revert to a made-up number). The first successful fetch of a trade date
   *  also anchors that day's breaker base via setEquityOpen (COALESCE — a
   *  mid-session restart must not move the breaker line). */

  /** Tape scan for an arbitrary symbol list: today's move plus volume running
   *  against the symbol's OWN 20-day pace, time-adjusted for how much of the
   *  session has elapsed (same idea as the thin-tape guard). IEX volume is
   *  compared to an IEX average, so the ratio is apples-to-apples.
   *  One definition, shared by the bench scan and swap proposals — both sides
   *  of a proposed swap must be judged on identical arithmetic. */
  private async scanTape(symbols: string[]): Promise<Record<string, {
    price: number | null; changePct: number | null; relVol: number | null
    recommended: boolean; reason: string
  }>> {
    const key = symbols.join(',')
    const [snaps, daily] = await Promise.all([
      this.alpacaFetch(`/v2/stocks/snapshots?symbols=${key}&feed=iex`, { base: 'https://data.alpaca.markets' }),
      this.alpacaFetch(
        `/v2/stocks/bars?symbols=${key}&timeframe=1Day&start=${new Date(Date.now() - 45 * 86_400_000).toISOString().slice(0, 10)}&limit=10000&feed=iex`,
        { base: 'https://data.alpaca.markets' },
      ),
    ])
    const today   = new Date().toISOString().slice(0, 10)
    const minutes = minutesSinceOpenET(new Date().toISOString())
    const out: Record<string, any> = {}
    for (const sym of symbols) {
      const s: any    = (snaps as any)?.[sym]
      const prevC     = s?.prevDailyBar?.c
      const price     = s?.latestTrade?.p ?? s?.dailyBar?.c ?? null
      const changePct = prevC > 0 && price != null ? ((price - prevC) / prevC) * 100 : null
      const bars: any[] = ((daily as any)?.bars?.[sym] ?? []).filter((b: any) => String(b?.t ?? '').slice(0, 10) !== today && b?.v > 0).slice(-20)
      const avgVol = bars.length >= 10 ? bars.reduce((a: number, b: any) => a + b.v, 0) / bars.length : null
      const dayVol = s?.dailyBar?.v ?? null
      const relVol = avgVol && dayVol != null && minutes >= 30
        ? dayVol / (avgVol * Math.min(1, Math.max(minutes, 1) / 390))
        : null
      out[sym] = {
        price,
        changePct: changePct != null ? Math.round(changePct * 100) / 100 : null,
        relVol:    relVol != null ? Math.round(relVol * 10) / 10 : null,
        recommended: relVol != null && changePct != null && relVol >= 1.3 && Math.abs(changePct) >= 1.5,
        reason: relVol != null && changePct != null
          ? `${relVol.toFixed(1)}× volume pace · ${changePct >= 0 ? '+' : ''}${changePct.toFixed(1)}% today`
          : 'insufficient data',
      }
    }
    return out
  }

  private async refreshAccountBalance(): Promise<void> {
    if (Date.now() - this.lastEquityFetchAt < 60_000) return
    try {
      const acct   = await this.alpacaFetch('/v2/account')
      const equity = Number(acct?.equity)
      if (Number.isFinite(equity) && equity > 0) {
        this.accountBalance    = equity
        this.lastEquityFetchAt = Date.now()
        this.riskEngine.setEquityOpen(equity)
      }
    } catch { /* keep last known balance */ }
  }

  pause(): void {
    this._paused = true
    this.scheduler.clear()
  }

  resume(): void {
    if (!this._paused) return
    this._paused = false
    this.scheduleReset()
    this.scheduleSweep()
    this.scheduleRecap()
  }

  /** Inject the notification sink (server.ts wires NotificationService.emit). */
  setNotifier(fn: NonNullable<typeof this.notifier>): void { this.notifier = fn }

  get isPaused(): boolean { return this._paused }

  async reconnect(): Promise<{ connected: boolean; error?: string }> {
    this.bridge?.stop()
    this.bridge = null

    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) {
      this.setupRequired = true
      return { connected: false, error: 'Alpaca credentials not found — add ALPACA_API_KEY and ALPACA_API_SECRET to env.json.' }
    }

    this.setupRequired = false
    this.bridge = bridge
    this.restoreRegimeFromDb()
    bridge.start(this.activeSymbols())
    return { connected: true }
  }

  // ─── Public watchlist API (used by tool registry) ────────────────────────

  watchlistList(): Array<{ symbol: string; active: number; pinned: number }> {
    return this.db.prepare('SELECT symbol, active, pinned FROM watchlist ORDER BY pinned DESC, symbol ASC').all() as any
  }

  watchlistAdd(symbol: string): { symbol: string } {
    const sym = symbol.toUpperCase().trim()
    this.db.prepare(
      'INSERT INTO watchlist (symbol, pinned, active, added_at) VALUES (?, 0, 1, ?) ' +
      'ON CONFLICT(symbol) DO UPDATE SET active = 1',
    ).run(sym, new Date().toISOString())
    this.bridge?.updateSymbols(this.activeSymbols())
    return { symbol: sym }
  }

  watchlistRemove(symbol: string): void {
    this.db.prepare('UPDATE watchlist SET active = 0 WHERE symbol = ?').run(symbol.toUpperCase().trim())
    this.bridge?.updateSymbols(this.activeSymbols())
  }

  // ─── Internal ────────────────────────────────────────────────────────────

  private activeSymbols(): string[] {
    const syms = (this.db.prepare('SELECT symbol FROM watchlist WHERE active = 1').all() as { symbol: string }[])
      .map((r) => r.symbol)
    if (!syms.includes('SPY')) syms.push('SPY')
    return syms
  }

  /** Close a local position row exactly once (atomic guard) and book the result:
   *  risk counters, scorecard, and a position_closed event. Returns false if the
   *  row was already closed by a concurrent path (prevents double-counting).
   *
   *  Partial-scale accounting: the 1R half-off leg banked its P&L into
   *  `partial_pnl` (and daily risk) when it fired. Here the closing leg's P&L is
   *  computed on the REMAINING quantity, daily risk gets only that leg, and the
   *  stored `pnl` / win-loss streak / scorecard all use the TOTAL trade result. */
  private closeLocalPosition(pos: Position, closePrice: number | null, reason: PositionStatus, source: CloseSource = 'system'): boolean {
    const isLong  = pos.direction === 'long'
    const partial = Number(pos.partial_pnl ?? 0)
    const legPnl  = closePrice == null
      ? null
      : Math.round((isLong ? closePrice - pos.entry_price : pos.entry_price - closePrice) * pos.quantity * 100) / 100
    const totalPnl = legPnl == null
      ? (partial !== 0 ? Math.round(partial * 100) / 100 : null)
      : Math.round((legPnl + partial) * 100) / 100
    const now = new Date().toISOString()
    const res = this.db.prepare(
      // close_source: whoever stamped the in-flight request keeps attribution;
      // a direct booking (broker bracket fill via sync, tick exit) records its own.
      "UPDATE positions SET status = ?, close_price = ?, pnl = ?, closed_at = ?, close_state = 'closed', close_source = COALESCE(close_source, ?) WHERE id = ? AND status = 'open'",
    ).run(reason, closePrice, totalPnl, now, source, pos.id)
    if (res.changes === 0) return false  // already closed elsewhere — don't double-count

    this.riskEngine.decrementPositions()
    if (legPnl != null) this.riskEngine.recordPnl(legPnl)  // partial leg was recorded at scale time
    if (totalPnl != null) {
      if (totalPnl >= 0) this.riskEngine.recordWin()
      else               this.riskEngine.recordLoss()
    }
    if (pos.signal_id && totalPnl != null) {
      const sigRow = this.db.prepare('SELECT setup_type, regime FROM signals WHERE id = ?')
        .get(pos.signal_id) as { setup_type: SetupType; regime: Regime } | undefined
      if (sigRow?.setup_type && sigRow?.regime) {
        this.scorecard.record({
          strategy: sigRow.setup_type, symbol: pos.symbol, regime: sigRow.regime,
          pnl:      totalPnl,
          quantity: pos.initial_quantity ?? pos.quantity,
          entryPrice: pos.entry_price, stopLevel: pos.stop_level,
        })
      }
    }
    this.hub.emit({ type: 'position_closed', data: { positionId: pos.id, symbol: pos.symbol, reason, price: closePrice, pnl: totalPnl } })
    return true
  }

  /** Highest TP threshold already alerted per position id — one alert per
   *  tier per position, cleared at the daily reset. */
  private readonly tpAlerted = new Map<string, number>()

  /** Ledger evidence about the candle pattern that opened a position —
   *  reviewed at take-profit time so the "bank or hold" call is informed by
   *  the pattern's own record, not a hunch. Hold-through base rate comes from
   *  MFE capture and is labeled with its sample size; per-pattern MFE slices
   *  take over automatically once a pattern holds 10+ measured trades. */
  private patternExitEvidence(signalId: string | number | null): string | null {
    if (signalId == null) return null
    try {
      const sig = this.db.prepare('SELECT pattern_type FROM signals WHERE id = ?')
        .get(signalId) as { pattern_type?: string | null } | undefined
      const pat = sig?.pattern_type
      if (!pat) return null
      const { patterns } = this.computeStrategyLoop()
      const row = patterns.find((p) => p.pattern === pat)
      if (!row || row.n === 0) return null
      const patTxt = `Entered on ${pat.replace(/_/g, ' ')} — confidence ${row.confidence}, ${row.netR >= 0 ? '+' : ''}${row.netR.toFixed(2)}R over ${row.n} resolved.`
      const perPat = this.db.prepare(`
        SELECT COUNT(*) n, SUM(CASE WHEN t.mfe >= 1.9 THEN 1 ELSE 0 END) held
        FROM shadow_trades t JOIN signals s ON s.id = t.signal_id
        WHERE t.pnl IS NOT NULL AND t.mfe IS NOT NULL AND t.mfe >= 1.0 AND s.pattern_type = ?
      `).get(pat) as { n: number; held: number }
      const global = this.db.prepare(
        'SELECT COUNT(*) n, SUM(CASE WHEN mfe >= 1.9 THEN 1 ELSE 0 END) held FROM shadow_trades WHERE pnl IS NOT NULL AND mfe IS NOT NULL AND mfe >= 1.0',
      ).get() as { n: number; held: number }
      const basis = perPat.n >= 10 ? { ...perPat, label: `this pattern's` } : { ...global, label: 'system-wide' }
      const holdTxt = basis.n >= 15
        ? ` Of ${basis.label} trades that reached +1R, ${Math.round((basis.held / basis.n) * 100)}% went on to the 2R bracket (n=${basis.n}, early MFE data).`
        : ''
      return patTxt + holdTxt
    } catch {
      return null
    }
  }

  /** Take-profit advisor (PRD §2.3.1): when an open position's NET R crosses
   *  1.0R / 1.5R, tell the human — advisory only, brackets untouched. The 2R
   *  hard exit is the broker TP leg (exit-study-validated), so no 2R alert.
   *  Each alert carries the entry pattern's ledger evidence (see above). */
  private checkTakeProfitAlerts(pos: Position, price: number): void {
    const r = currentRNet(pos, price)
    if (r == null) return
    const prev = this.tpAlerted.get(pos.id) ?? 0
    const tier = r >= 1.5 && prev < 1.5 ? 1.5 : r >= 1.0 && prev < 1.0 ? 1.0 : null
    if (tier == null) return
    this.tpAlerted.set(pos.id, tier)
    const strong   = tier >= 1.5
    const rTxt     = r.toFixed(2)
    const evidence = this.patternExitEvidence(pos.signal_id ?? null)
    this.hub.emit({
      type: 'tp_opportunity',
      data: { positionId: pos.id, symbol: pos.symbol, r: Number(rTxt), tier, strong, evidence },
    })
    this.notifier?.({
      eventType: 'flow_trade_tp_opportunity',
      severity:  strong ? 'warning' : 'info',
      title:     strong
        ? `${pos.symbol}: strong take-profit zone — +${rTxt}R`
        : `${pos.symbol}: take-profit opportunity — +${rTxt}R`,
      body:      (strong
        ? `${pos.symbol} ${pos.direction} is at +${rTxt}R net of costs. Consider banking at least part — the Take Profit button closes it at market; the 2R bracket stays working if you hold.`
        : `${pos.symbol} ${pos.direction} crossed +1R net of costs. A solid win is on the table; the Take Profit button locks it in, or hold for the 2R bracket.`)
        + (evidence ? ` ${evidence}` : ''),
      sourceLabel: 'Flow Trade',
      deepLink:  '/flow-trade',
    })
  }

  /** Order-manager entry for closing a position (PRD §4): every human/AI/system
   *  close request funnels through here. The close_state stamp happens BEFORE
   *  the first await, so concurrent requests serialize; duplicates are rejected
   *  with a reason, and a human request supersedes an in-flight AI/system one.
   *  With no local open row, falls through to a raw provider flatten so an
   *  orphaned broker position can still be cleared. */
  private async requestClose(symbol: string, source: CloseSource): Promise<{
    ok: boolean; flattened?: boolean; closePrice?: number | null; reason?: string
  }> {
    const sym = symbol.toUpperCase()
    const pos = this.db.prepare(
      "SELECT * FROM positions WHERE symbol = ? AND status = 'open'",
    ).get(sym) as Position | undefined

    if (!pos) {
      // No local row — still allow clearing an orphaned broker position.
      try {
        const r = await this.executionRouter.flattenSymbol(sym)
        return { ok: true, flattened: r.flattened, closePrice: r.closePrice ?? null }
      } catch (e: any) {
        return { ok: false, reason: String(e?.message ?? 'flatten failed') }
      }
    }

    const gate = canRequestClose(pos as CloseGuardRow, source, Date.now())
    if (!gate.ok) {
      this.hub.emit({ type: 'autopilot_blocked', data: { symbol: sym, reason: `Close request rejected — ${gate.reason}` } })
      return { ok: false, reason: gate.reason }
    }
    if (gate.note) console.log(`[flow-trade] close ${sym} (${source}): ${gate.note}`)

    // Serialization point — synchronous stamp, no await has happened yet.
    const stamped = this.db.prepare(
      "UPDATE positions SET close_state = 'closing', close_source = ?, close_requested_at = ? WHERE id = ? AND status = 'open'",
    ).run(source, new Date().toISOString(), pos.id)
    if (stamped.changes === 0) return { ok: false, reason: 'position already closed' }

    try {
      const result = await this.executionRouter.flattenSymbol(sym)
      if (result.flattened) {
        this.closeLocalPosition(pos, result.closePrice ?? null, source === 'human' ? 'user_closed' : 'force_closed', source)
        return { ok: true, flattened: true, closePrice: result.closePrice ?? null }
      }
      this.db.prepare("UPDATE positions SET close_state = 'error' WHERE id = ? AND status = 'open'").run(pos.id)
      return { ok: false, flattened: false, reason: 'provider reported nothing to flatten' }
    } catch (e: any) {
      this.db.prepare("UPDATE positions SET close_state = 'error' WHERE id = ? AND status = 'open'").run(pos.id)
      return { ok: false, reason: String(e?.message ?? 'flatten failed') }
    }
  }

  // ── Shadow validation ─────────────────────────────────────────────────────
  // Setups in an unproven scorecard bucket can't auto-place, but we still need
  // to learn whether they have edge. A shadow trade is a paper-only "what
  // autopilot would have done": tracked to a stop/target/EOD outcome and fed to
  // the validation scorecard, but never sent to the broker and never touching
  // real P&L or risk. Once a bucket clears the Shadow→Limited bar, real
  // (paper) auto-placement begins. Lives in its own table — invisible to
  // getPositions, the risk sidebar, and the daily P&L.

  /** Open a paper-only shadow trade. One open shadow per symbol (a re-fire on
   *  the next bar must not stack). */
  private openShadowTrade(signal: Signal, regime: Regime): void {
    const existing = this.db.prepare(
      "SELECT id FROM shadow_trades WHERE symbol = ? AND status = 'open'",
    ).get(signal.symbol)
    if (existing) return

    // Shadow trades use the trigger price as entry — stop/target were computed
    // from this price, so R/R is accurate on paper even without real fill slippage.
    // Sized like a full-tier real trade (min 1 share so a wide stop still records
    // an outcome — the scorecard's R-multiples are size-independent anyway).
    const entryPrice = signal.trigger_price
    const qty        = Math.max(1, this.riskEngine.sizePosition(this.accountBalance, entryPrice, signal.stop_level, 1.0))
    const id         = `shdw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    this.db.prepare(`
      INSERT INTO shadow_trades (id, signal_id, symbol, direction, setup_type, regime,
        entry_price, stop_level, target_level, quantity, status, opened_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(
      id, signal.id, signal.symbol, signal.direction, signal.setup_type, regime,
      entryPrice, signal.stop_level, signal.target_level, qty, new Date().toISOString(),
    )
  }

  /** Resolve open shadow trades for a symbol against the live price. Fills at the
   *  touched level (clean R-multiple), matching bracket semantics. Also captures
   *  the price path as MFE/MAE in R units (one guarded, improves-only UPDATE per
   *  shadow — see createShadowPathRecorder) so future exit experiments have real
   *  excursion data instead of unknowable hypotheticals. */
  private monitorShadowTrades(sym: string, price: number): void {
    const shadows = this.db.prepare(
      "SELECT * FROM shadow_trades WHERE symbol = ? AND status = 'open'",
    ).all(sym) as ShadowTrade[]
    for (const sh of shadows) {
      this.recordShadowPath(sh, price)  // before resolution so the final touch is included
      const outcome = shadowResolution(sh.direction, price, sh.stop_level, sh.target_level)
      if (!outcome) continue
      this.closeShadowTrade(sh, outcome === 'stop_hit' ? sh.stop_level : sh.target_level, outcome)
    }
  }

  /** Force-resolve still-open shadow trades at the last known bar close (EOD),
   *  mirroring the day-trade flat so an unresolved shadow still records a result. */
  private resolveOpenShadowTradesEod(): void {
    const shadows = this.db.prepare("SELECT * FROM shadow_trades WHERE status = 'open'").all() as ShadowTrade[]
    for (const sh of shadows) {
      const bars = this.scanner.getBars(sh.symbol)
      const last = bars.length ? bars[bars.length - 1]!.close : sh.entry_price
      this.closeShadowTrade(sh, last, 'eod_flat')
    }
  }

  /** Close a shadow trade exactly once and record the (paper) outcome to the
   *  validation scorecard. No risk counters, no provider, no real P&L. */
  private closeShadowTrade(sh: ShadowTrade, closePrice: number, reason: ShadowTradeStatus): void {
    const isLong = sh.direction === 'long'
    const pnl = Math.round((isLong ? closePrice - sh.entry_price : sh.entry_price - closePrice) * sh.quantity * 100) / 100
    const res = this.db.prepare(
      "UPDATE shadow_trades SET status = ?, close_price = ?, pnl = ?, closed_at = ? WHERE id = ? AND status = 'open'",
    ).run(reason, closePrice, pnl, new Date().toISOString(), sh.id)
    if (res.changes === 0) return  // already resolved by a concurrent path
    this.scorecard.record({
      strategy: sh.setup_type, symbol: sh.symbol, regime: sh.regime,
      pnl, quantity: sh.quantity, entryPrice: sh.entry_price, stopLevel: sh.stop_level,
    })
  }

  /** Reconcile Alpaca-held positions against broker truth on a short interval:
   *  (1) close local rows whose broker position vanished (a bracket leg filled),
   *  using the real exit fill price; (2) missing-leg remediation — a live
   *  position with no resting protective order is flattened (fail-closed). */
  private async syncAlpacaState(): Promise<void> {
    const provider = this.executionRouter.getProvider()
    if (provider.name !== 'alpaca') return

    const localOpen = this.db.prepare(
      "SELECT * FROM positions WHERE status = 'open' AND provider = 'alpaca'",
    ).all() as Position[]

    let livePositions
    try { livePositions = await provider.getPositions() }
    catch { return }  // can't verify — leave it for the reconciler to flag
    const liveSymbols = new Set(livePositions.map(p => p.symbol))

    // Orphan alarm — the broker holds something the local book doesn't know as
    // open. An orphan is UNMANAGED (no local stop tracking, remediation blind).
    // 2026-07-24: falsified EOD closes left three shorts running like this all
    // weekend with nothing on any surface saying so. Once per symbol per boot.
    const localOpenSymbols = new Set(localOpen.map(p => p.symbol))
    for (const sym of liveSymbols) {
      if (!localOpenSymbols.has(sym) && !this.orphanNotified.has(sym)) {
        this.orphanNotified.add(sym)
        console.warn(`[flow-trade] ORPHAN broker position: ${sym} open at broker with no local open row`)
        this.notifier?.({
          eventType: 'flow_trade_orphan_position',
          severity:  'warning',
          title:     `Orphan broker position — ${sym}`,
          body:      `${sym} is open at the broker but the local book has no open row for it, so nothing is managing it. Flatten it from the Risk sidebar or investigate before trusting the P&L surfaces.`,
          sourceLabel: 'Flow Trade',
          deepLink:  '/flow-trade',
        })
      }
    }

    if (localOpen.length === 0) return

    // Open orders are needed by BOTH steps: an order still working on a symbol
    // means its row is in flight (entry not yet filled / OCO cancel settling),
    // and step (2) reads the same set as bracket protection.
    let openOrders
    try { openOrders = await provider.getOpenOrders() }
    catch { return }
    const workingOrderSymbols = new Set(openOrders.map(o => o.symbol))
    const GRACE_MS = 30_000

    // (1) Closes — local open, truly absent at the broker, and nothing in
    // flight. The in-flight guard is load-bearing: closing a row whose limit
    // entry hasn't filled yet orphans the eventual fill — local book flat,
    // broker holding the position, remediation blind (live 2026-07-24: a QQQ
    // short ran without its stop leg for exactly this reason).
    const now = Date.now()
    const closed = localOpen.filter(p =>
      isSyncCloseCandidate(p, liveSymbols, workingOrderSymbols, now, GRACE_MS))
    if (closed.length > 0) {
      let fills: Awaited<ReturnType<typeof provider.getFills>> = []
      try {
        const earliest = closed.reduce((m, p) => (p.opened_at < m ? p.opened_at : m), closed[0]!.opened_at)
        fills = await provider.getFills(earliest)
      } catch { /* no fills — close with null pnl, reconciler still consistent */ }

      for (const pos of closed) {
        const isLong   = pos.direction === 'long'
        const exitSide = isLong ? 'sell' : 'buy'
        const exit = fills
          .filter(f => f.symbol === pos.symbol && f.side?.startsWith(exitSide) && f.filledAt >= pos.opened_at)
          .sort((a, b) => b.filledAt.localeCompare(a.filledAt))[0]
        const closePrice = exit?.price ?? null
        // Which bracket leg filled? Classify by proximity to stop vs target
        // (slippage-tolerant) rather than the stop side alone, so a loser that
        // covered between entry and stop isn't mislabeled "target_hit".
        const reason: PositionStatus = closePrice == null
          ? 'closed'
          : classifyBracketCloseReason(closePrice, pos.stop_level, pos.target_level)
        this.closeLocalPosition(pos, closePrice, reason)
      }
    }

    // (2) Missing-leg remediation — a live position must always carry a resting
    // protective order (the OCO stop/target legs). If none exists past a short
    // grace after entry (legs register a beat after the entry fills), the
    // bracket is broken → flatten the position rather than run it unprotected.
    for (const pos of localOpen) {
      if (!liveSymbols.has(pos.symbol)) continue                              // already handled as a close
      if (workingOrderSymbols.has(pos.symbol)) continue                       // has a resting protective order
      if (Date.now() - new Date(pos.opened_at).getTime() < GRACE_MS) continue // legs may still be registering
      try { await provider.flattenSymbol(pos.symbol) } catch { /* best effort */ }
      this.closeLocalPosition(pos, null, 'force_closed')
      this.hub.emit({ type: 'autopilot_blocked', data: { symbol: pos.symbol, reason: 'Missing bracket protection — position flattened' } })
      console.warn(`[flow-trade] missing-leg remediation: flattened ${pos.symbol} (no resting protective order)`)
    }
  }

  private handleTick(tick: any): void {
    const sym = (tick.symbol as string).toUpperCase()
    if (!tick.price || tick.price <= 0) return

    // Shadow-trade validation runs on every fresh tick, independent of any real
    // position on this symbol (paper-only — never touches real P&L or risk).
    if (!this.isTickStale(tick)) this.monitorShadowTrades(sym, tick.price as number)

    // ── 1. Check for an open local-DB position on this symbol ─────────────
    const openPos = this.db.prepare(
      "SELECT * FROM positions WHERE symbol = ? AND status = 'open'",
    ).get(sym) as Position | undefined

    // ── 1b. Bar/VWAP/regime ingestion runs on EVERY tick ──────────────────
    // A held symbol must not freeze its own bars (the chandelier trail and
    // exit ATR below read them) or starve the SPY regime classifier while a
    // SPY position is open. Held symbols skip signal GENERATION only.
    const openPositionSymbols = new Set<string>(
      (this.db.prepare("SELECT symbol FROM positions WHERE status = 'open'").all() as { symbol: string }[])
        .map((r) => r.symbol),
    )
    this.scanner.setOpenSymbols(openPositionSymbols)
    const signals = this.scanner.onTick(tick, { skipSignals: !!openPos })

    // ── 2. Stop / target monitoring — close local position if price crossed ─
    if (openPos) {
      // Take-profit advisor (PRD §2.3.1): threshold alerts fire for EVERY
      // provider — the broker owns the 2R hard exit, the human owns the choice
      // to bank earlier. Runs before the alpaca early-return below.
      if (!this.isTickStale(tick)) this.checkTakeProfitAlerts(openPos, tick.price as number)

      // Alpaca positions are protected by a native broker bracket — the broker
      // owns stop/target exits. Local closing here would double-close and
      // desync; syncAlpacaCloses() reconciles when the broker fills a leg.
      if (openPos.provider === 'alpaca') return

      // Never manage an exit on a delayed/stale price (feed backlog).
      if (this.isTickStale(tick)) return

      const price   = tick.price as number
      const isLong  = openPos.direction === 'long'
      const stopHit   = isLong
        ? price <= (openPos.trail_stop ?? openPos.stop_level)
        : price >= (openPos.trail_stop ?? openPos.stop_level)
      const targetHit = isLong ? price >= openPos.target_level : price <= openPos.target_level

      if (stopHit || targetHit) {
        const reason: PositionStatus = stopHit ? 'stop_hit' : 'target_hit'
        this.closeLocalPosition(openPos, price, reason, 'ai')
        return  // position handled — skip exit manager and scanner
      }

      // ── 2b. Exit manager: break-even, partial scale, chandelier trail, EOD ──
      const bars  = this.scanner.getBars(sym)
      const exitAction = checkPositionExit(openPos, price, bars)

      switch (exitAction.action) {
        case 'flatten': {
          // closeLocalPosition books everything once: leg P&L + any banked
          // partial-scale P&L, risk counters, win/loss on the total, scorecard.
          const flatPnl = Math.round(
            (isLong ? price - openPos.entry_price : openPos.entry_price - price) * openPos.quantity * 100,
          ) / 100
          this.closeLocalPosition(openPos, price, 'force_closed', 'ai')
          this.hub.emit({ type: 'position_eod_flat', data: { symbol: sym, reason: exitAction.reason, pnl: flatPnl } })
          break
        }

        case 'partial_scale': {
          const scaleQty = Math.max(1, Math.floor(openPos.quantity / 2))
          // The scaled-off half is realized NOW — bank it on the position row
          // and in daily risk so P&L, the breaker, and the eventual scorecard
          // record don't understate winners. Win/loss streaks are judged on the
          // total at close, not here (the trade is still open).
          const scalePnl = Math.round(
            (isLong ? price - openPos.entry_price : openPos.entry_price - price) * scaleQty * 100,
          ) / 100
          this.db.prepare(
            'UPDATE positions SET scaled = 1, trail_stop = ?, quantity = MAX(1, quantity - ?), partial_pnl = COALESCE(partial_pnl, 0) + ? WHERE id = ?',
          ).run(exitAction.newStop, scaleQty, scalePnl, openPos.id)
          this.riskEngine.recordPnl(scalePnl)
          this.hub.emit({
            type: 'position_scaled',
            data: { symbol: sym, newStop: exitAction.newStop, reason: exitAction.reason, pnl: scalePnl },
          })
          break
        }

        case 'move_stop':
          this.db.prepare(
            'UPDATE positions SET trail_stop = ? WHERE id = ?',
          ).run(exitAction.newStop, openPos.id)
          this.hub.emit({
            type: 'position_stop_moved',
            data: { symbol: sym, newStop: exitAction.newStop, reason: exitAction.reason },
          })
          break

        case 'hold':
          // Nothing to do
          break
      }

      // Position is (or was just) open — do not generate fresh signals for this symbol
      return
    }

    // ── 3. No open position — act on any signals the scanner just emitted ──
    if (signals.length === 0) return
    // Bars/regime are now updated from this tick, but a delayed price must not
    // open new positions.
    if (this.isTickStale(tick)) return

    // §6.5 AI mode gates what happens to a fresh signal:
    //   off       → discard (bars keep accumulating so a later resume isn't cold)
    //   analyst   → record only
    //   approval  → record + queue for user approval
    //   autopilot → record + place bracket order immediately
    const mode = this.getAiMode()
    if (mode === 'off') return

    // Pipeline (conviction score deleted — it was degenerate, 3 of 5 inputs
    // hardcoded, so every signal scored 4–5 and the gate filtered nothing):
    //   rule fires (R/R ≥ 2) → arbiter → confirmation ≥ 4 → risk engine → mode dispatch
    for (const raw of signals) {
      // Pattern confirmation gate: score < 4 means no valid candle pattern at a key
      // level, no confirmation candle, or misaligned R/R. Default 5 when undefined
      // so missing confirmation data never silently blocks signals.
      const confScore = raw.confirmation_score ?? 5
      if (confScore < 4) {
        this.writeSignal(raw, 'below_threshold')
        this.hub.emit({ type: 'signal_below_threshold', data: { ...raw, status: 'below_threshold' } })
        continue
      }

      const check  = this.riskEngine.canOpenSignal(this.accountBalance)
      const status = check.allowed ? 'active' : 'risk_blocked'
      this.writeSignal(raw, status)
      this.hub.emit({ type: check.allowed ? 'signal' : 'signal_blocked', data: { ...raw, status } })
      // Real orders need the risk gate; shadow validation does not (paper-only,
      // no capital at stake), so autopilot still evaluates risk-blocked signals
      // to keep the learning loop alive during an account halt.
      if (check.allowed || mode === 'autopilot') this.actOnSignal(raw, mode, check.allowed)
    }
  }

  private getSetting(key: string, def: string): string {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? def
  }

  private loadSettings(): void {
    this.riskEngine.updateConfig({
      maxPositions:    parseInt(this.getSetting('max_open_positions',   '3'),  10),
      dailyLossPct:    parseFloat(this.getSetting('daily_loss_limit_pct', '2')) / 100,
      riskPerTradePct: parseFloat(this.getSetting('risk_per_trade_pct', '0.5')) / 100,
      maxDailyLossR:   parseFloat(this.getSetting('max_daily_loss_r',   '3')),
      maxTradesPerDay: parseInt(this.getSetting('max_trades_per_day',  '10'), 10),
    })
  }

  private isEtfOnly(): boolean {
    return this.getSetting('etf_only', '1') === '1'
  }

  private getAiMode(): string {
    if (this.aiModeCache !== null) return this.aiModeCache
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'ai_mode'").get() as { value: string } | undefined
    this.aiModeCache = row?.value ?? 'analyst'
    return this.aiModeCache
  }

  /** Approval / autopilot acting on a fresh signal. Only actionable signals
   *  (R/R ≥ 2.0 — same floor the UI uses) ever reach an order or the queue. */
  private actOnSignal(raw: RawSignal, mode: string, riskAllowed = true): void {
    if (mode !== 'approval' && mode !== 'autopilot') return
    if ((raw.risk_reward ?? 0) < 2.0) return

    const signal = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(raw.id) as Signal | undefined
    if (!signal) return

    if (mode === 'approval') {
      if (signal.status !== 'active') return
      // One pending item per symbol — a re-fire on the next bar must not stack.
      const existing = this.db.prepare(
        "SELECT q.id FROM approval_queue q JOIN signals s ON s.id = q.signal_id WHERE q.status = 'pending' AND s.symbol = ?",
      ).get(signal.symbol)
      if (existing) return
      const qid = `apq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      this.db.prepare(
        "INSERT INTO approval_queue (id, signal_id, status, created_at) VALUES (?, ?, 'pending', ?)",
      ).run(qid, signal.id, new Date().toISOString())
      this.hub.emit({ type: 'pending_approval', data: { queueId: qid, symbol: signal.symbol, direction: signal.direction } })
      return
    }

    // ── Autopilot ──
    // Real placement needs both the risk gate and a validated bucket. Shadow
    // validation needs neither — it's paper-only with no capital at stake — so
    // a risk halt forces size 0 (shadow) here rather than skipping the signal,
    // and the consecutive/daily-loss breaker never freezes the learning loop.
    const regime = raw.regime ?? this.regimeClassifier.getRegime()

    // Approved-instruments gate: only ETFs, bitcoin, gold, and oil symbols
    // execute as paper fills. Others still shadow-trade so scorecard data
    // accumulates. Disable the "ETF only" toggle in Settings to lift this.
    if (this.isEtfOnly() && !isApprovedSymbol(signal.symbol)) {
      const reason = 'Restricted mode — symbol not in approved list'
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      // Shadow unconditionally — 'disabled' gates capital, never data. A shadow
      // risks nothing, and without fresh samples a bucket auto-disabled on 10
      // noisy trades could never be re-evaluated (the v5 R-scorecard needs ≥20).
      this.openShadowTrade(signal, regime)
      return
    }

    // One REAL position per correlated group — SPY+QQQ+IWM shorts in one bar
    // (2026-07-24) were a single macro bet at 3× size, carried into a weekend
    // gap. The best-ranked signal of the bar fills first and claims the group;
    // the rest shadow so the scorecard still gets every bucket's rep.
    const group = correlationGroup(signal.symbol)
    if (group != null) {
      const openSymbols = (this.db.prepare(
        "SELECT symbol FROM positions WHERE status = 'open'",
      ).all() as Array<{ symbol: string }>).map((r) => r.symbol)
      if (openSymbols.some((s) => s !== signal.symbol && correlationGroup(s) === group)) {
        const reason = `Correlated exposure — a ${group.replace(/_/g, ' ')} position is already open`
        console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
        this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
        if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
        return
      }
    }

    // Time-of-day loop, at asset-group granularity: the symbol's own
    // (window × group) record decides — a losing index power-hour no longer
    // silences a winning oil one, and dead-era symbols gate nothing. Thin
    // cells inherit their window's verdict. REAL fills only; shadows continue.
    const nowSession = sessionOf(new Date().toISOString())
    const symGroup   = correlationGroup(signal.symbol)
    const windowBenched = this.benchedSessions.has(nowSession)
    const benchedHere = symGroup != null
      ? (this.benchedSessionCells.get(`${nowSession}|${symGroup}`) ?? windowBenched)
      : windowBenched
    if (benchedHere) {
      const reason = `Time-of-day benched — ${symGroup ? `${symGroup.replace(/_/g, ' ')} in the ` : ''}${nowSession.replace(/_/g, ' ')} window has a losing record; shadows only`
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
      return
    }

    // Two straight losing REAL trades → 15-minute pause on real entries.
    // No date filter needed: a cooldown is only ever live within minutes of
    // the last close, and the 3-loss breaker still halts the whole day.
    const recentClosed = (this.db.prepare(
      "SELECT pnl, closed_at FROM positions WHERE status = 'closed' AND pnl IS NOT NULL ORDER BY closed_at DESC LIMIT 2",
    ).all() as Array<{ pnl: number; closed_at: string }>)
      .map((r) => ({ pnl: r.pnl, closedAtMs: Date.parse(r.closed_at) }))
    const coolUntil = lossCooldownUntil(recentClosed)
    if (coolUntil != null && Date.now() < coolUntil) {
      const mins = Math.max(1, Math.ceil((coolUntil - Date.now()) / 60_000))
      const reason = `Loss cooldown — 2 straight losing trades, real entries paused ${mins} more min`
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
      return
    }

    // Human override respect (PRD §4.3): a symbol the human force-closed today
    // is off-limits for new REAL entries this session — the human's exit
    // decision stands. Shadows continue so the ledger never starves.
    const humanClosed = this.db.prepare(
      "SELECT 1 FROM positions WHERE symbol = ? AND close_source = 'human' AND closed_at IS NOT NULL AND date(closed_at) = date('now') LIMIT 1",
    ).get(signal.symbol)
    if (humanClosed) {
      const reason = `Human closed ${signal.symbol} earlier today — autopilot stands down on it for the session`
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
      return
    }

    // Scheduled-news blackout — no NEW real entries around a major release
    // (FOMC built in; extras via settings 'news_blackouts'). Shadows continue.
    let extraBlackouts: BlackoutEvent[] = []
    try { extraBlackouts = JSON.parse(this.getSetting('news_blackouts', '[]')) } catch { /* corrupt → builtins only */ }
    const blackout = activeBlackout(Date.now(), extraBlackouts)
    if (blackout) {
      const reason = `News blackout — ${blackout.name} at ${new Date(blackout.at).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' })} ET; shadows only`
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
      return
    }

    // Thin tape — today's volume far under the symbol's own 20-day pace makes
    // flow signals unreliable (doc §2). Real entries blocked, shadows learn.
    const sessionBars = this.scanner.getBars(signal.symbol)
    const cumVol      = sessionBars.reduce((s, b) => s + b.volume, 0)
    const pace        = tapePace(cumVol, this.levelDataSvc.getAvgDailyVol(signal.symbol), minutesSinceOpenET(new Date().toISOString()))
    if (isThinTape(pace)) {
      const reason = `Thin tape — volume at ${Math.round(pace! * 100)}% of 20-day pace; shadows only`
      console.log(`[flow-trade] autopilot shadow ${signal.symbol} (${signal.setup_type}/${regime}): ${reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason } })
      if (regime !== 'news_distorted') this.openShadowTrade(signal, regime)
      return
    }

    const entry  = this.scorecard.getEntryForSymbol(signal.setup_type as SetupType, signal.symbol, regime)
    const elig   = riskAllowed
      ? checkAutopilotEligibility(
          signal.setup_type as SetupType, signal.symbol, regime, entry,
          {
            dailyLossBlocked:  this.riskEngine.isDailyLossBlocked(),
            consecLossBlocked: this.riskEngine.consecutiveLossBlocked(),
          },
          this.executionRouter.getConfig().environment,
          this.scorecard.getAggregateEdge(),
          (e) => this.scorecard.isLaneDisqualified(e),
        )
      : { tier: 'shadow' as AutopilotTier, sizeMultiplier: 0, reason: 'Risk halt — shadow only' }

    if (elig.sizeMultiplier === 0) {
      console.log(`[flow-trade] autopilot ${elig.tier} ${signal.symbol} (${signal.setup_type}/${regime}): ${elig.reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason: elig.reason } })
      // Open a paper-only shadow trade in every regime the scanner trades
      // (only news_distorted is truly no-trade). 'disabled' is deliberately NOT
      // checked here: it gates capital, never data. Shadows risk nothing, and
      // blocking them made auto-disabled buckets (judged on as few as 10
      // dollar-scored trades) permanently unmeasurable — starving the v5
      // R-scorecard, which needs ≥20 samples before it can rule anything.
      // Real placement for disabled buckets stays blocked in
      // checkAutopilotEligibility. Independent of the account halt above —
      // learning continues even while real placement is blocked.
      const tradeableRegime = regime !== 'news_distorted'
      if (tradeableRegime) {
        this.openShadowTrade(signal, regime)
      }
      return
    }
    try {
      const r = this.simulatePaperFill(signal, null, 'autopilot', elig.sizeMultiplier)
      console.log(`[flow-trade] autopilot ${elig.tier}: paper-filled ${r.qty} sh ${signal.direction} ${signal.symbol} @ $${r.entryPrice}`)
    } catch (e: any) {
      console.warn(`[flow-trade] autopilot paper fill for ${signal.symbol} failed:`, e?.message)
      this.hub.emit({ type: 'autopilot_blocked', data: { symbol: signal.symbol, reason: String(e?.message ?? 'fill failed') } })
    }
  }

  /** Paper-fill a signal: compute entry/size from the signal, then route through
   *  the shared provider path (kill-switch + risk + reconciliation + bracket).
   *  Size = risk-based (equity × risk% ÷ stop-distance) scaled by the autopilot
   *  tier multiplier, unless the caller passes an explicit qty override. */
  private simulatePaperFill(
    signal: Signal,
    qty?: number | null,
    sourceMode: 'permission' | 'autopilot' = 'autopilot',
    sizeMultiplier = 1.0,
  ): {
    positionId: string
    symbol:     string
    qty:        number
    entryPrice: number
    stopLevel:  number
    targetLevel: number
  } {
    // Fill at the TRIGGER price — the price the stop/target/R:R were computed
    // from (same convention as shadow trades). The old entry-zone midpoint sat
    // 0.25% away from the trigger, which on a tight setup pushed the entry past
    // the take-profit and produced a geometrically inverted bracket the broker
    // rejects (seen live 2026-07-24: SPY short, entry 737.26 vs TP 737.35).
    const entryPrice = Math.round(signal.trigger_price * 100) / 100
    const shares = (qty != null && qty >= 1)
      ? Math.max(1, Math.floor(Number(qty)))
      : this.riskEngine.sizePosition(this.accountBalance, entryPrice, signal.stop_level, sizeMultiplier)
    if (shares < 1) {
      throw new Error('Position size 0 — stop distance too wide for the per-trade risk budget')
    }

    return this.placeOrderViaProvider({
      symbol:      signal.symbol,
      direction:   signal.direction,
      shares,
      entryType:   'limit',
      entryPrice,
      stopLevel:   signal.stop_level,
      targetLevel: signal.target_level,
      sourceMode,
      signalId:    signal.id,
      setupType:   signal.setup_type,
      regime:      signal.regime ?? this.regimeClassifier.getRegime(),
    })
  }

  /** Persist what the engine DID with a signal ('filled' | 'rejected' |
   *  'unknown'). The UI renders this instead of an action button, and the Top
   *  pick ranking skips attempted signals — a consumed signal must never look
   *  like an open opportunity. attempted_at keeps the FIRST attempt time. */
  private markSignalAttempt(
    signalId: string | null,
    status: 'filled' | 'rejected' | 'unknown',
    reason?: string,
  ): void {
    if (!signalId) return
    try {
      this.db.prepare(
        'UPDATE signals SET attempted_at = COALESCE(attempted_at, ?), attempt_status = ?, attempt_reason = ? WHERE id = ?',
      ).run(new Date().toISOString(), status, reason ?? null, signalId)
    } catch { /* best-effort — never block order flow on bookkeeping */ }
  }

  /** Single order-placement choke point for EVERY new position — signal,
   *  approval, autopilot, and manual all flow through here, so they share the
   *  kill switch, reconciliation halt, and daily-risk gate. Builds the
   *  CanonicalOrderIntent and routes through the active provider: a synchronous
   *  local-sim insert, or an async broker submit (Alpaca native bracket) with
   *  unknown-state resolution on failure. */
  private placeOrderViaProvider(p: {
    symbol:      string
    direction:   'long' | 'short'
    shares:      number
    entryType?:  'limit' | 'market'
    entryPrice:  number
    stopLevel:   number
    targetLevel: number
    sourceMode:  'permission' | 'autopilot'
    signalId:    string | null
    setupType:   string
    regime:      string
  }): {
    positionId: string
    symbol:     string
    qty:        number
    entryPrice: number
    stopLevel:  number
    targetLevel: number
  } {
    // Kill switch + reconciliation halt + daily-risk gate — one place, every path.
    this.assertTradingAllowed()
    const check = this.riskEngine.canOpenSignal(this.accountBalance)
    if (!check.allowed) {
      const err = new Error(check.reason ?? 'Risk gate blocked') as Error & { riskBlocked?: boolean }
      err.riskBlocked = true
      throw err
    }

    const shares   = Math.max(1, Math.floor(p.shares))
    const intentId = `int_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const cfg      = this.executionRouter.getConfig()

    const intent: CanonicalOrderIntent = {
      intentId,
      strategyId:   p.setupType,
      regime:       p.regime,
      symbol:       p.symbol,
      side:         p.direction === 'long' ? 'buy' : 'sell',
      quantityType: 'shares',
      quantity:     shares,
      entryType:    p.entryType ?? 'limit',
      entryPrice:   p.entryPrice,
      stopLoss:     p.stopLevel,
      takeProfit:   p.targetLevel,
      tif:          'day',
      sourceMode:   p.sourceMode,
      environment:  cfg.environment,
      metadata: {
        scanner:          p.setupType,
        thesisId:         p.signalId ?? undefined,
        flowTradeVersion: 'v4',
      },
    }

    this.hub.emit({ type: 'intent_created', data: { intentId, symbol: p.symbol, sourceMode: p.sourceMode } })

    const provider = this.executionRouter.getProvider()
    const posId    = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const result   = { positionId: posId, symbol: p.symbol, qty: shares, entryPrice: p.entryPrice, stopLevel: p.stopLevel, targetLevel: p.targetLevel }

    if (provider.name === 'local') {
      // Synchronous local sim — insert directly.
      this.db.prepare(`
        INSERT INTO positions
          (id, signal_id, symbol, direction, entry_price, stop_level, target_level,
           quantity, initial_quantity, status, opened_at, provider, provider_order_id, provider_environment, normalized_status, strategy_id, regime)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, 'local', ?, 'sim', 'open', ?, ?)
      `).run(
        posId, p.signalId, p.symbol, p.direction,
        p.entryPrice, p.stopLevel, p.targetLevel,
        shares, shares, new Date().toISOString(),
        posId, p.setupType, p.regime,
      )
      this.riskEngine.incrementPositions()
      this.markSignalAttempt(p.signalId, 'filled')
      this.hub.emit({ type: 'position_opened', data: { symbol: p.symbol, direction: p.direction, qty: shares } })
      return result
    }

    // Broker-backed path — insert a pending row, submit async, resolve on ack/error.
    this.db.prepare(`
      INSERT INTO positions
        (id, signal_id, symbol, direction, entry_price, stop_level, target_level,
         quantity, initial_quantity, status, opened_at, provider, provider_order_id, provider_environment, normalized_status, strategy_id, regime)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, 'pending', ?, ?)
    `).run(
      posId, p.signalId, p.symbol, p.direction,
      p.entryPrice, p.stopLevel, p.targetLevel,
      shares, shares, new Date().toISOString(),
      provider.name, intentId, cfg.environment,
      p.setupType, p.regime,
    )
    this.riskEngine.incrementPositions()

    this.executionRouter.submitOrder(intent).then((ack) => {
      this.db.prepare(
        'UPDATE positions SET provider_order_id = ?, normalized_status = ? WHERE id = ?',
      ).run(ack.providerOrderId, ack.status, posId)
      this.markSignalAttempt(p.signalId, 'filled')
      this.hub.emit({ type: 'position_opened', data: { symbol: p.symbol, direction: p.direction, qty: shares, providerOrderId: ack.providerOrderId } })
    }).catch(async (e: any) => {
      // Submit failed — but the order MAY have reached the broker (e.g. timeout
      // after send). Never fabricate a close until broker truth is checked.
      const reason = e?.message ?? 'Provider submit failed'
      let placed: boolean | null = null
      try {
        const found = typeof (provider as any).findOrderByIntent === 'function'
          ? await (provider as any).findOrderByIntent(intentId)
          : (await provider.getOpenOrders()).find((o) => o.intentId === intentId) ?? null
        placed = !!found
        if (found?.providerOrderId) {
          this.db.prepare('UPDATE positions SET provider_order_id = ?, normalized_status = ? WHERE id = ?')
            .run(found.providerOrderId, found.status ?? 'open', posId)
        }
      } catch {
        placed = null  // couldn't reach the broker to confirm
      }

      if (placed === true) {
        this.markSignalAttempt(p.signalId, 'filled')
        this.hub.emit({ type: 'position_opened', data: { symbol: p.symbol, direction: p.direction, qty: shares } })
      } else if (placed === false) {
        this.db.prepare("UPDATE positions SET normalized_status = 'rejected', status = 'force_closed' WHERE id = ?").run(posId)
        this.riskEngine.decrementPositions()
        this.markSignalAttempt(p.signalId, 'rejected', reason)
        this.hub.emit({ type: 'autopilot_blocked', data: { symbol: p.symbol, reason } })
        // A rejected real order must not cost the ledger its rep — fall back to
        // a shadow so the scorecard still records this setup's outcome
        // ('disabled gates capital, never data' applies to rejects too).
        if (p.signalId) {
          const sig = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(p.signalId) as Signal | undefined
          if (sig) {
            try { this.openShadowTrade(sig, p.regime as Regime) } catch { /* best-effort */ }
          }
        }
      } else {
        this.db.prepare("UPDATE positions SET normalized_status = 'submit_unknown' WHERE id = ?").run(posId)
        this.markSignalAttempt(p.signalId, 'unknown', reason)
        this.hub.emit({ type: 'autopilot_blocked', data: { symbol: p.symbol, reason: `${reason} (state unknown — left open for reconciliation)` } })
      }
    })

    return result
  }

  /** ET calendar date (YYYY-MM-DD) for an ISO timestamp. */
  private etDate(iso: string): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(iso))
  }

  /** Build a chronological trade log from the local positions DB up to `untilIso`. */
  private localTradeFills(untilIso: string): Array<{
    time: string; symbol: string; action: string; qty: number; price: number; realized: number | null
  }> {
    const rows = this.db.prepare(
      `SELECT * FROM positions WHERE status != 'open' AND closed_at <= ? ORDER BY closed_at ASC`,
    ).all(untilIso) as Array<{
      symbol: string; direction: string; quantity: number;
      entry_price: number; close_price: number | null; pnl: number | null;
      opened_at: string; closed_at: string;
    }>

    return rows.map((r) => {
      const isLong  = r.direction === 'long'
      const action  = isLong ? 'SELL LONG' : 'COVER SHORT'
      return {
        time:     r.closed_at,
        symbol:   r.symbol,
        action,
        qty:      r.quantity,
        price:    r.close_price ?? r.entry_price,
        realized: r.pnl != null ? Math.round(r.pnl * 100) / 100 : null,
      }
    })
  }

  private shapeOrderError(e: any, _symbol: string): { code: number; error: string } {
    const raw = String(e?.message ?? '')
    if (e?.riskBlocked) return { code: 400, error: raw }
    return { code: 400, error: raw || 'Order failed' }
  }

  private writeSignal(raw: RawSignal, status: string): void {
    this.db.prepare(`
      INSERT OR IGNORE INTO signals
        (id, symbol, setup_type, direction, trigger_price, trigger_volume,
         entry_zone_low, entry_zone_high, stop_level, target_level,
         risk_reward, rationale, status, fired_at, expires_at, conviction_score,
         regime, pattern_type, level_type, level_price,
         confirmation_score, confirmation_reasons,
         session, minutes_since_open, rel_vol, atr,
         pattern_seq, pattern_context)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      raw.id, raw.symbol, raw.setup_type, raw.direction,
      raw.trigger_price, raw.trigger_volume,
      raw.entry_zone_low, raw.entry_zone_high,
      raw.stop_level, raw.target_level,
      raw.risk_reward, raw.rationale,
      // conviction_score: the score itself was deleted (see pipeline comment in
      // handleTick). The column is kept for historical rows; new rows get NULL
      // so nothing downstream mistakes a constant for a computed value.
      status, raw.fired_at, raw.expires_at, null,
      raw.regime ?? null,
      raw.pattern_type ?? null,
      raw.level_type   ?? null,
      raw.level_price  ?? null,
      raw.confirmation_score   ?? null,
      raw.confirmation_reasons ? JSON.stringify(raw.confirmation_reasons) : null,
      sessionOf(raw.fired_at),
      minutesSinceOpenET(raw.fired_at),
      raw.rel_vol ?? null,
      raw.atr     ?? null,
      raw.pattern_seq     ?? null,
      raw.pattern_context ?? null,
    )
  }

  /** Live autopilot eligibility tier for a setup-symbol-regime — what autopilot
   *  WOULD do with this signal right now (shadow = log only / no order). */
  private autopilotTierFor(setupType: SetupType, symbol: string, regime: Regime): AutopilotTier {
    const entry = this.scorecard.getEntryForSymbol(setupType, symbol, regime)
    return checkAutopilotEligibility(setupType, symbol, regime, entry, {
      dailyLossBlocked:  this.riskEngine.isDailyLossBlocked(),
      consecLossBlocked: this.riskEngine.consecutiveLossBlocked(),
    },
    this.executionRouter.getConfig().environment,
    this.scorecard.getAggregateEdge(),
    (e) => this.scorecard.isLaneDisqualified(e)).tier
  }

  /** Reconnect the feed if no trade ticks have arrived for 90 s during market hours. */
  private checkFeedLiveness(): void {
    if (!isMarketOpen() || !this.bridge) return
    // Don't hammer reconnect — wait at least 2 min between liveness reconnects
    if (Date.now() - this.lastLivenessReconnectAt < 120_000) return
    const lastTick = this.bridge.getLastTradeTickAt()
    const silentMs = Date.now() - lastTick
    if (lastTick === 0 || silentMs > 90_000) {
      console.warn(`[flow-trade] Feed silent for ${Math.round(silentMs / 1000)}s — reconnecting`)
      this.lastLivenessReconnectAt = Date.now()
      this.reconnect().catch((e: any) => console.warn('[flow-trade] Liveness reconnect failed:', e?.message))
    }
  }

  private scheduleReset(): void {
    this.scheduler.scheduleReset(getNextResetMs(), () => {
      this.dailyReset().catch((e: any) => console.warn('[flow-trade] dailyReset failed:', e?.message))
    })
  }

  private scheduleSweep(): void {
    this.scheduler.scheduleSweep(getNextSweepMs(), () => {
      this.eodSweep().catch((e: any) => console.warn('[flow-trade] eodSweep failed:', e?.message))
    })
  }

  private scheduleRecap(): void {
    this.scheduler.scheduleRecap(getNextRecapMs(), () => {
      try { this.dailyRecap() } catch (e: any) { console.warn('[flow-trade] dailyRecap failed:', e?.message) }
    })
  }

  /** 4:05 pm ET — deterministic end-of-day digest so a quiet session explains
   *  itself instead of reading as a dead system. DB-driven; no LLM. */
  private dailyRecap(): void {
    this.scheduleRecap() // re-arm for the next trading day before anything can throw
    if (!isTradingDayNY() || !this.notifier) return

    const day = getTradeDateNY()
    const sigRows = this.db.prepare(
      'SELECT status, COUNT(*) AS n FROM signals WHERE fired_at >= ? GROUP BY status',
    ).all(day) as Array<{ status: string; n: number }>
    const sig   = (s: string) => sigRows.find((r) => r.status === s)?.n ?? 0
    const fired = sigRows.reduce((a, r) => a + r.n, 0)

    const shadows = this.db.prepare(
      'SELECT COUNT(*) AS n, ROUND(SUM(COALESCE(pnl, 0)), 2) AS pnl FROM shadow_trades WHERE opened_at >= ?',
    ).get(day) as { n: number; pnl: number | null }

    const positions = this.db.prepare(
      'SELECT COUNT(*) AS n FROM positions WHERE opened_at >= ?',
    ).get(day) as { n: number }
    const risk = this.db.prepare(
      'SELECT realized_pnl FROM daily_risk WHERE trade_date = ?',
    ).get(day) as { realized_pnl: number } | undefined

    const lines: string[] = []
    if (fired === 0) {
      lines.push('No qualifying setups today — the scanner evaluated every bar close and the gates held.')
    } else {
      const parts: string[] = [`${fired} signal${fired === 1 ? '' : 's'} fired`]
      if (sig('below_threshold')) parts.push(`${sig('below_threshold')} below confirmation`)
      if (sig('expired'))         parts.push(`${sig('expired')} expired untaken`)
      if (sig('risk_blocked'))    parts.push(`${sig('risk_blocked')} risk-blocked`)
      if (sig('active'))          parts.push(`${sig('active')} still active`)
      lines.push(parts.join(' · '))
    }
    if (shadows.n > 0) {
      const pnl = shadows.pnl ?? 0
      lines.push(`${shadows.n} shadow trade${shadows.n === 1 ? '' : 's'} (paper-only): $${pnl.toFixed(2)} of evidence into the scorecard`)
    }
    if ((positions?.n ?? 0) > 0 || (risk?.realized_pnl ?? 0) !== 0) {
      lines.push(`Real paper fills: ${positions?.n ?? 0} · day P&L $${(risk?.realized_pnl ?? 0).toFixed(2)}`)
    }

    this.notifier({
      eventType: 'flow_trade_daily_recap',
      severity:  'info',
      title:     fired === 0
        ? 'Flow Trade recap — quiet session, engine healthy'
        : `Flow Trade recap — ${fired} signal${fired === 1 ? '' : 's'}, ${shadows.n} shadow${shadows.n === 1 ? '' : 's'}`,
      body:        lines.join('\n'),
      sourceLabel: 'Flow Trade',
      deepLink:    '/flow-trade',
    })
  }

  /** Evidence loop: verdicts derived live from the scorecard (strategies) and
   *  the resolved-trade ledger joined to signal patterns (candlesticks). */
  private computeStrategyLoop(): {
    strategies: StrategyVerdict[]; patterns: PatternVerdict[]; sessions: SessionVerdict[]
    patternPrior: { n: number; avgR: number; confidence: number }
  } {
    let overrides: Record<string, 'reinstated'> = {}
    try { overrides = JSON.parse(this.getSetting('strategy_overrides', '{}')) } catch { /* corrupt → none */ }

    // Strategy records over the TRADEABLE UNIVERSE only — the same rule as
    // every other ledger. The original scorecard aggregates carried the dead
    // era: vwap_failure was retired on 34 trades of which only 4 were on
    // symbols the engine can still trade — a conviction of a system that no
    // longer exists. Dead symbols convict nothing; promoted tier counts still
    // come from the scorecard (that is where promotion lives).
    // Count promotions from the rows ELIGIBILITY acts on, not from every row
    // in the table. Each bucket keeps both a v4 and a v5 row through the
    // cutover, and the gate takes the v5 one once it holds a real R sample.
    // Summing across both versions let a superseded v4 row vote: after the
    // cutover pattern_rejection x other x no_trade_chop read `limited` on v4
    // and `disabled` on v5, so the page announced "Proven — real capital,
    // 1 promoted bucket" for a strategy the gate would not place a single
    // order for. getEffectiveEntries applies the same version preference as
    // getEntry, so the verdict and the gate now read the same row.
    const promotedByStrat = new Map<string, number>()
    for (const e of this.scorecard.getEffectiveEntries()) {
      if (e.status !== 'limited' && e.status !== 'full') continue
      promotedByStrat.set(e.strategy, (promotedByStrat.get(e.strategy) ?? 0) + 1)
    }
    const stratTradeRows = this.db.prepare(`
      SELECT t.symbol, t.pnl, COALESCE(t.setup, s.setup_type) AS strategy FROM (
        SELECT symbol, pnl, setup_type AS setup, signal_id FROM shadow_trades WHERE pnl IS NOT NULL
        UNION ALL
        SELECT symbol, pnl, NULL AS setup, signal_id FROM positions WHERE pnl IS NOT NULL
      ) t LEFT JOIN signals s ON s.id = t.signal_id
    `).all() as Array<{ symbol: string; pnl: number; strategy: string | null }>
    const stratAgg = new Map<string, { n: number; grossWins: number; grossLosses: number }>()
    for (const t of stratTradeRows) {
      if (!t.strategy || correlationGroup(t.symbol) == null) continue
      const a = stratAgg.get(t.strategy) ?? { n: 0, grossWins: 0, grossLosses: 0 }
      a.n++
      if (t.pnl > 0) a.grossWins += t.pnl
      else           a.grossLosses += Math.abs(t.pnl)
      stratAgg.set(t.strategy, a)
    }
    const strategies = ['momentum_breakout', 'vwap_reclaim', 'vwap_failure', 'orb', 'pullback_continuation', 'failed_breakout_fade', 'pattern_rejection']
      .map((strategy) => {
        const a = stratAgg.get(strategy) ?? { n: 0, grossWins: 0, grossLosses: 0 }
        return strategyVerdict(
          { strategy, ...a, promoted: promotedByStrat.get(strategy) ?? 0 },
          overrides[strategy],
        )
      })

    // Pattern ledger — row-level (newest first) so each pattern gets both an
    // all-time record and a rolling last-N window; the verdict prefers the
    // window once it has enough samples (ancient history can't dominate).
    const patTradeRows = this.db.prepare(`
      SELECT s.pattern_type AS pattern, t.pnl, t.risk, t.is_real
      FROM (
        SELECT signal_id, pnl, closed_at, quantity * ABS(entry_price - stop_level) AS risk, 0 AS is_real
          FROM shadow_trades WHERE pnl IS NOT NULL
        UNION ALL
        SELECT signal_id, pnl, closed_at, quantity * ABS(entry_price - stop_level) AS risk, 1 AS is_real
          FROM positions WHERE pnl IS NOT NULL
      ) t JOIN signals s ON s.id = t.signal_id
      WHERE s.pattern_type IS NOT NULL
      ORDER BY t.closed_at DESC
    `).all() as Array<{ pattern: string; pnl: number; risk: number; is_real: number }>
    type SliceAgg = { n: number; wins: number; losses: number; netR: number; realN: number; realWins: number; realLosses: number; realNetR: number }
    const newSliceAgg = (): SliceAgg => ({ n: 0, wins: 0, losses: 0, netR: 0, realN: 0, realWins: 0, realLosses: 0, realNetR: 0 })
    const tallySlice = (a: SliceAgg, pnl: number, r: number, isReal: boolean): void => {
      a.n++
      if (pnl > 0) a.wins++
      if (pnl < 0) a.losses++
      a.netR += r
      if (isReal) {
        a.realN++
        if (pnl > 0) a.realWins++
        if (pnl < 0) a.realLosses++
        a.realNetR += r
      }
    }
    const byPattern = new Map<string, { all: SliceAgg; recent: { n: number; netR: number } }>()
    for (const t of patTradeRows) {
      const e = byPattern.get(t.pattern) ?? { all: newSliceAgg(), recent: { n: 0, netR: 0 } }
      const r = t.risk > 0 ? t.pnl / t.risk : 0
      tallySlice(e.all, t.pnl, r, t.is_real === 1)
      if (e.recent.n < ROLLING_WINDOW.pattern) { e.recent.n++; e.recent.netR += r }
      byPattern.set(t.pattern, e)
    }
    // Learned anchor for the confidence score: the system's own expectancy
    // per trade across every resolved pattern trade, re-estimated right here
    // on every request — the score has no hand-set baseline.
    const priorAvgR = learnedPatternPrior([...byPattern.values()].map((e) => e.all))
    const patterns = [...byPattern.entries()]
      .map(([pattern, e]) => patternVerdict({ pattern, ...e.all }, e.recent, priorAvgR))
      .sort((a, b) => b.n - a.n)
    // Full catalog: patterns the engine watches but which have no resolved
    // trades yet appear as zero rows — what's being watched is never invisible.
    const seen = new Set(patterns.map((p) => p.pattern))
    for (const pt of DETECTABLE_PATTERNS) {
      if (!seen.has(pt)) patterns.push(patternVerdict({ pattern: pt, n: 0, wins: 0, losses: 0, netR: 0 }, undefined, priorAvgR))
    }
    const patternPrior = {
      n:          patTradeRows.length,
      avgR:       Math.round(priorAvgR * 1000) / 1000,
      confidence: Math.round(Math.max(0, Math.min(1, 0.5 + priorAvgR / 2)) * 100),
      // The live Plan B bar, published so every surface can state the number
      // a pattern must reach instead of hardcoding its own copy of it.
      planBBar:   Math.round(Math.max(0, Math.min(1, 0.5 + priorAvgR / 2)) * 100) + PLAN_B_RULE.minConfidenceLift,
      planBRule:  { ...PLAN_B_RULE },
    }
    // Plan B eligibility — decided once, here, then read by the engine (the
    // Pattern Rejection rule), this API, and every page. One verdict, no drift.
    for (const p of patterns) p.planB = planBEligible(p, patternPrior.confidence)

    // Time-of-day ledger — every resolved trade bucketed by the ET session
    // window it was OPENED in (SQLite can't do the timezone math; JS can),
    // newest first for the rolling last-N window per session.
    const tradeRows = this.db.prepare(`
      SELECT symbol, opened_at, pnl, risk, is_real FROM (
        SELECT symbol, opened_at, closed_at, pnl, quantity * ABS(entry_price - stop_level) AS risk, 0 AS is_real
          FROM shadow_trades WHERE pnl IS NOT NULL
        UNION ALL
        SELECT symbol, opened_at, closed_at, pnl, quantity * ABS(entry_price - stop_level) AS risk, 1 AS is_real
          FROM positions WHERE pnl IS NOT NULL
      ) ORDER BY closed_at DESC
    `).all() as Array<{ symbol: string; opened_at: string; pnl: number; risk: number; is_real: number }>
    const sessAgg = new Map<SessionWindow, { all: SliceAgg; recent: { n: number; netR: number } }>()
    const cellAgg = new Map<string, { all: { n: number; netR: number }; recent: { n: number; netR: number } }>()
    for (const t of tradeRows) {
      const s = sessionOf(t.opened_at)
      if (s === 'off_hours') continue
      // Gating ledgers count only the TRADEABLE universe (grouped symbols).
      // Retired-era symbols were poisoning the composite verdicts — e.g. −49R
      // of "morning" losses on names the engine can no longer trade, benching
      // a window whose index record is +24R over 40. Dead symbols gate nothing.
      const g = correlationGroup(t.symbol)
      if (g == null) continue
      const e = sessAgg.get(s) ?? { all: newSliceAgg(), recent: { n: 0, netR: 0 } }
      const r = t.risk > 0 ? t.pnl / t.risk : 0
      tallySlice(e.all, t.pnl, r, t.is_real === 1)
      if (e.recent.n < ROLLING_WINDOW.session) { e.recent.n++; e.recent.netR += r }
      sessAgg.set(s, e)
      const ck = `${s}|${g}`
      const c = cellAgg.get(ck) ?? { all: { n: 0, netR: 0 }, recent: { n: 0, netR: 0 } }
      c.all.n++
      c.all.netR += r
      if (c.recent.n < ROLLING_WINDOW.sessionGroup) { c.recent.n++; c.recent.netR += r }
      cellAgg.set(ck, c)
    }
    const SESSION_GROUPS = ['us_index', 'gold', 'oil', 'bitcoin'] as const
    const sessions = SESSION_ORDER.map((s) => {
      const e = sessAgg.get(s)
      const v = sessionVerdict({ session: s, ...(e?.all ?? newSliceAgg()) }, e?.recent)
      const groups: Record<string, SessionGroupCell> = {}
      for (const g of SESSION_GROUPS) {
        const c = cellAgg.get(`${s}|${g}`)
        groups[g] = {
          n:          c?.all.n ?? 0,
          netR:       Math.round((c?.all.netR ?? 0) * 100) / 100,
          recentN:    c?.recent.n ?? 0,
          recentNetR: Math.round((c?.recent.netR ?? 0) * 100) / 100,
          status:     sessionBenchForGroup(c?.all, c?.recent, v.status === 'benched'),
        }
      }
      return { ...v, groups }
    })

    return { strategies, patterns, sessions, patternPrior }
  }

  /** Push fresh evidence-loop verdicts into the scanner; optionally notify
   *  when the retired set changes (a strategy abandoned or reinstated). */
  private refreshStrategyLoop(notifyChanges = false): void {
    try {
      const { strategies, patterns, sessions } = this.computeStrategyLoop()
      const retired      = new Set(strategies.filter((s) => s.verdict === 'retired').map((s) => s.strategy))
      const benched      = new Set(patterns.filter((p) => p.status === 'benched').map((p) => p.pattern))
      const benchedSess  = new Set(sessions.filter((s) => s.status === 'benched').map((s) => s.session as string))

      if (notifyChanges) {
        const newlyRetired  = [...retired].filter((s) => !this.retiredStrategies.has(s))
        const reinstated    = [...this.retiredStrategies].filter((s) => !retired.has(s))
        const newlyBenchedS = [...benchedSess].filter((s) => !this.benchedSessions.has(s))
        const unbenchedS    = [...this.benchedSessions].filter((s) => !benchedSess.has(s))
        if ((newlyRetired.length || reinstated.length || newlyBenchedS.length || unbenchedS.length) && this.notifier) {
          const parts: string[] = []
          if (newlyRetired.length)  parts.push(`Retired: ${newlyRetired.join(', ')} — losing record, removed from the rotation.`)
          if (reinstated.length)    parts.push(`Back in rotation: ${reinstated.join(', ')}.`)
          if (newlyBenchedS.length) parts.push(`Benched hours: ${newlyBenchedS.join(', ')} — losing window; shadows only until it recovers.`)
          if (unbenchedS.length)    parts.push(`Hours back in play: ${unbenchedS.join(', ')}.`)
          this.notifier({
            eventType: 'flow_trade_strategy_loop',
            severity:  'info',
            title:     'Evidence loop — rotation changed',
            body:        parts.join('\n'),
            sourceLabel: 'Flow Trade',
            deepLink:  '/flow-trade',
          })
        }
      }

      this.retiredStrategies = retired
      this.benchedSessions   = benchedSess
      // Cell-level bench map (session × asset group). The gate consults the
      // symbol's own cell; thin cells inherited the window verdict when the
      // cells were computed, so every lookup here is definitive.
      const cellBench = new Map<string, boolean>()
      for (const s of sessions) {
        for (const [g, cell] of Object.entries(s.groups ?? {})) {
          cellBench.set(`${s.session}|${g}`, cell.status === 'benched')
        }
      }
      this.benchedSessionCells = cellBench
      this.scanner.setRetiredStrategies(retired)
      this.scanner.setBenchedPatterns(benched)
      // Pattern Rejection's earned-trust gate — the SAME stamped verdict the
      // Patterns page renders, so the engine can never trade a pattern the UI
      // calls unproven (or refuse one it calls eligible).
      this.scanner.setPatternLedger(new Map(patterns.map((p) => [p.pattern, { planB: !!p.planB, confidence: p.confidence ?? 0, n: p.n ?? 0 }])))
      const cellSummary = [...cellBench.entries()].filter(([, b]) => b).map(([k]) => k).join(', ')
      if (retired.size > 0 || benched.size > 0 || benchedSess.size > 0 || cellSummary) {
        console.log(`[flow-trade] evidence loop: retired = ${[...retired].join(', ') || 'none'}; benched patterns = ${[...benched].join(', ') || 'none'}; benched cells = ${cellSummary || 'none'}`)
      }
    } catch (e: any) {
      console.warn('[flow-trade] strategy-loop refresh failed:', e?.message)
    }
  }

  private async dailyReset(): Promise<void> {
    await this.refreshAccountBalance().catch(() => {})
    this.tpAlerted.clear()  // fresh session, fresh take-profit alert budget
    const allOpen = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]

    // Broker-backed rows are NOT force-closed at 9:30: an overnight carry
    // (e.g. the 2026-07-24 failed EOD flatten with covering orders queued for
    // the open) resolves at the broker in the first seconds of the session,
    // and the broker-state sync books those exits at TRUE fill prices.
    // Snapshot-priced force-closes here would falsify the ledger again — and
    // race the real fills. Surface the carry instead of papering over it.
    const open        = allOpen.filter((p) => p.provider !== 'alpaca')
    const brokerOpen  = allOpen.filter((p) => p.provider === 'alpaca')
    if (brokerOpen.length > 0) {
      const syms = brokerOpen.map((p) => p.symbol).join(', ')
      console.warn(`[flow-trade] dailyReset: ${brokerOpen.length} broker position(s) carried overnight — ${syms}; sync books their real exits`)
      this.notifier?.({
        eventType: 'flow_trade_overnight_carry',
        severity:  'warning',
        title:     'Positions carried overnight at the broker',
        body:      `${syms} held through the close. Exits are booked at real fill prices when the broker resolves them (covering orders fill at the open). Check the Risk sidebar.`,
        sourceLabel: 'Flow Trade',
        deepLink:  '/flow-trade',
      })
    }

    // Price lingering local-sim positions using Alpaca snapshot.
    const prices: Record<string, number> = {}
    if (open.length > 0) {
      try {
        const syms  = [...new Set(open.map((p) => p.symbol))].join(',')
        const data  = await this.alpacaFetch(
          `/v2/stocks/snapshots?symbols=${syms}&feed=iex`, { base: 'https://data.alpaca.markets' },
        )
        for (const [sym, snap] of Object.entries(data ?? {})) {
          const s = snap as any
          const px = s.latestTrade?.p ?? s.minuteBar?.c ?? s.dailyBar?.c ?? s.prevDailyBar?.c
          if (px != null) prices[sym] = px
        }
      } catch (e: any) {
        console.warn('[flow-trade] dailyReset snapshot failed:', e?.message)
      }
    }

    for (const pos of open) {
      this.closeLocalPosition(pos, prices[pos.symbol] ?? null, 'force_closed')
    }
    if (open.length > 0) this.hub.emit({ type: 'positions_reset', data: { count: open.length } })

    // Resolve any still-open shadow trades before the scanner clears its bars
    // (needs the last close to price the flat).
    this.resolveOpenShadowTradesEod()

    // Fresh broker equity anchors today's daily-loss limit.
    this.riskEngine.dailyReset(this.accountBalance)
    this.scanner.dailyReset()
    this.levelDataSvc.clear()
    this.levelDataSvc.refresh(this.activeSymbols(), (p, o) => this.alpacaFetch(p, o)).catch(() => {})
    this.hub.emit({ type: 'risk_unblocked' })
    this.bridge?.updateSymbols(this.activeSymbols())

    // Watchlist rotation was removed: the startup pin in db.ts re-pins every
    // approved symbol on boot, so nothing was ever eligible to rotate — the
    // call was a permanent no-op.

    // Evidence loop re-verdict at the daily boundary — retirements and pattern
    // benchings move at most once a day, announced when they change.
    this.refreshStrategyLoop(true)

    this.scheduleReset()
    this.scheduleSweep()
    this.scheduleRecap()
  }

  /** Flatten at the broker and VERIFY it took: retry once, then return the
   *  symbols still held (empty set = confirmed flat; null = could not verify).
   *  2026-07-24: the flatten call failed silently at 15:55 and three shorts
   *  were carried into the weekend while the local book recorded fake closes. */
  private async flattenBrokerVerified(): Promise<Set<string> | null> {
    const provider = this.executionRouter.getProvider()
    const attempt = async (): Promise<Set<string> | null> => {
      try { await this.executionRouter.flattenAll() }
      catch (e: any) { console.warn('[flow-trade] broker flatten call failed:', e?.message) }
      await new Promise((r) => setTimeout(r, 3_000))
      try {
        const live = await provider.getPositions()
        return new Set(live.map((p) => p.symbol))
      } catch { return null }
    }
    let held = await attempt()
    if (held == null || held.size > 0) held = await attempt()
    return held
  }

  private async eodSweep(): Promise<void> {
    // Flatten at the broker first (cancels resting bracket legs + closes
    // positions) so an Alpaca position is never carried overnight — and verify
    // it actually took before believing it.
    const provider = this.executionRouter.getProvider()
    let brokerHeld: Set<string> | null = null   // null = unverified
    if (provider.name !== 'local') {
      brokerHeld = await this.flattenBrokerVerified()
      if (brokerHeld == null || brokerHeld.size > 0) {
        const syms = brokerHeld == null ? 'unknown (broker unreachable)' : [...brokerHeld].join(', ')
        console.warn(`[flow-trade] EOD flatten INCOMPLETE — still open at broker: ${syms}`)
        this.notifier?.({
          eventType: 'flow_trade_eod_flatten_incomplete',
          severity:  'warning',
          title:     'EOD flatten incomplete — positions still open at the broker',
          body:      `Still held after two flatten attempts: ${syms}. Local rows stay open (no fake closes); the broker-state sync books real exits when they fill. Check the Risk sidebar.`,
          sourceLabel: 'Flow Trade',
          deepLink:  '/flow-trade',
        })
      }
    }

    // Shadow validation trades flatten at EOD too (paper-only — records to the
    // scorecard; bars are still present here, before dailyReset clears them).
    this.resolveOpenShadowTradesEod()

    const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]
    if (open.length === 0) return

    // Broker-backed rows are NEVER force-closed here: the broker-state sync
    // books their exits at true fill prices once the broker confirms them gone.
    // Booking snapshot-priced closes for positions the broker may still hold is
    // exactly the falsification that hid the 2026-07-24 weekend carry. Only
    // local-sim rows (whose truth IS this process) close at snapshot prices.
    const localRows = open.filter((p) => p.provider !== 'alpaca')
    if (localRows.length === 0) {
      this.hub.emit({ type: 'market_close_sweep', data: { count: 0, deferredToSync: open.length } })
      return
    }

    // Price the closes from Alpaca snapshot; positions without a price still close (pnl null).
    const prices: Record<string, number> = {}
    try {
      const syms = [...new Set(localRows.map((p) => p.symbol))].join(',')
      const data  = await this.alpacaFetch(
        `/v2/stocks/snapshots?symbols=${syms}&feed=iex`, { base: 'https://data.alpaca.markets' },
      )
      for (const [sym, snap] of Object.entries(data ?? {})) {
        const s = snap as any
        const px = s.latestTrade?.p ?? s.minuteBar?.c ?? s.dailyBar?.c ?? s.prevDailyBar?.c
        if (px != null) prices[sym] = px
      }
    } catch (e: any) {
      console.warn('[flow-trade] eodSweep snapshot failed:', e?.message)
    }

    for (const pos of localRows) {
      this.closeLocalPosition(pos, prices[pos.symbol] ?? null, 'force_closed')
    }
    this.hub.emit({ type: 'market_close_sweep', data: { count: localRows.length } })
  }

  // ─── SIP Volume Refresh ──────────────────────────────────────────────────

  private async refreshSipVolumes(): Promise<void> {
    if (!isMarketOpen()) return
    const symbols = this.activeSymbols()
    if (!symbols.length) return
    try {
      const qs  = `symbols=${symbols.join(',')}&timeframe=1Min&feed=sip&limit=30`
      const res = await this.alpacaFetch(`/v2/stocks/bars?${qs}`, { base: 'https://data.alpaca.markets' })
      const barsObj = (res?.bars ?? {}) as Record<string, Array<{ t: string; v: number }>>
      for (const [sym, bars] of Object.entries(barsObj)) {
        this.sipVolumeCache.ingest(sym, bars)
      }
      this.sipVolumeAvailable = true
    } catch (e: any) {
      const msg = String(e?.message ?? '')
      if (/\b40[13]\b/.test(msg)) {
        // Free tier: SIP feed not entitled. Volume gating silently falls back to
        // IEX (~a few % of consolidated volume) — surface it rather than hide it.
        if (this.sipVolumeAvailable) {
          console.warn('[flow-trade] SIP feed unavailable (entitlement) — volume gating is running on IEX volume only')
        }
        this.sipVolumeAvailable = false
      } else {
        console.warn('[flow-trade] SIP volume refresh failed:', msg)
      }
    }
  }

  // ─── Alpaca REST ─────────────────────────────────────────────────────────

  private async alpacaFetch(
    path: string,
    options: { method?: string; body?: unknown; base?: string } = {},
  ): Promise<any> {
    const creds = this.bridge?.getCredentials()
    if (!creds) throw new Error('Alpaca credentials not configured')
    const { method = 'GET', body, base = 'https://paper-api.alpaca.markets' } = options
    const headers: Record<string, string> = {
      'APCA-API-KEY-ID':     creds.key,
      'APCA-API-SECRET-KEY': creds.secret,
    }
    if (body) headers['Content-Type'] = 'application/json'
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Alpaca API ${res.status}: ${text}`)
    }
    if (res.status === 204) return null
    return res.json()
  }

  // ─── Routes ──────────────────────────────────────────────────────────────

  registerRoutes(app: FastifyInstance, requireAuth: (req: any, reply: any) => boolean): void {

    app.get('/flow-trade/status', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const adx         = this.regimeClassifier.getAdx()
      const lastTickAt  = this.bridge?.getLastTradeTickAt() ?? 0
      const tickRecent  = lastTickAt > 0 && (Date.now() - lastTickAt) < 120_000
      const feedConnected = !!this.bridge && !this.setupRequired && (!isMarketOpen() || tickRecent)
      // Autopilot eligibility summary. Sim and live both run the prove-first
      // ladder (the sim bypass is gone) — count scorecard-promoted buckets.
      const cfg = this.executionRouter.getConfig()
      // Effective rows, not getAllEntries() — that defaults to v4 alone, so a
      // bucket superseded by a disabled v5 row still counted as eligible here
      // and the status badge promised capital the gate would never place.
      const scEntries = this.scorecard.getEffectiveEntries()
      const eligibleBuckets = scEntries.filter(e => e.status === 'limited' || e.status === 'full').length
      const bestSample = scEntries.reduce((m, e) => Math.max(m, e.sample_size), 0)
      const shadowOpen = (this.db.prepare("SELECT COUNT(*) AS c FROM shadow_trades WHERE status = 'open'").get() as { c: number }).c
      return {
        setupRequired:    this.setupRequired,
        feedConnected,
        lastTradeTickAt:  lastTickAt || null,
        marketOpen:       isMarketOpen(),
        riskBlocked:      this.riskEngine.getDailyRisk().blocked === 1,
        tradeDate:        getTradeDateNY(),
        regimeTrending:   this.regimeClassifier.isTrending(),
        regimeAdx:        adx !== null ? Math.round(adx * 10) / 10 : null,
        regime:           this.regimeClassifier.getRegime(),
        spyBarCount:      this.regimeClassifier.getSpyBarCount(),
        sipVolumeAvailable: this.sipVolumeAvailable,
        autopilot: {
          mode:             this.getAiMode(),
          environment:      cfg.environment,
          eligibleBuckets,
          bestSample,
          shadowOpen,
          promoteThreshold: 20,
        },
      }
    })

    // Diagnostic: bar counts per symbol — confirms trade ticks are flowing and building bars.
    // If all counts are 0 or very low during market hours, the feed is connected but silent.
    app.get('/flow-trade/ticker-stats', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const lastTickAt = this.bridge?.getLastTradeTickAt() ?? 0
      const symbols    = this.activeSymbols()
      return {
        lastTradeTickAt: lastTickAt || null,
        spyBarCount:     this.regimeClassifier.getSpyBarCount(),
        regimeAdx:       this.regimeClassifier.getAdx(),
        regime:          this.regimeClassifier.getRegime(),
        symbols: symbols.map(sym => ({
          symbol: sym,
          bars:   this.scanner.getBars(sym).length,
        })),
      }
    })

    app.get('/flow-trade/credentials', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const creds = this.bridge?.getCredentials()
      return {
        configured: !this.setupRequired,
        keyHint: creds?.key ? `${creds.key.slice(0, 4)}…` : null,
      }
    })

    app.post('/flow-trade/credentials', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { key, secret } = (req.body ?? {}) as { key?: string; secret?: string }
      if (!key?.trim() || !secret?.trim())
        return reply.code(400).send({ error: 'key and secret required' })
      try {
        await saveAlpacaCredentials(key.trim(), secret.trim())
        const result = await this.reconnect()
        return { saved: true, connected: result.connected }
      } catch (e: any) {
        return reply.code(500).send({ error: e.message })
      }
    })

    app.post('/flow-trade/reconnect', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        const result = await this.reconnect()
        return reply.code(result.connected ? 200 : 503).send(result)
      } catch (e: any) {
        return reply.code(500).send({ connected: false, error: e.message })
      }
    })

    app.get('/flow-trade/watchlist', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.db.prepare('SELECT * FROM watchlist ORDER BY pinned DESC, symbol ASC').all()
    })

    app.post('/flow-trade/watchlist', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.body as { symbol?: string }
      if (!symbol) return reply.code(400).send({ error: 'symbol required' })
      const sym = symbol.toUpperCase().trim()

      // ── Validate ticker via Alpaca assets endpoint ───────────────────────
      let assetName: string | null = null
      if (this.bridge) {
        try {
          const ref = await this.alpacaFetch(`/v2/assets/${sym}`)
          assetName = (ref?.name as string) ?? null
          if (!ref?.symbol) {
            return reply.code(400).send({
              error: `"${sym}" is not a recognised exchange ticker. ` +
                     `Check the exact symbol — e.g. "RKLB" for Rocket Lab, "NKE" for Nike.`,
            })
          }
        } catch (e: any) {
          if (/Alpaca API 4\d\d/.test(String(e?.message ?? ''))) {
            return reply.code(400).send({
              error: `"${sym}" is not a recognised exchange ticker. ` +
                     `Check the exact symbol — e.g. "RKLB" for Rocket Lab, "NKE" for Nike.`,
            })
          }
          // Network / 5xx — don't block the user, fall through without a name
        }
      }

      // Hard bound: the free market-data feed drops ALL subscriptions above
      // 30 symbols (live incident 2026-07-29: 32 active → WS 405 "symbol
      // limit exceeded", degraded feed). Enforce where adds happen.
      const activeCount = (this.db.prepare('SELECT COUNT(*) AS n FROM watchlist WHERE active = 1').get() as { n: number }).n
      const alreadyActive = (this.db.prepare('SELECT active FROM watchlist WHERE symbol = ?').get(sym) as { active: number } | undefined)?.active === 1
      if (!alreadyActive && activeCount >= WATCHLIST_CAP) {
        return reply.code(409).send({
          error: `Watchlist cap reached (${WATCHLIST_CAP}) — the free market-data feed drops every symbol above ${WATCHLIST_CAP}. Remove one first.`,
        })
      }

      this.db.prepare(
        'INSERT INTO watchlist (symbol, name, pinned, active, added_at) VALUES (?, ?, 0, 1, ?) ' +
        'ON CONFLICT(symbol) DO UPDATE SET active = 1, name = COALESCE(EXCLUDED.name, name)',
      ).run(sym, assetName, new Date().toISOString())
      this.bridge?.updateSymbols(this.activeSymbols())
      return reply.code(201).send({ symbol: sym, name: assetName })
    })

    // Latest per-symbol candle-pattern reads — what the entry-gating engine
    // sees on each chart right now. Context for the watchlist cards.
    app.get('/flow-trade/pattern-reads', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.scanner.getPatternReads()
    })

    app.delete('/flow-trade/watchlist/:symbol', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.params as { symbol: string }
      this.db.prepare('UPDATE watchlist SET active = 0 WHERE symbol = ?').run(symbol.toUpperCase())
      // Update the bridge immediately so the Alpaca stream stops sending ticks for this symbol.
      this.bridge?.updateSymbols(this.activeSymbols())
      return reply.code(204).send()
    })

    // ── Enrich missing names via Alpaca assets (called on panel mount) ──────────
    app.post('/flow-trade/watchlist/enrich-names', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (!this.bridge) return reply.code(204).send()

      const rows = this.db.prepare(
        'SELECT symbol FROM watchlist WHERE active = 1 AND (name IS NULL OR name = "")',
      ).all() as { symbol: string }[]

      let enriched = 0
      for (const { symbol } of rows) {
        try {
          const ref  = await this.alpacaFetch(`/v2/assets/${symbol}`)  // eslint-disable-line no-await-in-loop
          const name = (ref?.name as string) ?? null
          if (name) {
            this.db.prepare('UPDATE watchlist SET name = ? WHERE symbol = ?').run(name, symbol)
            enriched++
          }
        } catch { /* not found or network — skip */ }
      }

      return reply.code(200).send({ enriched })
    })

    app.patch('/flow-trade/watchlist/:symbol/pin', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.params as { symbol: string }
      const row = this.db.prepare('SELECT pinned FROM watchlist WHERE symbol = ?').get(symbol.toUpperCase()) as { pinned: number } | undefined
      if (!row) return reply.code(404).send({ error: 'not found' })
      const pinned = row.pinned === 1 ? 0 : 1
      this.db.prepare('UPDATE watchlist SET pinned = ? WHERE symbol = ?').run(pinned, symbol.toUpperCase())
      return { symbol: symbol.toUpperCase(), pinned: pinned === 1 }
    })

    // Evidence loop — live verdicts: which strategies hold their place in the
    // rotation and which candlestick patterns earn confirmation credit.
    app.get('/flow-trade/strategy-loop', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const loop = this.computeStrategyLoop()
      return { ...loop, retired: loop.strategies.filter((s) => s.verdict === 'retired').map((s) => s.strategy) }
    })

    // The same three ledgers, month by month. Its own route rather than more
    // of the response above, because that one is polled every 60s by four
    // surfaces and this is only read when somebody switches the view.
    app.get('/flow-trade/strategy-loop/monthly', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return computeMonthlyLedger(this.db)
    })

    // Manual override: put a retired strategy back into rotation (fresh
    // verdict) or revoke the override so the evidence rule applies again.
    app.post('/flow-trade/strategy-loop/reinstate', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { strategy, revoke } = (req.body ?? {}) as { strategy?: string; revoke?: boolean }
      if (!strategy) return reply.code(400).send({ error: 'strategy required' })
      let overrides: Record<string, 'reinstated'> = {}
      try { overrides = JSON.parse(this.getSetting('strategy_overrides', '{}')) } catch { /* none */ }
      if (revoke) delete overrides[strategy]
      else overrides[strategy] = 'reinstated'
      this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('strategy_overrides', ?)")
        .run(JSON.stringify(overrides))
      this.refreshStrategyLoop(true)
      return this.computeStrategyLoop()
    })

    // Individual shadow trades — the engine's primary activity while buckets
    // climb the validation ladder. r_multiple = pnl ÷ initial dollar risk
    // (qty × entry-to-stop distance); null while the shadow is still open.
    app.get('/flow-trade/shadow-trades', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const limit = Math.min(200, Math.max(1, Number((req.query as any)?.limit) || 60))
      const rows = this.db.prepare(
        'SELECT * FROM shadow_trades ORDER BY opened_at DESC LIMIT ?',
      ).all(limit) as any[]
      return rows.map((s) => {
        const risk = (s.quantity ?? 0) * Math.abs((s.entry_price ?? 0) - (s.stop_level ?? 0))
        return { ...s, r_multiple: s.pnl != null && risk > 0 ? Math.round((s.pnl / risk) * 100) / 100 : null }
      })
    })

    // Shadow work per day — the journal calendar's second story: what the
    // engine DID on days when capital never moved. SQL-aggregated by close
    // date × setup so a full month never hits the row-capped list route.
    app.get('/flow-trade/shadow-days', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const month = String((req.query as any)?.month ?? '')
      if (!/^\d{4}-\d{2}$/.test(month)) return reply.code(400).send({ error: 'month must be YYYY-MM' })
      const rows = this.db.prepare(`
        SELECT date(closed_at) AS day, setup_type AS setup,
               COUNT(*) AS n,
               SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) AS wins,
               SUM(CASE WHEN risk > 0 THEN pnl / risk ELSE 0 END) AS net_r
        FROM (
          SELECT closed_at, pnl, setup_type, quantity * ABS(entry_price - stop_level) AS risk
            FROM shadow_trades
           WHERE pnl IS NOT NULL AND closed_at IS NOT NULL AND date(closed_at) LIKE ?
        )
        GROUP BY date(closed_at), setup_type
      `).all(`${month}%`) as Array<{ day: string; setup: string; n: number; wins: number; net_r: number }>
      const days: Record<string, { n: number; wins: number; losses: number; netR: number; bySetup: Record<string, { n: number; netR: number }> }> = {}
      for (const r of rows) {
        const d = days[r.day] ?? (days[r.day] = { n: 0, wins: 0, losses: 0, netR: 0, bySetup: {} })
        d.n += r.n
        d.wins += r.wins
        d.losses += r.n - r.wins
        d.netR = Math.round((d.netR + r.net_r) * 100) / 100
        d.bySetup[r.setup] = { n: r.n, netR: Math.round(r.net_r * 100) / 100 }
      }
      return { month, days }
    })

    app.get('/flow-trade/signals', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const rows = this.db.prepare('SELECT * FROM signals ORDER BY fired_at DESC LIMIT 50').all() as Signal[]
      const fallbackRegime = this.regimeClassifier.getRegime()
      // Lane records — the scorecard's measured expectancy for each strategy ×
      // bucket × regime. Attached so a gated card can show the RECORD behind
      // the verdict ("−1.60R over 16"), not just a Disabled chip.
      const lanes = new Map<string, { samples: number; expectancy_r: number; status: string; locked: boolean }>()
      for (const l of this.scorecard.getQualificationProgress()) {
        lanes.set(`${l.strategy}|${l.bucket}|${l.regime}`, {
          samples: l.samples, expectancy_r: l.expectancyR, status: l.status, locked: l.manualReenableRequired,
        })
      }
      // Attach the live autopilot tier so the UI can show why a setup is / isn't auto-placed.
      return rows.map(s => {
        const regime = (s.regime ?? fallbackRegime) as Regime
        return {
          ...s,
          autopilot_tier: this.autopilotTierFor(s.setup_type as SetupType, s.symbol, regime),
          lane: lanes.get(`${s.setup_type}|${symbolBucket(s.symbol)}|${regime}`) ?? null,
        }
      })
    })

    app.get('/flow-trade/alpaca/account', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        return await this.alpacaFetch('/v2/account')
      } catch (e) {
        reply.status(502).send({ error: String(e) })
      }
    })

    app.get('/flow-trade/alpaca/positions', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        return await this.alpacaFetch('/v2/positions')
      } catch (e) {
        reply.status(502).send({ error: String(e) })
      }
    })

    app.get('/flow-trade/alpaca/orders', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        return await this.alpacaFetch('/v2/orders?status=open&limit=50')
      } catch (e) {
        reply.status(502).send({ error: String(e) })
      }
    })

    app.get('/flow-trade/positions', (req, reply) => {
      if (!requireAuth(req, reply)) return
      // Return all positions — open ones for active tracking, closed ones for journal.
      // Previous day filter was dropping all historical closed trades from the journal.
      // Open rows carry their R basis (PRD §2.2): r_dollars = risk taken at
      // entry, tp_cost_allowance = the exit-leg cost model — so the UI's live
      // "current R" is computed against system truth, not reinvented per view.
      const rows = this.db.prepare(
        'SELECT * FROM positions ORDER BY opened_at DESC LIMIT 500',
      ).all() as Position[]
      return rows.map((p) => {
        if (p.status !== 'open') return p
        const qty0 = p.initial_quantity ?? p.quantity
        return {
          ...p,
          r_dollars:         Math.round(Math.abs(p.entry_price - p.stop_level) * qty0 * 100) / 100,
          tp_cost_allowance: Math.round((TRADE_COSTS.commissionPerShare + TRADE_COSTS.slippagePerShare) * p.quantity * 100) / 100,
        }
      })
    })

    app.get('/flow-trade/scorecard', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.scorecard.getAllEntries()
    })

    // Version-preferred rows (v5 R-ledger once a combo has 20 R samples, else
    // v4) — the same truth the eligibility check acts on. The ML Progress page
    // reads this so displayed tiers can't drift from enforced tiers.
    app.get('/flow-trade/scorecard-effective', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.scorecard.getEffectiveEntries()
    })


    // ── Autopilot readiness — "when will it place real paper trades again?" ──
    // Shadow mode is deliberate: a setup trades only once its own record clears
    // the ladder. But the ladder was invisible, so a quiet autopilot and a
    // broken one looked identical, and there was no way to tell whether the
    // wait was one more trade or a losing record that will never qualify.
    //
    // Gate numbers come from the scorecard's own constants via
    // getQualificationProgress(), not from a copy kept here. A duplicated
    // threshold is a future bug in which this panel reports "ready" while the
    // engine still refuses to trade.
    app.get('/flow-trade/autopilot-readiness', (req, reply) => {
      if (!requireAuth(req, reply)) return

      const lanes = this.scorecard.getQualificationProgress()
      // Promotion now starts here, so this is the headline fact: whether the
      // system as a whole has earned the right to place anything.
      const aggregate = this.scorecard.getAggregateEdge()
      const gate = lanes[0]?.gate ?? { minSample: 20, minExpectancyR: 0.05, maxDDR: 5 }

      // Account-level halts outrank every lane: with one of these on, a lane
      // that has passed its gate still will not place.
      const halts = {
        dailyLossBlocked:  this.riskEngine.isDailyLossBlocked(),
        consecLossBlocked: this.riskEngine.consecutiveLossBlocked(),
      }
      const killSwitch = this.executionRouter.killSwitch.isActive()

      const blocked = { disabled: 0, needSamples: 0, needExpectancy: 0, needDrawdown: 0 }
      const ready: typeof lanes = []
      const waiting: Array<Record<string, unknown>> = []

      for (const l of lanes) {
        if (l.manualReenableRequired) { blocked.disabled++; continue }
        const passes = l.gates.samples && l.gates.expectancy && l.gates.drawdown
        if (passes) { ready.push(l); continue }

        const needs: string[] = []
        if (!l.gates.samples)    { blocked.needSamples++;    needs.push(`${gate.minSample - l.samples} more closed trades`) }
        if (!l.gates.expectancy) { blocked.needExpectancy++; needs.push(`expectancy ${l.expectancyR.toFixed(3)}R → ${gate.minExpectancyR}R`) }
        if (!l.gates.drawdown) {
          blocked.needDrawdown++
          // Measured over the last DD_WINDOW trades, not all time, so this can
          // fall as old damage ages out of the window.
          needs.push(l.ddWindowed
            ? `drawdown ${l.maxDdR.toFixed(1)}R over the last ${l.ddLogged} trades → ${gate.maxDDR}R or less`
            // Still on the all-time figure: say so, rather than implying a
            // window is already ageing old damage out when it is not.
            // ddWindow is the window LENGTH; ddWindowMin is the threshold at
            // which it engages. Quoting the former overstated the wait by 30.
            : `drawdown ${l.maxDdR.toFixed(1)}R all-time → ${gate.maxDDR}R or less (recent-window scoring begins after ${l.ddWindowMin} logged trades; ${l.ddLogged} so far)`)
        }

        const gatesPassed = Number(l.gates.samples) + Number(l.gates.expectancy) + Number(l.gates.drawdown)
        // A lane with enough trades and a negative expectancy is not "nearly
        // there" — more trades at a losing average move it further away. The
        // distinction matters more than the count.
        const losingRecord = l.gates.samples && !l.gates.expectancy

        // What a progress ring is allowed to claim.
        //
        // Sample count is the only gate that fills predictably: each closed
        // trade moves it, and it cannot go backwards. Expectancy and drawdown
        // can move either way, so showing them as a filling ring would promise
        // arrival the record does not support — and for a losing lane it would
        // fill while the lane gets further from qualifying, which is the
        // opposite of the truth.
        //
        // So: when evidence is all that is missing, the ring tracks it directly.
        // Otherwise it reports gates passed, and says so, rather than implying a
        // countdown that nothing guarantees.
        const onlySamplesMissing = !l.gates.samples && l.gates.expectancy && l.gates.drawdown
        const progress = onlySamplesMissing
          ? Math.min(1, l.samples / gate.minSample)
          : gatesPassed / 3

        waiting.push({
          strategy: l.strategy, bucket: l.bucket, regime: l.regime,
          samples: l.samples, expectancyR: l.expectancyR, maxDdR: l.maxDdR,
          maxDdRAllTime: l.maxDdRAllTime, ddWindow: l.ddWindow,
          ddWindowed: l.ddWindowed, ddLogged: l.ddLogged, ddWindowMin: l.ddWindowMin,
          tradesRemaining: Math.max(0, gate.minSample - l.samples),
          losingRecord,
          gatesPassed,
          gatesTotal: 3,
          gates: { ...l.gates },
          progress: Math.round(progress * 100) / 100,
          // Tells the UI what the ring means, so it can label it honestly
          // rather than presenting two different measures identically.
          progressBasis: onlySamplesMissing ? 'samples' : 'gates',
          needs,
        })
      }

      // Sort by what is actually closest: lanes still gathering evidence first,
      // fewest trades remaining; then lanes whose record must turn around.
      waiting.sort((a, b) =>
        Number(a.losingRecord) - Number(b.losingRecord) ||
        (a.tradesRemaining as number) - (b.tradesRemaining as number))

      return {
        aggregate,
        // The headline, in the user's terms.
        placingRealTrades: ready.length > 0 && !halts.dailyLossBlocked && !halts.consecLossBlocked && !killSwitch,
        readyLanes: ready.length,
        totalLanes: lanes.length,
        gate,
        halts: { ...halts, killSwitch },
        blocked,
        ready: ready.map((l) => ({
          strategy: l.strategy, bucket: l.bucket, regime: l.regime,
          samples: l.samples, expectancyR: l.expectancyR, maxDdR: l.maxDdR,
          gatesPassed: 3, gatesTotal: 3, progress: 1, progressBasis: 'gates',
          gates: { ...l.gates }, needs: [],
        })),
        nearest: waiting.slice(0, 8),
        // Shadow trades only accrue when that regime actually occurs, so a
        // trade count is not a date and must not be presented as one.
        note: 'Counts are trades, not days — a lane only gathers evidence while its regime is live.',
      }
    })

    // ── ML Progress — current-era stats + qualification distance ───────────
    // Card statistics aggregate ROW-LEVEL outcomes restricted to the tradeable
    // universe (grouped symbols) — the same rule as the time-of-day ledger, so
    // no page in the app reports on symbols the engine can no longer trade.
    // Tier truth stays with scorecard-effective; qualification distance comes
    // from the scorecard's own gate constants (getQualificationProgress).
    app.get('/flow-trade/ml-progress', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const rows = this.db.prepare(`
        SELECT t.symbol, t.pnl, t.risk, COALESCE(t.setup, s.setup_type) AS strategy,
               COALESCE(NULLIF(t.regime, ''), s.regime) AS regime
        FROM (
          SELECT symbol, pnl, quantity * ABS(entry_price - stop_level) AS risk, setup_type AS setup, regime, signal_id
            FROM shadow_trades WHERE pnl IS NOT NULL
          UNION ALL
          SELECT symbol, pnl, quantity * ABS(entry_price - stop_level) AS risk, NULL AS setup, regime, signal_id
            FROM positions WHERE pnl IS NOT NULL
        ) t LEFT JOIN signals s ON s.id = t.signal_id
      `).all() as Array<{ symbol: string; pnl: number; risk: number; strategy: string | null; regime: string | null }>

      type Agg = { sample: number; wins: number; pnl: number; netR: number }
      const mk = (): Agg => ({ sample: 0, wins: 0, pnl: 0, netR: 0 })
      const regimes = new Map<string, Agg>(), strategies = new Map<string, Agg>(), buckets = new Map<string, Agg>()
      const rsEdges = new Map<string, Agg>(), sbEdges = new Map<string, Agg>()
      const tally = (m: Map<string, Agg>, k: string, t: { pnl: number; risk: number }) => {
        const a = m.get(k) ?? mk()
        a.sample++; a.pnl += t.pnl; a.netR += t.risk > 0 ? t.pnl / t.risk : 0
        if (t.pnl > 0) a.wins++
        m.set(k, a)
      }
      for (const t of rows) {
        if (correlationGroup(t.symbol) == null) continue  // dead-era symbols report nothing
        const bucket = symbolBucket(t.symbol)
        if (t.regime)   tally(regimes, t.regime, t)
        if (t.strategy) tally(strategies, t.strategy, t)
        tally(buckets, bucket, t)
        if (t.regime && t.strategy) tally(rsEdges, `${t.regime}|${t.strategy}`, t)
        if (t.strategy) tally(sbEdges, `${t.strategy}|${bucket}`, t)
      }
      const objOf = (m: Map<string, Agg>) => Object.fromEntries(
        [...m.entries()].map(([k, a]) => [k, { ...a, pnl: Math.round(a.pnl * 100) / 100, netR: Math.round(a.netR * 100) / 100 }]))
      const edgeList = (m: Map<string, Agg>) => [...m.entries()].map(([k, a]) => {
        const [from, to] = k.split('|')
        return { from, to, sample: a.sample, avgPnl: a.sample > 0 ? a.pnl / a.sample : 0 }
      })
      return {
        universe: {
          regimes: objOf(regimes), strategies: objOf(strategies), buckets: objOf(buckets),
          rsEdges: edgeList(rsEdges), sbEdges: edgeList(sbEdges),
          totalSample: [...buckets.values()].reduce((s, a) => s + a.sample, 0),
        },
        ladder: this.scorecard.getQualificationProgress(),
      }
    })

    // ── Edge Lab — dimensional slicing of realized outcomes ───────────────
    // Honest by construction: only realized entry/stop/target outcomes are
    // sliced (no price paths exist in history, so alternate-exit hypotheticals
    // are not computable and never claimed). Findings require n ≥ 15 and
    // |Δ expectancy| ≥ 0.15R vs the dimension's baseline. Computed on demand
    // with a 60 s in-memory cache — trades resolve slowly, the data barely
    // moves inside a minute.
    const edgeLab = new EdgeLab(this.db)
    let edgeLabCache: { ts: number; payload: unknown } | null = null
    const buildEdgeLabPayload = () => {
      if (edgeLabCache && Date.now() - edgeLabCache.ts < 60_000) return edgeLabCache.payload as any
      const { overall, dimensions } = edgeLab.summary()
      const payload = {
        generatedAt: new Date().toISOString(),
        overall,
        findings: edgeLab.mineFindings(),
        dimensions,
      }
      edgeLabCache = { ts: Date.now(), payload }
      return payload
    }

    app.get('/flow-trade/edge-lab', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return buildEdgeLabPayload()
    })

    // Optional AI garnish: one plain-English paragraph over the deterministic
    // findings. The findings themselves are the product — a bridge failure is
    // surfaced as 502, never papered over with fake prose.
    app.post('/flow-trade/edge-lab/narrate', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { overall, findings } = buildEdgeLabPayload()
      const lines = findings.map((f: any) =>
        `- [${f.direction}] ${f.dimensionLabel} = ${f.slice}: n=${f.n}, win rate ${(f.winRate * 100).toFixed(0)}%, ` +
        `expectancy ${f.expectancyR >= 0 ? '+' : ''}${f.expectancyR}R vs baseline ${f.parentExpectancyR >= 0 ? '+' : ''}${f.parentExpectancyR}R ` +
        `(Δ ${f.deltaR >= 0 ? '+' : ''}${f.deltaR}R)`,
      )
      const prompt =
        `You summarize statistical findings from a day-trading validation system for its single operator.\n` +
        `Overall: ${overall.n} resolved trades (${overall.shadowN} shadow paper trades, ${overall.realN} real), ` +
        `win rate ${(overall.winRate * 100).toFixed(0)}%, expectancy ${overall.expectancyR}R per trade. ` +
        `Targets are >= 2:1 reward-to-risk, so ~33% win rate is breakeven.\n` +
        (lines.length
          ? `Findings — slices whose realized expectancy differs from their dimension baseline by >= 0.15R (n >= 15):\n${lines.join('\n')}\n`
          : `No slice currently clears the statistical bar (n >= 15 and |delta| >= 0.15R).\n`) +
        `Write ONE plain-English paragraph (under 120 words) telling the operator what these numbers say: ` +
        `what to lean into ("exploit") and what to cut ("avoid"), citing the n and R numbers. ` +
        `Only use the numbers given — do not invent statistics, do not give generic trading advice, no disclaimers, no lists.`
      try {
        const res = await ollamaClient.generate(prompt, { temperature: 0.3, timeoutMs: 60_000 })
        return { text: res.text, model: res.model, ms: res.ms }
      } catch (e: any) {
        return reply.code(502).send({ error: String(e?.message ?? e) })
      }
    })

    // ── AI brief — the LLM with FULL strategy awareness (advisory only) ────
    // On demand, Ollama receives the complete live picture: all strategy
    // definitions, evidence-loop verdicts, pattern ledger, session cells,
    // qualification ladder, and today's risk state — then writes a grounded
    // brief. It advises; it never decides. Capital gates stay evidence-based
    // and cannot be moved by anything the model says. Bridge failure = 502,
    // never invented prose.
    app.post('/flow-trade/ai-brief', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const loop   = this.computeStrategyLoop()
      const ladder = this.scorecard.getQualificationProgress()
      const risk   = this.riskEngine.getDailyRisk()
      const rBudget = this.riskEngine.perTradeRiskDollars(this.accountBalance)
      const openPositions = (this.db.prepare(`SELECT COUNT(*) AS c FROM positions WHERE status = 'open'`).get() as { c: number }).c

      const defs = [MOMENTUM_BREAKOUT_DEF, VWAP_FAMILY_DEF, ORB_DEF, PULLBACK_DEF, FADE_DEF, PATTERN_REJECTION_DEF]
        .map((d) => `- ${d.id} ("${d.label}", ${d.direction}, regimes: ${d.regimes.join('/')}): ` +
          `entry = ${d.entry.all.map((c) => c.desc).join('; ')}. Stop: ${d.stop.desc}. Target: ${d.target.desc}.`)

      const stratLines = loop.strategies.map((s: any) =>
        `- ${s.strategy}: ${s.verdict}${s.promoted ? ` (${s.promoted} promoted)` : ''}, n=${s.n}, PF=${s.pf ?? 'n/a'}`)

      const patLines = loop.patterns
        .filter((p: any) => (p.n ?? 0) >= 3)
        .sort((a: any, b: any) => (b.confidence ?? 0) - (a.confidence ?? 0))
        .slice(0, 12)
        .map((p: any) => `- ${p.pattern}: confidence ${p.confidence}%, n=${p.n}, netR=${p.netR}${p.status === 'benched' ? ' [BENCHED]' : ''}`)

      const sessLines = loop.sessions.map((s: any) => {
        const cells = Object.entries(s.groups ?? {})
          .map(([g, c]: [string, any]) => `${g}:${c.status}${c.n ? `(${c.netR}R/${c.n})` : ''}`)
          .join(' ')
        return `- ${s.session}: window ${s.status}; cells ${cells || 'none'}`
      })

      const ladderLines = [...ladder]
        .sort((a, b) => b.samples - a.samples)
        .slice(0, 10)
        .map((l) =>
          `- ${l.strategy} x ${l.bucket} x ${l.regime}: ${l.status}, n=${l.samples}/${l.gate.minSample}, ` +
          `expectancy ${l.expectancyR >= 0 ? '+' : ''}${l.expectancyR}R (need +${l.gate.minExpectancyR}R), maxDD ${l.maxDdR}R` +
          (l.manualReenableRequired ? ' [auto-disabled, manual re-enable required]' : ''))

      const prompt =
        `You are the strategy advisor for Flow Trade, a prove-first PAPER trading system with one operator. ` +
        `You see the system's complete live state below. You ADVISE ONLY — capital gates are evidence-based ` +
        `and nothing you write changes them.\n\n` +
        `STRATEGY DEFINITIONS (all 7 setups; the VWAP family emits reclaim and failure):\n${defs.join('\n')}\n\n` +
        `EVIDENCE-LOOP VERDICTS (live; 'retired' = emits nothing, 'proving' = shadows only):\n${stratLines.join('\n')}\n\n` +
        `PATTERN LEDGER (learned confidence, top records with n >= 3):\n${patLines.join('\n') || '- no patterns with n >= 3 yet'}\n\n` +
        `SESSION WINDOWS x ASSET GROUPS (benched = real capital blocked, shadows continue):\n${sessLines.join('\n')}\n\n` +
        `QUALIFICATION LADDER (route to real capital):\n${ladderLines.join('\n') || '- no buckets qualified yet'}\n\n` +
        `TODAY: realized P&L $${(risk.realized_pnl ?? 0).toFixed(2)}, ` +
        `risk budget used ${rBudget > 0 ? (Math.max(0, -(risk.realized_pnl ?? 0)) / rBudget).toFixed(2) : '?'}R of ${this.riskEngine.maxDailyLossRConfigured()}R, ` +
        `trades ${this.riskEngine.realTradesToday()}/${this.riskEngine.maxTradesPerDayConfigured()}, open positions ${openPositions}.\n\n` +
        `Write the operator's brief in under 250 words, plain English, no lists of caveats:\n` +
        `1) Where the measured edge is right now (cite n and R numbers).\n` +
        `2) What the proving strategies (especially pattern_rejection, the Plan B) still need before promotion.\n` +
        `3) What to avoid today (benched cells, weak patterns).\n` +
        `4) One concrete next action.\n` +
        `Use ONLY the data above. Never invent numbers. No generic trading advice, no disclaimers.`

      try {
        const res = await ollamaClient.generate(prompt, { temperature: 0.4, timeoutMs: 120_000 })
        return {
          text: res.text, model: res.model, ms: res.ms,
          generatedAt: new Date().toISOString(),
          grounding: {
            strategies: loop.strategies.length,
            patterns:   patLines.length,
            sessions:   loop.sessions.length,
            defs:       defs.length,
          },
        }
      } catch (e: any) {
        return reply.code(502).send({ error: String(e?.message ?? e) })
      }
    })

    // ── Machine-readable strategy definitions (spec §3.5) ─────────────────
    // One source of truth for what the rules actually do — the Strategies page
    // renders from this instead of hand-maintained copy, killing UI drift.
    app.get('/flow-trade/strategy-defs', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return {
        strategies: [MOMENTUM_BREAKOUT_DEF, VWAP_FAMILY_DEF, ORB_DEF, PULLBACK_DEF, FADE_DEF, PATTERN_REJECTION_DEF],
        // Pipeline-wide gates every signal passes regardless of rule.
        gates: {
          min_rr:           2.0,
          confirmation_min: 4,
          session:          '09:45–15:45 ET',
          volatility_floor: VOLATILITY_FLOOR,
        },
      }
    })

    // User-initiated close from the TargetHitModal or RiskDashboard — local paper close.
    // Legacy close route — now an alias for the serialized human close. The
    // old body closed the LOCAL row at a snapshot price without ever touching
    // the broker, which forges the book for provider-held positions (the exact
    // §4 hazard); every caller now goes through the order manager instead.
    app.delete('/flow-trade/positions/:symbol', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.params as { symbol: string }
      const r = await this.requestClose(symbol, 'human')
      if (!r.ok && !/no open position/.test(r.reason ?? '')) {
        const dup = /in flight|already closed/.test(r.reason ?? '')
        return reply.code(dup ? 409 : 502).send({ error: r.reason })
      }
      return reply.code(204).send()
    })

    // ── Bench scan — is a candidate MOVING with PARTICIPATION today? ────────
    // Recommendation rule (explainable, thresholded): volume running ≥ 1.3×
    // the symbol's own 20-day pace (time-adjusted like the thin-tape guard)
    // AND ≥ 1.5% absolute move. That is the tape the strategies are built
    // for — volatility with volume behind it. IEX-only volume compared to an
    // IEX-only average, so the ratio is apples-to-apples. Cached 5 min.
    const benchScanCache = { key: '', at: 0, data: null as any }
    app.get('/flow-trade/bench-scan', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      const symbols = String((req.query as any)?.symbols ?? '')
        .split(',').map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z.]{1,10}$/.test(s)).slice(0, 60)
      if (symbols.length === 0) return reply.code(400).send({ error: 'symbols required' })
      const key = symbols.join(',')
      if (benchScanCache.key === key && Date.now() - benchScanCache.at < 5 * 60_000) return benchScanCache.data

      try {
        const data = { generatedAt: new Date().toISOString(), results: await this.scanTape(symbols) }
        benchScanCache.key = key; benchScanCache.at = Date.now(); benchScanCache.data = data
        return data
      } catch (e: any) {
        return reply.code(502).send({ error: String(e?.message ?? 'scan failed') })
      }
    })

    // ── Watchlist swap proposals (human-approval gated) ──────────────────────
    // The feed is capped at 30 symbols, so every addition costs a seat. The
    // engine measures BOTH sides on the same tape scan and proposes trades of
    // one seat for another — it never applies them. Approval is a separate,
    // explicit call from the human (POST .../apply), which is the whole point:
    // an automated watchlist rewrite could silently drop a symbol the operator
    // is watching, or one the exit manager still needs.
    app.get('/flow-trade/watchlist-swaps', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      const candidates = String((req.query as any)?.candidates ?? '')
        .split(',').map((s) => s.trim().toUpperCase())
        .filter((s) => /^[A-Z.]{1,10}$/.test(s)).slice(0, 60)

      const held = new Set(
        (this.db.prepare(`SELECT DISTINCT symbol FROM positions WHERE status = 'open'`).all() as Array<{ symbol: string }>)
          .map((r) => r.symbol),
      )
      const watch = this.db.prepare(
        `SELECT symbol, added_at, pinned FROM watchlist WHERE active = 1`,
      ).all() as Array<{ symbol: string; added_at: string; pinned: number }>
      const watchSyms = watch.map((w) => w.symbol)
      const fresh = candidates.filter((c) => !watchSyms.includes(c))
      if (watchSyms.length === 0) return { generatedAt: new Date().toISOString(), proposals: [], seats: { used: 0, cap: WATCHLIST_CAP } }

      // Engagement: has this symbol given the engine anything to work with?
      const since = new Date(Date.now() - SWAP_RULE.lookbackDays * 86_400_000).toISOString()
      const sigN = new Map((this.db.prepare(
        `SELECT symbol, COUNT(*) n FROM signals WHERE fired_at >= ? GROUP BY symbol`,
      ).all(since) as Array<{ symbol: string; n: number }>).map((r) => [r.symbol, r.n] as const))
      const shadowN = new Map((this.db.prepare(
        `SELECT symbol, COUNT(*) n FROM shadow_trades WHERE opened_at >= ? GROUP BY symbol`,
      ).all(since) as Array<{ symbol: string; n: number }>).map((r) => [r.symbol, r.n] as const))

      let scan: Record<string, any> = {}
      try { scan = await this.scanTape([...watchSyms, ...fresh]) }
      catch (e: any) { return reply.code(502).send({ error: String(e?.message ?? 'scan failed') }) }

      const proposals = proposeSwaps({
        watch, candidates: fresh, held, signals: sigN, shadows: shadowN, scan, nowMs: Date.now(),
      })
      return {
        generatedAt: new Date().toISOString(),
        proposals,
        seats: { used: watchSyms.length, cap: WATCHLIST_CAP },
        rule: { ...SWAP_RULE },
      }
    })

    // Apply one swap — the approval step. Only ever reached by explicit human
    // action; the engine has no path to this route.
    app.post('/flow-trade/watchlist-swaps/apply', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const body   = (req.body ?? {}) as Record<string, unknown>
      const remove = String(body.remove ?? '').trim().toUpperCase()
      const add    = String(body.add ?? '').trim().toUpperCase()
      if (!/^[A-Z.]{1,10}$/.test(remove) || !/^[A-Z.]{1,10}$/.test(add))
        return reply.code(400).send({ error: 'remove and add must both be symbols' })
      if (remove === add) return reply.code(400).send({ error: 'remove and add are the same symbol' })

      const outRow = this.db.prepare(`SELECT symbol FROM watchlist WHERE symbol = ? AND active = 1`).get(remove)
      if (!outRow) return reply.code(409).send({ error: `${remove} is not on the active watchlist` })

      // Never drop a symbol the exit manager still needs: removing it stops its
      // tick feed, which blinds the trailing stop on an open position.
      const open = this.db.prepare(`SELECT COUNT(*) c FROM positions WHERE symbol = ? AND status = 'open'`).get(remove) as { c: number }
      if (open.c > 0) return reply.code(409).send({ error: `${remove} has an open position — close it first` })

      const already = this.db.prepare(`SELECT active FROM watchlist WHERE symbol = ?`).get(add) as { active: number } | undefined
      if (already?.active === 1) return reply.code(409).send({ error: `${add} is already on the watchlist` })

      const swap = this.db.transaction(() => {
        this.db.prepare(`UPDATE watchlist SET active = 0 WHERE symbol = ?`).run(remove)
        this.db.prepare(
          `INSERT INTO watchlist (symbol, active, pinned, added_at) VALUES (?, 1, 0, ?)
             ON CONFLICT(symbol) DO UPDATE SET active = 1, added_at = excluded.added_at`,
        ).run(add, new Date().toISOString())
      })
      swap()

      const used = (this.db.prepare(`SELECT COUNT(*) c FROM watchlist WHERE active = 1`).get() as { c: number }).c
      if (used > WATCHLIST_CAP) {
        // Should be impossible (one out, one in) — but the feed drops ALL
        // subscriptions above the cap, so never leave it breached silently.
        this.db.prepare(`UPDATE watchlist SET active = 0 WHERE symbol = ?`).run(add)
        this.db.prepare(`UPDATE watchlist SET active = 1 WHERE symbol = ?`).run(remove)
        return reply.code(409).send({ error: `swap would exceed the ${WATCHLIST_CAP}-symbol feed cap — rolled back` })
      }
      console.log(`[flow-trade] watchlist swap approved by human: −${remove} +${add} (${used}/${WATCHLIST_CAP})`)
      return { ok: true, removed: remove, added: add, seats: { used, cap: WATCHLIST_CAP } }
    })

    // ── Asset names — batch fetch from Alpaca assets endpoint ────────────────
    const assetNameCache = new Map<string, string>()
    app.get('/flow-trade/asset-names', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbols } = req.query as { symbols?: string }
      if (!symbols) return reply.code(400).send({ error: 'symbols required' })
      const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 50)
      if (cleaned.length === 0) return reply.send({})

      const out: Record<string, string> = {}
      const missing = cleaned.filter(s => !assetNameCache.has(s))

      if (this.bridge) {
        await Promise.allSettled(
          missing.map(sym =>
            this.alpacaFetch(`/v2/assets/${sym}`)
              .then((r: any) => { if (r?.name) assetNameCache.set(sym, r.name) })
              .catch(() => {})
          )
        )
      }

      for (const sym of cleaned) {
        const name = assetNameCache.get(sym)
        if (name) out[sym] = name
      }
      return reply.send(out)
    })

    // ── Intraday bars via Alpaca data API ────────────────────────────────────
    app.get('/flow-trade/bars/:symbol', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try {
        const { symbol } = req.params as { symbol: string }
        const { timeframe = '5' } = req.query as { timeframe?: string }
        const multiplier = parseInt(timeframe, 10) || 5
        // Look back ~5 days so the sparkline has real recent bars even pre-market
        // or on a closed session. A today-only window returns nothing then, which
        // is what forced the misleading synthetic fallback in the UI.
        const startNy = new Date(Date.now() - 5 * 24 * 3_600_000)
          .toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
        const qs = `timeframe=${multiplier}Min&start=${startNy}&feed=iex&adjustment=raw&limit=1000`
        const data = await this.alpacaFetch(
          `/v2/stocks/${symbol.toUpperCase()}/bars?${qs}`, { base: 'https://data.alpaca.markets' },
        )
        return data
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Snapshot quotes (for Ticker component) ────────────────────────────────
    // In-memory cache: TTL 10 s keyed by sorted symbol string
    const snapshotCache = new Map<string, { ts: number; data: Record<string, { price: number; changePct: number }> }>()

    app.get('/flow-trade/quotes/snapshots', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try {
        const { symbols } = req.query as { symbols?: string }
        if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
        const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 40)
        if (cleaned.length === 0) return reply.send({})

        const cacheKey = cleaned.sort().join(',')
        const cached = snapshotCache.get(cacheKey)
        if (cached && Date.now() - cached.ts < 10_000) return reply.send(cached.data)

        const data = await this.alpacaFetch(
          `/v2/stocks/snapshots?symbols=${cleaned.join(',')}&feed=iex`, { base: 'https://data.alpaca.markets' },
        )
        const out: Record<string, { price: number; changePct: number }> = {}
        for (const [sym, snap] of Object.entries(data ?? {})) {
          const s = snap as any
          const last = s.latestTrade?.p ?? s.minuteBar?.c
          const prev = s.prevDailyBar?.c
          if (last != null && prev) {
            out[sym] = { price: last, changePct: ((last - prev) / prev) * 100 }
          }
        }
        snapshotCache.set(cacheKey, { ts: Date.now(), data: out })
        return reply.send(out)
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Yahoo Finance comparison prices (server-side to avoid CORS) ───────
    app.get('/flow-trade/quotes/yahoo', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        const { symbols } = req.query as { symbols?: string }
        if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
        const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 40)
        if (cleaned.length === 0) return reply.send({})

        const url = `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${cleaned.join(',')}`
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(5_000),
        })
        if (!res.ok) return reply.code(502).send({ error: `Yahoo Finance returned ${res.status}` })
        const data = await res.json() as any

        const out: Record<string, { price: number }> = {}
        for (const q of data?.quoteResponse?.result ?? []) {
          if (q.symbol && q.regularMarketPrice != null) {
            out[q.symbol] = { price: q.regularMarketPrice }
          }
        }
        return reply.send(out)
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Massive API key (deprecated — route kept for compat, returns 410) ────
    app.post('/flow-trade/settings/massive-key', async (_req, reply) => {
      return reply.code(410).send({ error: 'Massive is no longer used. Configure Alpaca credentials instead.' })
    })

    // ── Settings (AI mode + numeric thresholds) ───────────────────────────
    // conviction_threshold and scan_cadence_min are gone from the response:
    // the conviction gate was deleted and no scan cadence exists (rules fire on
    // bar close). PATCH still tolerates conviction_threshold for old frontends.
    app.get('/flow-trade/settings', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return {
        ai_mode:              this.getAiMode(),
        risk_per_trade_pct:   parseFloat(this.getSetting('risk_per_trade_pct',  '0.5')),
        max_open_positions:   parseInt(this.getSetting('max_open_positions',    '3'),  10),
        daily_loss_limit_pct: parseFloat(this.getSetting('daily_loss_limit_pct','2')),
        etf_only:             this.isEtfOnly(),
      }
    })

    app.post('/flow-trade/settings', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const body = (req.body ?? {}) as Record<string, unknown>

      if ('ai_mode' in body) {
        const VALID_MODES = ['off', 'analyst', 'approval', 'autopilot']
        const ai_mode = body.ai_mode as string
        if (!VALID_MODES.includes(ai_mode))
          return reply.code(400).send({ error: `ai_mode must be one of: ${VALID_MODES.join(', ')}` })
        this.db.prepare(
          "INSERT INTO settings (key, value) VALUES ('ai_mode', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(ai_mode)
        this.aiModeCache = null
        this.hub.emit({ type: 'status_change', data: { ai_mode } })
      }

      if ('etf_only' in body) {
        this.db.prepare(
          "INSERT INTO settings (key, value) VALUES ('etf_only', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        ).run(body.etf_only ? '1' : '0')
      }

      const numericBounds: Record<string, [number, number]> = {
        // conviction_threshold is accepted for backward compat (old frontends
        // send it alongside ai_mode) but nothing reads it — the gate is gone.
        conviction_threshold:  [1,   5 ],
        risk_per_trade_pct:    [0.1, 2 ],
        max_open_positions:    [1,   10],
        daily_loss_limit_pct:  [0.1, 10],
      }
      for (const [key, [lo, hi]] of Object.entries(numericBounds)) {
        if (!(key in body)) continue
        const val = Number(body[key])
        if (!isFinite(val) || val < lo || val > hi)
          return reply.code(400).send({ error: `${key} must be between ${lo} and ${hi}` })
        this.db.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run(key, String(val))
      }

      this.loadSettings()
      return { ok: true }
    })

    // ── Approval queue (approval-gated mode) ──────────────────────────────
    app.get('/flow-trade/approval-queue', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const now = new Date().toISOString()
      // Expire pending items whose signal window has passed before listing.
      this.db.prepare(`
        UPDATE approval_queue SET status = 'expired', resolved_at = ?
        WHERE status = 'pending'
          AND signal_id IN (SELECT id FROM signals WHERE expires_at < ?)
      `).run(now, now)
      return this.db.prepare(`
        SELECT q.id, q.signal_id, q.created_at,
               s.symbol, s.direction, s.setup_type, s.entry_zone_low, s.entry_zone_high,
               s.stop_level, s.target_level, s.risk_reward, s.rationale, s.expires_at, s.conviction_score
        FROM approval_queue q JOIN signals s ON s.id = q.signal_id
        WHERE q.status = 'pending'
        ORDER BY q.created_at DESC
      `).all()
    })

    app.post('/flow-trade/approval-queue/:id/approve', (req, reply) => {
      if (!requireAuth(req, reply)) return

      const { id }  = req.params as { id: string }
      const { qty } = (req.body ?? {}) as { qty?: number }
      const item = this.db.prepare(
        "SELECT * FROM approval_queue WHERE id = ? AND status = 'pending'",
      ).get(id) as { signal_id: string } | undefined
      if (!item) return reply.code(404).send({ error: 'Queue item not found or already resolved' })

      const signal = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(item.signal_id) as Signal | undefined
      if (!signal) return reply.code(404).send({ error: 'Signal not found' })

      const now = new Date().toISOString()
      if (signal.status !== 'active' || signal.expires_at < now) {
        this.db.prepare("UPDATE approval_queue SET status = 'expired', resolved_at = ? WHERE id = ?").run(now, id)
        return reply.code(400).send({ error: 'Signal expired before approval' })
      }

      try {
        const result = this.simulatePaperFill(signal, qty, 'permission')
        this.db.prepare("UPDATE approval_queue SET status = 'approved', resolved_at = ? WHERE id = ?")
          .run(new Date().toISOString(), id)
        return reply.code(201).send(result)
      } catch (e: any) {
        const { code, error } = this.shapeOrderError(e, signal.symbol)
        return reply.code(code).send({ error })
      }
    })

    app.post('/flow-trade/approval-queue/:id/reject', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { id } = req.params as { id: string }
      const res = this.db.prepare(
        "UPDATE approval_queue SET status = 'rejected', resolved_at = ? WHERE id = ? AND status = 'pending'",
      ).run(new Date().toISOString(), id)
      if (res.changes === 0) return reply.code(404).send({ error: 'Queue item not found or already resolved' })
      return { ok: true }
    })

    // ── Day audit — chronological trade ledger from local DB ─────────────
    app.get('/flow-trade/day-audit', (req, reply) => {
      if (!requireAuth(req, reply)) return

      const { date } = req.query as { date?: string }
      const day   = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getTradeDateNY()
      const until = new Date(new Date(`${day}T00:00:00-04:00`).getTime() + 30 * 3_600_000).toISOString()

      const rows = this.localTradeFills(until).filter(r => this.etDate(r.time) === day)
      const totalRealized = Math.round(rows.reduce((s, r) => s + (r.realized ?? 0), 0) * 100) / 100
      return { date: day, rows, totalRealized }
    })

    // ── Signal analytics — pattern & level win rates across all closed positions ─
    app.get('/flow-trade/signal-analytics', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const CLOSED = ['stop_hit', 'target_hit', 'user_closed', 'force_closed', 'closed']
      const placeholders = CLOSED.map(() => '?').join(',')

      const byPattern = this.db.prepare(`
        SELECT s.pattern_type AS key, COUNT(*) AS total,
               SUM(CASE WHEN p.status = 'target_hit' THEN 1 ELSE 0 END) AS wins
        FROM positions p
        JOIN signals s ON p.signal_id = s.id
        WHERE p.status IN (${placeholders})
          AND s.pattern_type IS NOT NULL
        GROUP BY s.pattern_type
        ORDER BY total DESC
      `).all(...CLOSED) as Array<{ key: string; total: number; wins: number }>

      const byLevel = this.db.prepare(`
        SELECT s.level_type AS key, COUNT(*) AS total,
               SUM(CASE WHEN p.status = 'target_hit' THEN 1 ELSE 0 END) AS wins
        FROM positions p
        JOIN signals s ON p.signal_id = s.id
        WHERE p.status IN (${placeholders})
          AND s.level_type IS NOT NULL
        GROUP BY s.level_type
        ORDER BY total DESC
      `).all(...CLOSED) as Array<{ key: string; total: number; wins: number }>

      return { byPattern, byLevel }
    })

    // ── Month audit — per-day realized P&L ───────────────────────────────
    // Close counts always come from local DB.  P&L is overlaid with broker
    // data when available: portfolio history for past days, live equity delta
    // for today.  Falls back to local pnl estimates if Alpaca is unreachable.
    app.get('/flow-trade/month-audit', async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const { month } = req.query as { month?: string }
      const m     = month && /^\d{4}-\d{2}$/.test(month) ? month : getTradeDateNY().slice(0, 7)
      const [y, mo] = m.split('-').map(Number)
      const until = new Date(Date.UTC(y!, mo!, 2)).toISOString()

      // Local close counts + local pnl as baseline fallback
      const all  = this.localTradeFills(until)
      const days: Record<string, { realized: number; fills: number; closes: number }> = {}
      for (const r of all) {
        const d = this.etDate(r.time)
        if (!d.startsWith(m)) continue
        const e = (days[d] ??= { realized: 0, fills: 0, closes: 0 })
        e.fills++
        if (r.realized != null) {
          e.realized = Math.round((e.realized + r.realized) * 100) / 100
          e.closes++
        }
      }

      // ONE definition of a day's number across every surface: REALIZED P&L
      // from closed trades (closeLocalPosition → positions.pnl → daily_risk).
      // The former portfolio-history overlay reported Alpaca's daily EQUITY
      // delta — realized PLUS unrealized marks on open positions — so a day
      // with an overnight carry showed a different figure here than in the day
      // receipt and Risk sidebar (2026-07-24: +$26.49 vs +$63.37 vs +$52.32,
      // three surfaces, three definitions). Realized-only, everywhere.
      //
      // Today: patch from daily_risk so the cell tracks the sidebar intraday.
      const today = getTradeDateNY()
      if (today.startsWith(m)) {
        const riskRow = this.db.prepare('SELECT realized_pnl FROM daily_risk WHERE trade_date = ?').get(today) as { realized_pnl: number } | undefined
        if (riskRow != null) {
          const e = (days[today] ??= { realized: 0, fills: 0, closes: 0 })
          e.realized = Math.round(riskRow.realized_pnl * 100) / 100
        }
      }

      return { month: m, days }
    })

    // ── Alpaca price quotes (fallback for Yahoo Finance) ─────────────────────
    app.get('/flow-trade/quotes/polygon', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (!this.bridge) return reply.code(503).send({ error: 'Alpaca not configured' })
      const { symbols } = req.query as { symbols?: string }
      if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
      const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 40)
      if (cleaned.length === 0) return reply.send({})
      try {
        const data = await this.alpacaFetch(
          `/v2/stocks/snapshots?symbols=${cleaned.join(',')}&feed=iex`, { base: 'https://data.alpaca.markets' },
        )
        const out: Record<string, { price: number; source: string }> = {}
        for (const [sym, snap] of Object.entries(data ?? {})) {
          const s = snap as any
          const price = s.latestTrade?.p ?? s.minuteBar?.c ?? s.prevDailyBar?.c
          if (price != null) out[sym] = { price, source: 'alpaca' }
        }
        return reply.send(out)
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Paper-fill from a signal ──────────────────────────────────────────
    app.post('/flow-trade/orders', (req, reply) => {
      if (!requireAuth(req, reply)) return

      const { signalId, qty } = (req.body ?? {}) as { signalId?: string; qty?: number }
      if (!signalId) return reply.code(400).send({ error: 'signalId required' })

      const signal = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(signalId) as Signal | undefined
      if (!signal) return reply.code(404).send({ error: 'Signal not found' })
      if (signal.status !== 'active') return reply.code(400).send({ error: 'Signal is no longer active' })

      try {
        const result = this.simulatePaperFill(signal, qty)
        return reply.code(201).send(result)
      } catch (e: any) {
        const { code, error } = this.shapeOrderError(e, signal.symbol)
        return reply.code(code).send({ error })
      }
    })

    // ── Manual paper order (no signal required) ──────────────────────────────
    app.post('/flow-trade/manual-order', async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const { symbol, direction, qty = 1, stopPct = 1.5, targetPct = 3.0 } =
        (req.body ?? {}) as { symbol?: string; direction?: string; qty?: number; stopPct?: number; targetPct?: number }

      if (!symbol)    return reply.code(400).send({ error: 'symbol required' })
      if (!direction || !['long', 'short'].includes(direction))
        return reply.code(400).send({ error: 'direction must be "long" or "short"' })

      const sym    = symbol.toUpperCase()
      const shares = Math.max(1, Math.floor(Number(qty) || 1))
      const isLong = direction === 'long'

      // Get current price from Alpaca snapshot
      let price: number | null = null
      if (this.bridge) {
        try {
          const data = await this.alpacaFetch(
            `/v2/stocks/snapshots?symbols=${sym}&feed=iex`, { base: 'https://data.alpaca.markets' },
          )
          const s = data?.[sym] as any
          price = s?.latestTrade?.p ?? s?.minuteBar?.c ?? null
        } catch { /* price stays null */ }
      }
      if (!price) return reply.code(502).send({ error: `No price available for ${sym}` })

      const sp  = Number(stopPct)   || 1.5
      const tp  = Number(targetPct) || 3.0
      const stop_level   = isLong ? +(price * (1 - sp  / 100)).toFixed(2) : +(price * (1 + sp  / 100)).toFixed(2)
      const target_level = isLong ? +(price * (1 + tp  / 100)).toFixed(2) : +(price * (1 - tp  / 100)).toFixed(2)

      // Route through the same provider path as signals — manual orders hit the
      // kill switch, reconciliation halt, risk gate, and (when Alpaca is active)
      // a real broker bracket. Market entry so it fills immediately.
      try {
        const r = this.placeOrderViaProvider({
          symbol:      sym,
          direction:   direction as 'long' | 'short',
          shares,
          entryType:   'market',
          entryPrice:  price,
          stopLevel:   stop_level,
          targetLevel: target_level,
          sourceMode:  'permission',
          signalId:    null,
          setupType:   'manual',
          regime:      this.regimeClassifier.getRegime(),
        })
        return reply.code(201).send({
          positionId:  r.positionId,
          symbol:      r.symbol,
          qty:         r.qty,
          entryPrice:  r.entryPrice,
          stopLevel:   r.stopLevel,
          targetLevel: r.targetLevel,
        })
      } catch (e: any) {
        if (e?.riskBlocked) return reply.code(400).send({ error: String(e?.message ?? 'Risk gate blocked') })
        return reply.code(409).send({ error: String(e?.message ?? 'Trading halted') })
      }
    })

    app.get('/flow-trade/daily-risk', (req, reply) => {
      if (!requireAuth(req, reply)) return
      // daily_loss_limit is the daemon's actual breaker line (equity captured at
      // the daily reset × the configured pct) — the UI must display this number
      // rather than re-deriving its own from a hardcoded 2%.
      // r_used / r_allowed express the same budget in R (PRD §7.2): one R is
      // the configured per-trade risk on today's equity base; only realized
      // LOSSES consume the budget.
      const row = this.riskEngine.getDailyRisk()
      const rBudget = this.riskEngine.perTradeRiskDollars(this.accountBalance)
      return {
        ...row,
        daily_loss_limit: Math.round(this.riskEngine.dailyLossLimit(this.accountBalance) * 100) / 100,
        r_used:    rBudget > 0 ? Math.round(Math.max(0, -(row.realized_pnl ?? 0)) / rBudget * 100) / 100 : null,
        r_allowed: this.riskEngine.maxDailyLossRConfigured(),
        trades_today:       this.riskEngine.realTradesToday(),
        max_trades_per_day: this.riskEngine.maxTradesPerDayConfigured(),
      }
    })

    // ── Execution provider config ─────────────────────────────────────────
    app.get('/flow-trade/provider-config', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.executionRouter.safeConfig()
    })

    app.post('/flow-trade/provider-config', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const body = (req.body ?? {}) as Record<string, unknown>
      const VALID_PROVIDERS = ['local', 'tickblaze', 'alpaca']
      const VALID_ENVS      = ['sim', 'live']

      if ('provider' in body && !VALID_PROVIDERS.includes(String(body.provider)))
        return reply.code(400).send({ error: `provider must be one of: ${VALID_PROVIDERS.join(', ')}` })
      if ('environment' in body && !VALID_ENVS.includes(String(body.environment)))
        return reply.code(400).send({ error: `environment must be 'sim' or 'live'` })

      // Block live unless daemon is explicitly compiled with live support
      if (body.environment === 'live')
        return reply.code(403).send({ error: 'Live trading not enabled in this build' })

      const patch: Record<string, unknown> = {}
      for (const k of ['provider', 'bridgeUrl', 'accountAlias', 'enabledStrategies', 'enabledSymbols']) {
        if (k in body) patch[k] = body[k]
      }
      if ('maxDailyLossPct' in body) patch['maxDailyLossPct'] = Number(body.maxDailyLossPct)
      if ('maxPositionRiskPct' in body) patch['maxPositionRiskPct'] = Number(body.maxPositionRiskPct)

      this.executionRouter.updateConfig(patch as any)
      const cfg = this.executionRouter.getConfig()
      if (cfg.provider !== 'local') {
        this.reconciler.stop()
        this.reconciler.start(this.executionRouter.getProvider())
      } else {
        this.reconciler.stop()
      }
      return { ok: true, config: this.executionRouter.safeConfig() }
    })

    // ── Kill switch ───────────────────────────────────────────────────────
    app.get('/flow-trade/kill-switch', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return { active: this.executionRouter.killSwitch.isActive() }
    })

    app.post('/flow-trade/kill-switch', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { active, reason, flattenPositions } =
        (req.body ?? {}) as { active?: boolean; reason?: string; flattenPositions?: boolean }

      if (active === true) {
        this.executionRouter.killSwitch.activate(reason ?? 'manual')
        let flattenResults: unknown[] = []
        if (flattenPositions) {
          try {
            flattenResults = await this.executionRouter.flattenAll()
          } catch (e: any) {
            console.warn('[kill-switch] flatten failed:', e?.message)
          }
        }
        return { active: true, flattenResults }
      } else {
        this.executionRouter.killSwitch.deactivate()
        return { active: false }
      }
    })

    // ── Manual breaker reset ──────────────────────────────────────────────
    app.post('/flow-trade/reset-breaker', (req, reply) => {
      if (!requireAuth(req, reply)) return
      this.riskEngine.resetBreaker()
      return { ok: true, resetAt: new Date().toISOString() }
    })

    // ── Provider health ───────────────────────────────────────────────────
    app.get('/flow-trade/provider-health', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const h = this.executionRouter.health.getLastHealth()
      if (!h) return { healthy: true, provider: 'local', environment: 'sim', message: 'Local paper engine', checkedAt: new Date().toISOString() }
      return h
    })

    // ── Provider order stream ─────────────────────────────────────────────
    app.get('/flow-trade/provider-orders', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        const orders = await this.executionRouter.getProvider().getOpenOrders()
        return orders
      } catch (e: any) {
        return reply.code(502).send({ error: e.message })
      }
    })

    // ── Flatten all / flatten symbol ──────────────────────────────────────
    app.post('/flow-trade/flatten-all', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      try {
        const results = await this.executionRouter.flattenAll()
        // Local book: provider-held rows are stamped 'closing' and left for
        // syncAlpacaState to book against REAL fills (a forged pnl-null close
        // here is the Friday-incident bug class); pure local rows close now.
        const now  = new Date().toISOString()
        const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]
        for (const pos of open) {
          if (pos.provider === 'alpaca') {
            this.db.prepare(
              "UPDATE positions SET close_state = 'closing', close_source = 'human', close_requested_at = ? WHERE id = ? AND status = 'open'",
            ).run(now, pos.id)
          } else {
            this.closeLocalPosition(pos, null, 'force_closed', 'human')
          }
        }
        return { ok: true, results }
      } catch (e: any) {
        return reply.code(502).send({ error: e.message })
      }
    })

    app.post('/flow-trade/flatten-symbol/:symbol', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.params as { symbol: string }
      // Serialized human close (PRD §4): duplicate requests while one is in
      // flight come back 409 with the reason instead of double-firing orders.
      const r = await this.requestClose(symbol, 'human')
      if (!r.ok) {
        const dup = /in flight|already closed/.test(r.reason ?? '')
        return reply.code(dup ? 409 : 502).send({ error: r.reason })
      }
      return { flattened: r.flattened ?? false, closePrice: r.closePrice ?? null }
    })

    // ── Reconciliation status ─────────────────────────────────────────────
    app.get('/flow-trade/reconciliation-status', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return { blocked: this.reconciler.isBlocked() }
    })

    app.get('/flow-trade/events', (req, reply) => {
      if (!requireAuth(req, reply)) return
      // CORS must be written manually here because reply.raw.writeHead() bypasses
      // Fastify's onSend hook chain where @fastify/cors normally injects headers.
      const origin = (req.headers['origin'] as string) || '*'
      reply.raw.writeHead(200, {
        'Content-Type':                'text/event-stream',
        'Cache-Control':               'no-cache',
        'Connection':                  'keep-alive',
        'X-Accel-Buffering':           'no',
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Headers': 'authorization, content-type',
      })
      reply.raw.write('data: {"type":"connected"}\n\n')

      const remove = this.hub.add((event) => {
        reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
      })

      req.raw.on('close', remove)
    })
  }
}
