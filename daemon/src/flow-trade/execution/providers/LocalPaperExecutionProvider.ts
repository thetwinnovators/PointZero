import type Database from 'better-sqlite3'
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

export class LocalPaperExecutionProvider implements ExecutionProvider {
  readonly name        = 'local'
  readonly environment = 'sim' as const

  constructor(private readonly db: Database.Database) {}

  async healthCheck(): Promise<ProviderHealth> {
    return {
      healthy:     true,
      provider:    this.name,
      environment: this.environment,
      message:     'Local paper engine active',
      checkedAt:   new Date().toISOString(),
    }
  }

  async submitOrder(intent: CanonicalOrderIntent): Promise<ProviderOrderAck> {
    const now   = new Date().toISOString()
    const posId = `pos_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

    const entryPrice = intent.entryPrice ?? 0
    const direction  = intent.side === 'buy' ? 'long' : 'short'

    this.db.prepare(`
      INSERT INTO positions
        (id, signal_id, symbol, direction, entry_price, stop_level, target_level,
         quantity, status, opened_at, provider, provider_order_id, provider_environment, normalized_status)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 'open', ?, 'local', ?, 'sim', 'open')
    `).run(
      posId,
      intent.symbol,
      direction,
      entryPrice,
      intent.stopLoss ?? 0,
      intent.takeProfit ?? 0,
      intent.quantity,
      now,
      posId,
    )

    return {
      intentId:            intent.intentId,
      providerOrderId:     posId,
      providerEnvironment: 'sim',
      status:              'filled',
      fillPrice:           entryPrice,
      fillQty:             intent.quantity,
      acknowledgedAt:      now,
    }
  }

  async cancelOrder(providerOrderId: string): Promise<CancelResult> {
    const row = this.db.prepare(
      "SELECT id FROM positions WHERE provider_order_id = ? AND status = 'open'",
    ).get(providerOrderId) as { id: string } | undefined

    if (!row) return { providerOrderId, canceled: false, message: 'Not found or already closed' }

    this.db.prepare(
      "UPDATE positions SET status = 'user_closed', closed_at = ? WHERE id = ?",
    ).run(new Date().toISOString(), row.id)

    return { providerOrderId, canceled: true }
  }

  async getOpenOrders(): Promise<ProviderOrder[]> {
    const rows = this.db.prepare(
      "SELECT * FROM positions WHERE status = 'open'",
    ).all() as any[]
    return rows.map((r) => ({
      providerOrderId: r.provider_order_id ?? r.id,
      intentId:        r.id,
      symbol:          r.symbol,
      side:            r.direction === 'long' ? 'buy' : 'sell',
      qty:             r.quantity,
      filledQty:       r.quantity,
      avgFillPrice:    r.entry_price,
      status:          'open' as const,
      createdAt:       r.opened_at,
      updatedAt:       r.opened_at,
    }))
  }

  async getPositions(): Promise<ProviderPosition[]> {
    const rows = this.db.prepare(
      "SELECT * FROM positions WHERE status = 'open'",
    ).all() as any[]
    return rows.map((r) => ({
      providerPositionId: r.id,
      symbol:             r.symbol,
      side:               r.direction === 'long' ? 'long' as const : 'short' as const,
      size:               r.quantity,
      avgEntry:           r.entry_price,
      lastReconciledAt:   new Date().toISOString(),
    }))
  }

  async getFills(since?: string): Promise<ProviderFill[]> {
    const rows = since
      ? this.db.prepare(
          "SELECT * FROM positions WHERE status != 'open' AND closed_at >= ? ORDER BY closed_at ASC",
        ).all(since) as any[]
      : this.db.prepare(
          "SELECT * FROM positions WHERE status != 'open' ORDER BY closed_at ASC",
        ).all() as any[]

    return rows.map((r) => ({
      fillId:          r.id,
      providerOrderId: r.provider_order_id ?? r.id,
      symbol:          r.symbol,
      side:            r.direction === 'long' ? 'sell' : 'buy',
      qty:             r.quantity,
      price:           r.close_price ?? r.entry_price,
      realizedPnl:     r.pnl ?? undefined,
      filledAt:        r.closed_at ?? r.opened_at,
    }))
  }

  async flattenSymbol(symbol: string): Promise<FlattenResult> {
    const row = this.db.prepare(
      "SELECT * FROM positions WHERE symbol = ? AND status = 'open'",
    ).get(symbol.toUpperCase()) as any
    if (!row) return { symbol, flattened: false, message: 'No open position' }

    this.db.prepare(
      "UPDATE positions SET status = 'user_closed', closed_at = ? WHERE id = ?",
    ).run(new Date().toISOString(), row.id)

    return { symbol, providerOrderId: row.id, flattened: true }
  }

  async flattenAll(): Promise<FlattenResult[]> {
    const rows = this.db.prepare(
      "SELECT * FROM positions WHERE status = 'open'",
    ).all() as any[]
    const now = new Date().toISOString()
    const results: FlattenResult[] = []

    for (const row of rows) {
      this.db.prepare(
        "UPDATE positions SET status = 'force_closed', closed_at = ? WHERE id = ?",
      ).run(now, row.id)
      results.push({ symbol: row.symbol, providerOrderId: row.id, flattened: true })
    }
    return results
  }
}
