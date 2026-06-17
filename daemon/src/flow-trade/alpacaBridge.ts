import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import type { Tick } from './types.js'
import type { SseHub } from './sseHub.js'
import { loadEnvConfig, ENV_JSON_PATH, invalidateEnvCache } from '../envConfig.js'

// Legacy per-service file — kept as fallback for credentials saved before env.json existed
const LEGACY_CREDS_PATH = join(homedir(), '.flowagent', 'alpaca-paper.json')
const WS_URL        = 'wss://stream.data.alpaca.markets/v2/iex'
const STALE_TIMEOUT = 15_000
const MAX_BACKOFF   = 30_000
// Alpaca's free IEX feed rejects subscriptions beyond 30 symbols with
// "405 symbol limit exceeded", which silently kills the whole stream (no ticks
// for ANY symbol). Cap the subscribe list to stay under the limit.
const MAX_STREAM_SYMBOLS = 30

interface Creds { key: string; secret: string }

export async function saveAlpacaCredentials(key: string, secret: string): Promise<void> {
  // Write to env.json (primary source)
  try {
    const raw     = await readFile(ENV_JSON_PATH, 'utf-8').catch(() => '{}')
    const current = JSON.parse(raw)
    current.ALPACA_API_KEY    = key
    current.ALPACA_API_SECRET = secret
    await writeFile(ENV_JSON_PATH, JSON.stringify(current, null, 2), 'utf-8')
    invalidateEnvCache()
  } catch {
    // Fall back to legacy path if env.json is unwritable
    const dir = join(homedir(), '.flowagent')
    await mkdir(dir, { recursive: true })
    await writeFile(LEGACY_CREDS_PATH, JSON.stringify({ key, secret }, null, 2), 'utf-8')
  }
}

export class AlpacaBridge {
  private ws: WebSocket | null = null
  private creds: Creds | null  = null
  private symbols = new Set<string>()
  private backoff = 1_000
  private running = false
  private staleTimer: ReturnType<typeof setTimeout> | null = null
  private lastTradeTickAt = 0

  constructor(
    private readonly hub: SseHub,
    private readonly onTick: (tick: Tick) => void,
  ) {}

  getCredentials(): Creds | null { return this.creds }
  getLastTradeTickAt(): number   { return this.lastTradeTickAt }

  async loadCredentials(): Promise<boolean> {
    // 1. Primary: env.json at project root
    try {
      const env = await loadEnvConfig()
      if (env.ALPACA_API_KEY && env.ALPACA_API_SECRET) {
        this.creds = { key: env.ALPACA_API_KEY, secret: env.ALPACA_API_SECRET }
        return true
      }
    } catch { /* fall through */ }

    // 2. Legacy fallback: ~/.flowagent/alpaca-paper.json (saved via UI Connections panel)
    try {
      const raw  = (await readFile(LEGACY_CREDS_PATH, 'utf-8')).replace(/^﻿/, '')
      const json = JSON.parse(raw)
      if (!json.key || !json.secret) return false
      this.creds = json as Creds
      return true
    } catch { return false }
  }

  start(symbols: string[]): void {
    this.symbols = new Set(symbols)
    this.running = true
    this.connect()
  }

  stop(): void {
    this.running = false
    if (this.staleTimer) clearTimeout(this.staleTimer)
    this.ws?.close()
  }

  updateSymbols(symbols: string[]): void {
    this.symbols = new Set(symbols)
    if (this.ws?.readyState === 1) {
      const syms = this.subscribeSymbols()
      this.ws.send(JSON.stringify({ action: 'subscribe', trades: syms}))
    }
  }

  /** Symbols to actually subscribe to, capped at the free-feed limit.
   *  SPY is always kept (the regime filter needs it); the rest fill the
   *  remaining slots in order. Exceeding the cap returns a 405 that kills the
   *  entire stream, so this guard is what keeps any ticks flowing at all. */
  private subscribeSymbols(): string[] {
    const all = [...this.symbols]
    if (all.length <= MAX_STREAM_SYMBOLS) return all
    const hasSpy = all.includes('SPY')
    const others = all.filter((s) => s !== 'SPY')
    return (hasSpy ? ['SPY', ...others] : others).slice(0, MAX_STREAM_SYMBOLS)
  }

  private connect(): void {
    if (!this.creds || !this.running) return

    const ws = new WebSocket(WS_URL)
    this.ws  = ws

    ws.addEventListener('open', () => {
      this.backoff = 1_000
      ws.send(JSON.stringify({ action: 'auth', key: this.creds!.key, secret: this.creds!.secret }))
    })

    ws.addEventListener('message', (ev: MessageEvent) => {
      this.resetStaleTimer()
      try {
        const msgs = JSON.parse(String(ev.data)) as Array<Record<string, unknown>>
        for (const msg of msgs) this.handleMsg(msg)
      } catch { /* ignore malformed */ }
    })

    ws.addEventListener('close', () => {
      if (!this.running) return
      this.hub.emit({ type: 'feed_reconnecting', data: { delayMs: this.backoff } })
      setTimeout(() => this.connect(), this.backoff)
      this.backoff = Math.min(this.backoff * 2, MAX_BACKOFF)
    })

    ws.addEventListener('error', () => { /* always followed by close */ })
  }

  private handleMsg(msg: Record<string, unknown>): void {
    if (msg.T === 'success' && msg.msg === 'authenticated') {
      const syms = this.subscribeSymbols()
      this.ws!.send(JSON.stringify({ action: 'subscribe', trades: syms}))
      this.hub.emit({ type: 'feed_connected' })
    } else if (msg.T === 't') {
      this.lastTradeTickAt = Date.now()
      this.onTick({
        symbol:    String(msg.S ?? ''),
        price:     Number(msg.p ?? 0),
        volume:    Number(msg.s ?? 0),
        timestamp: new Date(String(msg.t ?? Date.now())).getTime(),
        vwap:      Number(msg.vw ?? 0),
      })
    } else if (msg.T === 'error') {
      console.warn('[flow-trade] Alpaca WS error:', msg.msg, '(code', msg.code, ')')
      // 406 = "connection limit exceeded": the prior socket's slot has not been
      // released yet (Alpaca's free feed allows one connection per account).
      // Reconnecting after the usual 1 s just races the release and loops on 406,
      // so force a longer delay to let the slot free before the next attempt.
      if (msg.code === 406) this.backoff = Math.max(this.backoff, 5_000)
    }
  }

  private resetStaleTimer(): void {
    if (this.staleTimer) clearTimeout(this.staleTimer)
    this.staleTimer = setTimeout(() => {
      // No WebSocket message for STALE_TIMEOUT ms — connection is zombie.
      // Closing forces the 'close' handler to fire, which triggers auto-reconnect.
      this.hub.emit({ type: 'feed_stale' })
      this.ws?.close()
    }, STALE_TIMEOUT)
  }
}
