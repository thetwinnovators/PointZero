// daemon/src/flowtask/routes.ts
import type { FastifyInstance } from 'fastify'
import type { TaskService } from './taskService.js'

export function registerFlowTaskRoutes(
  app: FastifyInstance,
  svc: TaskService,
  requireAuth: (req: any, reply: any) => boolean,
): void {

  // ── Tasks ──────────────────────────────────────────────────────────────────

  app.get('/flowtask/tasks', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    if (q.cursor !== undefined) {
      // Cursor-based pagination (preferred for incremental loading)
      return svc.listTasksCursor({
        limit:   q.limit   ? Number(q.limit) : 25,
        cursor:  q.cursor  || null,
        enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
      })
    }
    // Offset pagination (kept for backwards compatibility)
    return { tasks: svc.listTasks({
      limit:   q.limit  ? Number(q.limit)  : 50,
      offset:  q.offset ? Number(q.offset) : 0,
      enabled: q.enabled !== undefined ? q.enabled === 'true' : undefined,
    }) }
  })

  app.post('/flowtask/tasks', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.title || !body?.scheduleType) {
      return reply.code(400).send({ error: 'title and scheduleType are required' })
    }
    try {
      return svc.createTask(body)
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.get('/flowtask/tasks/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const task = svc.getTaskWithLatestRun((req.params as any).id)
    if (!task) return reply.code(404).send({ error: 'not found' })
    return task
  })

  app.patch('/flowtask/tasks/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const task = svc.updateTask((req.params as any).id, req.body as any)
    if (!task) return reply.code(404).send({ error: 'not found' })
    return task
  })

  app.post('/flowtask/tasks/:id/enable', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.enableTask((req.params as any).id)
    return { ok: true }
  })

  app.post('/flowtask/tasks/:id/disable', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    svc.disableTask((req.params as any).id)
    return { ok: true }
  })

  app.post('/flowtask/tasks/:id/run-now', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      return svc.executeRun((req.params as any).id, 'manual')
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  app.get('/flowtask/tasks/:id/runs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    const taskId = (req.params as any).id
    if (q.cursor !== undefined) {
      return svc.listRunsCursor(taskId, {
        limit:  q.limit  ? Number(q.limit)  : 20,
        cursor: q.cursor || null,
      })
    }
    return { runs: svc.listRuns(taskId, {
      limit:  q.limit  ? Number(q.limit)  : 20,
      offset: q.offset ? Number(q.offset) : 0,
    }) }
  })

  // ── Runs ───────────────────────────────────────────────────────────────────

  app.get('/flowtask/task-runs/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const detail = svc.getRunDetail((req.params as any).id)
    if (!detail) return reply.code(404).send({ error: 'not found' })
    return detail
  })

  app.post('/flowtask/task-runs/:id/retry', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const detail = svc.getRunDetail((req.params as any).id)
    if (!detail) return reply.code(404).send({ error: 'not found' })
    try {
      return svc.executeRun(detail.taskId, 'retry')
    } catch (err: any) {
      return reply.code(400).send({ error: err.message })
    }
  })

  // ── Inbox ──────────────────────────────────────────────────────────────────

  app.get('/flowtask/inbox', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    return {
      tasks: svc.getInbox(q.tab ?? 'all', {
        limit: q.limit ? Number(q.limit) : 50,
        offset: q.offset ? Number(q.offset) : 0,
      }),
    }
  })

  // ── Calendar ───────────────────────────────────────────────────────────────

  app.get('/flowtask/calendar', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as any
    if (!q.from || !q.to) return reply.code(400).send({ error: 'from and to are required' })
    return { tasks: svc.getCalendarTasks(Number(q.from), Number(q.to)) }
  })
}
