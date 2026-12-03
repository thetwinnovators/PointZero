// daemon/src/pointzero/sprints/routes.ts
//
//   GET    /sprints                 list (limit, offset)
//   GET    /sprints/:id             one sprint, 404 when absent
//   GET    /sprints/:id/export-pdf  the sprint as a PDF
//   PUT    /sprints/:id             upsert; fields outside FIELDS are dropped with a warning
//   DELETE /sprints/:id
//   POST   /sprints/import          bulk upsert of items the browser held while the server was down
//   POST   /sprints/scout           Idea Scout, on demand
//
// Registered under /api by the server.

import type { FastifyInstance } from 'fastify'
import { mergeServerOwned } from './merge.js'
import type { SprintService, Sprint } from './service.js'
import { FIELD_KEYS, FIELDS, VALID_STATUS } from './fields.js'

export interface ScoutRunner {
  runOnce(extras?: { signals?: any[]; clusters?: any[] }): Promise<unknown>
}

type Guard = (req: any, reply: any) => boolean

const REQUIRED = FIELDS.filter((f) => f.required).map((f) => f.key)

/** Keep only known fields; report the rest so a missing FIELDS entry is visible. */
function known(body: Record<string, any>): Sprint {
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(body)) {
    if (FIELD_KEYS.has(k)) out[k] = v
    else console.warn(`[PointZero] project field "${k}" is not in FIELDS and was not saved`)
  }
  return out as Sprint
}

export function registerSprintRoutes(
  app: FastifyInstance,
  svc: SprintService,
  requireAuth: Guard,
  opts: {
    scout?: () => ScoutRunner | null | undefined
    /** The files attached to a project, for the report's appendix. */
    attachments?: (id: string) => Array<{ name: string; ext?: string; size?: number; pages?: number | null; permission?: string; status?: string; uploadedAt?: string }>
  } = {},
): void {
  app.get('/sprints', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { items: svc.listItems({ limit: q.limit ? Number(q.limit) : 100, offset: q.offset ? Number(q.offset) : 0 }) }
  })

  app.get('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })
    return item
  })

  app.get('/sprints/:id/export-pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })
    // Loaded on demand: it pulls in Playwright, and a server that will not
    // start because a browser is missing is worse than an export that says so.
    // An Understand a client project gets its own report, masked when Anonymize is on.
    try {
      let attachments
      try { attachments = opts.attachments?.(item.id as string) } catch { attachments = undefined }
      // The sections you left out in the report panel (user, 2026-12-03): ?skip=key,key.
      const skipRaw = String((req.query as any)?.skip ?? '')
      const skip = new Set(skipRaw.split(',').map((k) => k.trim()).filter((k) => /^[a-z]{2,20}$/.test(k)))
      let bytes: Buffer, file: string
      if (item['projectMode'] === 'client_discovery') {
        const { renderClientPdf, clientFileName } = await import('../report/clientPdf.js')
        bytes = await renderClientPdf(item as never, { attachments, skip })
        file = clientFileName(item as never)
      } else {
        const { renderSprintPdf, projectNameOf } = await import('../report/sprintPdf.js')
        bytes = await renderSprintPdf(item as never, { attachments, skip })
        const name = projectNameOf(item as never)
          .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'
        file = `${name}-sprint.pdf`
      }
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${file}"`)
        .send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'project pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  app.put('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as Record<string, any>
    const missing = REQUIRED.filter((k) => !body[k])
    if (missing.length) return reply.code(400).send({ error: `${missing.join(', ')} required` })
    if (body['id'] !== (req.params as any).id) return reply.code(400).send({ error: 'id in the body does not match the URL' })
    if (body['status'] && !VALID_STATUS.has(body['status'])) return reply.code(400).send({ error: `Invalid status '${body['status']}'` })
    // Research runs and evidence written by the server survive a save from an
    // older copy of the page (merge.ts).
    return svc.upsertItem(mergeServerOwned(known(body), svc.getItem(body['id'])) as never)
  })

  app.delete('/sprints/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    if (!svc.deleteItem((req.params as any).id)) return reply.code(404).send({ error: 'not found' })
    return reply.code(204).send()
  })

  app.post('/sprints/import', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const items = (req.body as any)?.items
    if (!Array.isArray(items)) return reply.code(400).send({ error: 'items array required' })
    const valid = items.filter((it: any) => REQUIRED.every((k) => it?.[k]))
    svc.importItems(valid.map(known))
    return { imported: valid.length, skipped: items.length - valid.length }
  })

  app.post('/sprints/scout', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const scout = opts.scout?.()
    if (!scout) return reply.code(503).send({ error: 'Idea Scout is not available on this server' })
    return scout.runOnce()
  })
}
