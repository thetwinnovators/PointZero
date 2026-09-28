// daemon/src/backup/routes.ts
//
// The browser hands over its half; the daemon writes both.
//
// ── Why the browser has to push ──────────────────────────────────────────────
//
// The daemon cannot read localStorage. It is not a file, it belongs to an
// origin inside a browser profile, and no amount of file access reaches it. So
// the half of FlowAgent's state that matters most can only be backed up by the
// tab that holds it, which means the schedule lives in the app and the writing
// lives here.
//
// A consequence worth being explicit about: no browser open, no complete
// snapshot. The daemon's own nightly run still copies the databases, and marks
// the manifest `browserIncluded: false` so a restore is never misled about what
// it is holding.

import type { FastifyInstance } from 'fastify'
import { writeSnapshot, listSnapshots, lastSnapshot, BACKUP_DIR, KEEP } from './service.js'

/** The most the browser store may be. Measured at 2.4 MB on this machine; the
 *  ceiling is generous enough to grow into and small enough that a runaway
 *  cannot fill a disk through this route. */
const MAX_STATE_BYTES = 64 * 1024 * 1024

export function registerBackupRoutes(
  app: FastifyInstance,
  requireAuth: (req: any, reply: any) => boolean,
): void {
  /** What exists, and when the last one was. */
  app.get('/backup/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const last = lastSnapshot()
    return {
      directory: BACKUP_DIR,
      keep: KEEP,
      last,
      // Said plainly, because "last backup: 3 days ago" reads very differently
      // depending on whether the last one included the half that matters.
      lastIncludedBrowser: last?.browserIncluded ?? false,
      snapshots: listSnapshots(),
    }
  })

  /**
   * Take a snapshot now, optionally with the browser's store.
   *
   * The body is the state as a string rather than parsed JSON: it is opaque to
   * the daemon, it is written back byte for byte, and parsing it here would only
   * create a way for a valid backup to be refused.
   */
  app.post('/backup/snapshot', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as { browserState?: unknown }
    const raw = typeof body.browserState === 'string' ? body.browserState : null

    if (raw && Buffer.byteLength(raw, 'utf8') > MAX_STATE_BYTES) {
      return reply.code(413).send({ error: 'Browser state is larger than the backup limit.' })
    }

    try {
      const result = writeSnapshot(raw)
      return reply.code(201).send(result)
    } catch (e: any) {
      // A failed backup must be loud. This is the one route where returning
      // something success-shaped would defeat the point of the feature.
      return reply.code(500).send({ error: String(e?.message ?? e) })
    }
  })
}
