// daemon/src/core/contracts/tasks.ts
//
// Tasks and plans — the executable unit of work, and the shape of the work.
//
// ── On the status vocabulary ─────────────────────────────────────────────────
//
// `daemon/src/flowtask` already persists tasks with its own status set, and its
// scheduler reads those values off live rows. Renaming them in place would be a
// destructive migration of working data for cosmetic agreement with a document.
// So the OS vocabulary is defined here and translated at the boundary
// (`fromLegacyStatus` / `toLegacyStatus`) instead. The legacy statuses stay
// exactly as they are on disk.
//
// The one status worth naming: `blocked` is not `failed`. Failed means the work
// was attempted and did not succeed. Blocked means it could not be attempted —
// a missing permission, an unmet dependency, an unavailable tool. They call for
// different responses from both the user and the orchestrator, and collapsing
// them is how a system ends up retrying work that can never succeed.

export type TaskStatus =
  | 'queued'
  | 'planning'
  | 'running'
  | 'waiting_for_approval'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'cancelled'

export type TaskPriority = 'low' | 'medium' | 'high' | 'critical'

export type TaskRequester = 'user' | 'agent' | 'watch' | 'schedule' | 'system'

export interface TaskError {
  code?: string
  message: string
  /** Whether retrying could plausibly succeed. A permission denial is not
   *  recoverable by retry; a network timeout is. */
  recoverable: boolean
}

export interface AgentTask {
  id: string

  title: string
  type: string
  objective: string

  requestedBy: TaskRequester

  status: TaskStatus
  priority: TaskPriority

  assignedAgentId?: string

  parentTaskId?: string
  childTaskIds: string[]

  goalIds: string[]
  relatedEntityIds: string[]

  inputs: Record<string, unknown>
  outputs?: Record<string, unknown>

  requiredPermissions: string[]
  approvalRequestId?: string

  planId?: string
  currentStepId?: string

  /** 0-1. Undefined means "not reporting progress", which is different from 0. */
  progress?: number
  statusMessage?: string

  dependencies: string[]

  attempts: number

  startedAt?: string
  completedAt?: string

  createdAt: string
  updatedAt: string

  error?: TaskError

  /** Set aside rather than abandoned — see TaskSupersession. */
  supersession?: TaskSupersession
}

// ── Supersession ─────────────────────────────────────────────────────────────

/**
 * Why a task was set aside.
 *
 * A code rather than a sentence, because one consumer of this is not a person:
 * the learning chain has to decide whether the task's records may be reasoned
 * from, and "superseded — evidence gathered by a search that queried the step
 * instruction" is not a string anything can branch on.
 */
export type SupersessionCode =
  /** A defect produced the work. Its records describe what the broken pipeline
   *  did, not what is true, and nothing may be learned from them. */
  | 'invalid_records'
  /** The same work exists elsewhere. Records stay valid; they are just not the
   *  copy to look at. */
  | 'duplicate'
  /** The question stopped mattering. What was found is still true. */
  | 'obsolete'
  /** The user decided to stop. No claim either way about the records. */
  | 'withdrawn'

export interface TaskSupersession {
  code: SupersessionCode
  /** What a person needs to read. Free text, and never the thing code branches
   *  on — that is what `code` is for. */
  detail: string
  /**
   * Whether the task's own outputs must be treated as unsound.
   *
   * Derived from the code rather than passed in, so "invalid_records" and
   * "its evidence may still be learned from" cannot both be recorded.
   */
  invalidatesRecords: boolean
  supersededAt: string
  /** The task carrying the work forward, when one was created. The link is
   *  what makes this supersession rather than deletion: the history stays
   *  readable, and it says what happened next. */
  replacementTaskId?: string
}

/** Every valid code, for validating what arrives over the wire. */
export const SUPERSESSION_CODES: readonly SupersessionCode[] = [
  'invalid_records', 'duplicate', 'obsolete', 'withdrawn',
] as const

/** Codes whose records must not feed the learning chain. */
export const RECORD_INVALIDATING_CODES: readonly SupersessionCode[] = ['invalid_records'] as const

export function supersessionInvalidatesRecords(code: SupersessionCode): boolean {
  return RECORD_INVALIDATING_CODES.includes(code)
}

/**
 * Whether anything may be learned from this task.
 *
 * The one gate every learning path checks. A task superseded for a defect has
 * records describing a broken pipeline, and an outcome or lesson drawn from
 * them would be a finding about the bug wearing the clothes of a finding about
 * the world — which is worse than no finding, because it is indistinguishable
 * from one downstream.
 */
export function mayLearnFrom(task: Pick<AgentTask, 'supersession'>): boolean {
  return !task.supersession?.invalidatesRecords
}

// ── Status machine ───────────────────────────────────────────────────────────

/**
 * Which transitions are legal.
 *
 * Declared as data rather than scattered `if` statements so the whole machine
 * can be read at once, and so the terminal states are provably terminal — a
 * completed task that can be moved back to running is how duplicate side
 * effects happen.
 */
export const ALLOWED_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  queued:               ['planning', 'running', 'blocked', 'cancelled', 'failed'],
  // Back to queued is the normal end of planning, not an anomaly: the plan is
  // built and attached, and the work is now waiting for its turn to run.
  planning:             ['queued', 'running', 'waiting_for_approval', 'blocked', 'cancelled', 'failed'],
  running:              ['waiting_for_approval', 'blocked', 'completed', 'failed', 'cancelled'],
  waiting_for_approval: ['running', 'blocked', 'cancelled', 'failed'],
  // Blocked is recoverable: the permission is granted, the dependency lands.
  blocked:              ['queued', 'running', 'cancelled', 'failed'],
  completed:            [],
  failed:               ['queued'],   // an explicit retry, which bumps `attempts`
  cancelled:            [],
}

