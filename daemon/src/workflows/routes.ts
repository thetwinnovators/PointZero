// daemon/src/workflows/routes.ts
import type { FastifyInstance } from 'fastify'
import type { WorkflowService } from './workflowService.js'

export function registerWorkflowRoutes(
  app: FastifyInstance,
  svc: WorkflowService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Workflow CRUD ──────────────────────────────────────────────────────────

  app.get('/workflows', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return svc.listWorkflows({
      limit:    q.limit    ? Number(q.limit)    : 100,
      offset:   q.offset   ? Number(q.offset)   : 0,
      isSystem: q.isSystem !== undefined ? q.isSystem === 'true' : undefined,
      enabled:  q.enabled  !== undefined ? q.enabled  === 'true' : undefined,
    })
  })

  app.post('/workflows', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.name) return reply.code(400).send({ error: 'name is required' })
    try {
      const wf = svc.createWorkflow(body)
      return reply.code(201).send(wf)
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.get('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.getWorkflow((req.params as any).id)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    return wf
  })

  app.patch('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.updateWorkflow((req.params as any).id, req.body as any)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    return wf
  })

  app.delete('/workflows/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const existing = svc.getWorkflow((req.params as any).id)
    if (!existing) return reply.code(404).send({ error: 'not found' })
    svc.deleteWorkflow((req.params as any).id)
    return reply.code(204).send()
  })

  // ── Runs ──────────────────────────────────────────────────────────────────

  app.get('/workflows/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    const wf = svc.getWorkflow((req.params as any).id)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    const runs = svc.listRuns(wf.id, {
      limit:  q.limit  ? Number(q.limit)  : 20,
      offset: q.offset ? Number(q.offset) : 0,
    })
    return { runs }
  })

  app.post('/workflows/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const wf = svc.getWorkflow((req.params as any).id)
    if (!wf) return reply.code(404).send({ error: 'not found' })
    const body = req.body as any
    const rawTrigger = body?.triggerType
    const VALID_TRIGGER_TYPES = ['manual', 'retry'] as const
    const triggerType = VALID_TRIGGER_TYPES.includes(rawTrigger) ? rawTrigger : 'manual'
    try {
      const run = svc.createRun(wf.id, triggerType)
      return reply.code(201).send(run)
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.patch('/workflows/:id/runs/:runId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id: workflowId, runId } = req.params as any
    // Verify the run exists and belongs to this workflow
    const existing = svc.getRun(runId)
    if (!existing || existing.workflowId !== workflowId) {
      return reply.code(404).send({ error: 'not found' })
    }
    const run = svc.updateRun(runId, req.body as any)
    if (!run) return reply.code(404).send({ error: 'not found' })
    return run
  })
}
