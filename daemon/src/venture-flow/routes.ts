// daemon/src/venture-flow/routes.ts
import type { FastifyInstance } from 'fastify'
import type { VentureFlowService } from './ventureFlowService.js'

// Matches the client's lifecycle: runtime statuses (draft/running/complete/
// failed/partial), the migration sentinel ('legacy'), and the post-verdict
// statuses from the evaluation redesign ('validated'/'parked'/'dropped').
// 'proposed' precedes 'draft': a scouted idea FlowAgent wants to add, which
// waits for the user's approval and is excluded from the Ideas list until then.
const VALID_STATUS = new Set([
  'proposed',
  'draft', 'running', 'complete', 'failed', 'partial',
  'legacy', 'validated', 'parked', 'dropped',
])

const KNOWN_FIELDS = new Set([
  'id','title','problemStatement','status','wedge','ideaScore',
  'shortSummary','conceptTitle','markdownOutput','assumptions',
  'evidenceSummary','toolsUsed','runLogs','error','createdAt','updatedAt',
  'stage1','stage2','stage3','stage4','stage5','stage6',
  'stageErrors','stageRaw','compositeScore','schemaVersion',
  'deepResearchEnabled','source',
  'aiConcept','userTestingNotes','prdNotes','techSpecNotes',
  'followUpQuestions','problemDiscovery',
  'verdict','verdictRationale',
  'buildKit','competitiveResearch','intentDiscovery',
])

/** What the scout route needs from IdeaScout (see ./ideaScout.ts). */
export interface ScoutRunner {
  runOnce(extras?: { signals?: any[]; clusters?: any[] }): Promise<unknown>
}

export interface VentureFlowRouteOptions {
  /**
   * Idea Scout, behind a getter because hosts construct it after the routes
   * are registered (it needs the service, the LLM client and a notifier).
   * Without one, POST /venture-flow/scout answers 503.
   */
  scout?: () => ScoutRunner | null | undefined
}

export function registerVentureFlowRoutes(
  app: FastifyInstance,
  svc: VentureFlowService,
  requireAuth: (req: any, reply: any) => boolean,
  opts: VentureFlowRouteOptions = {},
): void {

  app.get('/venture-flow/items', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return { items: svc.listItems({
      limit:  q.limit  ? Number(q.limit)  : 100,
      offset: q.offset ? Number(q.offset) : 0,
    })}
  })

  app.get('/venture-flow/items/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })
    return item
  })

  /**
   * The sprint as a PDF, rendered here rather than in the browser.
   *
   * The export used to build HTML in the SPA and leave the reader at their
   * browser's print dialog, which produces a different file on every machine
   * and cannot do a full-bleed cover or an embedded typeface. The data is
   * already here, so this renders it the way the repository report is
   * rendered — same brand, same fonts, same page box.
   */
  app.get('/venture-flow/items/:id/export-pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const item = svc.getItem((req.params as any).id)
    if (!item) return reply.code(404).send({ error: 'not found' })

    // Loaded here rather than at module scope: it pulls in Playwright, and a
    // daemon that cannot start because a browser is missing is worse than an
    // export that fails with a message saying so.
    const { renderSprintPdf } = await import('./report/sprintPdf.js')
    try {
      const bytes = await renderSprintPdf(item as never)
      const name = String((item as any).conceptTitle ?? (item as any).title ?? 'sprint')
        .replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'sprint'
      return reply
        .header('content-type', 'application/pdf')
        .header('content-disposition', `attachment; filename="${name}-sprint.pdf"`)
        .send(bytes)
    } catch (err: any) {
      req.log.error({ err }, 'venture-flow pdf export failed')
      return reply.code(500).send({ error: String(err?.message ?? err) })
    }
  })

  app.put('/venture-flow/items/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.id || !body?.title || !body?.problemStatement) {
      return reply.code(400).send({ error: 'id, title, and problemStatement are required' })
    }
    if (body.status && !VALID_STATUS.has(body.status)) {
      return reply.code(400).send({ error: `Invalid status '${body.status}'` })
    }
    for (const k of Object.keys(body)) {
      if (!KNOWN_FIELDS.has(k)) console.warn(`[venture-flow] upsertItem: ignored unknown field "${k}"`)
    }
    const item = svc.upsertItem(body)
    return item
  })

  app.delete('/venture-flow/items/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const deleted = svc.deleteItem((req.params as any).id)
    if (!deleted) return reply.code(404).send({ error: 'not found' })
    return reply.code(204).send()
  })

  /** Migration endpoint — client calls this once on first run to push localStorage data to daemon */
  app.post('/venture-flow/migrate', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    const items = body?.items
    if (!Array.isArray(items)) {
      return reply.code(400).send({ error: 'items array required' })
    }
    svc.migrateItems(items)
    return { migrated: items.length }
  })

  /**
   * Idea Scout, on demand. Used to be registered inline in server.ts, away
   * from every other venture route; it lives here now so each host (FlowAgent,
   * PointZero) gets it by registering this module.
   *
   * The frontend may pass radar signals/clusters (browser-only data the daemon
   * cannot reach) in the body.
   */
  app.post('/venture-flow/scout', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const scout = opts.scout?.()
    if (!scout) return reply.code(503).send({ error: 'Idea Scout is not available on this server' })
    const body = (req.body ?? {}) as { signals?: any[]; clusters?: any[] }
    const extras = {
      signals: Array.isArray(body.signals) ? body.signals.slice(0, 30) : undefined,
      clusters: Array.isArray(body.clusters) ? body.clusters.slice(0, 10) : undefined,
    }
    return scout.runOnce(extras)
  })
}
