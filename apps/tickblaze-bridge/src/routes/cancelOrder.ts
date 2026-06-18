import type { Router, Request, Response } from 'express'
import { getDb, newId } from '../db.js'
import type { BridgeOrder } from '../models/TickblazeBridgeModels.js'

export function cancelOrderRoutes(router: Router): void {
  router.post('/cancel-order/:orderId', (req: Request, res: Response) => {
    const db  = getDb()
    const now = new Date().toISOString()
    const row = db.prepare("SELECT * FROM orders WHERE id = ? AND status IN ('pending','open')").get(req.params['orderId']) as BridgeOrder | undefined

    if (!row) {
      return res.json({ providerOrderId: req.params['orderId'], canceled: false, message: 'Not found or already closed' })
    }

    db.prepare("UPDATE orders SET status = 'canceled', updated_at = ?, closed_at = ?, close_reason = 'canceled' WHERE id = ?")
      .run(now, now, row.id)

    db.prepare(`
      INSERT INTO events (id, order_id, intent_id, event_type, payload, occurred_at)
      VALUES (?, ?, ?, 'canceled', '{}', ?)
    `).run(newId('evt'), row.id, row.intent_id, now)

    return res.json({ providerOrderId: row.id, canceled: true })
  })
}
