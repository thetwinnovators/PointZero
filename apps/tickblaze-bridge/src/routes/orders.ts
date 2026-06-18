import type { Router, Request, Response } from 'express'
import { getDb } from '../db.js'
import type { BridgeOrder } from '../models/TickblazeBridgeModels.js'

export function orderRoutes(router: Router): void {
  router.get('/orders', (_req: Request, res: Response) => {
    const db   = getDb()
    const rows = db.prepare(
      "SELECT * FROM orders WHERE status IN ('pending','open','partially_filled') ORDER BY created_at DESC",
    ).all() as BridgeOrder[]

    return res.json(rows.map(toProviderOrder))
  })

  router.get('/orders/:orderId', (req: Request, res: Response) => {
    const db  = getDb()
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params['orderId']) as BridgeOrder | undefined
    if (!row) return res.status(404).json({ error: 'Not found' })
    return res.json(toProviderOrder(row))
  })
}

function toProviderOrder(r: BridgeOrder) {
  return {
    providerOrderId: r.id,
    intentId:        r.intent_id,
    symbol:          r.symbol,
    side:            r.side,
    qty:             r.quantity,
    filledQty:       r.filled_qty,
    avgFillPrice:    r.fill_price ?? undefined,
    status:          r.status,
    createdAt:       r.created_at,
    updatedAt:       r.updated_at,
  }
}
