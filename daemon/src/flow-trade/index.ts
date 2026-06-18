import { join } from 'node:path'
import type { FastifyInstance } from 'fastify'
import type Database from 'better-sqlite3'
import { openFlowTradeDb } from './db.js'
import { SseHub } from './sseHub.js'
import { Scheduler } from './scheduler.js'
import { AlpacaBridge, saveAlpacaCredentials } from './alpacaBridge.js'
import { Scanner } from './scanner.js'
import { RiskEngine } from './riskEngine.js'
import { checkPositionExit } from './exitManager.js'
import { getNextResetMs, getNextSweepMs, getTradeDateNY, isMarketOpen } from './marketTime.js'
import { scoreSignal } from './convictionScore.js'
import { getHTFBias } from './htfBias.js'
import { SipVolumeCache } from './sipVolumeCache.js'
import { RegimeClassifier } from './regimeClassifier.js'
import { ValidationScorecard } from './validationScorecard.js'
import { checkAutopilotEligibility } from './autopilotEligibility.js'
import type { RawSignal, Signal, Position, SetupType, Regime } from './types.js'
export class FlowTradeModule {
  private readonly db:              Database.Database
  private readonly hub:             SseHub
  private readonly scheduler:       Scheduler
  private readonly scanner:         Scanner
  private readonly riskEngine:      RiskEngine
  private readonly sipVolumeCache    = new SipVolumeCache()
  private readonly regimeClassifier  = new RegimeClassifier()
  private readonly scorecard:        ValidationScorecard
  private bridge:               AlpacaBridge | null = null
  private setupRequired = false
  private accountBalance = 100_000
  private aiModeCache:          string | null = null
  private _paused = false
  private sipRefreshTimer:        ReturnType<typeof setInterval> | null = null
  private livenessTimer:          ReturnType<typeof setInterval> | null = null
  private lastLivenessReconnectAt = 0

  constructor(dbPath: string) {
    this.db         = openFlowTradeDb(dbPath)
    this.hub        = new SseHub()
    this.scheduler  = new Scheduler()
    this.scanner    = new Scanner()
    this.riskEngine = new RiskEngine(this.db)
    this.scorecard  = new ValidationScorecard(this.db)
    this.scanner.setSipVolumeCache(this.sipVolumeCache)
    this.scanner.setRegimeClassifier(this.regimeClassifier)
  }

  async start(): Promise<void> {
    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) { this.setupRequired = true; return }

