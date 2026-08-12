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

export function registerVentureFlowRoutes(
  app: FastifyInstance,
  svc: VentureFlowService,
  requireAuth: (req: any, reply: any) => boolean,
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
}
