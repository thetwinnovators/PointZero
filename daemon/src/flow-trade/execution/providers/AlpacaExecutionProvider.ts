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
  NormalizedOrderStatus,
} from '../models/ProviderModels.js'

/**
 * Authenticated Alpaca trading-API fetch, injected by the daemon so this
 * provider never handles credentials directly. Resolves the parsed JSON body
 * and throws `Error("Alpaca API <status>: <body>")` on a non-2xx response.
 */
export type AlpacaFetch = (
  path: string,
  opts?: { method?: string; body?: unknown },
) => Promise<any>

const round2 = (n: number): number => Math.round(n * 100) / 100

/** Map Alpaca's order lifecycle states onto our normalized set. */
function normalizeStatus(s: string | undefined): NormalizedOrderStatus {
  switch (s) {
    case 'new':
    case 'accepted':
    case 'pending_new':
    case 'accepted_for_bidding':
    case 'calculated':         return 'pending'
    case 'partially_filled':   return 'partially_filled'
    case 'filled':             return 'filled'
    case 'canceled':
    case 'expired':
    case 'done_for_day':
    case 'replaced':           return 'canceled'
    case 'rejected':
    case 'suspended':
    case 'stopped':            return 'rejected'
    default:                   return 'open'
  }
}

function mapOrder(o: any): ProviderOrder {
  return {
    providerOrderId: o.id,
    intentId:        o.client_order_id ?? undefined,
    symbol:          o.symbol,
    side:            o.side,
    qty:             Number(o.qty ?? 0),
    filledQty:       Number(o.filled_qty ?? 0),
    avgFillPrice:    o.filled_avg_price != null ? Number(o.filled_avg_price) : undefined,
    status:          normalizeStatus(o.status),
    createdAt:       o.submitted_at ?? o.created_at ?? new Date().toISOString(),
    updatedAt:       o.updated_at ?? o.submitted_at ?? new Date().toISOString(),
  }
}

/**
 * Places real Alpaca **paper** orders. Entry + protective legs are submitted as
 * a single native bracket (OCO take-profit / stop-loss), so the broker — not an
 * in-process tick loop — enforces stops and targets even if the daemon dies.
 *
 * Idempotency is broker-side: `client_order_id = intentId`. A duplicate submit
 * (reconnect, restart) is rejected by Alpaca; we detect that and return the
 * existing order instead of creating a second position.
 */
export class AlpacaExecutionProvider implements ExecutionProvider {
  readonly name = 'alpaca'
  readonly environment: 'sim' | 'live'

  constructor(
    private readonly fetchAlpaca: AlpacaFetch,
    environment: 'sim' | 'live' = 'sim',
  ) {
    this.environment = environment
  }

  async healthCheck(): Promise<ProviderHealth> {
    const start = Date.now()
    try {
      const acct = await this.fetchAlpaca('/v2/account')
      const blocked = !!(acct?.trading_blocked || acct?.account_blocked)
      return {
        healthy:     acct?.status === 'ACTIVE' && !blocked,
        provider:    this.name,
        environment: this.environment,
        latencyMs:   Date.now() - start,
        message:     blocked ? 'Account trading blocked' : 'Alpaca account active',
        checkedAt:   new Date().toISOString(),
      }
    } catch (err: any) {
      return {
        healthy:     false,
        provider:    this.name,
        environment: this.environment,
        message:     String(err?.message ?? 'Alpaca unreachable'),
        checkedAt:   new Date().toISOString(),
      }
    }
  }

  async submitOrder(intent: CanonicalOrderIntent): Promise<ProviderOrderAck> {
    // Entry side: buy/cover open or close longs; sell/short open or close shorts.
    const side = intent.side === 'buy' || intent.side === 'cover' ? 'buy' : 'sell'

    const body: Record<string, unknown> = {
      symbol:          intent.symbol,
      qty:             String(intent.quantity),
      side,
      time_in_force:   intent.tif === 'gtc' ? 'gtc' : 'day',
      client_order_id: intent.intentId,
    }

    // Native bracket only when BOTH protective legs are present — a position
    // must never reach the broker without stop and target protection.
    if (intent.stopLoss != null && intent.takeProfit != null) {
      body.order_class = 'bracket'
      body.take_profit = { limit_price: round2(intent.takeProfit) }
      body.stop_loss   = { stop_price:  round2(intent.stopLoss) }
    }

    if (intent.entryType === 'limit' && intent.entryPrice != null) {
      body.type        = 'limit'
      body.limit_price = round2(intent.entryPrice)
    } else {
      body.type = 'market'
    }

    let order: any
    try {
      order = await this.fetchAlpaca('/v2/orders', { method: 'POST', body })
    } catch (err: any) {
      // Broker-side idempotency: a duplicate client_order_id means this intent
      // was already submitted (reconnect/restart). Return the existing order
      // rather than creating a second position.
      const msg = String(err?.message ?? '')
      if (/40[09]|exists|duplicate|client_order_id/i.test(msg)) {
        const existing = await this.getByClientOrderId(intent.intentId)
        if (existing) return this.ackFrom(intent.intentId, existing)
      }
      throw err
    }

    return this.ackFrom(intent.intentId, order)
  }