export const TERMINAL_STATUSES: readonly TaskStatus[] = ['completed', 'cancelled'] as const

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return (ALLOWED_TRANSITIONS[from] ?? []).includes(to)
}

export function isTerminal(status: TaskStatus): boolean {
  return TERMINAL_STATUSES.includes(status)
}

/** Statuses that mean work is under way, so a crash-recovery sweep can find
 *  tasks that were left mid-flight. A task must never stay `running` because a
 *  process died. */
export const IN_FLIGHT_STATUSES: readonly TaskStatus[] = ['planning', 'running'] as const

// ── Legacy translation ───────────────────────────────────────────────────────

export type LegacyTaskStatus =
  | 'draft' | 'scheduled' | 'queued' | 'awaiting_approval'
  | 'running' | 'completed' | 'failed' | 'cancelled' | 'skipped' | 'paused'

const FROM_LEGACY: Record<LegacyTaskStatus, TaskStatus> = {
  draft:              'queued',
  scheduled:          'queued',
  queued:             'queued',
  awaiting_approval:  'waiting_for_approval',
  running:            'running',
  completed:          'completed',
  failed:             'failed',
  cancelled:          'cancelled',
  // Both mean "not attempted, and not going to be right now".
  skipped:            'blocked',
  paused:             'blocked',
}

const TO_LEGACY: Record<TaskStatus, LegacyTaskStatus> = {
  queued:               'queued',
  planning:             'queued',
  running:              'running',
  waiting_for_approval: 'awaiting_approval',
  blocked:              'paused',
  completed:            'completed',
  failed:               'failed',
  cancelled:            'cancelled',
}

export function fromLegacyStatus(s: string): TaskStatus {
  return FROM_LEGACY[s as LegacyTaskStatus] ?? 'queued'
}

export function toLegacyStatus(s: TaskStatus): LegacyTaskStatus {
  return TO_LEGACY[s] ?? 'queued'
}

// ── Plans ────────────────────────────────────────────────────────────────────

export type PlanStatus = 'draft' | 'active' | 'blocked' | 'completed' | 'cancelled'

export type PlanStepStatus =
  | 'pending' | 'ready' | 'running' | 'waiting_for_approval'
  | 'completed' | 'blocked' | 'skipped'

export interface FlowPlanStep {
  id: string
  order: number

  objective: string

  assignedAgentId?: string
  requiredToolIds: string[]

  dependsOnStepIds: string[]
  completionCriteria: string[]

  status: PlanStepStatus

  /** Set when the step runs, so a plan can be read back as a record of what
   *  actually happened rather than only what was intended. */
  taskId?: string
  resultSummary?: string

  createdAt: string
  updatedAt: string
}

export interface FlowPlan {
  id: string
  objective: string

  goalIds: string[]
  taskId?: string

  expectedOutcome?: string
  constraints: string[]
  requiredApprovals: string[]

  status: PlanStatus

  steps: FlowPlanStep[]

  /** Why the plan changed, appended each time it is revised. The plan rule is
   *  "explain when a plan changes"; an unexplained revision is indistinguishable
   *  from the system losing track of what it was doing. */
  revisions: Array<{ at: string; reason: string }>

  createdAt: string
  updatedAt: string
}

/**
 * Steps whose dependencies are all satisfied and which are therefore runnable.
 *
 * A step blocked only by an unfinished dependency is `pending`, not `blocked` —
 * blocked is for a step that cannot proceed at all. Waiting your turn is normal.
 */
export function readySteps(plan: Pick<FlowPlan, 'steps'>): FlowPlanStep[] {
  const done = new Set(plan.steps.filter((s) => s.status === 'completed' || s.status === 'skipped').map((s) => s.id))
  return plan.steps
    .filter((s) => s.status === 'pending' || s.status === 'ready')
    .filter((s) => s.dependsOnStepIds.every((d) => done.has(d)))
    .sort((a, b) => a.order - b.order)
}

/**
 * A plan is complete when every step has reached a settled state.
 *
 * Skipped counts as settled — a step the plan decided not to take is not an
 * outstanding obligation. Blocked does not, which is the point: a plan holding a
 * blocked step must not report itself finished.
 */
export function planIsComplete(plan: Pick<FlowPlan, 'steps'>): boolean {
  return plan.steps.length > 0
    && plan.steps.every((s) => s.status === 'completed' || s.status === 'skipped')
}

/** Cycle detection over step dependencies. A plan whose steps wait on each
 *  other never runs, and it would otherwise present as a plan that is simply
 *  taking a long time. */
export function findDependencyCycle(steps: FlowPlanStep[]): string[] | null {
  const byId = new Map(steps.map((s) => [s.id, s]))
  const state = new Map<string, 'visiting' | 'done'>()
  const stack: string[] = []

  const visit = (id: string): string[] | null => {
    if (state.get(id) === 'done') return null
    if (state.get(id) === 'visiting') return [...stack.slice(stack.indexOf(id)), id]
    const step = byId.get(id)
    if (!step) return null          // a dangling reference is a different fault
    state.set(id, 'visiting')
    stack.push(id)
    for (const dep of step.dependsOnStepIds) {
      const cycle = visit(dep)
      if (cycle) return cycle
    }
    stack.pop()
    state.set(id, 'done')
    return null
  }

  for (const s of steps) {
    const cycle = visit(s.id)
    if (cycle) return cycle
  }
  return null
}
