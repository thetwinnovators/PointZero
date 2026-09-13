// daemon/src/core/agents/operationsAgent.ts
//
// Reports on the user's own scheduled work, and proposes fixes.
//
// ── It uses the existing task system ─────────────────────────────────────────
//
// §22.4: "Operations must use the shared Task System. Do not create a separate
// disconnected tasks database." So this reads `flowtask` — the tables that
// already hold the user's scheduled jobs, their runs and their checklists — and
// adds nothing of its own. The OS has its own `os_tasks` for agent work; that
// is a different thing and the two are deliberately not merged.
//
// ── It writes nothing ────────────────────────────────────────────────────────
//
// A scheduled job is persistent configuration the user set up. Disabling one,
// or changing when it runs, is a change to how their machine behaves when they
// are not looking, so this agent never does it directly. It reports, and where
// something is clearly broken it raises an approval request naming the exact
// change. `writableScopes` is empty, which makes that structural rather than a
// promise.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'

export interface OpsTask {
  id: string
  title: string
  enabled: boolean
  scheduleType: string
  nextRunAt: number | null
  runCount: number
  latestRun: { status: string; completedAt: number | null; errorMessage: string | null } | null
}

export interface OpsDeps {
  listTasks?: () => OpsTask[]
  /**
   * The clock, injectable.
   *
   * `assessTasks` has always taken a `now`, and `execute` called it without
   * one — so the pure helper was testable and the agent around it was not. A
   * test pinning a fixture date then measured it against the real wall clock,
   * which works until the wall clock moves past the fixture. It did, on
   * 2026-09-13: a task the fixture placed an hour in the future became two days
   * overdue, "healthy" became "1 overdue", and a suite that had passed the
   * previous evening failed having changed nothing.
   *
   * Defaults to the real clock, so production behaviour is untouched.
   */
  now?: () => number
}

/** Consecutive-failure count at which a job is worth raising rather than
 *  leaving to fail quietly on a schedule nobody is watching. */
export const FAILING_RUN_THRESHOLD = 1

/** A job with a schedule whose next run is this far in the past has stopped
 *  firing — a different fault from failing, and a more alarming one, because
 *  nothing is reporting an error at all. */
export const OVERDUE_MS = 24 * 3600_000

export interface OpsFinding {
  kind: 'failing' | 'overdue' | 'disabled' | 'never_run'
  taskId: string
  title: string
  detail: string
}

/**
 * What is wrong with the user's scheduled work, from the rows themselves.
 *
 * Pure, so the judgement can be tested without a database — and separated by
 * kind rather than lumped into "problems", because these need different
 * responses. A failing job is running and erroring; an overdue one is not
 * running at all and is the quieter, worse problem.
 */
export function assessTasks(tasks: OpsTask[], now: number = Date.now()): OpsFinding[] {
  const findings: OpsFinding[] = []

  for (const t of tasks) {
    if (!t.enabled) {
      findings.push({
        kind: 'disabled',
        taskId: t.id,
        title: t.title,
        detail: 'Turned off — it will not run until it is re-enabled.',
      })
      continue
    }

    const last = t.latestRun
    if (last && ['failed', 'cancelled'].includes(last.status)) {
      findings.push({
        kind: 'failing',
        taskId: t.id,
        title: t.title,
        detail: last.errorMessage
          ? `Last run ${last.status}: ${last.errorMessage.slice(0, 160)}`
          : `Last run ${last.status}.`,
      })
      continue
    }

    // Scheduled, due in the past, and nothing has happened. No error is being
    // reported anywhere, which is exactly what makes this easy to miss.
    if (t.scheduleType !== 'manual' && t.nextRunAt != null && now - t.nextRunAt > OVERDUE_MS) {
      const hours = Math.round((now - t.nextRunAt) / 3600_000)
      findings.push({
        kind: 'overdue',
        taskId: t.id,
        title: t.title,
        detail: `Was due ${hours}h ago and has not run. Nothing is reporting an error, so this would not show up as a failure.`,
      })
      continue
    }

    if (t.runCount === 0 && t.scheduleType !== 'manual') {
      findings.push({
        kind: 'never_run',
        taskId: t.id,
        title: t.title,
        detail: 'Scheduled but has never run.',
      })
    }
  }

  return findings
}

