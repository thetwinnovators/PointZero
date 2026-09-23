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
import { checkReportInput } from '../integrations/poschi/ingest/schema.js'
import { classifyUpload } from '../integrations/poschi/ingest/classify.js'
import { POSCHI_SCOPE } from '../integrations/poschi/reports/types.js'
import { checkErrorReportInput } from '../integrations/poschi/ingest/errorSchema.js'
import { triage } from '../integrations/poschi/errors/triage.js'
import { runFeedPull, isFeedView } from '../integrations/poschi/errors/runFeedPull.js'
import { readFeedCredential } from '../integrations/poschi/errors/feedClient.js'
import { readGithubCredential, checkRepoAccess, listAccessibleRepos } from '../integrations/github/client.js'
import {
  deriveFromRepo, writeStoredSitemap, readStoredSitemap,
} from '../integrations/poschi/sitemap/fromRepo.js'
import {
  auditRepo, writeStoredAudit, readStoredAudit, auditSummary,
} from '../integrations/poschi/instrumentation/fromRepo.js'
import { renderAuditReportPdf } from '../integrations/poschi/instrumentation/auditPdf.js'
import {
  runAnalyses, writeStoredAnalyses, readStoredAnalyses, DEFAULT_ROOT,
  type StoredAnalyses,
} from '../integrations/poschi/product/runAnalyses.js'
import {
  appendHealth, readHealth, scoreOf, overallOf, type HealthPoint,
} from '../integrations/poschi/score/history.js'
import {
  writeUpAnalyses, readWriteUp, writeWriteUp, isCurrent, type WriteUp,
} from '../integrations/poschi/comprehend/writeUp.js'
import { readLocalSource } from '../integrations/poschi/product/localRepo.js'


/**
 * Bumped when a change to an analyser would move a score on its own.
 *
 * It rides on every history point so a step in the trend line can be read as
 * what it is: a change in the product, or a change in the ruler.
 */
const POSCHI_ANALYSIS_VERSION = 1
import { renderProductReportPdf } from '../integrations/poschi/product/productPdf.js'
import { renderQualityReportPdf } from '../integrations/poschi/quality/qualityPdf.js'
import { renderMoneyReportPdf } from '../integrations/poschi/monetization/moneyPdf.js'
import { renderSeoReportPdf, renderSeoReportMarkdown } from '../integrations/poschi/seo/seoPdf.js'
import {
  renderMarketReportPdf, renderMarketReportMarkdown,
} from '../integrations/poschi/marketplace/marketPdf.js'
import {
  renderJourneyReportPdf, renderJourneyReportMarkdown,
} from '../integrations/poschi/journeys/journeyPdf.js'
import type { DocMarkdownResult } from '../integrations/poschi/reports/findingsMarkdown.js'
import {
  renderComplianceReportPdf, renderComplianceReportMarkdown,
} from '../integrations/poschi/compliance/compliancePdf.js'
import { buildSecurityMarkdown } from '../integrations/poschi/security/securityMarkdown.js'
import { renderSecurityPdf } from '../integrations/poschi/security/securityPdf.js'

/**
 * Cover facts for the security assessment.
 *
 * `revision` is null deliberately: the Poschi checkout carries no `.git`, and a
 * report that invented a revision would be claiming a precision it does not
 * have. The renderer prints the absence in words instead.
 */
function securityMeta(stored: { root: string; analysedAt: string; security: { scanned: number } }) {
  return {
    root: stored.root,
    revision: null,
    filesPresent: stored.security.scanned,
    date: stored.analysedAt.slice(0, 10),
  }
}


import { runVentureLoop } from '../integrations/poschi/venture/analyse.js'
import { readStoredVenture, writeStoredVenture } from '../integrations/poschi/venture/store.js'
import {
  renderVentureReportPdf, renderVentureReportMarkdown,
} from '../integrations/poschi/venture/venturePdf.js'
import { renderProductReportMarkdown } from '../integrations/poschi/product/productMarkdown.js'
import { renderQualityReportMarkdown } from '../integrations/poschi/quality/qualityMarkdown.js'
import { renderMoneyReportMarkdown } from '../integrations/poschi/monetization/moneyMarkdown.js'
import { renderErrorReportPdf } from '../integrations/poschi/errors/errorPdf.js'
import { buildErrorPrompts } from '../integrations/poschi/errors/errorPrompts.js'
import {
  readChecklist, setChecklistState, entryFor, countStates,
  CHECKLIST_STATES, type ChecklistState,
} from '../integrations/poschi/errors/checklist.js'
import { savePoschiContext } from '../integrations/poschi/decisions/context.js'
import { exportReportPdf } from '../integrations/poschi/reports/export.js'
import { loadDeliveryConfig } from '../integrations/poschi/reports/driveDestination.js'
import {
  buildDeliveryPackage, renderPackageForApproval, DRIVE_LINK_PLACEHOLDER,
  type PoschiDeliveryPackage,
} from '../integrations/poschi/reports/deliveryPackage.js'
import { executeDelivery } from '../integrations/poschi/reports/deliveryExecutor.js'
import {
  fileReportToDocuments, resolveReportPath, downloadNameFor, POSCHI_FOLDER_NAME,
  reportsDir, storedPdfName,
  type DocumentStore,
} from '../integrations/poschi/reports/fileToDocuments.js'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/** History returned to the activity and learning feeds. Matches the page's
 *  own ceiling, so the client never asks for more than this will give. */
const ACTIVITY_LIMIT = 100

/** How much of one day's audit is sent at a time. A busy day exceeds it, which
 *  is why the response also carries the day's true total — the reader is told
 *  the list is capped rather than shown a slice presented as the whole day. */
const DAY_EVENT_LIMIT = 500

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

/**
 * The email body.
 *
 * Assembled from the report rather than written, and carrying the Critic's
 * ceiling and every limitation. A covering note that summarised the report more
 * confidently than the report itself does would be the one place all the care
 * taken upstream could be quietly undone — the reader sees the email first, and
 * many will read nothing else.
 */
function deliveryBody(report: any): string {
  return [
    `The Poschi intelligence report for ${report.period.start} to ${report.period.end} is ready.`,
    '',
    report.executiveSummary,
    '',
    `Claim strength: ${report.criticReview?.causalConfidence ?? 'not reviewed'} - `
      + `${String(report.criticReview?.framing ?? 'no claim').replace(/_/g, ' ')}.`,
    `Critic verdict: ${String(report.criticReview?.recommendation ?? 'none recorded').replace(/_/g, ' ')}.`,
    '',
    'Important limitations:',
    ...(report.limitations ?? []).map((l: string) => `  - ${l}`),
    '',
    ...(report.recommendations?.length
      ? ['Recommended next action:', `  ${report.recommendations[0].action}`, '']
      : []),
    `Report: ${DRIVE_LINK_PLACEHOLDER}`,
    '',
    `${String(report.classification).replace(/_/g, ' ')} - ${String(report.privacyLevel).replace(/_/g, ' ')}.`,
    'This describes what the data shows. Nothing in it establishes a cause.',
  ].join('\n')
}

export interface CoreRouteDeps {
  os: FlowOs
  requireAuth: (req: any, reply: any) => boolean
  /** The two transports delivery needs. Absent when Google is not connected,
   *  and absence is reported rather than throwing — "not set up" and "broken"
   *  are different answers. */
  drive?: import('../integrations/poschi/reports/deliveryExecutor.js').DriveTransport
  mail?: import('../integrations/poschi/reports/deliveryExecutor.js').MailTransport
  /** The knowledge store, for filing finished reports into My Documents. */
  documents?: DocumentStore
  /** Where the PDFs are written and served from. */
  configDir?: string
}

