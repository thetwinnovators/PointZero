// daemon/src/workflows/routes.ts
import type { FastifyInstance } from 'fastify'
import type { WorkflowService } from './workflowService.js'
import type { NotificationService } from '../notifications/notificationService.js'
import { WORKFLOW_STEP_TYPES } from './types.js'

/**
 * Validate a steps payload: must be an array of objects, each with a string
 * `type` from the known union and a non-empty string `label` (spec §3.1 —
 * one schema, validated on write). Returns an error string or null when valid.
 */
function validateSteps(steps: unknown): string | null {
  if (steps === undefined) return null
  if (!Array.isArray(steps)) return 'steps must be an array'
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i] as any
    if (!s || typeof s !== 'object' || Array.isArray(s)) return `steps[${i}] must be an object`
    if (typeof s.type !== 'string' || !(WORKFLOW_STEP_TYPES as readonly string[]).includes(s.type)) {
      return `steps[${i}].type must be one of: ${WORKFLOW_STEP_TYPES.join(', ')}`
    }
    if (typeof s.label !== 'string' || !s.label.trim()) return `steps[${i}].label must be a non-empty string`
  }
  return null
}

export function registerWorkflowRoutes(
  app: FastifyInstance,
  svc: WorkflowService,
  requireAuth: (req: any, reply: any) => boolean,
  notifSvc?: NotificationService,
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
    const stepsError = validateSteps(body.steps)
    if (stepsError) return reply.code(400).send({ error: stepsError })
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
    const stepsError = validateSteps((req.body as any)?.steps)
    if (stepsError) return reply.code(400).send({ error: stepsError })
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

  // Per-step records for a run — lets the run modal show skipped/failed steps
  // honestly (spec §3.4) and makes every run reconstructable via the API.
  app.get('/workflows/:id/runs/:runId/steps', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id: workflowId, runId } = req.params as any
    const run = svc.getRun(runId)
    if (!run || run.workflowId !== workflowId) return reply.code(404).send({ error: 'not found' })
    return { steps: svc.listStepRuns(runId) }
  })

  app.patch('/workflows/:id/runs/:runId', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id: workflowId, runId } = req.params as any
    // Verify the run exists and belongs to this workflow
    const existing = svc.getRun(runId)
    if (!existing || existing.workflowId !== workflowId) {
      return reply.code(404).send({ error: 'not found' })
    }
    const body = req.body as any
    // Whitelist status values so arbitrary strings can't corrupt last_outcome
    const VALID_STATUS = ['pending', 'running', 'awaiting_approval', 'success', 'partial', 'failure', 'cancelled'] as const
    const patch: Record<string, any> = { ...body }
    if (patch.status !== undefined && !VALID_STATUS.includes(patch.status)) {
      return reply.code(400).send({ error: `Invalid status '${patch.status}'` })
    }
    const run = svc.updateRun(runId, patch)
    if (!run) return reply.code(404).send({ error: 'not found' })

    // Emit a notification when a run reaches a terminal state so the user
    // gets a toast / tray entry regardless of which tab they're on.
    if (notifSvc && (patch.status === 'success' || patch.status === 'partial' || patch.status === 'failure')) {
      const wf = svc.getWorkflow(workflowId)
      notifSvc.emit({
        eventType: patch.status === 'failure' ? 'workflow_failed' : 'workflow_completed',
        severity:  patch.status === 'success' ? 'success' : 'warning',
        workflowName: wf?.name ?? 'Workflow',
        title: wf?.name ?? 'Workflow',
        body:  patch.status === 'failure'
          ? (patch as any).errorMessage ?? 'The workflow run ended with an error.'
          : (patch as any).resultSummary ?? null,
        sourceType: 'scheduler',
        sourceId:   workflowId,
        deepLink:   `/workflows?run=${runId}`,
      }).catch(() => {})
    }

    return run
  })
}
