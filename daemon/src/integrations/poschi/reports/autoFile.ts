// daemon/src/integrations/poschi/reports/autoFile.ts
//
// Putting a reviewed report where the owner will actually find it.
//
// ── The gap this closes ─────────────────────────────────────────────────────
//
// The analysis plan has two steps, draft and review, and then stops. Filing was
// an HTTP route nobody called, so a report could be imported, analysed and
// reviewed, and produce nothing the owner could see. Every step reported
// success and the outcome was invisible — which is a silent failure whatever
// the individual statuses said.
//
// ── Why a subscriber and not a third plan step ──────────────────────────────
//
// Writing documents is not analysis authority. The Intelligence agent declares
// no tools and cannot reach the document store, and that separation is the
// security posture: nothing that decides what a finding is can also publish it.
// So the daemon files on the report's behalf once the Critic has qualified it,
// rather than handing the agent a capability it should not have.
//
// ── It has to record its own failure ────────────────────────────────────────
//
// The event bus reports subscriber errors and never rethrows, deliberately: the
// state change that produced the event already happened. That is right for the
// bus and wrong for filing, because a throw here would vanish into a console
// warning and the report would silently not appear — the exact failure this
// module exists to fix. So every outcome is emitted: filed, refused, or errored.

import type { FlowEvent } from '../../../core/contracts/index.js'
import { fileReportToDocuments, type DocumentStore } from './fileToDocuments.js'
import { isDeliverable, POSCHI_SCOPE, type PoschiIntelligenceReport } from './types.js'

/** The task type whose completion means a report is ready to be filed. */
export const ANALYSIS_TASK_TYPE = 'poschi_report_analysis'

/** Who this module records its own outcomes as. */
export const FILING_ACTOR = 'poschi-report-filing'

/**
 * The only actor whose task_completed means a task actually finished.
 *
 * This is an allow-list on purpose, and the second attempt at the problem. The
 * first was a deny-list — skip events from FILING_ACTOR — which held until a
 * sibling subscriber started emitting task_completed too. That one re-triggered
 * this module, which filed again and sent again: filing is idempotent so there
 * was one document, but the email is not, and five copies went out.
 *
 * A deny-list has to be extended every time anything new emits into the bus,
 * and nothing fails loudly when somebody forgets. A task genuinely completes
 * once, and it is the orchestrator that says so, so reacting to that alone
 * cannot be defeated by adding another emitter.
 */
export const TASK_COMPLETION_AUTHORITY = 'flow-orchestrator'

export type AutoFileOutcome =
  | {
      action: 'filed'
      documentId: string
      /** The name on disk. */
      pdfFilename: string
      /** Everything a downstream copy needs, so the caller does not re-derive
       *  it and risk sending bytes other than the ones that were filed. */
      report: PoschiIntelligenceReport
      pdfPath: string
      pdfSha256: string
      deliveredFilename: string
    }
  | { action: 'skipped'; reason: string }
  | { action: 'refused'; rejections: Array<{ path: string; detail: string }> }
  | { action: 'errored'; detail: string }

/** What the subscriber needs, narrowed to what it actually uses. */
export interface AutoFileDeps {
  getTask(id: string): { type?: string; outputs?: Record<string, unknown> } | null | undefined
  documents: DocumentStore
  configDir: string
  emit(input: {
    type: 'task_completed' | 'task_blocked'
    actorType: 'system'
    actorId: string
    taskId?: string
    title: string
    summary?: string
    metadata?: Record<string, unknown>
  }): Promise<unknown>
}

/**
 * Decide what should happen to a completed task, without doing it.
 *
 * Split out so the rules are testable without a document store or a filesystem.
 * `skipped` is the common answer and is not a problem: most completed tasks are
 * not Poschi analyses.
 */
