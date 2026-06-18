import { readFile, writeFile } from 'node:fs/promises'
import type { Tick } from './types.js'
import type { SseHub } from './sseHub.js'
import { loadEnvConfig, ENV_JSON_PATH, invalidateEnvCache } from '../envConfig.js'

const WS_URL        = 'wss://socket.massive.com/stocks'
const REST_BASE     = 'https://api.massive.com'
const STALE_TIMEOUT = 15_000
const MAX_BACKOFF   = 30_000

interface Creds { key: string }

export async function saveMassiveApiKey(key: string): Promise<void> {
  const raw     = await readFile(ENV_JSON_PATH, 'utf-8').catch(() => '{}')
  const current = JSON.parse(raw)
  current.MASSIVE_API_KEY = key
  await writeFile(ENV_JSON_PATH, JSON.stringify(current, null, 2), 'utf-8')
  invalidateEnvCache()
}

export class MassiveBridge {
  private ws:              WebSocket | null = null
  private creds:           Creds | null     = null
  private symbols          = new Set<string>()
  private backoff          = 1_000
  private running          = false
  private staleTimer:      ReturnType<typeof setTimeout> | null = null
  private lastTradeTickAt  = 0

  constructor(
    private readonly hub:    SseHub,
    private readonly onTick: (tick: Tick) => void,
  ) {}

  getCredentials(): Creds | null { return this.creds }
  getLastTradeTickAt(): number   { return this.lastTradeTickAt }

  async loadCredentials(): Promise<boolean> {
    // Primary: MASSIVE_API_KEY in env.json
    try {
      const env = await loadEnvConfig()
      if (env.MASSIVE_API_KEY) {
        this.creds = { key: env.MASSIVE_API_KEY }
        return true
      }
    } catch { /* fall through */ }
    return false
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
      const params = [...this.symbols].map((s) => `T.${s}`).join(',')
      this.ws.send(JSON.stringify({ action: 'subscribe', params }))
    }
  }

  /** Massive REST helper. Path is relative to api.massive.com (e.g. /v2/aggs/...). */
  async fetch(path: string, options: { method?: string; body?: unknown } = {}): Promise<any> {
    if (!this.creds) throw new Error('Massive API key not configured')
    const { method = 'GET', body } = options
    const headers: Record<string, string> = { Authorization: `Bearer ${this.creds.key}` }
    if (body) headers['Content-Type'] = 'application/json'
    const res = await globalThis.fetch(`${REST_BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Massive API ${res.status}: ${text}`)
    }
    if (res.status === 204) return null
    return res.json()
  }

  private connect(): void {
    if (!this.creds || !this.running) return

    const ws = new WebSocket(WS_URL)
    this.ws  = ws

    ws.addEventListener('open', () => {
      this.backoff = 1_000
      ws.send(JSON.stringify({ action: 'auth', params: this.creds!.key }))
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
    const ev = msg.ev as string | undefined
    if (ev === 'status') {
      const status = msg.status as string
      if (status === 'auth_success') {
        const params = [...this.symbols].map((s) => `T.${s}`).join(',')
        this.ws!.send(JSON.stringify({ action: 'subscribe', params }))
        this.hub.emit({ type: 'feed_connected' })
      } else if (status === 'auth_failed') {
        console.warn('[flow-trade] Massive WebSocket auth failed — check MASSIVE_API_KEY in env.json')
      }
    } else if (ev === 'T') {
      this.lastTradeTickAt = Date.now()
      this.onTick({
        symbol:    String(msg.sym ?? ''),
        price:     Number(msg.p ?? 0),
        volume:    Number(msg.s ?? 0),
        timestamp: Number(msg.t ?? Date.now()),
        vwap:      0,  // computed locally by VwapCalc in the scanner
      })
    }
  }

  private resetStaleTimer(): void {
    if (this.staleTimer) clearTimeout(this.staleTimer)
    this.staleTimer = setTimeout(() => {
      this.hub.emit({ type: 'feed_stale' })
      this.ws?.close()
    }, STALE_TIMEOUT)
  }
}
