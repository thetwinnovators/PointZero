// daemon/src/core/routes.ts
//
// What Agent Watch reads. Every number here is computed from stored records at
// request time — there is no cached summary table, because a summary that can
// go stale is the mechanism by which a dashboard starts lying about a system it
// is meant to be reporting on.
//
// §25.1: "Agent Watch must use real runtime data. Do not use fake final
// activity, static agent status, or mock tool connectivity."

import type { FastifyInstance } from 'fastify'
import type { FlowOs } from './bootstrap.js'
import { isLearningEvent, isFailureEvent, MATURITY_MEANING, type FlowEventType } from './contracts/index.js'
import { computeMetrics, healthSummary } from './observability/metrics.js'
import { buildLandscape } from './landscape.js'
import { answerQuestion, ANSWERABLE } from './ask.js'
import { SUPERSESSION_CODES, type SupersessionCode } from './contracts/index.js'
import {
  importPoschiReport, analysisTaskFor,
} from '../integrations/poschi/ingest/import.js'

/** History returned to the activity and learning feeds. Matches the page's
 *  own ceiling, so the client never asks for more than this will give. */
const ACTIVITY_LIMIT = 100

/** A report of aggregates does not reach this size. Checked before the body is
 *  parsed, so an oversized upload costs a length comparison rather than a parse. */
const MAX_IMPORT_CHARS = 1_000_000

/**
 * What has already been imported.
 *
 * Read from the task store rather than from a table of its own: every accepted
 * import creates exactly one analysis task carrying its report id and import
 * id, so the tasks ARE the record of what has been seen. One less place for two
 * sources of truth to disagree.
 */
function seenPoschiKeys(store: FlowOs['store']) {
  const messageIds = new Set<string>()
  const reportIds = new Set<string>()
  const attachmentHashes = new Set<string>()
  for (const task of store.listTasks({ limit: 500 })) {
    if (task.type !== 'poschi_report_analysis') continue
    const report = (task.inputs as any)?.poschiReport
    const id = report?.report_id
    if (typeof id === 'string' && id) reportIds.add(id)
  }
  return { messageIds, reportIds, attachmentHashes }
}

export interface CoreRouteDeps {
  os: FlowOs
  requireAuth: (req: any, reply: any) => boolean
}