export function whatToFile(
  event: Pick<FlowEvent, 'type' | 'taskId' | 'actorId'>,
  task: { type?: string; outputs?: Record<string, unknown> } | null | undefined,
): { file: false; reason: string } | { file: true; report: PoschiIntelligenceReport } {
  // Authority first, before anything else looks at the task. Several things
  // emit task_completed, including this module and its siblings; only the
  // orchestrator's means a task finished.
  if (event.type !== 'task_completed') return { file: false, reason: 'not a completion' }
  if (event.actorId !== TASK_COMPLETION_AUTHORITY) {
    return { file: false, reason: `emitted by "${event.actorId}", not the orchestrator` }
  }
  if (!event.taskId) return { file: false, reason: 'the event names no task' }
  if (!task) return { file: false, reason: 'no such task' }
  if (task.type !== ANALYSIS_TASK_TYPE) return { file: false, reason: `task type is "${task.type}"` }

  const report = task.outputs?.poschiReport as PoschiIntelligenceReport | undefined
  if (!report || typeof report !== 'object') {
    return { file: false, reason: 'the task carries no reviewed Poschi report' }
  }
  if (report.domainScope !== POSCHI_SCOPE) {
    return { file: false, reason: `the report is scoped "${report.domainScope}"` }
  }
  // The lifecycle gate, restated here rather than relied upon. A draft filed
  // into My Documents is indistinguishable from a finished report once it is
  // sitting in the folder, and only the Critic's review makes it one.
  if (!isDeliverable(report.state)) {
    return { file: false, reason: `the report is "${report.state}", not reviewed` }
  }
  if (!report.criticReview) {
    return { file: false, reason: 'the report carries no Critic review' }
  }
  return { file: true, report }
}

/**
 * File a reviewed report, and say so either way.
 *
 * Never throws. A filing failure that escaped into the bus would be logged and
 * lost, which is the behaviour this exists to replace.
 */
export async function autoFile(event: FlowEvent, deps: AutoFileDeps): Promise<AutoFileOutcome> {
  const decision = whatToFile(event, deps.getTask(event.taskId ?? ''))
  if (!decision.file) return { action: 'skipped', reason: decision.reason }

  const { report } = decision
  try {
    const result = await fileReportToDocuments({
      report, store: deps.documents, configDir: deps.configDir,
    })

    if (!result.ok) {
      // Emitted as blocked, not completed: the owner asked for a report and
      // does not have one. A refusal nobody is told about is the same as a
      // report that never arrived.
      await deps.emit({
        type: 'task_blocked',
        actorType: 'system',
        actorId: FILING_ACTOR,
        taskId: event.taskId,
        title: `Could not file ${report.id} to My Documents`,
        summary: result.rejections.slice(0, 3).map((r) => `${r.path}: ${r.detail}`).join('; '),
        metadata: { reportId: report.id, rejections: result.rejections },
      })
      return { action: 'refused', rejections: result.rejections }
    }

    await deps.emit({
      type: 'task_completed',
      actorType: 'system',
      actorId: FILING_ACTOR,
      taskId: event.taskId,
      title: `Filed ${report.title} to My Documents`,
      summary: `Document ${result.filed.documentId}, reviewed as `
        + `"${report.criticReview?.recommendation ?? 'unreviewed'}".`,
      metadata: {
        documentId: result.filed.documentId,
        reportId: report.id,
        pdfSha256: result.filed.pdfSha256,
      },
    })
    return {
      action: 'filed',
      documentId: result.filed.documentId,
      pdfFilename: result.filed.pdfFilename,
      report,
      pdfPath: result.filed.pdfPath,
      pdfSha256: result.filed.pdfSha256,
      deliveredFilename: result.filed.deliveredFilename,
    }
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e)
    await deps.emit({
      type: 'task_blocked',
      actorType: 'system',
      actorId: FILING_ACTOR,
      taskId: event.taskId,
      title: `Filing ${report.id} to My Documents failed`,
      summary: detail,
      metadata: { reportId: report.id },
    }).catch(() => { /* the emit itself failed; nothing further can be recorded */ })
    return { action: 'errored', detail }
  }
}
