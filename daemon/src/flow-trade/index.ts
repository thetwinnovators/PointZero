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
import type { RawSignal, Signal, Position } from './types.js'
export class FlowTradeModule {
  private readonly db:          Database.Database
  private readonly hub:         SseHub
  private readonly scheduler:   Scheduler
  private readonly scanner:     Scanner
  private readonly riskEngine:  RiskEngine
  private bridge:               AlpacaBridge | null = null
  private setupRequired = false
  private accountBalance = 100_000
  private _paused = false

  constructor(dbPath: string) {
    this.db         = openFlowTradeDb(dbPath)
    this.hub        = new SseHub()
    this.scheduler  = new Scheduler()
    this.scanner    = new Scanner()
    this.riskEngine = new RiskEngine(this.db)
  }

  async start(): Promise<void> {
    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) { this.setupRequired = true; return }

    this.bridge = bridge
    bridge.start(this.activeSymbols())
    this.scheduleReset()
    this.scheduleSweep()
  }

  stop(): void {
    this.bridge?.stop()
    this.scheduler.clear()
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

    const bridge = new AlpacaBridge(this.hub, (tick) => this.handleTick(tick))
    const ok     = await bridge.loadCredentials()
    if (!ok) {
      this.setupRequired = true
      return { connected: false, error: 'Credentials not found or invalid at ~/.flowagent/alpaca-paper.json' }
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
    return (this.db.prepare('SELECT symbol FROM watchlist WHERE active = 1').all() as { symbol: string }[])
      .map((r) => r.symbol)
  }

  private handleTick(tick: any): void {
    const sym = (tick.symbol as string).toUpperCase()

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

        // Fire-and-forget: place a market close order on Alpaca.
        // If Alpaca's bracket already closed it (422), the error is swallowed.
        this.closePositionOnAlpaca(sym).catch(() => {})
        return  // position handled — skip exit manager and scanner
      }

      // ── 2b. Exit manager: break-even, partial scale, chandelier trail, EOD ──
      const bars  = this.scanner.getBars(sym)
      const exitAction = checkPositionExit(openPos, price, bars)

      switch (exitAction.action) {
        case 'flatten':
          // EOD flatten: close on Alpaca and mark locally
          this.closePositionOnAlpaca(sym).catch(() => {})
          this.db.prepare(
            "UPDATE positions SET status = 'force_closed', closed_at = ? WHERE id = ?",
          ).run(new Date().toISOString(), openPos.id)
          this.riskEngine.decrementPositions()
          this.hub.emit({ type: 'position_eod_flat', data: { symbol: sym, reason: exitAction.reason } })
          break

        case 'partial_scale':
          // Mark scaled, move stop to break-even in local DB
          // Alpaca stop amendment requires order-ID tracking (deferred).
          this.db.prepare(
            'UPDATE positions SET scaled = 1, trail_stop = ? WHERE id = ?',
          ).run(exitAction.newStop, openPos.id)
          this.hub.emit({
            type: 'position_scaled',
            data: { symbol: sym, newStop: exitAction.newStop, reason: exitAction.reason },
          })
          break

        case 'move_stop':
          // Advance trailing stop in local DB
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
    const signals = this.scanner.onTick(tick)
    for (const raw of signals) {
      const check  = this.riskEngine.canOpenSignal(this.accountBalance)
      const status = check.allowed ? 'active' : 'risk_blocked'
      this.writeSignal(raw, status)
      this.hub.emit({ type: check.allowed ? 'signal' : 'signal_blocked', data: { ...raw, status } })
    }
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

  private writeSignal(raw: RawSignal, status: string): void {
    const convScore = scoreSignal({
      closeConfirmed:     true,                   // scanner is bar-close gated
      volumeOk:           true,                   // rules already gate on volume threshold
      htfBias:            getHTFBias(raw.symbol), // 'neutral' until 1H/Daily bars integrated
      direction:          raw.direction,
      riskReward:         raw.risk_reward,
      noOpposingHTFLevel: false,                  // conservative — score 5 requires this + rr≥3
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

  private scheduleReset(): void {
    this.scheduler.scheduleReset(getNextResetMs(), () => this.dailyReset())
  }

  private scheduleSweep(): void {
    this.scheduler.scheduleSweep(getNextSweepMs(), () => this.eodSweep())
  }

  private dailyReset(): void {
    const now = new Date().toISOString()
    const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]
    for (const pos of open) {
      this.db.prepare("UPDATE positions SET status = 'force_closed', closed_at = ? WHERE id = ?").run(now, pos.id)
      this.riskEngine.decrementPositions()
    }
    if (open.length > 0) this.hub.emit({ type: 'positions_reset', data: { count: open.length } })

    this.riskEngine.dailyReset()
    this.scanner.dailyReset()
    this.hub.emit({ type: 'risk_unblocked' })
    this.bridge?.updateSymbols(this.activeSymbols())
    this.scheduleReset()
    this.scheduleSweep()
  }

  private eodSweep(): void {
    const now  = new Date().toISOString()
    const open = this.db.prepare("SELECT * FROM positions WHERE status = 'open'").all() as Position[]
    for (const pos of open) {
      this.db.prepare("UPDATE positions SET status = 'force_closed', closed_at = ? WHERE id = ?").run(now, pos.id)
      this.riskEngine.decrementPositions()
    }
    if (open.length > 0) this.hub.emit({ type: 'market_close_sweep', data: { count: open.length } })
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
      return {
        setupRequired:  this.setupRequired,
        feedConnected:  !!this.bridge && !this.setupRequired,
        marketOpen:     isMarketOpen(),
        riskBlocked:    this.riskEngine.getDailyRisk().blocked === 1,
        tradeDate:      getTradeDateNY(),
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
        const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 30)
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
        const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 30)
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

    // ── Polygon.io price quotes (fallback for Yahoo Finance) ─────────────
    app.get('/flow-trade/quotes/polygon', async (req, reply) => {
      if (!requireAuth(req, reply)) return
      const { symbols } = req.query as { symbols?: string }
      if (!symbols) return reply.code(400).send({ error: 'symbols required (comma-separated)' })
      const keyRow = this.db.prepare("SELECT value FROM settings WHERE key = 'massive_api_key'").get() as { value: string } | undefined
      if (!keyRow?.value) return reply.code(503).send({ error: 'Massive (Polygon.io) API key not configured' })
      const cleaned = symbols.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean).slice(0, 30)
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

      // Reconcile cached position count with live Alpaca before the risk gate.
      // Bracket auto-closes can miss the daemon's tick handler, leaving the counter
      // stale (too high) and falsely blocking new entries.
      try {
        const livePositions = await this.alpacaFetch('/v2/positions')
        if (Array.isArray(livePositions)) this.riskEngine.syncPositionCount(livePositions.length)
      } catch { /* fail-open: use cached count if Alpaca unreachable */ }

      const check = this.riskEngine.canOpenSignal(this.accountBalance)
      if (!check.allowed) return reply.code(400).send({ error: check.reason })

      const entryMid   = (signal.entry_zone_low + signal.entry_zone_high) / 2
      const entryPrice = entryMid.toFixed(2)
      // Conviction-based sizing (5–20 shares) when AI places automatically.
      // User-supplied qty overrides (e.g. from the approval-queue slider).
      const convScore  = signal.conviction_score ?? 4
      const shares = (qty != null && qty >= 1)
        ? Math.max(1, Math.floor(Number(qty)))
        : this.riskEngine.convictionShares(convScore, signal.risk_reward)
      const isLong     = signal.direction === 'long'

      const orderBody = {
        symbol:         signal.symbol,
        qty:            String(shares),
        side:           isLong ? 'buy' : 'sell',
        type:           'limit',
        time_in_force:  'day',
        limit_price:    entryPrice,
        order_class:    'bracket',
        stop_loss:      { stop_price:   signal.stop_level.toFixed(2) },
        take_profit:    { limit_price:  signal.target_level.toFixed(2) },
      }

      try {
        const order = await this.alpacaFetch('/v2/orders', { method: 'POST', body: orderBody })

        const posId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
        this.db.prepare(`
          INSERT INTO positions
            (id, signal_id, symbol, direction, entry_price, stop_level, target_level, quantity, status, opened_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
        `).run(
          posId, signalId, signal.symbol, signal.direction,
          parseFloat(entryPrice), signal.stop_level, signal.target_level,
          shares, new Date().toISOString(),
        )

        this.riskEngine.incrementPositions()
        this.hub.emit({ type: 'position_opened', data: { symbol: signal.symbol, direction: signal.direction, qty: shares } })

        return reply.code(201).send({
          orderId:     order.id,
          positionId:  posId,
          symbol:      signal.symbol,
          qty:         shares,
          entryPrice:  parseFloat(entryPrice),
          stopLevel:   signal.stop_level,
          targetLevel: signal.target_level,
        })
      } catch (e: any) {
        // Parse nested Alpaca JSON to give a readable error instead of raw text.
        const raw = String(e?.message ?? '')
        const bodyMatch = raw.match(/Alpaca API \d+:\s*(\{[\s\S]*\})/)
        if (bodyMatch) {
          try {
            const body = JSON.parse(bodyMatch[1]!)
            if (body.code === 42210000) {
              return reply.code(400).send({
                error: `${signal.symbol} cannot be sold short on Alpaca paper trading. Skip this signal or wait for a long setup.`,
              })
            }
            if (body.message) return reply.code(400).send({ error: body.message })
          } catch { /* fall through to raw */ }
        }
        return reply.code(502).send({ error: raw || 'Order failed' })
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
