// daemon/src/pointzero/backup/routes.ts: Settings → Backups (roadmap 0c).
//
//   GET  /api/backups                  { folder, keep, daily, lastBackupAt, backups }
//   POST /api/backups                  Back up now → the new backup
//   GET  /api/backups/:id/check        { ok, problems, projects, schemaVersion }; changes nothing
//   POST /api/backups/:id/restore      { confirm: true } → { restoredFrom, safetyBackup }

import type { FastifyInstance } from 'fastify'
import { BackupError, KEEP, type BackupService } from './service.js'

export function registerBackupRoutes(app: FastifyInstance, backups: BackupService, requireAuth: (req: any, reply: any) => boolean): void {
  app.get('/backups', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { folder: backups.dir, keep: KEEP, daily: backups.scheduled, lastBackupAt: backups.lastBackupAt(), backups: backups.list() }
  })

  app.post('/backups', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      return reply.code(201).send(await backups.create('manual'))
    } catch (e) {
      return reply.code(e instanceof BackupError ? e.status : 500).send({ error: (e as Error).message })
    }
  })

  app.get('/backups/:id/check', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!backups.get(id)) return reply.code(404).send({ error: 'There is no such backup.' })
    return backups.check(id)
  })

  app.post('/backups/:id/restore', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    // It replaces everything: only on an explicit confirmation from the person.
    if ((req.body as { confirm?: unknown } | undefined)?.confirm !== true) {
      return reply.code(400).send({ error: 'A restore replaces your current projects; it needs { confirm: true }.' })
    }
    try {
      return await backups.restore(id)
    } catch (e) {
      return reply.code(e instanceof BackupError ? e.status : 500).send({ error: (e as Error).message })
    }
  })
}
