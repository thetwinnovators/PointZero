import type { Router, Request, Response } from 'express'
import { getDb, newId } from '../db.js'
import type { BridgeOrder } from '../models/TickblazeBridgeModels.js'

export function flattenRoutes(router: Router): void {
  // Flatten a single symbol
  router.post('/flatten/:symbol', (req: Request, res: Response) => {
    const db     = getDb()
    const symbol = req.params['symbol']!.toUpperCase()
    const row    = db.prepare(
      "SELECT * FROM orders WHERE symbol = ? AND status IN ('open','partially_filled')",
    ).get(symbol) as BridgeOrder | undefined

    if (!row) {
      return res.json({ symbol, flattened: false, message: 'No open position' })
    }

    const now = new Date().toISOString()
    db.prepare(
      "UPDATE orders SET status = 'filled', closed_at = ?, close_reason = 'flatten_manual', updated_at = ? WHERE id = ?",
    ).run(now, now, row.id)

    logEvent(db, row.id, row.intent_id, 'flattened_manual', { symbol })

    return res.json({
      symbol,
      providerOrderId: row.id,
      flattened:       true,
    })
  })

  // Flatten all open positions
  router.post('/flatten-all', (_req: Request, res: Response) => {
    const db   = getDb()
    const rows = db.prepare(
      "SELECT * FROM orders WHERE status IN ('open','partially_filled')",
    ).all() as BridgeOrder[]

    if (rows.length === 0) return res.json([])

    const now     = new Date().toISOString()
    const results = []

    for (const row of rows) {
      db.prepare(
        "UPDATE orders SET status = 'filled', closed_at = ?, close_reason = 'flatten_kill_switch', updated_at = ? WHERE id = ?",
      ).run(now, now, row.id)
      logEvent(db, row.id, row.intent_id, 'flattened_kill_switch', { symbol: row.symbol })
      results.push({ symbol: row.symbol, providerOrderId: row.id, flattened: true })
    }

    return res.json(results)
  })
}

function logEvent(
  db: ReturnType<typeof getDb>,
  orderId: string,
  intentId: string,
  type: string,
  payload: unknown,
): void {
  db.prepare(`
    INSERT INTO events (id, order_id, intent_id, event_type, payload, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(newId('evt'), orderId, intentId, type, JSON.stringify(payload), new Date().toISOString())
}