export const OPERATIONS_DEFINITION: AgentDefinition = {
  id: 'operations',
  name: 'Operations',
  shortName: 'Ops',
  category: 'domain',
  maturity: 'prototype',
  description: 'Reports on scheduled tasks, runs and checklists. Proposes fixes; changes nothing itself.',
  capabilities: ['task health', 'failure detection', 'overdue detection', 'status reporting'],
  readableScopes: ['flowtask', 'documents'],
  // Empty on purpose. A scheduled job is configuration the user set up, and
  // changing how their machine behaves unattended is not something this should
  // be able to do without being asked.
  writableScopes: [],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: true,
  toolIds: ['task_system'],
  status: 'available',
  statusMessage: 'Reads the existing task system. It proposes changes and never makes them.',
}

export function createOperationsAgent(deps: OpsDeps): FlowAgentCapability {
  return {
    definition: OPERATIONS_DEFINITION,

    canHandle(task: AgentTask): boolean {
      const text = `${task.type} ${task.objective}`.toLowerCase()
      return /schedul|job|checklist|operation|task health|workflow|overdue|reminder/.test(text)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      if (!deps.listTasks) {
        return {
          status: 'blocked',
          summary: 'The task system is not reachable, so nothing could be checked.',
          outputs: {},
          nextRecommendedAction: 'Check that the daemon is running with the task service wired.',
        }
      }

      const tasks = deps.listTasks()
      const findings = assessTasks(tasks, deps.now?.() ?? Date.now())

      if (tasks.length === 0) {
        return {
          status: 'completed',
          summary: 'No scheduled tasks exist yet.',
          outputs: { taskCount: 0, findings: [] },
          confidence: 1,
          nextRecommendedAction: 'Nothing to do.',
        }
      }

      const byKind = (kind: OpsFinding['kind']) => findings.filter((f) => f.kind === kind)
      const failing = byKind('failing')
      const overdue = byKind('overdue')

      if (findings.length === 0) {
        return {
          status: 'completed',
          summary: `All ${tasks.length} scheduled task(s) are healthy.`,
          outputs: { taskCount: tasks.length, findings: [] },
          confidence: 1,
          nextRecommendedAction: 'Nothing to do.',
        }
      }

      // Only failing jobs earn an approval prompt. A disabled job is usually a
      // deliberate choice, and asking about each one would turn this into the
      // sort of thing people stop reading.
      const approvalRequests = failing.map((f) => ({
        title: `Turn off "${f.title}"?`,
        description: `${f.detail}\n\nIt is on a schedule, so it will keep failing until something changes.`,
        actionType: 'restricted_action' as const,
        riskLevel: 'low' as const,
        proposedAction: { action: 'disable_scheduled_task', taskId: f.taskId, title: f.title },
        reasonRequired: 'Turning off a scheduled job changes how the machine behaves when you are not watching, so it is never done without asking.',
        expectedOutcome: 'The job stops running until you turn it back on.',
        risks: ['Whatever the job was for stops happening.'],
      }))

      return {
        status: 'completed',
        summary: [
          failing.length ? `${failing.length} failing` : null,
          overdue.length ? `${overdue.length} overdue` : null,
          byKind('never_run').length ? `${byKind('never_run').length} never run` : null,
          byKind('disabled').length ? `${byKind('disabled').length} turned off` : null,
        ].filter(Boolean).join(' · ') + ` (of ${tasks.length} task(s))`,
        outputs: { taskCount: tasks.length, findings },
        // Every finding is read straight off a stored row, so there is nothing
        // here to be uncertain about.
        confidence: 1,
        risks: overdue.length
          ? [`${overdue.length} task(s) stopped running without reporting an error — the quietest kind of failure.`]
          : [],
        approvalRequests,
        nextRecommendedAction: failing.length
          ? `Look at why "${failing[0]!.title}" is failing.`
          : overdue.length
            ? `Check why "${overdue[0]!.title}" stopped running.`
            : 'Review the tasks that are turned off.',
      }
    },
  }
}
