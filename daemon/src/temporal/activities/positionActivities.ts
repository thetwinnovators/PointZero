import type Database from 'better-sqlite3'

// ── Deps injected from FlowTradeModule ────────────────────────────────────────
export interface MonitorDeps {
  fetchAlpaca(path: string, opts?: { method?: string; body?: unknown; base?: string }): Promise<any>
  db: Database.Database
  emitEvent(event: { type: string; data?: unknown }): void
  decrementPositions(): void
}

// ── Activity return types ─────────────────────────────────────────────────────
export type PositionCheckResult =
  | { status: 'open';    price: number }
  | { status: 'closed';  closePrice: number; pnl: number | null }
  | { status: 'unknown' }

export interface SyncClosedParams {
  positionId:  string
  symbol:      string
  reason:      string
  closePrice:  number
  pnl:         number
}

// ── Activity interface (used by proxyActivities in the workflow) ──────────────
export interface PositionActivities {
  checkAlpacaPosition(symbol: string): Promise<PositionCheckResult>
  closeAlpacaPosition(symbol: string): Promise<void>
  syncPositionClosed(params: SyncClosedParams): Promise<void>
}

// ── Factory — call this with live deps from FlowTradeModule ──────────────────
export function createPositionActivities(deps: MonitorDeps): PositionActivities {
  const { fetchAlpaca, db, emitEvent, decrementPositions } = deps

  return {
    async checkAlpacaPosition(symbol: string): Promise<PositionCheckResult> {
      try {
        const pos = await fetchAlpaca(`/v2/positions/${symbol}`)
        return { status: 'open', price: parseFloat(pos.current_price) }
      } catch (err: any) {
        const msg = String(err?.message ?? '')
        if (/Alpaca API 4\d\d/.test(msg)) {
          // Position gone from Alpaca — find close price from recent closed orders
          try {
            const orders: any[] = await fetchAlpaca(
              `/v2/orders?status=closed&symbols=${symbol}&limit=10&direction=desc`,
            )
            const fill = (orders ?? []).find(
              (o: any) => o.filled_at && ['filled', 'partially_filled'].includes(o.status),
            )
            const closePrice = fill ? parseFloat(fill.filled_avg_price) : 0
            return { status: 'closed', closePrice, pnl: null }
          } catch {
            return { status: 'closed', closePrice: 0, pnl: null }
          }
        }
        return { status: 'unknown' }
      }
    },

    async closeAlpacaPosition(symbol: string): Promise<void> {
      try {
        await fetchAlpaca(`/v2/positions/${symbol}`, { method: 'DELETE' })
      } catch (err: any) {
        // 404/422 = already gone (bracket fired first) — expected and safe
        const msg = String(err?.message ?? '')
        if (!/Alpaca API 4\d\d/.test(msg)) {
          console.warn(`[temporal] closeAlpacaPosition(${symbol}) unexpected error:`, msg)
        }
      }
    },

    async syncPositionClosed(params: SyncClosedParams): Promise<void> {
      const { positionId, symbol, reason, closePrice, pnl } = params

      // Idempotent — do nothing if already closed (prevents double-decrements)
      const row = db.prepare('SELECT status FROM positions WHERE id = ?').get(positionId) as
        | { status: string }
        | undefined
      if (!row || row.status !== 'open') {
        console.log(`[temporal] syncPositionClosed: ${positionId} already ${row?.status ?? 'gone'} — skip`)
        return
      }

      const now = new Date().toISOString()
      db.prepare(
        'UPDATE positions SET status = ?, close_price = ?, pnl = ?, closed_at = ? WHERE id = ?',
      ).run(reason, closePrice, pnl, now, positionId)

      decrementPositions()

      emitEvent({
        type: 'position_closed',
        data: { positionId, symbol, reason, price: closePrice, pnl },
      })

      console.log(`[temporal] Position ${positionId} (${symbol}) synced: ${reason} @ $${closePrice}`)
    },
  }
}