  /** Look up an order by the intentId we set as its client_order_id. Used to
   *  resolve "did my order actually reach the broker?" after a submit error. */
  async findOrderByIntent(intentId: string): Promise<ProviderOrder | null> {
    const order = await this.getByClientOrderId(intentId)
    return order ? mapOrder(order) : null
  }

  async cancelOrder(providerOrderId: string): Promise<CancelResult> {
    try {
      await this.fetchAlpaca(`/v2/orders/${providerOrderId}`, { method: 'DELETE' })
      return { providerOrderId, canceled: true }
    } catch (err: any) {
      return { providerOrderId, canceled: false, message: String(err?.message ?? 'cancel failed') }
    }
  }

  async getOpenOrders(): Promise<ProviderOrder[]> {
    const orders = await this.fetchAlpaca('/v2/orders?status=open&limit=100&nested=true')
    return (orders ?? []).map(mapOrder)
  }

  async getPositions(): Promise<ProviderPosition[]> {
    const positions = await this.fetchAlpaca('/v2/positions')
    return (positions ?? []).map((p: any) => ({
      providerPositionId: p.asset_id ?? p.symbol,
      symbol:             p.symbol,
      side:               p.side === 'short' ? 'short' as const : 'long' as const,
      size:               Math.abs(Number(p.qty ?? 0)),
      avgEntry:           Number(p.avg_entry_price ?? 0),
      unrealizedPnl:      p.unrealized_pl != null ? Number(p.unrealized_pl) : undefined,
      lastReconciledAt:   new Date().toISOString(),
    }))
  }

  async getFills(since?: string): Promise<ProviderFill[]> {
    const q = since
      ? `?activity_types=FILL&after=${encodeURIComponent(since)}`
      : '?activity_types=FILL'
    const acts = await this.fetchAlpaca(`/v2/account/activities${q}`)
    return (acts ?? []).map((a: any) => ({
      fillId:          a.id,
      providerOrderId: a.order_id,
      symbol:          a.symbol,
      side:            a.side,
      qty:             Number(a.qty ?? 0),
      price:           Number(a.price ?? 0),
      filledAt:        a.transaction_time ?? new Date().toISOString(),
    }))
  }

  async flattenSymbol(symbol: string): Promise<FlattenResult> {
    const sym = symbol.toUpperCase()

    // Capture the current price before cancelling OCO legs or deleting the
    // position — once it's gone we have no synchronous way to get the fill price.
    let closePrice: number | undefined
    let realizedPnl: number | undefined
    try {
      const pos = await this.fetchAlpaca(`/v2/positions/${sym}`)
      if (pos?.current_price != null) closePrice = Number(pos.current_price)
      if (pos?.unrealized_pl != null) realizedPnl = Number(pos.unrealized_pl)
    } catch { /* position may not exist — proceed */ }

    // Cancel resting orders first so OCO legs don't orphan after the close.
    await this.cancelOrdersForSymbol(sym)
    try {
      const order = await this.fetchAlpaca(`/v2/positions/${sym}`, { method: 'DELETE' })
      return { symbol: sym, providerOrderId: order?.id, flattened: true, closePrice, realizedPnl }
    } catch (err: any) {
      return { symbol: sym, flattened: false, message: String(err?.message ?? 'flatten failed') }
    }
  }

  async flattenAll(): Promise<FlattenResult[]> {
    // cancel_orders=true liquidates every position AND cancels resting orders.
    const res = await this.fetchAlpaca('/v2/positions?cancel_orders=true', { method: 'DELETE' })
    return (res ?? []).map((r: any) => ({
      symbol:          r.symbol,
      providerOrderId: r.order_id ?? r.body?.id,
      flattened:       r.status === undefined || r.status === 200 || r.status === 207,
    }))
  }

  // ── internals ────────────────────────────────────────────────────────────

  private ackFrom(intentId: string, order: any): ProviderOrderAck {
    return {
      intentId,
      providerOrderId:     order.id,
      providerEnvironment: this.environment,
      status:              normalizeStatus(order.status),
      fillPrice:           order.filled_avg_price != null ? Number(order.filled_avg_price) : undefined,
      fillQty:             order.filled_qty != null ? Number(order.filled_qty) : undefined,
      acknowledgedAt:      order.submitted_at ?? new Date().toISOString(),
    }
  }

  private async getByClientOrderId(clientOrderId: string): Promise<any | null> {
    try {
      return await this.fetchAlpaca(
        `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(clientOrderId)}`,
      )
    } catch {
      return null
    }
  }

  private async cancelOrdersForSymbol(symbol: string): Promise<void> {
    try {
      const open = await this.fetchAlpaca(`/v2/orders?status=open&symbols=${symbol}&limit=100`)
      for (const o of (open ?? [])) {
        await this.fetchAlpaca(`/v2/orders/${o.id}`, { method: 'DELETE' }).catch(() => {})
      }
    } catch { /* best-effort */ }
  }
}
