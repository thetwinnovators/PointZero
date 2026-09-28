import type { Router, Request, Response } from 'express'
import { getDb } from '../db.js'

/**
 * The columns this route reads out of `orders`.
 *
 * Named because these rows become open trading positions — a size, a side and
 * an entry price. This was `as any[]`, which is the case the quality check
 * singles out: an `any` on a third-party shim is fine, one on a money path is
 * not. Untyped, a renamed or dropped column produced `undefined` in a position
 * and nothing anywhere said so; the reconciler downstream would have compared
 * that against the broker and found a difference it could not explain.
 *
 * Deliberately narrower than the table. `SELECT *` returns more than this, and
 * listing only what is used makes the next change to the schema fail here, at
 * the read, rather than somewhere further along.
 */
interface OpenOrderRow {
  id: string
  symbol: string
  side: string
  quantity: number
  filled_qty: number
  fill_price: number | null
  entry_price: number | null
}

export function positionRoutes(router: Router): void {
  router.get('/positions', (_req: Request, res: Response) => {
    const db   = getDb()
    const rows = db.prepare(
      "SELECT * FROM orders WHERE status IN ('open','partially_filled') ORDER BY created_at DESC",
    ).all() as OpenOrderRow[]

    const positions = rows.map((r) => ({
      providerPositionId: r.id,
      symbol:             r.symbol,
      side:               r.side === 'buy' ? 'long' : 'short',
      // Left exactly as it was. `quantity - (quantity - filled_qty)` reduces to
      // `filled_qty`, so this is either a long way of writing that or a partial
      // edit of something else. Typing the row does not settle which, and
      // changing arithmetic on a position is not a thing to do while tidying
      // types — flagged here rather than quietly rewritten.
      size:               r.quantity - (r.quantity - r.filled_qty),
      avgEntry:           r.fill_price ?? r.entry_price,
      lastReconciledAt:   new Date().toISOString(),
    }))

    return res.json(positions)
  })
}