    this.loadSettings()
    this.bridge = bridge
    bridge.start(this.activeSymbols())
    this.refreshAccountBalance().catch(() => {})
    this.scheduleReset()
    this.scheduleSweep()
    // Seed SIP volumes immediately, then refresh every 60 s during market hours
    this.refreshSipVolumes().catch(() => {})
    this.sipRefreshTimer = setInterval(() => { this.refreshSipVolumes().catch(() => {}) }, 60_000)
    // Liveness guard: reconnect if trade ticks go silent for > 90 s during market hours
    this.livenessTimer = setInterval(() => { this.checkFeedLiveness() }, 60_000)
  }

  stop(): void {
    this.bridge?.stop()
    this.scheduler.clear()
    if (this.sipRefreshTimer) { clearInterval(this.sipRefreshTimer); this.sipRefreshTimer = null }
    if (this.livenessTimer)   { clearInterval(this.livenessTimer);   this.livenessTimer   = null }
  }

  private async refreshAccountBalance(): Promise<void> {
    try {
      const account = await this.alpacaFetch('/v2/account')
      const equity  = parseFloat(account?.equity ?? '0')
      if (equity > 0) this.accountBalance = equity
    } catch { /* keep prior value on network failure */ }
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
  }

  get isPaused(): boolean { return this._paused }

  async reconnect(): Promise<{ connected: boolean; error?: string }> {
    this.bridge?.stop()
    this.bridge = null

    // Alpaca's free feed allows one WebSocket per account. Closing a socket does
    // not release its slot instantly, so opening a new connection immediately
    // races the release and fails with "406 connection limit exceeded". Wait a
    // few seconds for the prior slot to free before reconnecting.
    await new Promise((r) => setTimeout(r, 3_000))

    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) {
      this.setupRequired = true
      return { connected: false, error: 'Credentials not found — add ALPACA_API_KEY and ALPACA_API_SECRET to env.json at the project root, or enter them in the Connections panel.' }
    }

    this.setupRequired = false
    this.bridge = bridge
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

  private handleTick(tick: any): void {
    const sym = (tick.symbol as string).toUpperCase()
    if (!tick.price || tick.price <= 0) return

    // ── 1. Check for an open local-DB position on this symbol ─────────────
    const openPos = this.db.prepare(
      "SELECT * FROM positions WHERE symbol = ? AND status = 'open'",
    ).get(sym) as Position | undefined

    // ── 2. Stop / target monitoring — close local position if price crossed ─
    if (openPos) {
      const price   = tick.price as number
      const isLong  = openPos.direction === 'long'
      const stopHit   = isLong
        ? price <= (openPos.trail_stop ?? openPos.stop_level)
        : price >= (openPos.trail_stop ?? openPos.stop_level)
      const targetHit = isLong ? price >= openPos.target_level : price <= openPos.target_level

      if (stopHit || targetHit) {
        const reason = stopHit ? 'stop_hit' : 'target_hit'
        const now    = new Date().toISOString()
        const pnl    = isLong
          ? (price - openPos.entry_price) * openPos.quantity
          : (openPos.entry_price - price) * openPos.quantity
        const roundedPnl = Math.round(pnl * 100) / 100
        this.db.prepare(
          'UPDATE positions SET status = ?, close_price = ?, pnl = ?, closed_at = ? WHERE id = ?',
        ).run(reason, price, roundedPnl, now, openPos.id)
        this.riskEngine.decrementPositions()
        this.riskEngine.recordPnl(roundedPnl)
        if (roundedPnl >= 0) this.riskEngine.recordWin()
        else                  this.riskEngine.recordLoss()
        this.hub.emit({
          type: 'position_closed',
          data: { positionId: openPos.id, symbol: sym, reason, price, pnl: roundedPnl },
        })

        if (openPos.signal_id) {
          const sigRow = this.db.prepare('SELECT setup_type, regime FROM signals WHERE id = ?')
            .get(openPos.signal_id) as { setup_type: SetupType; regime: Regime } | undefined
          if (sigRow?.setup_type && sigRow?.regime) {
            this.scorecard.record({
              strategy:   sigRow.setup_type,
              symbol:     sym,
              regime:     sigRow.regime,
              pnl:        roundedPnl,
              entryPrice: openPos.entry_price,
              stopLevel:  openPos.stop_level,
            })
          }
        }

        // Fire-and-forget: place a market close order on Alpaca.
        // If Alpaca's bracket already closed it (422), the error is swallowed.
        this.closePositionOnAlpaca(sym).catch(() => {})
        return  // position handled — skip exit manager and scanner
      }

      // ── 2b. Exit manager: break-even, partial scale, chandelier trail, EOD ──
      const bars  = this.scanner.getBars(sym)
      const exitAction = checkPositionExit(openPos, price, bars)

      switch (exitAction.action) {
        case 'flatten': {
          // EOD flatten: close on Alpaca and mark locally — recording the
          // realized P&L at the flatten price so the journal/daily-risk see it.
          this.closePositionOnAlpaca(sym).catch(() => {})
          const flatPnl = Math.round(
            (isLong ? price - openPos.entry_price : openPos.entry_price - price) * openPos.quantity * 100,
          ) / 100
          this.db.prepare(
            "UPDATE positions SET status = 'force_closed', close_price = ?, pnl = ?, closed_at = ? WHERE id = ?",
          ).run(price, flatPnl, new Date().toISOString(), openPos.id)
          this.riskEngine.decrementPositions()
          this.riskEngine.recordPnl(flatPnl)
          if (flatPnl >= 0) this.riskEngine.recordWin()
          else              this.riskEngine.recordLoss()
          this.hub.emit({ type: 'position_eod_flat', data: { symbol: sym, reason: exitAction.reason, pnl: flatPnl } })
          if (openPos.signal_id) {
            const sigRow = this.db.prepare('SELECT setup_type, regime FROM signals WHERE id = ?')
              .get(openPos.signal_id) as { setup_type: SetupType; regime: Regime } | undefined
            if (sigRow?.setup_type && sigRow?.regime) {
              this.scorecard.record({
                strategy:   sigRow.setup_type,
                symbol:     sym,
                regime:     sigRow.regime,
                pnl:        flatPnl,
                entryPrice: openPos.entry_price,
                stopLevel:  openPos.stop_level,
              })
            }
          }
          break
        }

        case 'partial_scale': {
          const scaleQty = Math.max(1, Math.floor(openPos.quantity / 2))
          this.db.prepare(
            'UPDATE positions SET scaled = 1, trail_stop = ?, quantity = MAX(1, quantity - ?) WHERE id = ?',
          ).run(exitAction.newStop, scaleQty, openPos.id)
          if (this.bridge?.getCredentials()) {
            this.alpacaFetch('/v2/orders', {
              method: 'POST',
              body: {
                symbol:        sym,
                qty:           String(scaleQty),
                side:          openPos.direction === 'long' ? 'sell' : 'buy',
                type:          'market',
                time_in_force: 'day',
              },
            })
              .then(() => this.amendPositionStop(openPos, exitAction.newStop))
              .catch((e: any) => console.warn(`[flow-trade] partial scale failed for ${sym}:`, e?.message))
          }
          this.hub.emit({
            type: 'position_scaled',
            data: { symbol: sym, newStop: exitAction.newStop, reason: exitAction.reason },
          })
          break
        }

        case 'move_stop':
          if (this.bridge?.getCredentials()) {
            this.amendPositionStop(openPos, exitAction.newStop)
              .catch((e: any) => console.warn(`[flow-trade] stop amendment failed for ${sym}:`, e?.message))
          }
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

    // ── 3. No open position — run the scanner and emit any new signals ─────
    const openPositionSymbols = new Set<string>(
      (this.db.prepare("SELECT symbol FROM positions WHERE status = 'open'").all() as { symbol: string }[])
        .map((r) => r.symbol),
    )
    this.scanner.setOpenSymbols(openPositionSymbols)
    const signals = this.scanner.onTick(tick)
    if (signals.length === 0) return

    // §6.5 AI mode gates what happens to a fresh signal:
    //   off       → discard (bars keep accumulating so a later resume isn't cold)
    //   analyst   → record only
    //   approval  → record + queue for user approval
    //   autopilot → record + place bracket order immediately
    const mode = this.getAiMode()
    if (mode === 'off') return

    const minConv = this.getConvictionThreshold()
    for (const raw of signals) {
      const convScore = scoreSignal({
        closeConfirmed:     true,
        volumeOk:           true,
        htfBias:            getHTFBias(raw.symbol),
        direction:          raw.direction,
        riskReward:         raw.risk_reward,
        noOpposingHTFLevel: false,
      })

      if (convScore < minConv) {
        this.writeSignal(raw, 'below_threshold', convScore)
        this.hub.emit({ type: 'signal_below_threshold', data: { ...raw, status: 'below_threshold', conviction_score: convScore } })
        continue
      }

      const check  = this.riskEngine.canOpenSignal(this.accountBalance)
      const status = check.allowed ? 'active' : 'risk_blocked'
      this.writeSignal(raw, status, convScore)
      this.hub.emit({ type: check.allowed ? 'signal' : 'signal_blocked', data: { ...raw, status, conviction_score: convScore } })
      if (check.allowed) this.actOnSignal(raw, mode)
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
      riskPerTradePct: parseFloat(this.getSetting('risk_per_trade_pct',   '1')) / 100,
    })
  }

  private getConvictionThreshold(): number {
    return parseInt(this.getSetting('conviction_threshold', '4'), 10)
  }

  private getAiMode(): string {
    if (this.aiModeCache !== null) return this.aiModeCache
    const row = this.db.prepare("SELECT value FROM settings WHERE key = 'ai_mode'").get() as { value: string } | undefined
    this.aiModeCache = row?.value ?? 'analyst'
    return this.aiModeCache
  }

  /** Approval / autopilot acting on a fresh signal. Only actionable signals
   *  (R/R ≥ 2.0 — same floor the UI uses) ever reach an order or the queue. */
  private actOnSignal(raw: RawSignal, mode: string): void {
    if (mode !== 'approval' && mode !== 'autopilot') return
    if ((raw.risk_reward ?? 0) < 2.0) return

    const signal = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(raw.id) as Signal | undefined
    if (!signal || signal.status !== 'active') return

    if (mode === 'approval') {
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

    // Autopilot — check tier eligibility before placing; shadow = log only, no order.
    const regime    = raw.regime ?? this.regimeClassifier.getRegime()
    const entry     = this.scorecard.getEntryForSymbol(signal.setup_type as SetupType, signal.symbol, regime)
    const elig      = checkAutopilotEligibility(
      signal.setup_type as SetupType, signal.symbol, regime, entry,
      { dailyLossBlocked: false, consecLossBlocked: false },
    )
    if (elig.sizeMultiplier === 0) {
      console.log(`[flow-trade] autopilot ${elig.tier} ${signal.symbol} (${signal.setup_type}/${regime}): ${elig.reason}`)
      this.hub.emit({ type: 'autopilot_shadow', data: { symbol: signal.symbol, strategy: signal.setup_type, regime, reason: elig.reason } })
      return
    }
    let autopilotQty: number | null = null
    if (elig.sizeMultiplier < 1.0) {
      const convScore = signal.conviction_score ?? 4
      autopilotQty    = Math.max(1, Math.floor(this.riskEngine.convictionShares(convScore, signal.risk_reward) * elig.sizeMultiplier))
    }
    this.placeSignalBracket(signal, autopilotQty)
      .then((r) => console.log(`[flow-trade] autopilot ${elig.tier}: placed ${r.qty} sh ${signal.direction} ${signal.symbol}`))
      .catch((e: any) => {
        console.warn(`[flow-trade] autopilot order for ${signal.symbol} failed:`, e?.message)
        this.hub.emit({ type: 'autopilot_blocked', data: { symbol: signal.symbol, reason: String(e?.message ?? 'order failed') } })
      })
  }

  /** Shared execution core: live-count sync → risk gate → bracket order →
   *  local position insert. Used by the orders route, approval-queue approve,
   *  and autopilot. Throws on failure (err.riskBlocked = true for gate vetoes). */
  private async placeSignalBracket(signal: Signal, qty?: number | null): Promise<{
    orderId: string
    positionId: string
    symbol: string
    qty: number
    entryPrice: number
    stopLevel: number
    targetLevel: number
  }> {
    // Reconcile cached position count with live Alpaca before the risk gate.
    // Bracket auto-closes can miss the daemon's tick handler, leaving the counter
    // stale (too high) and falsely blocking new entries.
    try {
      const livePositions = await this.alpacaFetch('/v2/positions')
      if (Array.isArray(livePositions)) this.riskEngine.syncPositionCount(livePositions.length)
    } catch { /* fail-open: use cached count if Alpaca unreachable */ }

    const check = this.riskEngine.canOpenSignal(this.accountBalance)
    if (!check.allowed) {
      const err = new Error(check.reason) as Error & { riskBlocked?: boolean }
      err.riskBlocked = true
      throw err
    }

    const entryMid   = (signal.entry_zone_low + signal.entry_zone_high) / 2
    const entryPrice = entryMid.toFixed(2)
    // Conviction-based sizing (5–20 shares) when the AI places automatically.
    // User-supplied qty overrides (e.g. from the approval-queue picker).
    const convScore  = signal.conviction_score ?? 4
    const shares = (qty != null && qty >= 1)
      ? Math.max(1, Math.floor(Number(qty)))
      : this.riskEngine.convictionShares(convScore, signal.risk_reward)
    const isLong = signal.direction === 'long'

    const order = await this.alpacaFetch('/v2/orders', {
      method: 'POST',
      body: {
        symbol:        signal.symbol,
        qty:           String(shares),
        side:          isLong ? 'buy' : 'sell',
        type:          'limit',
        time_in_force: 'day',
        limit_price:   entryPrice,
        order_class:   'bracket',
        stop_loss:     { stop_price:  signal.stop_level.toFixed(2) },
        take_profit:   { limit_price: signal.target_level.toFixed(2) },
      },
    })

    const posId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    this.db.prepare(`
      INSERT INTO positions
        (id, signal_id, symbol, direction, entry_price, stop_level, target_level, quantity, status, opened_at, alpaca_order_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
    `).run(
      posId, signal.id, signal.symbol, signal.direction,
      parseFloat(entryPrice), signal.stop_level, signal.target_level,
      shares, new Date().toISOString(), order.id ?? null,
    )

    this.riskEngine.incrementPositions()
    this.hub.emit({ type: 'position_opened', data: { symbol: signal.symbol, direction: signal.direction, qty: shares } })

    return {
      orderId:     order.id,
      positionId:  posId,
      symbol:      signal.symbol,
      qty:         shares,
      entryPrice:  parseFloat(entryPrice),
      stopLevel:   signal.stop_level,
      targetLevel: signal.target_level,
    }
  }

  /** Locate the stop-loss leg of a bracket order and amend its stop price.
   *  No-op if the order ID is missing, the leg can't be found, or the leg
   *  is already filled / cancelled. */
  private async amendPositionStop(position: Position, newStop: number): Promise<void> {
    if (!position.alpaca_order_id) return
    let parentOrder: any
    try {
      parentOrder = await this.alpacaFetch(`/v2/orders/${position.alpaca_order_id}`)
    } catch {
      return
    }
    const legs: any[] = Array.isArray(parentOrder?.legs) ? parentOrder.legs : []
    const stopLeg = legs.find((l: any) => l.type === 'stop' || l.type === 'stop_limit')
    if (!stopLeg?.id) return
    try {
      await this.alpacaFetch(`/v2/orders/${stopLeg.id}`, {
        method: 'PATCH',
        body: { stop_price: newStop.toFixed(2) },
      })
    } catch (e: any) {
      console.warn(`[flow-trade] stop leg PATCH failed (${stopLeg.id}):`, e?.message)
    }
  }

  /** ET calendar date (YYYY-MM-DD) for an ISO timestamp. */
  private etDate(iso: string): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(iso))
  }

  /** Fetch the account's full fill history (ascending) up to `untilIso` and
   *  annotate every fill via a FIFO lot engine: buys cover short lots first
   *  (remainder opens long), sells close long lots first (remainder opens
   *  short). Closing fills carry realized P&L against their true entry lots. */
  private async annotatedFills(untilIso: string): Promise<Array<{
    time: string; symbol: string; action: string; qty: number; price: number; realized: number | null
  }>> {
    const fills: any[] = []
    let pageToken: string | null = null
    for (let i = 0; i < 50; i++) {
      const qs = `activity_types=FILL&after=${encodeURIComponent('2020-01-01T00:00:00Z')}` +
                 `&until=${encodeURIComponent(untilIso)}&direction=asc&page_size=100` +
                 (pageToken ? `&page_token=${pageToken}` : '')
      const page = await this.alpacaFetch(`/v2/account/activities?${qs}`)
      if (!Array.isArray(page) || page.length === 0) break
      fills.push(...page)
      if (page.length < 100) break
      pageToken = page.at(-1).id
    }

    const longs:  Record<string, { qty: number; price: number }[]> = {}
    const shorts: Record<string, { qty: number; price: number }[]> = {}
    const out: Array<{ time: string; symbol: string; action: string; qty: number; price: number; realized: number | null }> = []

    for (const f of fills) {
      const sym   = f.symbol as string
      const qty   = parseFloat(f.qty)
      const price = parseFloat(f.price)
      if (!sym || !qty || !price) continue

      const isBuy     = f.side === 'buy'
      const closeBook = isBuy ? (shorts[sym] ??= []) : (longs[sym] ??= [])
      const openBook  = isBuy ? (longs[sym]  ??= []) : (shorts[sym] ??= [])

      let remaining = qty
      let realized  = 0
      let closedQty = 0
      while (remaining > 1e-9 && closeBook.length > 0) {
        const lot  = closeBook[0]!
        const take = Math.min(lot.qty, remaining)
        realized  += (isBuy ? lot.price - price : price - lot.price) * take
        lot.qty   -= take
        remaining -= take
        closedQty += take
        if (lot.qty <= 1e-9) closeBook.shift()
      }
      if (remaining > 1e-9) openBook.push({ qty: remaining, price })

      const action = isBuy
        ? (closedQty > 0 ? 'COVER SHORT' : 'BUY LONG')
        : (closedQty > 0 ? 'SELL LONG' : 'SELL SHORT')
      out.push({
        time: f.transaction_time, symbol: sym, action, qty, price,
        realized: closedQty > 0 ? Math.round(realized * 100) / 100 : null,
      })
    }
    return out
  }

  /** Map an order failure to an HTTP status + readable message.
   *  Parses nested Alpaca JSON instead of leaking raw response text. */
  private shapeOrderError(e: any, symbol: string): { code: number; error: string } {
    const raw = String(e?.message ?? '')
    if (e?.riskBlocked) return { code: 400, error: raw }
    const bodyMatch = raw.match(/Alpaca API \d+:\s*(\{[\s\S]*\})/)
    if (bodyMatch) {
      try {
        const body = JSON.parse(bodyMatch[1]!)
        if (body.code === 42210000) {
          return { code: 400, error: `${symbol} cannot be sold short on Alpaca paper trading. Skip this signal or wait for a long setup.` }
        }
        if (body.message) return { code: 400, error: body.message }
      } catch { /* fall through to raw */ }
    }
    return { code: 502, error: raw || 'Order failed' }
  }

  /** Close an Alpaca position via a market order.  Safe to call even if the
   *  position was already closed by a bracket order — Alpaca returns 404/422
   *  in that case and we swallow it.  Never throws.
   *
   *  cancel_orders=true: tells Alpaca to cancel any bracket / stop-loss orders
   *  that are holding the position (qty_available = 0) before liquidating.
   *  Without this flag, Alpaca returns 422 and the position silently stays open. */
  private async closePositionOnAlpaca(symbol: string): Promise<void> {
    if (!this.bridge?.getCredentials()) return
    try {
      await this.alpacaFetch(`/v2/positions/${symbol}?cancel_orders=true`, { method: 'DELETE' })
    } catch (e: any) {
      // 404 / 422 = position already gone — expected when bracket order fired first.
      // Any other error (network, 5xx) is transient; log and continue.
      const msg = String(e?.message ?? '')
      if (!/Alpaca API 4\d\d/.test(msg)) {
        console.warn(`[flow-trade] closePositionOnAlpaca(${symbol}) failed:`, msg)
      }
    }
  }

  private writeSignal(raw: RawSignal, status: string, score?: number): void {
    const convScore = score ?? scoreSignal({
      closeConfirmed:     true,
      volumeOk:           true,
      htfBias:            getHTFBias(raw.symbol),
      direction:          raw.direction,
      riskReward:         raw.risk_reward,
      noOpposingHTFLevel: false,
    })
    this.db.prepare(`
      INSERT OR IGNORE INTO signals
        (id, symbol, setup_type, direction, trigger_price, trigger_volume,
         entry_zone_low, entry_zone_high, stop_level, target_level,
         risk_reward, rationale, status, fired_at, expires_at, conviction_score)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      raw.id, raw.symbol, raw.setup_type, raw.direction,
      raw.trigger_price, raw.trigger_volume,
      raw.entry_zone_low, raw.entry_zone_high,
      raw.stop_level, raw.target_level,
      raw.risk_reward, raw.rationale,
      status, raw.fired_at, raw.expires_at, convScore,
    )
  }

  /** Reconnect the feed if no trade ticks have arrived for 90 s during market hours.
   *  Prevents the zombie-socket scenario where feedConnected=true but no data flows. */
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

  private async dailyReset(): Promise<void> {
    await this.refreshAccountBalance().catch(() => {})
    const now  = new Date().toISOString()
    const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]

    // Attempt to price lingering positions using previous day's close (prevDailyBar.c).
    // Market is about to open at reset time, so latestTrade / minuteBar may not exist yet.
    const prices: Record<string, number> = {}
    if (open.length > 0) {
      try {
        const syms  = [...new Set(open.map((p) => p.symbol))].join(',')
        const snaps = await this.alpacaFetch(
          `/v2/stocks/snapshots?symbols=${syms}`,
          { base: 'https://data.alpaca.markets' },
        )
        for (const pos of open) {
          const s  = snaps?.[pos.symbol]
          const px = s?.prevDailyBar?.c ?? s?.dailyBar?.c ?? s?.latestTrade?.p
          if (px != null) prices[pos.symbol] = px
        }
      } catch (e: any) {
        console.warn('[flow-trade] dailyReset snapshot failed:', e?.message)
      }
    }

    for (const pos of open) {
      const px     = prices[pos.symbol] ?? null
      const isLong = pos.direction === 'long'
      const pnl    = px != null
        ? Math.round((isLong ? px - pos.entry_price : pos.entry_price - px) * pos.quantity * 100) / 100
        : null
      this.db.prepare(
        "UPDATE positions SET status = 'force_closed', close_price = ?, pnl = ?, closed_at = ? WHERE id = ?",
      ).run(px ?? null, pnl, now, pos.id)
      this.riskEngine.decrementPositions()
      if (pnl != null) {
        this.riskEngine.recordPnl(pnl)
        if (pnl >= 0) this.riskEngine.recordWin()
        else          this.riskEngine.recordLoss()
      }
    }
    if (open.length > 0) this.hub.emit({ type: 'positions_reset', data: { count: open.length } })

    this.riskEngine.dailyReset()
    this.scanner.dailyReset()
    this.hub.emit({ type: 'risk_unblocked' })
    this.bridge?.updateSymbols(this.activeSymbols())
    this.scheduleReset()
    this.scheduleSweep()
  }

  private async eodSweep(): Promise<void> {
    const now  = new Date().toISOString()
    const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]
    if (open.length === 0) return

    // Price the closes so realized P&L lands in the journal and daily-risk.
    // One batched snapshot call; positions without a price still close (pnl null).
    const prices: Record<string, number> = {}
    try {
      const syms  = [...new Set(open.map((p) => p.symbol))].join(',')
      const snaps = await this.alpacaFetch(
        `/v2/stocks/snapshots?symbols=${syms}`,
        { base: 'https://data.alpaca.markets' },
      )
      for (const p of open) {
        const s  = snaps?.[p.symbol]
        const px = s?.latestTrade?.p ?? s?.latestQuote?.ap ?? s?.minuteBar?.c ?? s?.dailyBar?.c ?? s?.prevDailyBar?.c
        if (px != null) prices[p.symbol] = px
      }
    } catch (e: any) {
      console.warn('[flow-trade] eodSweep snapshot failed:', e?.message)
    }

    for (const pos of open) {
      const px     = prices[pos.symbol]
      const isLong = pos.direction === 'long'
      const pnl    = px != null
        ? Math.round((isLong ? px - pos.entry_price : pos.entry_price - px) * pos.quantity * 100) / 100
        : null
      this.db.prepare(
        "UPDATE positions SET status = 'force_closed', close_price = ?, pnl = ?, closed_at = ? WHERE id = ?",
      ).run(px ?? null, pnl, now, pos.id)
      this.riskEngine.decrementPositions()
      if (pnl != null) {
        this.riskEngine.recordPnl(pnl)
        if (pnl >= 0) this.riskEngine.recordWin()
        else          this.riskEngine.recordLoss()
      }
    }
    this.hub.emit({ type: 'market_close_sweep', data: { count: open.length } })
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
    } catch (e: any) {
      console.warn('[flow-trade] SIP volume refresh failed:', e?.message)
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

      // ── Validate ticker via Alpaca (when credentials are available) ────────
      // GET /v2/assets/{symbol} returns the asset record if valid, 4xx if not.
      // This catches wrong tickers the AI model may have hallucinated.
      let assetName: string | null = null
      if (this.bridge?.getCredentials()) {
        try {
          const asset = await this.alpacaFetch(`/v2/assets/${sym}`)
          assetName = (asset?.name as string) ?? null
        } catch (e: any) {
          // Any 4xx from Alpaca means the symbol is not a real tradable asset.
          const statusMatch = String(e?.message ?? '').match(/Alpaca API (\d+):/)
          const httpStatus  = statusMatch?.[1] ? parseInt(statusMatch[1], 10) : 0
          if (httpStatus >= 400 && httpStatus < 500) {
            return reply.code(400).send({
              error: `"${sym}" is not a recognised exchange ticker. ` +
                     `Check the exact symbol — e.g. "RKLB" for Rocket Lab, "NKE" for Nike.`,
            })
          }
          // Network / 5xx — don't block the user, fall through without a name
        }
      }

      this.db.prepare(
        'INSERT INTO watchlist (symbol, name, pinned, active, added_at) VALUES (?, ?, 0, 1, ?) ' +
        'ON CONFLICT(symbol) DO UPDATE SET active = 1, name = COALESCE(EXCLUDED.name, name)',
      ).run(sym, assetName, new Date().toISOString())
      this.bridge?.updateSymbols(this.activeSymbols())
      return reply.code(201).send({ symbol: sym, name: assetName })
    })

    app.delete('/flow-trade/watchlist/:symbol', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbol } = req.params as { symbol: string }
      this.db.prepare('UPDATE watchlist SET active = 0 WHERE symbol = ?').run(symbol.toUpperCase())
      // Update the bridge immediately so the Alpaca stream stops sending ticks for this symbol.
      this.bridge?.updateSymbols(this.activeSymbols())
      return reply.code(204).send()
    })

    // ── Enrich missing names via Alpaca (called on panel mount) ─────────────
    // Only patches rows that have name = NULL so it's cheap / idempotent.
    app.post('/flow-trade/watchlist/enrich-names', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (!this.bridge?.getCredentials()) return reply.code(204).send()   // no creds — nothing to do

      const rows = this.db.prepare(
        'SELECT symbol FROM watchlist WHERE active = 1 AND (name IS NULL OR name = "")',
      ).all() as { symbol: string }[]

      let enriched = 0
      for (const { symbol } of rows) {
        try {
          const asset = await this.alpacaFetch(`/v2/assets/${symbol}`)  // eslint-disable-line no-await-in-loop
          const name = (asset?.name as string) ?? null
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

    app.get('/flow-trade/signals', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.db.prepare('SELECT * FROM signals ORDER BY fired_at DESC LIMIT 50').all()
    })

    app.get('/flow-trade/positions', (req, reply) => {
      if (!requireAuth(req, reply)) return
      // Return all positions — open ones for active tracking, closed ones for journal.
      // Previous day filter was dropping all historical closed trades from the journal.
      return this.db.prepare(
        'SELECT * FROM positions ORDER BY opened_at DESC LIMIT 500',
      ).all()
    })

    app.get('/flow-trade/scorecard', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.scorecard.getAllEntries()
    })

    app.get('/flow-trade/alpaca/positions', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try { return await this.alpacaFetch('/v2/positions') }
      catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // User-initiated close from the TargetHitModal or RiskDashboard.
    // Closes the position on Alpaca and updates the local DB.
    app.delete('/flow-trade/alpaca/positions/:symbol', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      const { symbol } = req.params as { symbol: string }
      const sym = symbol.toUpperCase()

      // Best-effort: get current price from Alpaca before sending the close order
      let closePrice: number | null = null
      try {
        const alpacaPos = await this.alpacaFetch(`/v2/positions/${sym}`)
        closePrice = parseFloat(alpacaPos?.current_price ?? '') || null
      } catch { /* position may not be in Alpaca (e.g. bracket already closed it) */ }

      // Close on Alpaca — safe, swallows 404/422
      await this.closePositionOnAlpaca(sym)

      // Update local DB if we have an open position record
      const openPos = this.db.prepare(
        "SELECT * FROM positions WHERE symbol = ? AND status = 'open'",
      ).get(sym) as Position | undefined

      if (openPos) {
        const now = new Date().toISOString()
        const pnl = closePrice !== null
          ? (openPos.direction === 'long'
              ? (closePrice - openPos.entry_price) * openPos.quantity
              : (openPos.entry_price - closePrice) * openPos.quantity)
          : null
        const roundedPnl = pnl !== null ? Math.round(pnl * 100) / 100 : null
        this.db.prepare(
          'UPDATE positions SET status = ?, close_price = ?, pnl = ?, closed_at = ? WHERE id = ?',
        ).run('user_closed', closePrice, roundedPnl, now, openPos.id)
        this.riskEngine.decrementPositions()
        this.hub.emit({
          type: 'position_closed',
          data: { positionId: openPos.id, symbol: sym, reason: 'user_closed', price: closePrice, pnl: roundedPnl },
        })
      }

      return reply.code(204).send()
    })

    app.get('/flow-trade/alpaca/account', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try { return await this.alpacaFetch('/v2/account') }
      catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    app.get('/flow-trade/alpaca/orders', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try { return await this.alpacaFetch('/v2/orders?status=open&limit=50') }
      catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Asset names — batch fetch from Alpaca assets endpoint ────────────
    const assetNameCache = new Map<string, string>()
    app.get('/flow-trade/asset-names', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      const { symbols } = req.query as { symbols?: string }
      if (!symbols) return reply.code(400).send({ error: 'symbols required' })
      const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 50)
      if (cleaned.length === 0) return reply.send({})

      const out: Record<string, string> = {}
      const missing = cleaned.filter(s => !assetNameCache.has(s))

      await Promise.allSettled(
        missing.map(sym =>
          this.alpacaFetch(`/v2/assets/${sym}`)
            .then((a: any) => { if (a?.name) assetNameCache.set(sym, a.name) })
            .catch(() => {})
        )
      )

      for (const sym of cleaned) {
        const name = assetNameCache.get(sym)
        if (name) out[sym] = name
      }
      return reply.send(out)
    })

    app.delete('/flow-trade/alpaca/orders/:orderId', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      const { orderId } = req.params as { orderId: string }
      try {
        await this.alpacaFetch(`/v2/orders/${orderId}`, { method: 'DELETE' })
        return reply.code(204).send()
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    app.get('/flow-trade/alpaca/bars/:symbol', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })
      try {
        const { symbol } = req.params as { symbol: string }
        const { timeframe = '5Min' } = req.query as { timeframe?: string }
        const nyDate = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
        const start  = encodeURIComponent(`${nyDate}T00:00:00-04:00`)
        return await this.alpacaFetch(
          `/v2/stocks/${symbol.toUpperCase()}/bars?timeframe=${timeframe}&start=${start}&limit=100&feed=iex`,
          { base: 'https://data.alpaca.markets' },
        )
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
          `/v2/stocks/snapshots?symbols=${cleaned.join(',')}&feed=iex`,
          { base: 'https://data.alpaca.markets' },
        )
        const out: Record<string, { price: number; changePct: number }> = {}
        for (const sym of cleaned) {
          const snap = data?.[sym]
          const last = snap?.latestTrade?.p ?? snap?.minuteBar?.c
          const prev = snap?.prevDailyBar?.c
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

    // ── Massive (Polygon.io) API key ──────────────────────────────────────
    app.post('/flow-trade/settings/massive-key', (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { key } = (req.body ?? {}) as { key?: string }
      if (!key || typeof key !== 'string' || key.trim().length < 4)
        return reply.code(400).send({ error: 'key is required' })
      this.db.prepare(
        "INSERT INTO settings (key, value) VALUES ('massive_api_key', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(key.trim())
      return { ok: true }
    })

    // ── Settings (AI mode + numeric thresholds) ───────────────────────────
    app.get('/flow-trade/settings', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return {
        ai_mode:              this.getAiMode(),
        conviction_threshold: parseInt(this.getSetting('conviction_threshold',  '4'),  10),
        risk_per_trade_pct:   parseFloat(this.getSetting('risk_per_trade_pct',  '1')),
        max_open_positions:   parseInt(this.getSetting('max_open_positions',    '3'),  10),
        daily_loss_limit_pct: parseFloat(this.getSetting('daily_loss_limit_pct','2')),
        scan_cadence_min:     parseInt(this.getSetting('scan_cadence_min',      '5'),  10),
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

      const numericBounds: Record<string, [number, number]> = {
        conviction_threshold:  [1,   5 ],
        risk_per_trade_pct:    [0.1, 5 ],
        max_open_positions:    [1,   10],
        daily_loss_limit_pct:  [0.1, 10],
        scan_cadence_min:      [1,   60],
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

    app.post('/flow-trade/approval-queue/:id/approve', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })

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
        const result = await this.placeSignalBracket(signal, qty)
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

    // ── Day audit — chronological fill ledger straight from Alpaca's books ──
    // Every fill on the requested day, FIFO-paired against its true entry
    // lots (full account history), realized P&L per closing fill.
    app.get('/flow-trade/day-audit', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })

      const { date } = req.query as { date?: string }
      const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : getTradeDateNY()
      const until = new Date(new Date(`${day}T00:00:00-04:00`).getTime() + 30 * 3_600_000).toISOString()

      try {
        const all  = await this.annotatedFills(until)
        const rows = all.filter(r => this.etDate(r.time) === day)
        const totalRealized = Math.round(rows.reduce((s, r) => s + (r.realized ?? 0), 0) * 100) / 100
        return { date: day, rows, totalRealized }
      } catch (e: any) {
        return reply.code(502).send({ error: e.message })
      }
    })

    // ── Month audit — per-day realized P&L from the same fill ledger ─────
    // Drives the journal calendar so its cells match the day receipts
    // by construction (one source of truth: Alpaca fills).
    app.get('/flow-trade/month-audit', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })

      const { month } = req.query as { month?: string }
      const m = month && /^\d{4}-\d{2}$/.test(month) ? month : getTradeDateNY().slice(0, 7)
      const [y, mo] = m.split('-').map(Number)
      const until = new Date(Date.UTC(y!, mo!, 2)).toISOString()

      try {
        const all = await this.annotatedFills(until)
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
        return { month: m, days }
      } catch (e: any) {
        return reply.code(502).send({ error: e.message })
      }
    })

    // ── Polygon.io price quotes (fallback for Yahoo Finance) ─────────────
    app.get('/flow-trade/quotes/polygon', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbols } = req.query as { symbols?: string }
      if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
      const keyRow = this.db.prepare("SELECT value FROM settings WHERE key = 'massive_api_key'").get() as { value: string } | undefined
      if (!keyRow?.value) return reply.code(503).send({ error: 'Massive (Polygon.io) API key not configured' })
      const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 40)
      if (cleaned.length === 0) return reply.send({})
      try {
        const url = `https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers?tickers=${cleaned.join(',')}&apiKey=${keyRow.value}`
        const res = await fetch(url, { signal: AbortSignal.timeout(5_000) })
        if (!res.ok) return reply.code(502).send({ error: `Polygon API returned ${res.status}` })
        const data = await res.json() as any
        const out: Record<string, { price: number; source: string }> = {}
        for (const t of data?.tickers ?? []) {
          const price = t.lastTrade?.p ?? t.day?.c ?? t.prevDay?.c
          if (t.ticker && price != null) out[t.ticker] = { price, source: 'polygon' }
        }
        return reply.send(out)
      } catch (e: any) { return reply.code(502).send({ error: e.message }) }
    })

    // ── Place a bracket order from a signal ───────────────────────────────
    app.post('/flow-trade/orders', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })

      const { signalId, qty } = (req.body ?? {}) as { signalId?: string; qty?: number }
      if (!signalId) return reply.code(400).send({ error: 'signalId required' })

      const signal = this.db.prepare('SELECT * FROM signals WHERE id = ?').get(signalId) as Signal | undefined
      if (!signal) return reply.code(404).send({ error: 'Signal not found' })
      if (signal.status !== 'active') return reply.code(400).send({ error: 'Signal is no longer active' })

      try {
        const result = await this.placeSignalBracket(signal, qty)
        return reply.code(201).send(result)
      } catch (e: any) {
        const { code, error } = this.shapeOrderError(e, signal.symbol)
        return reply.code(code).send({ error })
      }
    })

    // ── Manual bracket order (no signal required) ────────────────────────────
    app.post('/flow-trade/manual-order', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      if (this.setupRequired) return reply.code(503).send({ error: 'Alpaca not configured' })

      const { symbol, direction, qty = 1, stopPct = 1.5, targetPct = 3.0 } =
        (req.body ?? {}) as { symbol?: string; direction?: string; qty?: number; stopPct?: number; targetPct?: number }

      if (!symbol)    return reply.code(400).send({ error: 'symbol required' })
      if (!direction || !['long', 'short'].includes(direction))
        return reply.code(400).send({ error: 'direction must be "long" or "short"' })

      // Same reconciliation as the signal-based route — sync live count first.
      try {
        const livePositions = await this.alpacaFetch('/v2/positions')
        if (Array.isArray(livePositions)) this.riskEngine.syncPositionCount(livePositions.length)
      } catch { /* fail-open */ }

      const check = this.riskEngine.canOpenSignal(this.accountBalance)
      if (!check.allowed) return reply.code(400).send({ error: check.reason })

      const sym = symbol.toUpperCase()
      const shares = Math.max(1, Math.floor(Number(qty) || 1))
      const isLong = direction === 'long'

      try {
        // Get current price from Alpaca snapshot
        const snaps = await this.alpacaFetch(
          `/v2/stocks/snapshots?symbols=${sym}&feed=iex`,
          { base: 'https://data.alpaca.markets' },
        )
        const snap  = snaps?.[sym]
        const price = snap?.latestTrade?.p ?? snap?.minuteBar?.c ?? snap?.dailyBar?.c
        if (!price) return reply.code(502).send({ error: `No price available for ${sym}` })

        const sp  = Number(stopPct)   || 1.5
        const tp  = Number(targetPct) || 3.0
        const stop_level   = isLong ? +(price * (1 - sp  / 100)).toFixed(2) : +(price * (1 + sp  / 100)).toFixed(2)
        const target_level = isLong ? +(price * (1 + tp  / 100)).toFixed(2) : +(price * (1 - tp  / 100)).toFixed(2)

        const orderBody = {
          symbol:        sym,
          qty:           String(shares),
          side:          isLong ? 'buy' : 'sell',
          type:          'market',
          time_in_force: 'day',
          order_class:   'bracket',
          stop_loss:     { stop_price:  stop_level.toFixed(2) },
          take_profit:   { limit_price: target_level.toFixed(2) },
        }

        const order = await this.alpacaFetch('/v2/orders', { method: 'POST', body: orderBody })

        const posId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        this.db.prepare(`
          INSERT INTO positions
            (id, signal_id, symbol, direction, entry_price, stop_level, target_level, quantity, status, opened_at)
          VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'open', ?)
        `).run(posId, sym, direction, price, stop_level, target_level, shares, new Date().toISOString())

        this.riskEngine.incrementPositions()
        this.hub.emit({ type: 'position_opened', data: { symbol: sym, direction, qty: shares } })

        return reply.code(201).send({
          orderId:     order.id,
          positionId:  posId,
          symbol:      sym,
          qty:         shares,
          entryPrice:  price,
          stopLevel:   stop_level,
          targetLevel: target_level,
        })
      } catch (e: any) {
        return reply.code(502).send({ error: e.message })
      }
    })

    app.get('/flow-trade/daily-risk', (req, reply) => {
      if (!requireAuth(req, reply)) return
      return this.riskEngine.getDailyRisk()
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
