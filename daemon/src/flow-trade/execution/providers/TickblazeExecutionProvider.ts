import type { ExecutionProvider } from '../ExecutionProvider.js'
import type { CanonicalOrderIntent } from '../models/CanonicalOrderIntent.js'
import type {
  ProviderHealth,
  ProviderOrderAck,
  ProviderOrder,
  ProviderPosition,
  ProviderFill,
  CancelResult,
  FlattenResult,
} from '../models/ProviderModels.js'

export class TickblazeExecutionProvider implements ExecutionProvider {
  readonly name = 'tickblaze'
  readonly environment: 'sim' | 'live'

  private readonly bridgeUrl: string
  private readonly apiKey: string | undefined
  private readonly submittedIntents = new Set<string>() // idempotency guard

  constructor(bridgeUrl: string, environment: 'sim' | 'live' = 'sim', apiKey?: string) {
    this.bridgeUrl   = bridgeUrl.replace(/\/$/, '')
    this.environment = environment
    this.apiKey      = apiKey
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' }
    if (this.apiKey) h['Authorization'] = `Bearer ${this.apiKey}`
    return h
  }

  private async call<T>(
    path: string,
    opts: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const res = await fetch(`${this.bridgeUrl}${path}`, {
      method:  opts.method ?? 'GET',
      headers: this.headers(),
      body:    opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal:  AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText })) as { error?: string }
      throw new Error(`Tickblaze bridge ${path}: ${res.status} — ${err.error ?? res.statusText}`)
    }
    return res.json() as Promise<T>
  }

  async healthCheck(): Promise<ProviderHealth> {
    const start = Date.now()
    try {
      const body = await this.call<{ healthy: boolean; environment: string }>('/health')
      return {
        healthy:     body.healthy,
        provider:    this.name,
        environment: this.environment,
        latencyMs:   Date.now() - start,
        checkedAt:   new Date().toISOString(),
      }
    } catch (err: any) {
      return {
        healthy:     false,
        provider:    this.name,
        environment: this.environment,
        message:     String(err?.message ?? 'Bridge unreachable'),
        checkedAt:   new Date().toISOString(),
      }
    }
  }

  async submitOrder(intent: CanonicalOrderIntent): Promise<ProviderOrderAck> {
    if (this.submittedIntents.has(intent.intentId)) {
      const existing = await this.call<ProviderOrderAck>(
        `/orders/by-intent/${intent.intentId}`,
      )
      return existing
    }

    const ack = await this.call<ProviderOrderAck>('/submit-order', {
      method: 'POST',
      body:   { ...intent, environment: this.environment },
    })
    this.submittedIntents.add(intent.intentId)
    return ack
  }

  async cancelOrder(providerOrderId: string): Promise<CancelResult> {
    return this.call<CancelResult>(`/cancel-order/${providerOrderId}`, { method: 'POST' })
  }

  async getOpenOrders(): Promise<ProviderOrder[]> {
    return this.call<ProviderOrder[]>('/orders')
  }

  async getPositions(): Promise<ProviderPosition[]> {
    return this.call<ProviderPosition[]>('/positions')
  }

  async getFills(since?: string): Promise<ProviderFill[]> {
    const q = since ? `?since=${encodeURIComponent(since)}` : ''
    return this.call<ProviderFill[]>(`/fills${q}`)
  }

  async flattenSymbol(symbol: string): Promise<FlattenResult> {
    return this.call<FlattenResult>(`/flatten/${symbol.toUpperCase()}`, { method: 'POST' })
  }

  async flattenAll(): Promise<FlattenResult[]> {
    return this.call<FlattenResult[]>('/flatten-all', { method: 'POST' })
  }
}