export function registerCoreRoutes(app: FastifyInstance, { os, requireAuth }: CoreRouteDeps): void {
  const { store, agents, tools, orchestrator, driver } = os

  // ── System status ──────────────────────────────────────────────────────────

  app.get('/os/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const snapshots = agents.snapshotAll()
    const recent = store.listEvents({ limit: 200 })
    const metrics = computeMetrics(store, snapshots.map((a) => a.id))

    const byStatus: Record<string, number> = {}
    const byMaturity: Record<string, number> = {}
    for (const a of snapshots) {
      byStatus[a.status] = (byStatus[a.status] ?? 0) + 1
      byMaturity[a.maturity] = (byMaturity[a.maturity] ?? 0) + 1
    }

    return {
      agents: {
        total: snapshots.length,
        implemented: snapshots.filter((a) => a.hasImplementation).length,
        byStatus,
        byMaturity,
      },
      tasks: {
        running: store.listTasks({ status: ['running'], limit: 500 }).length,
        planning: store.listTasks({ status: ['planning'], limit: 500 }).length,
        queued: store.listTasks({ status: ['queued'], limit: 500 }).length,
        waitingForApproval: store.listTasks({ status: ['waiting_for_approval'], limit: 500 }).length,
        blocked: store.listTasks({ status: ['blocked'], limit: 500 }).length,
        failed: store.listTasks({ status: ['failed'], limit: 500 }).length,
        completed: store.listTasks({ status: ['completed'], limit: 500 }).length,
      },
      approvals: {
        pending: store.listApprovals({ status: 'pending', limit: 500 }).length,
      },
      tools: {
        total: tools.list().length,
        connected: tools.list().filter((t) => t.status === 'connected').length,
        errored: tools.list().filter((t) => t.status === 'error').length,
      },
      recentErrors: recent.filter((e) => isFailureEvent(e.type)).slice(0, 10),
      recentLearning: recent.filter((e) => isLearningEvent(e.type)).slice(0, 10),
      nextAction: orchestrator.determineNextAction(),
      // §21.3, in words as well as numbers. Every rate carries the sample it
      // came from, and is null rather than zero when there is nothing to
      // divide by — "no data" and "everything failed" must not render alike.
      metrics,
      health: healthSummary(metrics),
      driver: driver.status(),
      // Stated so the page can explain what a maturity label means without
      // hardcoding a second copy of the vocabulary.
      maturityMeaning: MATURITY_MEANING,
    }
  })

  // ── Agents ─────────────────────────────────────────────────────────────────

  app.get('/os/agents', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return agents.snapshotAll().map((a) => ({
      ...a,
      tools: tools.accessFor(a.id),
    }))
  })

  app.get<{ Params: { id: string } }>('/os/agents/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const snapshot = agents.snapshot(req.params.id)
    return {
      ...snapshot,
      tools: tools.accessFor(req.params.id),
      recentRuns: store.listRuns({ agentId: req.params.id, limit: 20 }),
      recentTasks: store.listTasks({ agentId: req.params.id, limit: 20 }),
      audit: store.listAudit({ agentId: req.params.id, limit: 50 }),
    }
  })

  // ── Tools ──────────────────────────────────────────────────────────────────

  app.get('/os/tools', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return tools.list().map((t) => ({
      ...t,
      // Which agents may actually reach it, resolved from the allow-list so the
      // page never has to guess.
      agentsWithAccess: t.allowedAgentIds,
    }))
  })

  app.post('/os/tools/refresh', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    await tools.refreshHealth()
    return { tools: tools.list() }
  })

  // ── Tasks ──────────────────────────────────────────────────────────────────

  app.get('/os/tasks', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { status?: string; limit?: string }
    const status = q.status ? (q.status.split(',') as any) : undefined
    return store.listTasks({ status, limit: q.limit ? Number(q.limit) : 100 })
  })

  app.get<{ Params: { id: string } }>('/os/tasks/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const timeline = orchestrator.getTaskTimeline(req.params.id)
    if (!timeline.task) { reply.code(404); return { error: 'no such task' } }
    return timeline
  })

  app.post('/os/tasks', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.title || !body?.objective) {
      reply.code(400)
      return { error: 'title and objective are required' }
    }
    return orchestrator.submitRequest({
      title: String(body.title),
      objective: String(body.objective),
      type: String(body.type ?? 'lookup'),
      goalIds: Array.isArray(body.goalIds) ? body.goalIds : [],
      inputs: body.inputs ?? {},
      priority: body.priority,
    })
  })

  app.post<{ Params: { id: string } }>('/os/tasks/:id/advance', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return orchestrator.advance(req.params.id)
  })

  app.post<{ Params: { id: string } }>('/os/tasks/:id/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const reason = String((req.body as any)?.reason ?? 'cancelled by the user')
    return orchestrator.cancelTask(req.params.id, reason)
  })

  /**
   * Set a task aside, and optionally start its replacement.
   *
   * `replaceWith` is the whole point of calling this rather than cancel: the
   * new task is created first and its id recorded on the old one, so the
   * history reads as "this was superseded by that" rather than as work that
   * stopped and unrelated work that started.
   */
  app.post<{ Params: { id: string } }>('/os/tasks/:id/supersede', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = (req.body ?? {}) as any
    const code = String(b.code ?? 'withdrawn') as SupersessionCode
    if (!SUPERSESSION_CODES.includes(code)) {
      reply.code(400)
      return { error: `code must be one of: ${SUPERSESSION_CODES.join(', ')}` }
    }
    try {
      let replacementTaskId: string | undefined
      if (b.replaceWith?.objective) {
        const old = store.getTask(req.params.id)
        const created = await orchestrator.submitRequest({
          title: String(b.replaceWith.title ?? old?.title ?? 'Replacement task'),
          objective: String(b.replaceWith.objective),
          type: String(b.replaceWith.type ?? old?.type ?? 'lookup'),
          goalIds: Array.isArray(b.replaceWith.goalIds) ? b.replaceWith.goalIds : (old?.goalIds ?? []),
        })
        replacementTaskId = created.id
      }
      const out = await orchestrator.supersedeTask(req.params.id, {
        code,
        detail: String(b.detail ?? 'superseded'),
        replacementTaskId,
      })
      return { ...out, replacementTaskId }
    } catch (e: any) {
      reply.code(409)
      return { error: String(e?.message ?? e) }
    }
  })

  app.post<{ Params: { id: string } }>('/os/tasks/:id/retry', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      return await orchestrator.retryTask(req.params.id)
    } catch (e: any) {
      // A refusal to retry is a real answer, not a server fault — the user
      // needs to see why rather than a 500.
      reply.code(409)
      return { error: String(e?.message ?? e) }
    }
  })

  // ── Approvals ──────────────────────────────────────────────────────────────

  app.get('/os/approvals', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { status?: string }
    return store.listApprovals({ status: q.status as any, limit: 200 })
  })

  app.post<{ Params: { id: string } }>('/os/approvals/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as { decision?: string; note?: string }
    if (body?.decision !== 'approved' && body?.decision !== 'denied') {
      reply.code(400)
      return { error: 'decision must be "approved" or "denied"' }
    }
    try {
      const task = await orchestrator.resolveApproval(req.params.id, body.decision, body.note)
      return { ok: true, task }
    } catch (e: any) {
      reply.code(409)
      return { error: String(e?.message ?? e) }
    }
  })

  // ── Activity and learning ──────────────────────────────────────────────────

  app.get('/os/events', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { types?: string; since?: string; limit?: string }
    return store.listEvents({
      types: q.types ? q.types.split(',') : undefined,
      since: q.since,
      limit: q.limit ? Number(q.limit) : 100,
    })
  })

  app.get('/os/learning', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const learningTypes = store.listEvents({ limit: 500 })
      .filter((e) => isLearningEvent(e.type))
      .map((e) => e.type)
    return {
      events: store.listEvents({
        types: [...new Set(learningTypes)] as FlowEventType[],
        limit: ACTIVITY_LIMIT,
      }),
      memoryCandidates: store.listMemoryCandidates({ limit: 50 }),
      lessons: store.listLessons(50),
      outcomes: store.listOutcomes(50),
      evidence: store.listEvidence({ limit: 50 }),
    }
  })

  /**
   * The whole scene in one read.
   *
   * One request so the landscape is assembled from a single moment — six
   * separate reads would let it show an agent working on a task another
   * response already reported finished.
   */
  app.get('/os/landscape', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return buildLandscape(os)
  })

  /**
   * Ask about the runtime in plain language.
   *
   * Read-only, and deliberately so: asking a question must never start work.
   * The line between "tell me what is happening" and "go and do something"
   * is the line the whole permission model rests on, and a question that
   * quietly spawned four agents would erase it.
   */
  app.post('/os/ask', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const question = String((req.body as any)?.question ?? '').trim()
    if (!question) {
      reply.code(400)
      return { error: 'question is required', answerable: ANSWERABLE }
    }
    return answerQuestion(os, question)
  })

  // ── Poschi report import ───────────────────────────────────────────────────
  //
  // The manual door. It reaches exactly the same gate as the email path — same
  // schema check, same refusal of raw records, same dedupe keys — because a
  // manual path with looser checks would not be a convenience, it would be the
  // way in. What differs is provenance, and the record says so: a file somebody
  // chose is a weaker claim about where a number came from than a message a
  // verified sender sent, and the analysis inherits that.

  app.post('/os/poschi/reports/import', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any

    const rawContent = typeof body?.content === 'string' ? body.content : null
    if (!rawContent) {
      reply.code(400)
      return { error: 'content is required — the JSON report, as text' }
    }
    if (rawContent.length > MAX_IMPORT_CHARS) {
      reply.code(413)
      return { error: `the file is ${rawContent.length} characters, over the ${MAX_IMPORT_CHARS} limit` }
    }

    const result = importPoschiReport({
      content: Buffer.from(rawContent, 'utf8'),
      filename: String(body?.filename ?? 'poschi-intelligence-report.json'),
      declaredMime: 'application/json',
      source: {
        kind: 'manual_upload',
        filename: String(body?.filename ?? 'poschi-intelligence-report.json'),
        uploadedAt: new Date().toISOString(),
        uploadedBy: body?.uploadedBy ? String(body.uploadedBy) : undefined,
      },
      // Read from what has already been imported, so a second upload of the
      // same week is recognised rather than analysed twice.
      seen: seenPoschiKeys(store),
    })

    if (!result.ok) {
      // 200 with a rejection, not an error status: a refused report is a
      // recorded outcome the user needs to read, not a failed request.
      await os.bus.emit({
        type: 'task_blocked',
        actorType: 'system', actorId: 'poschi-intelligence',
        title: `Poschi import ${result.record.status}`,
        summary: result.record.status === 'duplicate'
          ? `Already imported (matched on ${result.record.duplicateOf}).`
          : `Refused: ${(result.record.rejections ?? []).slice(0, 2).map((r) => r.detail).join(' ')}`,
        metadata: { importId: result.record.id, reportId: result.record.reportId },
      })
      return { accepted: false, import: result.record }
    }

    const task = await orchestrator.submitRequest(analysisTaskFor(result.record, result.report))
    return { accepted: true, import: result.record, task }
  })

  // ── Background driver ──────────────────────────────────────────────────────

  app.get('/os/driver', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return driver.status()
  })

  app.post('/os/driver/pause', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    driver.pause()
    return driver.status()
  })

  app.post('/os/driver/resume', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    driver.resume()
    return driver.status()
  })

  /** One pass, now. Useful when the user does not want to wait for the tick,
   *  and the only way to see what the driver skipped and why. */
  app.post('/os/driver/tick', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return driver.tick()
  })

  // ── Goals ──────────────────────────────────────────────────────────────────

  app.get('/os/goals', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return store.listGoals()
  })

  app.post('/os/goals', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const b = req.body as any
    if (!b?.title || !b?.area) {
      reply.code(400)
      return { error: 'title and area are required' }
    }
    return store.createGoal({
      title: String(b.title),
      description: b.description,
      area: b.area,
      status: b.status ?? 'active',
      priority: b.priority ?? 'medium',
      targetMetric: b.targetMetric,
      targetValue: b.targetValue,
      currentValue: b.currentValue,
      unit: b.unit,
      linkedEntityIds: Array.isArray(b.linkedEntityIds) ? b.linkedEntityIds : [],
      dueAt: b.dueAt,
    })
  })
}
