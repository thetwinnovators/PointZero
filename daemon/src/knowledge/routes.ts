// daemon/src/knowledge/routes.ts
// HTTP surface for the knowledge store (documents + folders). Same shape as
// the venture-flow routes: bearer auth via requireAuth on every endpoint.
import type { FastifyInstance } from 'fastify'
import type { KnowledgeService } from './knowledgeService.js'

export function registerKnowledgeRoutes(
  app: FastifyInstance,
  svc: KnowledgeService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Documents ──────────────────────────────────────────────────────────────

  // ?light=1 → rows without the content body (fast list views).
  app.get('/knowledge/documents', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    const light = q?.light === '1' || q?.light === 'true'
    return { documents: svc.listDocuments({ light }) }
  })

  app.post('/knowledge/documents', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body || typeof body !== 'object' || !body.id) {
      return reply.code(400).send({ error: 'document object with id is required' })
    }
    return svc.upsertDocument(body)
  })

  app.get('/knowledge/documents/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const doc = svc.getDocument((req.params as any).id)
    if (!doc) return reply.code(404).send({ error: 'not found' })
    return doc
  })

  // PUT is upsert — the id in the path wins over any id in the body.
  app.put('/knowledge/documents/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body || typeof body !== 'object') {
      return reply.code(400).send({ error: 'document object required' })
    }
    return svc.upsertDocument({ ...body, id: (req.params as any).id })
  })

  app.delete('/knowledge/documents/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const deleted = svc.deleteDocument((req.params as any).id)
    if (!deleted) return reply.code(404).send({ error: 'not found' })
    return reply.code(204).send()
  })

  // ── Folders ────────────────────────────────────────────────────────────────

  app.get('/knowledge/folders', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { folders: svc.listFolders() }
  })

  app.post('/knowledge/folders', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body || typeof body !== 'object' || !body.id) {
      return reply.code(400).send({ error: 'folder object with id is required' })
    }
    return svc.upsertFolder(body)
  })

  app.get('/knowledge/folders/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const folder = svc.getFolder((req.params as any).id)
    if (!folder) return reply.code(404).send({ error: 'not found' })
    return folder
  })

  app.put('/knowledge/folders/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body || typeof body !== 'object') {
      return reply.code(400).send({ error: 'folder object required' })
    }
    return svc.upsertFolder({ ...body, id: (req.params as any).id })
  })

  app.delete('/knowledge/folders/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const deleted = svc.deleteFolder((req.params as any).id)
    if (!deleted) return reply.code(404).send({ error: 'not found' })
    return reply.code(204).send()
  })

  // ── Migration + status ─────────────────────────────────────────────────────

  // One-shot client migration: bulk-upsert localStorage state in a single
  // transaction. Idempotent. Stamps migrated_at on the first successful
  // NON-EMPTY import.
  app.post('/knowledge/migrate', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    const documents = body?.documents ?? []
    const folders   = body?.folders ?? []
    if (!Array.isArray(documents) || !Array.isArray(folders)) {
      return reply.code(400).send({ error: 'documents and folders must be arrays' })
    }
    const counts = svc.bulkImport({ documents, folders })
    if (counts.documents + counts.folders > 0) svc.markMigratedOnce()
    return { migrated: counts }
  })

  app.get('/knowledge/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return svc.getStatus()
  })
}