export function registerCoreRoutes(app: FastifyInstance, deps: CoreRouteDeps): void {
  const { os, requireAuth } = deps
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

  // ── Experiments ────────────────────────────────────────────────────────────
  //
  // Flow Lab designs an experiment and stops, on purpose: it never runs one.
  // These are the far side of that gap, and until they existed the record was
  // write-once — five experiments sat at `active` with a null result for four
  // days because there was nowhere for a result to go, which is why Flow Lab
  // had never completed anything.

  app.get('/os/experiments', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { status?: string; taskId?: string }
    const status = q.status ? q.status.split(',') as any : undefined
    return { experiments: store.listExperiments({ status, taskId: q.taskId, limit: 200 }) }
  })

  app.post<{ Params: { id: string } }>('/os/experiments/:id/conclude', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as {
      result?: string; interpretation?: string; confidence?: number; verdict?: string
    }

    const result = String(body.result ?? '').trim()
    if (!result) {
      reply.code(400)
      return { error: 'result is required — what actually happened, in the words of whoever watched it' }
    }
    // The verdict is the observer's. The criteria were written down before the
    // experiment ran precisely so a person compares the result against them;
    // inferring "as_expected" from the prose here would defeat the one thing
    // pre-declared criteria are for.
    const VERDICTS = ['better_than_expected', 'as_expected', 'worse_than_expected', 'inconclusive']
    const verdict = String(body.verdict ?? '')
    if (!VERDICTS.includes(verdict)) {
      reply.code(400)
      return { error: `verdict must be one of ${VERDICTS.join(', ')} — the criteria were stated in advance` }
    }

    const experiment = store.getExperiment(req.params.id)
    if (!experiment) { reply.code(404); return { error: `no experiment ${req.params.id}` } }

    try {
      // The outcome is written first and the experiment points at it, so an
      // experiment marked concluded can never lack the record of what happened.
      const outcome = store.createOutcome({
        experimentId: experiment.id,
        taskId: experiment.linkedTaskIds[0],
        summary: `${experiment.title}: ${result.slice(0, 160)}`,
        expected: experiment.expectedOutcome,
        actual: result,
        verdict: verdict as any,
        measurements: [],
        goalIds: experiment.linkedGoalIds,
      })
      const concluded = store.concludeExperiment(experiment.id, {
        result,
        interpretation: body.interpretation,
        confidence: typeof body.confidence === 'number' ? body.confidence : undefined,
        outcomeId: outcome.id,
      })
      await os.bus.emit({
        type: 'outcome_recorded',
        actorType: 'user', actorId: 'user',
        taskId: experiment.linkedTaskIds[0],
        title: `Experiment concluded: ${experiment.title}`,
        summary: `${verdict.replace(/_/g, ' ')} — ${result.slice(0, 160)}`,
        metadata: { experimentId: experiment.id, outcomeId: outcome.id },
      })
      return { experiment: concluded, outcome }
    } catch (e: any) {
      // Concluding twice is refused by the store. A second result overwriting
      // the first is how an inconvenient outcome becomes a convenient one.
      reply.code(409)
      return { error: String(e?.message ?? e) }
    }
  })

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

  // ── History ────────────────────────────────────────────────────────────────
  //
  // The rail shows the last 40 events; this is everything, by day.
  //
  // `coverage` travels with the counts on purpose. A calendar square showing
  // "0" says the system was quiet that day, and for any day before the record
  // begins it actually means nobody was watching — the two are identical once a
  // number reaches a grid square, so the page is given what it needs to draw
  // them differently.
  app.get('/os/history', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const q = req.query as { from?: string; to?: string; day?: string }

    const counts = store.eventDayCounts({ from: q.from, to: q.to })

    // One day's actions, when the page asks for one. A UTC day, matched by the
    // same expression the counts are grouped on — a mismatch here would show a
    // square reading 12 and a list holding 9.
    const day = q.day ? store.eventsOnDay(q.day, DAY_EVENT_LIMIT) : { events: [], total: 0 }

    return {
      days: counts.days,
      coverage: {
        firstRecordedAt: counts.firstRecordedAt,
        lastRecordedAt: counts.lastRecordedAt,
        note: counts.firstRecordedAt
          ? 'Days before the first recorded event are not empty days — nothing was being recorded yet.'
          : 'Nothing has been recorded yet.',
      },
      day: q.day ?? null,
      events: day.events.map((e) => ({
        id: e.id, type: e.type, actorId: e.actorId, actorType: e.actorType,
        title: e.title, summary: e.summary, taskId: e.taskId, createdAt: e.createdAt,
      })),
      // The day's real total, alongside however many are being sent. A list of
      // 500 drawn under a square reading 920 is the same lie as an empty one,
      // told more quietly — so the page is given both and can say it is capped.
      dayTotal: day.total,
      dayTruncated: day.total > day.events.length,
      totalInRange: counts.days.reduce((n, d) => n + d.count, 0),
    }
  })

  /**
   * Outcomes per agent, for the scoreboard tabs.
   *
   * The registry is joined in here rather than left to the page, so an agent
   * that was never built arrives marked `implemented: false` instead of as a
   * row of zeroes. A zero beside a name reads as "tried and achieved nothing";
   * for a blueprint agent the truth is that there was nothing to try with.
   */
  app.get('/os/scoreboard', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const board = store.agentScoreboard()
    const snapshots = agents.snapshotAll()
    const byAgent = new Map(board.agents.map((a) => [a.agentId, a]))

    return {
      dayStart: board.dayStart,
      weekStart: board.weekStart,
      agents: snapshots.map((a) => {
        const s = byAgent.get(a.id)
        return {
          agentId: a.id,
          name: a.name,
          implemented: a.hasImplementation && a.maturity !== 'planned',
          completedToday: s?.completedToday ?? 0,
          completedWeek: s?.completedWeek ?? 0,
          completedAll: s?.completedAll ?? 0,
          blockedNow: s?.blockedNow ?? 0,
          failedAll: s?.failedAll ?? 0,
          lastCompletedAt: s?.lastCompletedAt ?? null,
        }
      }),
    }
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

    // ── One door, two documents ──
    //
    // A weekly report and the business context file arrive from different
    // places and go to different destinations, and there is one upload button.
    // Feeding the context file to the report path produced a list of seven
    // missing report fields: accurate, and useless, because it described what
    // the document was not and never named the door it wanted.
    //
    // Classified structurally, before either schema runs. A document matching
    // neither shape, or both, is refused rather than routed on a guess.
    let parsed: unknown
    try {
      parsed = JSON.parse(rawContent)
    } catch {
      parsed = null
    }
    const kind = parsed === null ? null : classifyUpload(parsed)

    if (kind && kind.kind === 'context') {
      const saved = savePoschiContext(parsed, join(deps.configDir ?? '', 'poschi-context.json'))
      if (!saved.ok) {
        await os.bus.emit({
          type: 'task_blocked',
          actorType: 'system', actorId: 'poschi-context-import',
          title: 'Business context file refused',
          summary: saved.state === 'refused'
            ? saved.rejections.slice(0, 3).map((r) => `${r.path}: ${r.detail}`).join('; ')
            : saved.detail,
        })
        return { accepted: false, kind: 'context', contextError: saved }
      }
      await os.bus.emit({
        type: 'task_completed',
        actorType: 'system', actorId: 'poschi-context-import',
        title: 'Business context updated',
        summary: `${saved.context.levers.length} lever(s), ${saved.context.changes.length} change(s) `
          + `(${saved.changesKept} kept from the previous file). Reports built from here on will use it.`,
        metadata: { warnings: saved.warnings },
      })
      return {
        accepted: true,
        kind: 'context',
        context: {
          levers: saved.context.levers.length,
          surfaces: saved.context.surfaces.length,
          changes: saved.context.changes.length,
          changesKept: saved.changesKept,
          changesAdded: saved.changesAdded,
          metricDefinitions: saved.context.metricDefinitions.length,
          warnings: saved.warnings,
        },
      }
    }

    // ── An error digest ────────────────────────────────────────────────────
    //
    // A different document from the weekly report and a different destination,
    // which is why the classifier had to learn to tell them apart: a digest
    // carries `report_type`, `report_id` and `source_system` exactly as a
    // report does, and keying on those sent every digest to the report door to
    // be refused for having no `metrics`.
    //
    // Nothing here is queued for an agent. Triage is deterministic — grouping,
    // classification and ranking are arithmetic over what arrived — so the
    // work is done at the door and the task is created complete. Queuing it
    // would put a spinner in front of a result that already exists.
    if (kind && kind.kind === 'error_digest') {
      const check = checkErrorReportInput(parsed, Buffer.byteLength(rawContent, 'utf8'))
      if (!check.ok) {
        await os.bus.emit({
          type: 'task_blocked',
          actorType: 'system', actorId: 'poschi-errors',
          title: 'Error digest refused',
          summary: check.rejections.slice(0, 3).map((r) => `${r.path}: ${r.detail}`).join('; '),
        })
        // 200 with a refusal, like the report door: a refused upload is a
        // recorded outcome somebody needs to read, not a failed request.
        return { accepted: false, kind: 'error_digest', rejections: check.rejections }
      }

      // Same rule as the weekly report. A second upload of the same digest
      // would produce two tasks claiming to be the same window, and nothing
      // downstream could tell which one anybody had read.
      const already = store.listTasks({ limit: 500 }).find((t) =>
        t.type === 'poschi_error_digest'
        && (t.inputs as any)?.poschiErrorDigest?.report_id === check.report.reportId)
      if (already) {
        return {
          accepted: false, kind: 'error_digest', duplicateOf: already.id,
          detail: `${check.report.reportId} has already been imported. Send a digest with a new `
            + 'report_id, or delete the existing one first.',
        }
      }

      const groups = triage(check.report)
      const blind = groups.filter((g) => !g.actionable).length
      const p0 = groups.filter((g) => g.rank === 'P0').length

      const task = store.createTask({
        title: `Poschi errors, ${check.report.period.from} to ${check.report.period.to}`,
        objective: `triage the poschi error digest for ${check.report.period.from} to ${check.report.period.to}`,
        type: 'poschi_error_digest',
        requestedBy: 'user',
        // Complete on arrival: there is no later step that changes the answer.
        status: 'completed',
        // The payload is retained so the digest can be re-rendered after the
        // triage or the document changes, exactly as the weekly report is.
        inputs: { poschiErrorDigest: parsed, domainScope: POSCHI_SCOPE },
        outputs: {
          poschiErrorGroups: groups,
          poschiErrorSummary: {
            reportId: check.report.reportId,
            events: check.report.events.length,
            groups: groups.length,
            p0,
            notActionable: blind,
            hasDenominators: check.report.traffic.length > 0,
          },
        },
        statusMessage: groups.length === 0
          ? 'No errors were reported in this window.'
          : `${groups.length} group${groups.length === 1 ? '' : 's'}${p0 ? `, ${p0} at P0` : ''}`
            + `${blind ? `, ${blind} not actionable without sourcemaps` : ''}.`,
      })

      await os.bus.emit({
        type: 'task_completed',
        actorType: 'system', actorId: 'poschi-errors', taskId: task.id,
        title: `Triaged ${check.report.events.length} error event(s) into ${groups.length} group(s)`,
        summary: task.statusMessage ?? '',
        metadata: { reportId: check.report.reportId, taskId: task.id, p0, notActionable: blind },
      })

      return { accepted: true, kind: 'error_digest', task, groups: groups.length, p0, notActionable: blind }
    }

    if (kind && kind.kind === null && kind.code !== 'not_an_object') {
      // Recognised as neither, or as both. Say what each looks like rather than
      // running one schema and reporting its fields as missing.
      return { accepted: false, kind: null, classification: kind }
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

  // ── Regenerating a report from the payload it came from ───────────────────
  //
  // The analysis changes. Sections get added — the funnel and the per-screen
  // aggregates were parsed, checked for personal fields and then read by
  // nothing for months — and every report drafted before that change is
  // missing them. The payload is still on the task that analysed it, so the
  // report can be built again rather than the data being re-uploaded.
  //
  // ── It never overwrites ───────────────────────────────────────────────────
  //
  // A regenerated report is a NEW VERSION, produced by a new task, and the
  // original is left exactly as it was. Two reasons, and both are the same
  // reason:
  //
  //   An approval binds to a sha256 of the exported bytes. Rewriting a report
  //   in place would leave that approval pointing at a document nobody
  //   approved, and nothing downstream could tell.
  //
  //   The old report may already have been sent. What a client has on their
  //   desk has to stay findable, and "v1, superseded by v2" is a record;
  //   silently different bytes under the same id is not.
  //
  // It also runs the whole pipeline again, Critic included, rather than
  // re-rendering the stored draft. A report that skipped review because it was
  // "only a re-render" would be the one document in this system whose findings
  // nobody checked.
  app.post<{ Params: { taskId: string }; Body: { reason?: string } }>(
    '/os/poschi/reports/:taskId/regenerate',
    async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const task = store.getTask(req.params.taskId)
      if (!task) { reply.code(404); return { error: 'no such task' } }
      if (task.type !== 'poschi_report_analysis') {
        reply.code(400)
        return { error: 'that task is not a Poschi report analysis' }
      }

      const raw = (task.inputs as any)?.poschiReport
      if (!raw) {
        reply.code(400)
        return {
          error: 'this task carries no source payload, so its report cannot be rebuilt',
          detail: 'Reports imported before the payload was retained on the task can only be regenerated '
            + 'by uploading the original file again.',
        }
      }

      // Re-validated, not trusted. It has been sitting in a database since it
      // was written, the schema has moved on, and the one thing worse than
      // refusing to regenerate is regenerating from something that no longer
      // parses the way the analysis assumes.
      const check = checkReportInput(raw)
      if (!check.ok) {
        reply.code(400)
        return {
          error: 'the stored payload no longer validates against the current schema',
          rejections: check.rejections.slice(0, 5),
        }
      }

      // The next version is one past the highest this report has reached,
      // across every task that has analysed it. Counting regenerations would
      // give the same number twice if one of them failed.
      const reportId = check.report.reportId
      let highest = 0
      for (const t of store.listTasks({ limit: 500 })) {
        if (t.type !== 'poschi_report_analysis') continue
        if ((t.inputs as any)?.poschiReport?.report_id !== reportId) continue
        const v = Number((t.outputs as any)?.poschiReport?.version ?? (t.inputs as any)?.reportVersion ?? 1)
        if (Number.isFinite(v) && v > highest) highest = v
      }

      const nextVersion = Math.max(1, highest) + 1
      const submitted = await orchestrator.submitRequest(analysisTaskFor(
        {
          id: `regen_${task.id}`,
          reportId,
          status: 'accepted',
          receivedAt: new Date().toISOString(),
        } as any,
        check.report,
        {
          version: nextVersion,
          regeneratedFromTaskId: task.id,
          reason: req.body?.reason ? String(req.body.reason).slice(0, 400) : undefined,
        },
      ))

      await os.bus.emit({
        type: 'task_started',
        actorType: 'system', actorId: 'poschi-intelligence',
        title: `Regenerating ${reportId} at v${nextVersion}`,
        summary: `Rebuilding from the payload on ${task.id}. The existing report is untouched: this `
          + 'produces a new version, reviewed by the Critic like any other.',
        metadata: { fromTaskId: task.id, taskId: submitted.id, reportId, version: nextVersion },
      })

      return {
        accepted: true,
        reportId,
        version: nextVersion,
        regeneratedFromTaskId: task.id,
        task: submitted,
      }
    },
  )

  // ── Filing reports into My Documents ───────────────────────────────────────
  //
  // The document holds the report as markdown, because My Documents renders
  // text — filed as bytes it would be a row with a download button and nothing
  // to read, unsearchable and invisible to anything that looks at content. The
  // PDF sits beside it and is served by the route below.

  app.post<{ Params: { taskId: string } }>('/os/poschi/reports/:taskId/file', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    if (!deps.documents) { reply.code(503); return { error: 'the document store is not wired' } }

    const task = store.getTask(req.params.taskId)
    if (!task) { reply.code(404); return { error: 'no such task' } }
    const report = (task.outputs as any)?.poschiReport
    if (!report) {
      reply.code(400)
      return { error: 'this task carries no reviewed Poschi report' }
    }

    const result = await fileReportToDocuments({
      report,
      store: deps.documents,
      configDir: deps.configDir ?? '',
    })
    if (!result.ok) { reply.code(400); return { error: 'the report could not be filed', rejections: result.rejections } }

    await os.bus.emit({
      type: 'task_completed',
      actorType: 'agent', actorId: 'poschi-report-export', taskId: task.id,
      title: `Filed ${result.filed.pdfFilename} to ${POSCHI_FOLDER_NAME}`,
      summary: `Document ${result.filed.documentId}`,
      metadata: { documentId: result.filed.documentId, pdfSha256: result.filed.pdfSha256 },
    })
    return result.filed
  })

  // ── Pulling Poschi's agent error feed ──────────────────────────────────────
  //
  // The one thing in this integration that is fetched rather than sent. It
  // earns the exception: the endpoint exists to be pulled by an agent, identity
  // is never selected into it, and messages and stacks are scrubbed before they
  // leave. The grouping is already done on their side.
  //
  // Read only. `claim`, `release` and `resolve` write to POSCHI's database and
  // appear in their admin panel under this agent's name — that is a different
  // decision from reading, and it is not made here.
  //
  // The result becomes an ordinary digest task, so the triage, the report, the
  // PDF and the checklist all work on it unchanged.
  app.post<{ Body: { status?: string; limit?: number } }>(
    '/os/poschi/errors/pull',
    async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const result = await runFeedPull({
        store,
        configDir: deps.configDir ?? '',
        requestedBy: 'user',
        status: req.body?.status,
        limit: req.body?.limit,
      })

      if (!result.ok) {
        reply.code(result.code === 'unconfigured' ? 400 : 502)
        return {
          error: result.code === 'unconfigured'
            ? 'the agent feed is not configured'
            : 'the feed could not be read',
          status: result.status,
          detail: result.detail,
        }
      }

      await os.bus.emit({
        type: 'task_completed',
        actorType: 'system', actorId: 'poschi-errors', taskId: result.taskId,
        title: `Pulled the Poschi agent feed: ${result.groups} open`,
        summary: `${result.p0} at P0, ${result.notActionable} not actionable.`,
        metadata: { taskId: result.taskId, groups: result.groups, p0: result.p0 },
      })

      return {
        accepted: true,
        ...result,
        // Said on every pull, not only in the document: the ordering is weaker
        // than the one uploaded digests get.
        note: 'The feed carries no role, so reach was inferred from the route. An anonymous failure on '
          + 'an unrecognised route will not rise as far as it should.',
      }
    },
  )

  // What the token can see at all. The answer to a 404 on the repository you
  // wanted, which GitHub gives identically for "does not exist" and "your token
  // is not scoped to it".
  app.get('/os/github/repos', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const cred = readGithubCredential(deps.configDir ?? '')
    if (!cred.ok) {
      reply.code(400)
      return { error: 'no github token is configured', detail: cred.reason }
    }

    const list = await listAccessibleRepos(cred.credential)
    if (!list.ok) {
      reply.code(502)
      return { error: 'the repository list could not be read', detail: list.reason }
    }
    return { repos: list.repos, count: list.repos.length }
  })

  // ── Which of the events we asked for actually exist ────────────────────────
  //
  // The weekly report's top recommendation is usually the instrumentation gap,
  // and until now that was established by a digest arriving with a stage set to
  // instrumented:false — a week after the fact, and only for stages POSCHI
  // thought to declare. This reads the source and answers it directly.
  //
  // What it can establish is bounded and the answer says so: a name appearing
  // in source is evidence, not proof that the event fires.
  app.post<{ Body: { repo?: string; ref?: string; maxFiles?: number } }>(
    '/os/poschi/instrumentation/audit',
    async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const cred = readGithubCredential(deps.configDir ?? '')
      if (!cred.ok) {
        reply.code(400)
        return { error: 'no github token is configured', detail: cred.reason }
      }

      const repo = String(req.body?.repo ?? cred.credential.repos[0] ?? '').trim()
      if (!repo) {
        reply.code(400)
        return {
          error: 'repo is required',
          detail: 'Pass it as owner/name, or record one on the GitHub connection.',
        }
      }

      const r = await auditRepo(cred.credential, repo, {
        ref: req.body?.ref,
        maxFiles: req.body?.maxFiles,
      })
      if (!r.ok) {
        reply.code(502)
        return { error: 'the repository could not be audited', detail: r.reason, status: r.status ?? null }
      }

      writeStoredAudit(deps.configDir ?? '', r.stored)
      return {
        audited: true,
        repo: r.stored.repo,
        ref: r.stored.ref,
        summary: auditSummary(r.stored),
        filesScanned: r.stored.filesScanned,
        filesTotal: r.stored.filesTotal,
        complete: r.stored.complete,
        caveat: r.stored.caveat,
        funnels: r.stored.funnels.map((f) => ({
          resource: f.resource,
          measurable: f.measurable,
          blind: f.blind,
          blockedOnFeature: f.blockedOnFeature,
          reading: f.reading,
        })),
        emitters: r.stored.emitters,
        vendors: r.stored.vendors,
        entities: r.stored.entities,
      }
    },
  )

  // The audit as its own document. Separate from the weekly report and from the
  // error digest because it answers a prior question — whether anything can be
  // measured — and folding it into a report about funnels would bury the finding
  // that decides whether that report means anything.
  app.get('/os/poschi/instrumentation/pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const stored = readStoredAudit(deps.configDir ?? '')
    if (!stored) {
      reply.code(404)
      return {
        error: 'no audit has been run',
        detail: 'POST /os/poschi/instrumentation/audit first. There is no document until there is '
          + 'something to report, and an empty one would read as a product with nothing instrumented.',
      }
    }

    const r = await renderAuditReportPdf(stored, {
      repo: stored.repo, ref: stored.ref, auditedAt: stored.auditedAt,
    })
    if (!r.ok) {
      reply.code(422)
      return { error: 'the document was refused', rejections: r.rejections }
    }

    reply.header('Content-Type', 'application/pdf')
    reply.header(
      'Content-Disposition',
      `inline; filename="poschi-instrumentation-audit-${stored.auditedAt.slice(0, 10)}.pdf"`,
    )
    reply.header('X-Document-Sha256', r.sha256)
    return reply.send(r.bytes)
  })

  app.get('/os/poschi/instrumentation', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const stored = readStoredAudit(deps.configDir ?? '')
    // Null rather than an empty audit: nobody has looked, which is not the same
    // as nothing being instrumented.
    return stored ? { ...stored, summary: auditSummary(stored) } : { audited: false }
  })

  // ── The three source-derived reviews ────────────────────────────────
  //
  // Read once, analysed three ways, stored together. Running them separately
  // would let two reports disagree about what they had read.
  /**
   * One health point from a completed analysis.
   *
   * Lives here rather than beside the storage because it is the only place
   * that already knows both the analysis shape and the scoring rule; putting
   * it in either module would make the two depend on each other.
   *
   * Monetization and the marketing scan are scored as null on purpose. Both
   * report opportunity rather than damage, and a product that has not built a
   * second revenue stream or a referral programme is not unhealthy.
   */
  const healthFrom = (stored: StoredAnalyses): HealthPoint => {
    const sections: Record<string, number | null> = {
      product: scoreOf(stored.opportunities as never),
      quality: scoreOf(stored.quality.findings as never),
      seo: scoreOf(stored.seo.findings as never),
      marketplace: scoreOf(stored.marketplace.findings as never),
      journeys: scoreOf(stored.journeys.findings as never),
      compliance: scoreOf(stored.compliance.findings as never),
      security: scoreOf(stored.security.findings as never),
      // Unscored, and excluded from the overall figure.
      monetization: null,
      marketing: null,
    }

    const counts: Record<string, number> = {}
    const every = [
      ...stored.opportunities, ...stored.quality.findings, ...stored.seo.findings,
      ...stored.marketplace.findings, ...stored.journeys.findings,
      ...stored.compliance.findings, ...stored.security.findings,
    ] as Array<{ severity?: string }>
    for (const f of every) {
      const sev = f.severity ?? 'info'
      counts[sev] = (counts[sev] ?? 0) + 1
    }

    return {
      at: stored.analysedAt,
      filesScanned: stored.filesScanned,
      filesTotal: stored.filesTotal,
      sections,
      // Scored readings only: the two nulls above must not drag the figure.
      overall: overallOf(Object.fromEntries(
        Object.entries(sections).filter(([k]) => k !== 'monetization' && k !== 'marketing'))),
      counts,
      changed: stored.changes?.comparedTo ? stored.changes.total : null,
      analysisVersion: POSCHI_ANALYSIS_VERSION,
    }
  }

  app.post<{ Body: { root?: string } }>('/os/poschi/analyses/run', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const prior = readStoredAnalyses(deps.configDir ?? '')
    const root = String(req.body?.root ?? prior?.root ?? DEFAULT_ROOT)
    // Only compare against a run of the SAME checkout. Diffing two folders
    // would report every file as changed and call it a week's work.
    const previous = prior && prior.root === root && prior.fingerprint
      ? { fingerprint: prior.fingerprint, at: prior.analysedAt }
      : null
    const r = runAnalyses(root, new Date(), previous)
    if (!r.ok) {
      reply.code(400)
      return { error: 'the checkout could not be analysed', detail: r.reason, root }
    }

    writeStoredAnalyses(deps.configDir ?? '', r.stored)
    // After the analysis is safely written, never before: a history point for
    // a run whose result failed to store would describe something nobody can
    // open.
    try {
      appendHealth(deps.configDir ?? '', healthFrom(r.stored))
    } catch {
      // A history that cannot be written must not fail the analysis. The run
      // is the product; the trend line is commentary on it.
    }
    return {
      ok: true,
      root: r.stored.root,
      analysedAt: r.stored.analysedAt,
      filesScanned: r.stored.filesScanned,
      filesTotal: r.stored.filesTotal,
      stale: r.stored.stale,
      screens: r.stored.product.map.sitemap.length,
      opportunities: r.stored.opportunities.length,
      qualityFindings: r.stored.quality.findings.length,
      moneyFindings: r.stored.monetization.findings.length,
    }
  })

  app.get('/os/poschi/analyses', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    // Null rather than an empty analysis: nobody has looked, which is not the
    // same as a product with nothing in it.
    const stored = readStoredAnalyses(deps.configDir ?? '')
    const history = readHealth(deps.configDir ?? '')
    if (!stored) return { analysed: false, defaultRoot: DEFAULT_ROOT, history }

    // The current point is computed rather than read from the history, so the
    // figure on screen always describes the analysis on screen even when the
    // history is empty or was written by an older version.
    // Only when it belongs to this analysis. A stale write-up is withheld
    // rather than shown against numbers it was not written about.
    const w = readWriteUp(deps.configDir ?? '')
    return {
      ...stored,
      health: healthFrom(stored),
      history,
      writeUp: isCurrent(w, stored) ? w : null,
      writeUpStale: Boolean(w && !isCurrent(w, stored)),
    }
  })

  // One PDF route for the three, because they differ only in which renderer
  // runs and a route per report would be three ways to get the same 404.
  /**
   * The model reads the findings and writes them up.
   *
   * Returns immediately and runs behind the request. A write-up over seven
   * readings is minutes of model time, and holding an HTTP connection open for
   * it means a refresh loses the work; the progress is written to disk after
   * every section instead, so the page can follow it and a browser that goes
   * away changes nothing.
   */
  let writeUpAbort: AbortController | null = null

  app.post('/os/poschi/analyses/writeup', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const configDir = deps.configDir ?? ''
    const stored = readStoredAnalyses(configDir)
    if (!stored) {
      reply.code(400)
      return { error: 'Nothing has been analysed yet, so there is nothing to write up.' }
    }
    if (writeUpAbort) {
      reply.code(409)
      return { error: 'A write-up is already running.' }
    }

    const ac = new AbortController()
    writeUpAbort = ac
    const started: WriteUp = {
      forAnalysisAt: stored.analysedAt,
      startedAt: new Date().toISOString(),
      completedAt: null,
      status: 'running',
      tailored: {},
      withdrawn: {},
      sections: [],
    }
    // Written before the first section so a page that asks straight away is
    // told it is running rather than that nothing exists.
    writeWriteUp(configDir, started)

    const src = readLocalSource(stored.root)
    void writeUpAnalyses(stored, src.files, {
      signal: ac.signal,
      // After every section, not at the end: a run that dies on section six
      // should leave five sections of prose behind rather than nothing.
      onSection: (_p, partial) => { try { writeWriteUp(configDir, partial) } catch { /* progress only */ } },
    })
      .then((w) => writeWriteUp(configDir, w))
      .catch((e: unknown) => {
        writeWriteUp(configDir, {
          ...started,
          completedAt: new Date().toISOString(),
          status: 'failed',
          error: e instanceof Error ? e.message : String(e),
        })
      })
      .finally(() => { writeUpAbort = null })

    reply.code(202)
    return { ok: true, startedAt: started.startedAt, forAnalysisAt: stored.analysedAt }
  })

  app.get('/os/poschi/analyses/writeup', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const configDir = deps.configDir ?? ''
    const stored = readStoredAnalyses(configDir)
    const w = readWriteUp(configDir)
    // A write-up made from an older analysis is reported as stale rather than
    // shown beside newer numbers, where it would describe findings that may no
    // longer exist.
    return { writeUp: w, current: isCurrent(w, stored), running: writeUpAbort !== null }
  })

  app.post('/os/poschi/analyses/writeup/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    if (!writeUpAbort) return { ok: true, wasRunning: false }
    writeUpAbort.abort()
    return { ok: true, wasRunning: true }
  })

  app.get<{ Params: { kind: string } }>('/os/poschi/analyses/:kind/pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const kind = String(req.params.kind)

    // The venture report comes from its own store: it is the state of an
    // accumulating signal set rather than a reading of a checkout, so it can be
    // produced when no analysis has ever been run.
    if (kind === 'venture') {
      const v = readStoredVenture(deps.configDir ?? '')
      if (!v) {
        reply.code(404)
        return {
          error: 'the venture loop has not been run',
          detail: 'Run it first. An empty venture report would read as a product nobody has a '
            + 'signal about, which is a different thing from one nobody has looked at.',
        }
      }
      const r = await renderVentureReportPdf(v, { root: v.root, analysedAt: v.ranAt })
      if (!r.ok) {
        reply.code(422)
        return { error: 'the document was refused', rejections: r.rejections }
      }
      reply.header('Content-Type', 'application/pdf')
      reply.header('Content-Disposition',
        `inline; filename="poschi-venture-${v.ranAt.slice(0, 10)}.pdf"`)
      reply.header('X-Document-Sha256', r.sha256)
      return reply.send(r.bytes)
    }

    const stored = readStoredAnalyses(deps.configDir ?? '')
    if (!stored) {
      reply.code(404)
      return {
        error: 'nothing has been analysed',
        detail: 'Run the analysis first. There is no document until there is something to report, '
          + 'and an empty one would read as a product with nothing in it.',
      }
    }

    const meta = { root: stored.root, analysedAt: stored.analysedAt }

    // ── A launch failure is not a report failure, and must not read as one ──
    //
    // Rendering needs Chromium, and this daemon has been unable to launch it
    // while the same binary runs perfectly from a terminal — an antivirus
    // blocking a background process from executing a freshly downloaded
    // 200MB binary is the shape of it, and the antivirus on this machine has
    // already interfered with this daemon once, over TLS.
    //
    // Left to itself the caller gets a 500 carrying a Playwright banner about
    // running `npx playwright install`, which is the wrong instruction: the
    // browser IS installed. So it is translated once, here, rather than being
    // rediscovered by whoever sees it.
    // The narrow shape all six renderers share. Their own results carry more
    // than this; the route needs only the bytes and the refusal.
    type Rendered =
      | { ok: true; bytes: Buffer; sha256: string }
      | { ok: false; rejections: Array<{ path: string; detail: string }> }

    let rendered: Rendered | null
    try {
      // A table rather than a chain of ternaries: six of them nested reads as a
      // puzzle, and a seventh report would make it worse.
      const renderers: Record<string, () => Promise<Rendered>> = {
        product: () => renderProductReportPdf(stored.product, stored.opportunities, stored.roadmap),
        quality: () => renderQualityReportPdf(stored.quality, { ...meta, newest: stored.newest }),
        monetization: () => renderMoneyReportPdf(stored.monetization, { ...meta, stale: stored.stale }),
        seo: () => renderSeoReportPdf(stored.seo, meta),
        marketplace: () => renderMarketReportPdf(stored.marketplace, meta),
        journeys: () => renderJourneyReportPdf(stored.journeys, meta),
        compliance: () => renderComplianceReportPdf(stored.compliance, meta),
        security: async () => {
          const md = buildSecurityMarkdown(stored.security, securityMeta(stored))
          if (!md.ok) return md
          const out = await renderSecurityPdf(md.markdown, { stamp: new Date(stored.analysedAt) })
          return out.ok
            ? { ok: true as const, bytes: out.bytes, sha256: md.sha256 }
            : { ok: false as const, rejections: out.rejections }
        },
      }
      rendered = renderers[kind] ? await renderers[kind]!() : null
    } catch (err: any) {
      const message = String(err?.message ?? err)
      if (/browserType\.launch|Executable doesn't exist/i.test(message)) {
        reply.code(503)
        return {
          error: 'the renderer could not start',
          detail: 'The daemon could not launch the browser that produces these PDFs. The browser is '
            + 'installed and runs from a terminal, so this is not a missing dependency — on this '
            + 'machine it is most likely the antivirus blocking a background process from executing '
            + 'it. The findings on this page are unaffected; only the PDF is.',
          remedy: 'Allow the daemon and chrome-headless-shell.exe in the antivirus, or generate the '
            + 'PDF from a terminal in the daemon directory.',
          underlying: message.split('\n')[0],
        }
      }
      throw err
    }

    if (!rendered) {
      reply.code(400)
      return {
        error: 'unknown report',
        detail: 'Expected product, quality, monetization, seo, marketplace or journeys.',
      }
    }
    if (!rendered.ok) {
      reply.code(422)
      return { error: 'the document was refused', rejections: rendered.rejections }
    }

    reply.header('Content-Type', 'application/pdf')
    reply.header(
      'Content-Disposition',
      `inline; filename="poschi-${kind}-${stored.analysedAt.slice(0, 10)}.pdf"`,
    )
    reply.header('X-Document-Sha256', rendered.sha256)
    return reply.send(rendered.bytes)
  })

  // ── The venture loop, on request only ──────────────────────────────────────
  //
  // Manual because a loop that runs itself accumulates signals nobody looked
  // at, and then presents a candidate list whose evidence was gathered under
  // conditions nobody remembers. Somebody presses this, and the report says
  // what it read.
  app.post('/os/poschi/venture/run', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const configDir = deps.configDir ?? ''
    const analyses = readStoredAnalyses(configDir)

    // ── The gate that decides whether derived findings may be evidence ──
    //
    // Findings from the checkout enter this loop as observations about the
    // product. `analyseLocal` reads a FOLDER — its result carries a path and a
    // newest-file date and no commit — so nothing it produces can be verified
    // as being about the deployed product. Corroborating those findings with
    // live errors would manufacture a validated pain point out of one source
    // that was never checked, which is exactly how a set of reports about a
    // Figma export came to read as findings about POSCHI.
    //
    // So this is false by construction today, and it becomes a real decision
    // the moment the analysis reads a clone and can state a revision.
    const root = analyses?.root ?? DEFAULT_ROOT
    if (!existsSync(root)) {
      reply.code(400)
      return {
        error: 'the checkout could not be read',
        detail: `Nothing at ${root}. The gap analysis tests each capability against the source, `
          + 'and without it every capability would read as missing.',
      }
    }

    // Read fresh rather than from the stored analysis: the store keeps findings,
    // not file contents, and a detector run against paths alone would miss
    // everything and report the whole catalogue as a gap.
    const src = readLocalSource(root)
    const report = runVentureLoop({
      files: src.files,
      trustCheckout: false,
      provenanceDetail: `Tested against ${root}, a folder with no commit and no branch. Every `
        + 'absence below means "not in the files read".',
      now: new Date(),
    })

    writeStoredVenture(configDir, { ...report, root })

    return {
      ok: true,
      ranAt: report.ranAt,
      gaps: report.gaps.length,
      present: report.present.length,
      considered: report.considered,
      researched: report.researched,
    }
  })

  app.get('/os/poschi/venture', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    // Null rather than an empty run: nobody has pressed it, which is not the
    // same as a product no signal has ever been recorded about.
    return readStoredVenture(deps.configDir ?? '') ?? { run: false }
  })

  // ── The same six reports, as text ──────────────────────────────────────────
  //
  // A separate route rather than a query parameter on the one above, because
  // the two differ in the way that matters to a caller: this one cannot 503.
  // It renders in-process with no browser, so the failure that has dogged the
  // PDFs on this machine does not exist here — which also makes this the
  // fallback when the renderer will not start.
  app.get<{ Params: { kind: string } }>('/os/poschi/analyses/:kind/markdown', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const kind = String(req.params.kind)

    if (kind === 'venture') {
      const v = readStoredVenture(deps.configDir ?? '')
      if (!v) {
        reply.code(404)
        return {
          error: 'the venture loop has not been run',
          detail: 'Run it first. An empty venture report would read as a product nobody has a '
            + 'signal about, which is a different thing from one nobody has looked at.',
        }
      }
      const r = renderVentureReportMarkdown(v, { root: v.root, analysedAt: v.ranAt })
      if (!r.ok) {
        reply.code(422)
        return { error: 'the document was refused', rejections: r.rejections }
      }
      reply.header('Content-Type', 'text/markdown; charset=utf-8')
      reply.header('Content-Disposition',
        `attachment; filename="poschi-venture-${v.ranAt.slice(0, 10)}.md"`)
      reply.header('X-Document-Sha256', r.sha256)
      return reply.send(r.markdown)
    }

    const stored = readStoredAnalyses(deps.configDir ?? '')
    if (!stored) {
      reply.code(404)
      return {
        error: 'nothing has been analysed',
        detail: 'Run the analysis first. There is no document until there is something to report, '
          + 'and an empty one would read as a product with nothing in it.',
      }
    }

    const meta = { root: stored.root, analysedAt: stored.analysedAt }

    const renderers: Record<string, () => DocMarkdownResult> = {
      product: () => renderProductReportMarkdown(
        stored.product, stored.opportunities, stored.roadmap,
      ),
      quality: () => renderQualityReportMarkdown(stored.quality, { ...meta, newest: stored.newest }),
      monetization: () => renderMoneyReportMarkdown(
        stored.monetization, { ...meta, stale: stored.stale },
      ),
      seo: () => renderSeoReportMarkdown(stored.seo, meta),
      marketplace: () => renderMarketReportMarkdown(stored.marketplace, meta),
      journeys: () => renderJourneyReportMarkdown(stored.journeys, meta),
      compliance: () => renderComplianceReportMarkdown(stored.compliance, meta),
      security: () => buildSecurityMarkdown(stored.security, securityMeta(stored)),
    }

    const rendered = renderers[kind] ? renderers[kind]!() : null
    if (!rendered) {
      reply.code(400)
      return {
        error: 'unknown report',
        detail: 'Expected product, quality, monetization, seo, marketplace or journeys.',
      }
    }
    if (!rendered.ok) {
      reply.code(422)
      return { error: 'the document was refused', rejections: rendered.rejections }
    }

    reply.header('Content-Type', 'text/markdown; charset=utf-8')
    reply.header(
      'Content-Disposition',
      `attachment; filename="poschi-${kind}-${stored.analysedAt.slice(0, 10)}.md"`,
    )
    reply.header('X-Document-Sha256', rendered.sha256)
    return reply.send(rendered.markdown)
  })

  // ── The sitemap and the roles, read out of the router ──────────────────────
  //
  // The two things the error pipeline has been guessing at. POSCHI exports no
  // sitemap, so the error map draws only the screens that broke; and the feed
  // carries no role, so reach — the thing the whole triage ranks by — is
  // inferred from path prefixes and lands on `unknown` for most routes.
  //
  // Both are sitting in the router. This reads it.
  app.post<{ Body: { repo?: string; ref?: string } }>('/os/poschi/sitemap/derive', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const cred = readGithubCredential(deps.configDir ?? '')
    if (!cred.ok) {
      reply.code(400)
      return { error: 'no github token is configured', detail: cred.reason }
    }

    const repo = String(req.body?.repo ?? cred.credential.repos[0] ?? '').trim()
    if (!repo) {
      reply.code(400)
      return {
        error: 'repo is required',
        detail: 'Pass it as owner/name, or record one on the GitHub connection.',
      }
    }

    const r = await deriveFromRepo(cred.credential, repo, { ref: req.body?.ref })
    if (!r.ok) {
      reply.code(502)
      return { error: 'the router could not be read', detail: r.reason, status: r.status ?? null }
    }

    writeStoredSitemap(deps.configDir ?? '', r.stored)
    return {
      derived: true,
      repo: r.stored.repo,
      ref: r.stored.ref,
      screens: r.stored.sitemap.length,
      guardsFound: r.stored.guardsFound,
      unresolved: r.stored.unresolved,
      files: r.stored.files,
      treeTruncated: r.stored.treeTruncated,
      // Said on every derivation, not only in the document. A role read from a
      // component's name is a convention, not a guarantee.
      note: r.stored.guardsFound
        ? 'Roles were read from the guard components wrapping each route. That is a naming '
          + 'convention rather than a guarantee, and the report says so.'
        : 'No guard components were recognised, so roles stay unknown rather than every screen '
          + 'being called public. An app that checks permissions inside its components looks '
          + 'identical from here to one with no permissions at all.',
    }
  })

  app.get('/os/poschi/sitemap', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const stored = readStoredSitemap(deps.configDir ?? '')
    // Null rather than an empty map: nobody has derived one, which is not the
    // same as a product with no screens.
    return stored ?? { derived: false }
  })

  // ── Can this token actually see that repository ────────────────────────────
  //
  // Separate from the connection check on purpose. `GET /user` succeeds for a
  // fine-grained token scoped to nothing at all, so "connected" and "can read
  // the code" are different questions and only the second one is useful to
  // anything built on top.
  app.post<{ Body: { repo?: string } }>('/os/github/repo-access', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const cred = readGithubCredential(deps.configDir ?? '')
    if (!cred.ok) {
      reply.code(400)
      return { error: 'no github token is configured', detail: cred.reason }
    }

    const repo = String(req.body?.repo ?? '').trim()
    if (!repo) {
      reply.code(400)
      return { error: 'repo is required', detail: 'Pass it as owner/name.' }
    }

    return await checkRepoAccess(cred.credential, repo)
  })

  // ── The working list ───────────────────────────────────────────────────────
  //
  // Every error group from every digest, with what somebody has done about it.
  // One row per fingerprint rather than per digest: the same failure appearing
  // in three weeks running is one piece of work, and listing it three times
  // would make the list longer every week while saying nothing new.
  //
  // The newest digest carrying a fingerprint supplies its detail, because that
  // is the most recent thing known about it — but `firstSeenIn` keeps the
  // oldest, so a row can say how long this has been going on. A bug that has
  // survived four digests is a different conversation from one that arrived
  // yesterday, and a list showing only the latest cannot tell them apart.
  app.get('/os/poschi/errors', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const list = readChecklist(deps.configDir ?? '')

    // Oldest first, so a later digest's detail overwrites an earlier one while
    // the first-seen digest is the one recorded.
    const digests = store.listTasks({ limit: 500 })
      .filter((t) => t.type === 'poschi_error_digest')
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))

    const byFingerprint = new Map<string, any>()
    for (const t of digests) {
      const groups = ((t.outputs as any)?.poschiErrorGroups ?? []) as any[]
      const prompts = new Map(buildErrorPrompts(groups as any).map((x) => [x.fingerprint, x]))
      const digestId = (t.inputs as any)?.poschiErrorDigest?.report_id ?? t.id
      for (const g of groups) {
        const prev = byFingerprint.get(g.fingerprint)
        byFingerprint.set(g.fingerprint, {
          ...g,
          prompt: prompts.get(g.fingerprint) ?? null,
          taskId: t.id,
          digestId,
          firstSeenIn: prev?.firstSeenIn ?? digestId,
          digestCount: (prev?.digestCount ?? 0) + 1,
        })
      }
    }

    // Groups the feed has stopped returning, kept rather than dropped. A row
    // that silently vanishes gives a reader no way to tell "POSCHI closed this"
    // from "FlowAgent lost it", and only one of those is good news. They never
    // override an open group: a fingerprint the feed is serving again is live
    // work, not history.
    for (const t of digests) {
      const closed = ((t.outputs as any)?.poschiErrorClosed ?? []) as any[]
      const prompts = new Map(
        buildErrorPrompts(closed.map((c) => c.group) as any).map((x) => [x.fingerprint, x]),
      )
      for (const c of closed) {
        const g = c?.group
        if (!g?.fingerprint || byFingerprint.has(g.fingerprint)) continue
        byFingerprint.set(g.fingerprint, {
          ...g,
          prompt: prompts.get(g.fingerprint) ?? null,
          taskId: t.id,
          digestId: (t.inputs as any)?.poschiErrorDigest?.report_id ?? t.id,
          firstSeenIn: (t.inputs as any)?.poschiErrorDigest?.report_id ?? t.id,
          digestCount: 1,
          // When we noticed it had gone, not when POSCHI closed it. The feed
          // does not say, and the field name must not claim it does.
          closedOnFeed: c.closedAt ?? null,
        })
      }
    }

    const rows = [...byFingerprint.values()].map((g) => ({
      ...g,
      checklist: entryFor(list, g.fingerprint),
    }))

    // Open work first, then by rank, then by what was measured. A row somebody
    // has finished drops down the list rather than disappearing: "done" is a
    // fact worth being able to check, and a vanishing row looks like a bug.
    const STATE_ORDER: Record<ChecklistState, number> = { doing: 0, open: 1, wont_fix: 2, done: 3 }
    const RANK_ORDER: Record<string, number> = { P0: 0, P1: 1, P2: 2 }
    rows.sort((a, b) =>
      // Closed on the feed sinks below everything still live, whatever its rank
      // was. A P0 POSCHI has stopped reporting is not the top of anyone's day.
      Number(!!a.closedOnFeed) - Number(!!b.closedOnFeed)
      || STATE_ORDER[a.checklist.state as ChecklistState] - STATE_ORDER[b.checklist.state as ChecklistState]
      || (RANK_ORDER[a.rank] ?? 9) - (RANK_ORDER[b.rank] ?? 9)
      || (b.failureRate ?? -1) - (a.failureRate ?? -1)
      || (b.count ?? -1) - (a.count ?? -1))

    // When the live feed was last read, so the page can say how fresh this is.
    // A refresh button with no indication of freshness leaves somebody pressing
    // it to find out whether they needed to.
    const feedTask = digests.find((t) => (t.inputs as any)?.feedTask)
    const feedSummary = (feedTask?.outputs as any)?.poschiErrorSummary

    return {
      rows,
      // Counted over live rows only. A bug POSCHI has stopped reporting is not
      // outstanding work, and counting it as open would overstate the backlog.
      counts: countStates(list, rows.filter((r) => !r.closedOnFeed).map((r) => r.fingerprint)),
      closed: rows.filter((r) => r.closedOnFeed).length,
      // Counted separately from the feed. A pull is stored as a digest task so
      // it can share the triage, but it is not a document somebody uploaded,
      // and reporting "from 1 digest" when nobody sent one would be a lie about
      // where the rows came from.
      // Identified the same way the pull identifies its own views, so a stray
      // pull that predates the marker is not counted as a document somebody
      // sent. Two places deciding this separately is how they drift apart.
      uploads: digests.filter((t) => !isFeedView(t)).length,
      feed: {
        configured: readFeedCredential(deps.configDir ?? '').ok,
        pulledAt: feedSummary?.pulledAt ?? null,
        pulledBy: feedSummary?.pulledBy ?? null,
        open: feedSummary?.groups ?? null,
      },
    }
  })

  // Moving a row. The state is kept against the FINGERPRINT, so it survives the
  // next digest — a bug closed on Monday is not presented as new work the
  // following Monday.
  app.post<{ Params: { fingerprint: string }; Body: { state?: string; note?: string; ref?: string; by?: string } }>(
    '/os/poschi/errors/checklist/:fingerprint',
    async (req, reply) => {
      if (!requireAuth(req, reply)) return

      const state = String(req.body?.state ?? '')
      if (!CHECKLIST_STATES.includes(state as ChecklistState)) {
        reply.code(400)
        return { error: `state must be one of ${CHECKLIST_STATES.join(', ')}` }
      }

      const entry = setChecklistState({
        configDir: deps.configDir ?? '',
        fingerprint: decodeURIComponent(req.params.fingerprint),
        state: state as ChecklistState,
        note: req.body?.note === undefined ? undefined : String(req.body.note).slice(0, 600),
        ref: req.body?.ref === undefined ? undefined : String(req.body.ref).slice(0, 400),
        by: req.body?.by ? String(req.body.by).slice(0, 60) : undefined,
      })

      return { ok: true, fingerprint: decodeURIComponent(req.params.fingerprint), entry }
    },
  )

  // ── The error digest as a PDF ──────────────────────────────────────────────
  //
  // Written to the same directory the weekly reports use and served by the same
  // route below, so there is one place these files live and one path that reads
  // them. The export runs its own PII scan before a byte is written: the groups
  // and the prompts are assembled from stored parts, so the shape being printed
  // never passed through the ingest gate in the form it has now.
  app.post<{ Params: { taskId: string } }>('/os/poschi/errors/:taskId/pdf', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const task = store.getTask(req.params.taskId)
    if (!task) { reply.code(404); return { error: 'no such task' } }
    if (task.type !== 'poschi_error_digest') {
      reply.code(400)
      return { error: 'that task is not a Poschi error digest' }
    }

    // Re-validated rather than trusted. It has been in a database since it was
    // written and the schema has moved on; rendering from something that no
    // longer parses the way the triage assumes is worse than refusing.
    const check = checkErrorReportInput((task.inputs as any)?.poschiErrorDigest)
    if (!check.ok) {
      reply.code(400)
      return {
        error: 'the stored digest no longer validates against the current schema',
        rejections: check.rejections.slice(0, 5),
      }
    }

    const rendered = await renderErrorReportPdf(check.report)
    if (!rendered.ok) {
      reply.code(400)
      return { error: 'the digest could not be exported', rejections: rendered.rejections }
    }

    const dir = reportsDir(deps.configDir ?? '')
    mkdirSync(dir, { recursive: true })
    const delivered = `poschi-error-digest-${check.report.period.from}.pdf`
    const stored = storedPdfName(check.report.reportId, 1, delivered)
    writeFileSync(join(dir, stored), rendered.bytes)

    await os.bus.emit({
      type: 'task_completed',
      actorType: 'system', actorId: 'poschi-errors', taskId: task.id,
      title: `Exported ${delivered}`,
      summary: `${rendered.groups} group(s), ${rendered.prompts} prompt(s).`,
      metadata: { sha256: rendered.sha256, filename: stored },
    })

    return {
      ok: true,
      filename: stored,
      url: `/poschi/reports/${encodeURIComponent(stored)}`,
      sha256: rendered.sha256,
      groups: rendered.groups,
      prompts: rendered.prompts,
    }
  })

  // The PDF itself. No bearer auth: the browser follows this as a plain link
  // from the document view, and it cannot attach a header. The filename is the
  // only input and it is validated against a strict pattern before touching the
  // filesystem — it arrives from a URL, which makes it attacker-controlled.
  app.get<{ Params: { filename: string } }>('/poschi/reports/:filename', async (req, reply) => {
    const path = resolveReportPath(deps.configDir ?? '', req.params.filename)
    if (!path) { reply.code(404); return { error: 'no such report' } }
    reply.type('application/pdf')
    // Saved under the name the report is DELIVERED as, not the name it is
    // stored as. The stored name carries the report id to keep two reports
    // covering the same period from overwriting each other; that id is an
    // internal handle and has no business in a download.
    const saveAs = downloadNameFor(req.params.filename).replace(/[^A-Za-z0-9._-]/g, '')
    reply.header('content-disposition', `inline; filename="${saveAs}"`)
    return readFileSync(path)
  })

  // ── Poschi delivery ────────────────────────────────────────────────────────
  //
  // Two routes, and the split is the safety property. `prepare` builds the
  // package and raises an approval; it touches nothing outside FlowAgent.
  // `execute` is the only thing that reaches Google, and it refuses without an
  // approved request whose fingerprint still matches. Neither can do the
  // other's job, so nothing that decides what to send can also send it.

  app.post<{ Params: { taskId: string } }>('/os/poschi/reports/:taskId/prepare-delivery', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const task = store.getTask(req.params.taskId)
    if (!task) { reply.code(404); return { error: 'no such task' } }

    const report = (task.outputs as any)?.poschiReport
    if (!report) {
      reply.code(400)
      return { error: 'this task carries no reviewed Poschi report — run the analysis and the Critic first' }
    }

    const config = loadDeliveryConfig()
    if (!config) {
      reply.code(400)
      return { error: 'Poschi delivery is not configured — no Drive destination or recipient allow-list' }
    }

    const exported = await exportReportPdf({ report })
    if (!exported.ok) {
      reply.code(400)
      return { error: 'the report cannot be exported', rejections: exported.rejections }
    }

    let pkg: PoschiDeliveryPackage
    try {
      pkg = buildDeliveryPackage({
        report,
        exportRecord: exported.record,
        config,
        recipientId: String((req.body as any)?.recipientId ?? 'poschi-report-sender'),
        subject: `[FLOWAGENT ANALYSIS] Poschi Intelligence Report - ${report.period.end}`,
        bodyTemplate: deliveryBody(report),
      })
    } catch (e: any) {
      // Includes the Critic refusing a do_not_proceed report, which is a
      // deliberate stop rather than a failure.
      reply.code(400)
      return { error: e?.message ?? String(e), code: e?.code }
    }

    const approval = await orchestrator.requestApproval({
      title: `Send the Poschi report for ${report.period.start} to ${report.period.end}`,
      description: renderPackageForApproval(pkg),
      requestedByAgentId: 'poschi-report-delivery',
      relatedTaskId: task.id,
      actionType: 'external_communication',
      riskLevel: 'high',
      proposedAction: { package: pkg },
      // Bound to the package's own named-field hash rather than to a hash of
      // this whole object — see the note on requestApproval. Hashing the
      // wrapper would give the delivery gates a fingerprint they could never
      // match, and every send would be refused as "changed after approval".
      actionFingerprint: pkg.actionFingerprint,
      reasonRequired: 'This uploads a file to Drive and emails it outside FlowAgent. Both are irreversible '
        + 'once done, and the recipient is a real inbox.',
      expectedOutcome: `The PDF in ${pkg.drive.folderLabel}, and one email to ${pkg.email.recipientEmail}.`,
      risks: [
        'The report states an association, not a cause. A reader may act on it as though it were one.',
        `Critic verdict: ${String(report.criticReview?.recommendation ?? 'none recorded').replace(/_/g, ' ')}.`,
      ],
    })

    return { package: pkg, approval, prompt: renderPackageForApproval(pkg) }
  })

  app.post<{ Params: { approvalId: string } }>('/os/poschi/delivery/:approvalId/execute', async (req, reply) => {
    if (!requireAuth(req, reply)) return

    const approval = store.listApprovals({ limit: 500 }).find((a) => a.id === req.params.approvalId)
    if (!approval) { reply.code(404); return { error: 'no such approval' } }

    const pkg = (approval.proposedAction as any)?.package as PoschiDeliveryPackage | undefined
    if (!pkg) { reply.code(400); return { error: 'this approval carries no delivery package' } }

    const task = store.getTask(approval.relatedTaskId ?? '')
    const report = (task?.outputs as any)?.poschiReport
    if (!report) {
      reply.code(400)
      return { error: 'the report this approval refers to is no longer available' }
    }

    // Re-rendered rather than cached, and the executor hashes the bytes again
    // before anything leaves. A re-render that differs from the approved hash
    // is refused there, which is the point of rendering deterministically.
    const exported = await exportReportPdf({ report })
    if (!exported.ok) {
      reply.code(400)
      return { error: 're-export failed', rejections: exported.rejections }
    }

    if (!deps.drive || !deps.mail) {
      reply.code(503)
      return { error: 'Google is not connected, so nothing can be uploaded or sent' }
    }

    const result = await executeDelivery({
      pkg,
      approval,
      bytes: exported.bytes,
      drive: deps.drive,
      mail: deps.mail,
    })

    for (const rec of [result.drive, result.email]) {
      if (!rec) continue
      await os.bus.emit({
        type: rec.status === 'delivered' ? 'task_completed' : 'task_failed',
        actorType: 'agent',
        actorId: 'poschi-report-delivery',
        taskId: approval.relatedTaskId,
        title: `Poschi ${rec.channel === 'email' ? 'email' : 'Drive upload'} ${rec.status}`,
        summary: rec.error ?? `to ${rec.destinationLabel}`,
        metadata: { outcomeId: rec.id, reportId: rec.reportId, fingerprint: rec.actionFingerprint },
      })
    }

    return result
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
