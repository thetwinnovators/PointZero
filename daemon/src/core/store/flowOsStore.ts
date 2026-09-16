// daemon/src/core/store/flowOsStore.ts
//
// Repositories over the OS records.
//
// Two properties are enforced here rather than left to callers:
//
//   Append-only means append-only. `flow_events` and `audit_records` are
//   written through `append` methods and there is deliberately no update or
//   delete for them anywhere in this file. A record that can be edited after
//   the fact is not evidence of what happened.
//
//   Status transitions are validated at the write. `updateTaskStatus` refuses
//   an illegal move rather than trusting that every call site remembered to
//   check — which is how a completed task gets restarted and its side effects
//   run twice.

import Database from 'better-sqlite3'
import { initFlowOsDb, readJson, writeJson } from './db.js'
import {
  newId, nowIso,
  canTransition, IN_FLIGHT_STATUSES,
  type AgentTask, type TaskStatus, type FlowPlan, type FlowPlanStep,
  type FlowGoal, type FlowEvent, type FlowEventInput,
  type AgentRun, type ApprovalRequest, type AuditRecord,
  type FlowEvidence, type FlowDecision, type FlowOutcome, type FlowLesson,
  type FlowExperiment, type ExperimentStatus, type CriticReview, type MemoryCandidate,
  redact,
} from '../contracts/index.js'

export class IllegalTransitionError extends Error {}
export class RecordNotFoundError extends Error {}

type Row = Record<string, any>

export class FlowOsStore {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    initFlowOsDb(this.db)
  }

  close(): void { this.db.close() }
  /** Escape hatch for tests and for the health endpoint. */
  raw(): Database.Database { return this.db }

  // ── Goals ──────────────────────────────────────────────────────────────────

  createGoal(input: Omit<FlowGoal, 'id' | 'createdAt' | 'updatedAt'>): FlowGoal {
    const goal: FlowGoal = { ...input, id: newId('goal'), createdAt: nowIso(), updatedAt: nowIso() }
    this.db.prepare(`
      INSERT INTO flow_goals (id, title, description, area, status, target_metric, target_value,
        current_value, unit, priority, linked_entity_ids_json, created_at, updated_at, due_at)
      VALUES (@id, @title, @description, @area, @status, @targetMetric, @targetValue,
        @currentValue, @unit, @priority, @linked, @createdAt, @updatedAt, @dueAt)
    `).run({
      ...goal,
      description: goal.description ?? null,
      targetMetric: goal.targetMetric ?? null,
      targetValue: goal.targetValue ?? null,
      currentValue: goal.currentValue ?? null,
      unit: goal.unit ?? null,
      dueAt: goal.dueAt ?? null,
      linked: writeJson(goal.linkedEntityIds),
    })
    return goal
  }

  getGoal(id: string): FlowGoal | null {
    const row = this.db.prepare('SELECT * FROM flow_goals WHERE id = ?').get(id) as Row | undefined
    return row ? this.toGoal(row) : null
  }

  listGoals(opts: { status?: string } = {}): FlowGoal[] {
    const rows = opts.status
      ? this.db.prepare('SELECT * FROM flow_goals WHERE status = ? ORDER BY updated_at DESC').all(opts.status)
      : this.db.prepare('SELECT * FROM flow_goals ORDER BY updated_at DESC').all()
    return (rows as Row[]).map((r) => this.toGoal(r))
  }

  updateGoal(id: string, patch: Partial<Omit<FlowGoal, 'id' | 'createdAt'>>): FlowGoal {
    const existing = this.getGoal(id)
    if (!existing) throw new RecordNotFoundError(`no goal ${id}`)
    const next: FlowGoal = { ...existing, ...patch, id, createdAt: existing.createdAt, updatedAt: nowIso() }
    this.db.prepare(`
      UPDATE flow_goals SET title=@title, description=@description, area=@area, status=@status,
        target_metric=@targetMetric, target_value=@targetValue, current_value=@currentValue,
        unit=@unit, priority=@priority, linked_entity_ids_json=@linked, updated_at=@updatedAt, due_at=@dueAt
      WHERE id=@id
    `).run({
      ...next,
      description: next.description ?? null,
      targetMetric: next.targetMetric ?? null,
      targetValue: next.targetValue ?? null,
      currentValue: next.currentValue ?? null,
      unit: next.unit ?? null,
      dueAt: next.dueAt ?? null,
      linked: writeJson(next.linkedEntityIds),
    })
    return next
  }

  private toGoal(r: Row): FlowGoal {
    return {
      id: r.id, title: r.title, description: r.description ?? undefined,
      area: r.area, status: r.status,
      targetMetric: r.target_metric ?? undefined,
      targetValue: r.target_value ?? undefined,
      currentValue: r.current_value ?? undefined,
      unit: r.unit ?? undefined,
      priority: r.priority,
      linkedEntityIds: readJson(r.linked_entity_ids_json, [] as string[]),
      createdAt: r.created_at, updatedAt: r.updated_at, dueAt: r.due_at ?? undefined,
    }
  }

  // ── Tasks ──────────────────────────────────────────────────────────────────

  createTask(input: Partial<AgentTask> & Pick<AgentTask, 'title' | 'objective' | 'type' | 'requestedBy'>): AgentTask {
    const task: AgentTask = {
      id: newId('task'),
      title: input.title,
      type: input.type,
      objective: input.objective,
      requestedBy: input.requestedBy,
      status: input.status ?? 'queued',
      priority: input.priority ?? 'medium',
      assignedAgentId: input.assignedAgentId,
      parentTaskId: input.parentTaskId,
      childTaskIds: [],
      goalIds: input.goalIds ?? [],
      relatedEntityIds: input.relatedEntityIds ?? [],
      inputs: input.inputs ?? {},
      outputs: input.outputs,
      requiredPermissions: input.requiredPermissions ?? [],
      approvalRequestId: input.approvalRequestId,
      planId: input.planId,
      currentStepId: input.currentStepId,
      progress: input.progress,
      statusMessage: input.statusMessage,
      dependencies: input.dependencies ?? [],
      attempts: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    }
    this.db.prepare(`
      INSERT INTO os_tasks (id, title, type, objective, requested_by, status, priority,
        assigned_agent_id, parent_task_id, goal_ids_json, related_entity_ids_json, inputs_json,
        outputs_json, required_permissions_json, approval_request_id, plan_id, current_step_id,
        progress, status_message, dependencies_json, attempts, started_at, completed_at,
        created_at, updated_at, error_json, supersession_json)
      VALUES (@id, @title, @type, @objective, @requestedBy, @status, @priority,
        @assignedAgentId, @parentTaskId, @goalIds, @relatedEntityIds, @inputs,
        @outputs, @requiredPermissions, @approvalRequestId, @planId, @currentStepId,
        @progress, @statusMessage, @dependencies, @attempts, NULL, NULL,
        @createdAt, @updatedAt, NULL, @supersession)
    `).run(this.taskParams(task))
    return task
  }

  getTask(id: string): AgentTask | null {
    const row = this.db.prepare('SELECT * FROM os_tasks WHERE id = ?').get(id) as Row | undefined
    if (!row) return null
    const task = this.toTask(row)
    // Children are a derived fact — stored as parent pointers so the two can
    // never disagree about who the parent is.
    task.childTaskIds = (this.db.prepare('SELECT id FROM os_tasks WHERE parent_task_id = ?').all(id) as Row[])
      .map((r) => r.id)
    return task
  }

  listTasks(opts: { status?: TaskStatus | TaskStatus[]; agentId?: string; limit?: number } = {}): AgentTask[] {
    const where: string[] = []
    const params: any[] = []
    if (opts.status) {
      const list = Array.isArray(opts.status) ? opts.status : [opts.status]
      where.push(`status IN (${list.map(() => '?').join(',')})`)
      params.push(...list)
    }
    if (opts.agentId) { where.push('assigned_agent_id = ?'); params.push(opts.agentId) }
    const sql = `SELECT * FROM os_tasks ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
      + ` ORDER BY updated_at DESC LIMIT ?`
    params.push(opts.limit ?? 200)
    return (this.db.prepare(sql).all(...params) as Row[]).map((r) => this.toTask(r))
  }

  /**
   * Move a task to a new status, or refuse.
   *
   * The validation lives here rather than at the call sites because there will
   * be many call sites and only one of them has to forget.
   */
  updateTaskStatus(id: string, to: TaskStatus, patch: Partial<AgentTask> = {}): AgentTask {
    const task = this.getTask(id)
    if (!task) throw new RecordNotFoundError(`no task ${id}`)
    if (task.status !== to && !canTransition(task.status, to)) {
      throw new IllegalTransitionError(
        `task ${id} cannot go from ${task.status} to ${to}`,
      )
    }
    const next: AgentTask = {
      ...task, ...patch, id, status: to, updatedAt: nowIso(),
      // A retry is a new attempt, and the count is what stops an infinite one.
      attempts: to === 'running' && task.status !== 'running' ? task.attempts + 1 : task.attempts,
      startedAt: to === 'running' && !task.startedAt ? nowIso() : task.startedAt,
      completedAt: (to === 'completed' || to === 'failed' || to === 'cancelled') ? nowIso() : task.completedAt,
    }
    this.db.prepare(`
      UPDATE os_tasks SET status=@status, priority=@priority, assigned_agent_id=@assignedAgentId,
        goal_ids_json=@goalIds, related_entity_ids_json=@relatedEntityIds, inputs_json=@inputs,
        outputs_json=@outputs, required_permissions_json=@requiredPermissions,
        approval_request_id=@approvalRequestId, plan_id=@planId, current_step_id=@currentStepId,
        progress=@progress, status_message=@statusMessage, dependencies_json=@dependencies,
        attempts=@attempts, started_at=@startedAt, completed_at=@completedAt,
        updated_at=@updatedAt, error_json=@error, supersession_json=@supersession
      WHERE id=@id
    `).run(this.taskParams(next))
    return next
  }

  /**
   * Amend a task without moving it through the status machine.
   *
   * Deliberately cannot change `status`: every status change goes through
   * `updateTaskStatus` and its transition check, and a second door into the
   * same field would be a way to land a completed task back in `running`
   * without anything noticing. This exists for facts recorded *about* a task —
   * supersession, principally — which are not events in its lifecycle.
   */
  patchTask(id: string, patch: Omit<Partial<AgentTask>, 'id' | 'status'>): AgentTask {
    const task = this.getTask(id)
    if (!task) throw new Error(`no task ${id}`)
    const next: AgentTask = { ...task, ...patch, id: task.id, status: task.status, updatedAt: nowIso() }
    this.db.prepare(`
      UPDATE os_tasks SET priority=@priority, assigned_agent_id=@assignedAgentId,
        goal_ids_json=@goalIds, related_entity_ids_json=@relatedEntityIds, inputs_json=@inputs,
        outputs_json=@outputs, required_permissions_json=@requiredPermissions,
        approval_request_id=@approvalRequestId, plan_id=@planId, current_step_id=@currentStepId,
        progress=@progress, status_message=@statusMessage, dependencies_json=@dependencies,
        attempts=@attempts, updated_at=@updatedAt, error_json=@error,
        supersession_json=@supersession
      WHERE id=@id
    `).run(this.taskParams(next))
    return next
  }

  /**
   * Tasks left mid-flight by a process that died.
   *
   * "A task must never remain indefinitely in `running` because an exception
   * occurred" — but the daemon cannot know that from inside the crash, so the
   * sweep happens on the way back up.
   */
  findStrandedTasks(): AgentTask[] {
    const list = IN_FLIGHT_STATUSES as readonly string[]
    const rows = this.db.prepare(
      `SELECT * FROM os_tasks WHERE status IN (${list.map(() => '?').join(',')})`,
    ).all(...list) as Row[]
    return rows.map((r) => this.toTask(r))
  }

  private taskParams(t: AgentTask): Row {
    return {
      id: t.id, title: t.title, type: t.type, objective: t.objective,
      requestedBy: t.requestedBy, status: t.status, priority: t.priority,
      assignedAgentId: t.assignedAgentId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      goalIds: writeJson(t.goalIds),
      relatedEntityIds: writeJson(t.relatedEntityIds),
      inputs: writeJson(t.inputs),
      outputs: t.outputs ? writeJson(t.outputs) : null,
      requiredPermissions: writeJson(t.requiredPermissions),
      approvalRequestId: t.approvalRequestId ?? null,
      planId: t.planId ?? null,
      currentStepId: t.currentStepId ?? null,
      progress: t.progress ?? null,
      statusMessage: t.statusMessage ?? null,
      dependencies: writeJson(t.dependencies),
      attempts: t.attempts,
      startedAt: t.startedAt ?? null,
      completedAt: t.completedAt ?? null,
      createdAt: t.createdAt, updatedAt: t.updatedAt,
      error: t.error ? writeJson(t.error) : null,
      supersession: t.supersession ? writeJson(t.supersession) : null,
    }
  }

  private toTask(r: Row): AgentTask {
    return {
      id: r.id, title: r.title, type: r.type, objective: r.objective,
      requestedBy: r.requested_by, status: r.status, priority: r.priority,
      assignedAgentId: r.assigned_agent_id ?? undefined,
      parentTaskId: r.parent_task_id ?? undefined,
      childTaskIds: [],
      goalIds: readJson(r.goal_ids_json, [] as string[]),
      relatedEntityIds: readJson(r.related_entity_ids_json, [] as string[]),
      inputs: readJson(r.inputs_json, {} as Record<string, unknown>),
      outputs: r.outputs_json ? readJson(r.outputs_json, undefined as any) : undefined,
      requiredPermissions: readJson(r.required_permissions_json, [] as string[]),
      approvalRequestId: r.approval_request_id ?? undefined,
      planId: r.plan_id ?? undefined,
      currentStepId: r.current_step_id ?? undefined,
      progress: r.progress ?? undefined,
      statusMessage: r.status_message ?? undefined,
      dependencies: readJson(r.dependencies_json, [] as string[]),
      attempts: r.attempts ?? 0,
      startedAt: r.started_at ?? undefined,
      completedAt: r.completed_at ?? undefined,
      createdAt: r.created_at, updatedAt: r.updated_at,
      error: r.error_json ? readJson(r.error_json, undefined as any) : undefined,
      supersession: r.supersession_json ? readJson(r.supersession_json, undefined as any) : undefined,
    }
  }

  // ── Plans ──────────────────────────────────────────────────────────────────

  createPlan(
    input: Omit<FlowPlan, 'id' | 'createdAt' | 'updatedAt' | 'steps' | 'revisions'>,
    steps: Array<Omit<FlowPlanStep, 'id' | 'createdAt' | 'updatedAt'>>,
  ): FlowPlan {
    const at = nowIso()
    const plan: FlowPlan = {
      ...input, id: newId('plan'), steps: [], revisions: [], createdAt: at, updatedAt: at,
    }
    plan.steps = steps.map((s) => ({ ...s, id: newId('step'), createdAt: at, updatedAt: at }))

    const insertPlan = this.db.prepare(`
      INSERT INTO flow_plans (id, objective, goal_ids_json, task_id, expected_outcome,
        constraints_json, required_approvals_json, status, revisions_json, created_at, updated_at)
      VALUES (@id, @objective, @goalIds, @taskId, @expectedOutcome,
        @constraints, @requiredApprovals, @status, @revisions, @createdAt, @updatedAt)
    `)
    const insertStep = this.db.prepare(`
      INSERT INTO flow_plan_steps (id, plan_id, order_index, objective, assigned_agent_id,
        required_tool_ids_json, depends_on_json, completion_criteria_json, status,
        task_id, result_summary, created_at, updated_at)
      VALUES (@id, @planId, @order, @objective, @assignedAgentId,
        @requiredToolIds, @dependsOn, @completionCriteria, @status,
        @taskId, @resultSummary, @createdAt, @updatedAt)
    `)

    // One transaction: a plan whose steps half-wrote would be a plan that skips
    // work without anyone noticing.
    this.db.transaction(() => {
      insertPlan.run({
        id: plan.id, objective: plan.objective,
        goalIds: writeJson(plan.goalIds), taskId: plan.taskId ?? null,
        expectedOutcome: plan.expectedOutcome ?? null,
        constraints: writeJson(plan.constraints),
        requiredApprovals: writeJson(plan.requiredApprovals),
        status: plan.status, revisions: writeJson(plan.revisions),
        createdAt: plan.createdAt, updatedAt: plan.updatedAt,
      })
      for (const s of plan.steps) {
        insertStep.run({
          id: s.id, planId: plan.id, order: s.order, objective: s.objective,
          assignedAgentId: s.assignedAgentId ?? null,
          requiredToolIds: writeJson(s.requiredToolIds),
          dependsOn: writeJson(s.dependsOnStepIds),
          completionCriteria: writeJson(s.completionCriteria),
          status: s.status, taskId: s.taskId ?? null,
          resultSummary: s.resultSummary ?? null,
          createdAt: s.createdAt, updatedAt: s.updatedAt,
        })
      }
    })()
    return plan
  }

  getPlan(id: string): FlowPlan | null {
    const row = this.db.prepare('SELECT * FROM flow_plans WHERE id = ?').get(id) as Row | undefined
    if (!row) return null
    const steps = (this.db.prepare(
      'SELECT * FROM flow_plan_steps WHERE plan_id = ? ORDER BY order_index',
    ).all(id) as Row[]).map((s) => this.toStep(s))
    return {
      id: row.id, objective: row.objective,
      goalIds: readJson(row.goal_ids_json, [] as string[]),
      taskId: row.task_id ?? undefined,
      expectedOutcome: row.expected_outcome ?? undefined,
      constraints: readJson(row.constraints_json, [] as string[]),
      requiredApprovals: readJson(row.required_approvals_json, [] as string[]),
      status: row.status,
      steps,
      revisions: readJson(row.revisions_json, [] as Array<{ at: string; reason: string }>),
      createdAt: row.created_at, updatedAt: row.updated_at,
    }
  }

  updateStep(stepId: string, patch: Partial<FlowPlanStep>): void {
    const row = this.db.prepare('SELECT * FROM flow_plan_steps WHERE id = ?').get(stepId) as Row | undefined
    if (!row) throw new RecordNotFoundError(`no plan step ${stepId}`)
    const next = { ...this.toStep(row), ...patch, updatedAt: nowIso() }
    this.db.prepare(`
      UPDATE flow_plan_steps SET objective=@objective, assigned_agent_id=@assignedAgentId,
        required_tool_ids_json=@requiredToolIds, depends_on_json=@dependsOn,
        completion_criteria_json=@completionCriteria, status=@status, task_id=@taskId,
        result_summary=@resultSummary, updated_at=@updatedAt
      WHERE id=@id
    `).run({
      id: stepId, objective: next.objective,
      assignedAgentId: next.assignedAgentId ?? null,
      requiredToolIds: writeJson(next.requiredToolIds),
      dependsOn: writeJson(next.dependsOnStepIds),
      completionCriteria: writeJson(next.completionCriteria),
      status: next.status, taskId: next.taskId ?? null,
      resultSummary: next.resultSummary ?? null,
      updatedAt: next.updatedAt,
    })
  }

  /** Record a plan revision with its reason. An unexplained revision is
   *  indistinguishable from the system losing track of what it was doing. */
  revisePlan(planId: string, reason: string, status?: FlowPlan['status']): void {
    const plan = this.getPlan(planId)
    if (!plan) throw new RecordNotFoundError(`no plan ${planId}`)
    const revisions = [...plan.revisions, { at: nowIso(), reason }]
    this.db.prepare('UPDATE flow_plans SET revisions_json=?, status=?, updated_at=? WHERE id=?')
      .run(writeJson(revisions), status ?? plan.status, nowIso(), planId)
  }

  private toStep(r: Row): FlowPlanStep {
    return {
      id: r.id, order: r.order_index, objective: r.objective,
      assignedAgentId: r.assigned_agent_id ?? undefined,
      requiredToolIds: readJson(r.required_tool_ids_json, [] as string[]),
      dependsOnStepIds: readJson(r.depends_on_json, [] as string[]),
      completionCriteria: readJson(r.completion_criteria_json, [] as string[]),
      status: r.status,
      taskId: r.task_id ?? undefined,
      resultSummary: r.result_summary ?? undefined,
      createdAt: r.created_at, updatedAt: r.updated_at,
    }
  }

  // ── Events (append-only) ───────────────────────────────────────────────────

  appendEvent(input: FlowEventInput): FlowEvent {
    const event: FlowEvent = {
      ...input,
      entityIds: input.entityIds ?? [],
      id: newId('event'),
      createdAt: nowIso(),
    }
    this.db.prepare(`
      INSERT INTO flow_events (id, type, actor_type, actor_id, task_id, goal_id,
        entity_ids_json, title, summary, metadata_json, created_at)
      VALUES (@id, @type, @actorType, @actorId, @taskId, @goalId,
        @entityIds, @title, @summary, @metadata, @createdAt)
    `).run({
      id: event.id, type: event.type,
      actorType: event.actorType, actorId: event.actorId,
      taskId: event.taskId ?? null, goalId: event.goalId ?? null,
      entityIds: writeJson(event.entityIds),
      title: event.title, summary: event.summary ?? null,
      // Metadata is redacted on the way in: an event is permanent, so a secret
      // that reaches this table cannot be taken back out.
      metadata: event.metadata ? writeJson(redact(event.metadata)) : null,
      createdAt: event.createdAt,
    })
    return event
  }

  /**
   * How many events were recorded on each day, and when the record itself
   * begins and ends.
   *
   * The coverage window is returned with the counts rather than left for the
   * caller to infer, and that is the whole point of this method. A calendar
   * that renders a day with no rows as "0 actions" says the system was quiet;
   * for any day before the first record it actually means nobody was watching.
   * Those two look identical once a count reaches a grid square, so the only
   * place the distinction can survive is here, next to the numbers.
   *
   * Grouped in SQL on the date prefix of an ISO-8601 UTC timestamp, so a "day"
   * here is a UTC day. Stated rather than assumed: a reader in New York sees
   * their evening filed under tomorrow, and a caller that wants local days has
   * to say so.
   */
  eventDayCounts(opts: { from?: string; to?: string } = {}): {
    days: Array<{ date: string; count: number; actors: string[] }>
    firstRecordedAt: string | null
    lastRecordedAt: string | null
  } {
    const where: string[] = []
    const params: any[] = []
    if (opts.from) { where.push('created_at >= ?'); params.push(opts.from) }
    if (opts.to) { where.push('created_at <= ?'); params.push(opts.to) }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

    const rows = this.db.prepare(
      `SELECT substr(created_at, 1, 10) AS date, COUNT(*) AS count
       FROM flow_events ${clause} GROUP BY date ORDER BY date`,
    ).all(...params) as Row[]

    // Actors per day, so the calendar can say who was busy without a second
    // round trip per square.
    const actorRows = this.db.prepare(
      `SELECT substr(created_at, 1, 10) AS date, actor_id AS actor, COUNT(*) AS n
       FROM flow_events ${clause} GROUP BY date, actor ORDER BY date, n DESC`,
    ).all(...params) as Row[]
    const byDay = new Map<string, string[]>()
    for (const r of actorRows) {
      const list = byDay.get(r.date) ?? []
      list.push(r.actor)
      byDay.set(r.date, list)
    }

    // The bounds of the whole record, not of the filtered range: a caller
    // asking about one month still needs to know the record began later.
    const bounds = this.db.prepare(
      'SELECT MIN(created_at) AS first, MAX(created_at) AS last FROM flow_events',
    ).get() as Row

    return {
      days: rows.map((r) => ({ date: r.date, count: r.count, actors: byDay.get(r.date) ?? [] })),
      firstRecordedAt: bounds?.first ?? null,
      lastRecordedAt: bounds?.last ?? null,
    }
  }

  /**
   * Everything recorded on one UTC day, and how many there were in total.
   *
   * This exists because the obvious composition is wrong in a way that is
   * invisible until the record gets long. Asking `listEvents` for everything
   * `since` the start of a day and filtering the result to that day reads
   * correctly and is not: `since` has no upper bound, so the limit is spent on
   * the NEWEST events in the record, and on any day but the last few the filter
   * then throws all of them away. A calendar square reading 920 sat beside an
   * empty list — and the page, being built to distinguish quiet days from
   * unrecorded ones, confidently said the system had genuinely done nothing.
   *
   * The day is matched with the same `substr(created_at, 1, 10)` the counts are
   * grouped on, so the square and the list cannot disagree about which day an
   * event belongs to. `total` is the true count for the day rather than
   * `events.length`, so a caller that asked for fewer than exist can say the
   * list is capped instead of presenting a truncation as the whole day.
   */
  eventsOnDay(day: string, limit = 500): { events: FlowEvent[]; total: number } {
    const counted = this.db.prepare(
      'SELECT COUNT(*) AS n FROM flow_events WHERE substr(created_at, 1, 10) = ?',
    ).get(day) as Row | undefined
    const rows = this.db.prepare(
      'SELECT * FROM flow_events WHERE substr(created_at, 1, 10) = ?'
      + ' ORDER BY created_at DESC, rowid DESC LIMIT ?',
    ).all(day, limit) as Row[]
    return { events: rows.map((r) => this.toEvent(r)), total: counted?.n ?? 0 }
  }

  /**
   * How each agent's work turned out, in three windows.
   *
   * ── What this deliberately does NOT say ──────────────────────────────────
   *
   * It counts outcomes; it does not rank effort or worth, and the difference
   * matters because the numbers invite exactly that reading. Flow Watch settles
   * a task every thirty minutes by design and Venture Flow settles one when a
   * real opportunity turns up, so "most completed" puts the metronome above the
   * work every time. The counts are true and the league table they suggest is
   * not, which is why the caller is given `implemented` as well: an agent that
   * has never been built has no record, and a zero next to a name reads as
   * failure rather than as absence.
   *
   * `blocked` is not the opposite of `completed` either. Flow Research refusing
   * to invent an answer is the system working, and this session added the
   * behaviour deliberately. So blocked is returned beside completed rather than
   * subtracted from it, and `selfClearingUnknown` is not guessed at here.
   *
   * Windows are measured on `completed_at` for settled work — when it finished,
   * not when it was asked for. A task raised last week and finished today
   * belongs to today, which is what "completed today" means to a reader.
   */
  agentScoreboard(now: Date = new Date()): {
    agents: Array<{
      agentId: string
      completedToday: number
      completedWeek: number
      completedAll: number
      blockedNow: number
      failedAll: number
      lastCompletedAt: string | null
    }>
    dayStart: string
    weekStart: string
  } {
    // UTC day, matching how the history calendar groups. Stated rather than
    // assumed: a reader in New York sees their evening counted under tomorrow.
    const dayStart = new Date(Date.UTC(
      now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(),
    )).toISOString()
    const weekStart = new Date(Date.parse(dayStart) - 6 * 86_400_000).toISOString()

    const rows = this.db.prepare(`
      SELECT assigned_agent_id AS agentId,
        SUM(CASE WHEN status = 'completed' AND completed_at >= @dayStart  THEN 1 ELSE 0 END) AS completedToday,
        SUM(CASE WHEN status = 'completed' AND completed_at >= @weekStart THEN 1 ELSE 0 END) AS completedWeek,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completedAll,
        SUM(CASE WHEN status = 'blocked'   THEN 1 ELSE 0 END) AS blockedNow,
        SUM(CASE WHEN status = 'failed'    THEN 1 ELSE 0 END) AS failedAll,
        MAX(CASE WHEN status = 'completed' THEN completed_at END) AS lastCompletedAt
      FROM os_tasks
      WHERE assigned_agent_id IS NOT NULL
      GROUP BY assigned_agent_id
    `).all({ dayStart, weekStart }) as Row[]

    return {
      agents: rows.map((r) => ({
        agentId: r.agentId,
        completedToday: r.completedToday ?? 0,
        completedWeek: r.completedWeek ?? 0,
        completedAll: r.completedAll ?? 0,
        blockedNow: r.blockedNow ?? 0,
        failedAll: r.failedAll ?? 0,
        lastCompletedAt: r.lastCompletedAt ?? null,
      })),
      dayStart,
      weekStart,
    }
  }

  listEvents(
    opts: { taskId?: string; actorId?: string; types?: string[]; since?: string; limit?: number } = {},
  ): FlowEvent[] {
    const where: string[] = []
    const params: any[] = []
    if (opts.taskId) { where.push('task_id = ?'); params.push(opts.taskId) }
    // Who emitted it, not who it is about. An agent's own activity is the
    // events it produced; a task_completed naming it was emitted by the
    // orchestrator and says nothing about whether this agent did anything.
    if (opts.actorId) { where.push('actor_id = ?'); params.push(opts.actorId) }
    if (opts.types?.length) {
      where.push(`type IN (${opts.types.map(() => '?').join(',')})`)
      params.push(...opts.types)
    }
    if (opts.since) { where.push('created_at > ?'); params.push(opts.since) }
    const sql = `SELECT * FROM flow_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
      + ' ORDER BY created_at DESC, rowid DESC LIMIT ?'
    params.push(opts.limit ?? 100)
    return (this.db.prepare(sql).all(...params) as Row[]).map((r) => this.toEvent(r))
  }

  private toEvent(r: Row): FlowEvent {
    return {
      id: r.id, type: r.type, actorType: r.actor_type, actorId: r.actor_id,
      taskId: r.task_id ?? undefined, goalId: r.goal_id ?? undefined,
      entityIds: readJson(r.entity_ids_json, [] as string[]),
      title: r.title, summary: r.summary ?? undefined,
      metadata: r.metadata_json ? readJson(r.metadata_json, undefined as any) : undefined,
      createdAt: r.created_at,
    }
  }

  // ── Agent runs ─────────────────────────────────────────────────────────────

  startRun(input: Omit<AgentRun, 'id' | 'startedAt' | 'status'> & { status?: AgentRun['status'] }): AgentRun {
    const run: AgentRun = {
      ...input, id: newId('run'), status: input.status ?? 'running', startedAt: nowIso(),
    }
    this.db.prepare(`
      INSERT INTO agent_runs (id, agent_id, task_id, parent_run_id, status, started_at,
        completed_at, tools_used_json, permission_checks_json, input_summary, output_summary, error)
      VALUES (@id, @agentId, @taskId, @parentRunId, @status, @startedAt,
        NULL, @toolsUsed, @permissionChecks, @inputSummary, NULL, NULL)
    `).run({
      id: run.id, agentId: run.agentId, taskId: run.taskId,
      parentRunId: run.parentRunId ?? null, status: run.status, startedAt: run.startedAt,
      toolsUsed: writeJson(run.toolsUsed ?? []),
      permissionChecks: writeJson(run.permissionChecks ?? []),
      inputSummary: run.inputSummary ?? null,
    })
    return run
  }

  finishRun(id: string, patch: Partial<AgentRun> & Pick<AgentRun, 'status'>): void {
    this.db.prepare(`
      UPDATE agent_runs SET status=@status, completed_at=@completedAt, tools_used_json=@toolsUsed,
        permission_checks_json=@permissionChecks, output_summary=@outputSummary,
        shortfall_json=@shortfall, error=@error
      WHERE id=@id
    `).run({
      id, status: patch.status, completedAt: nowIso(),
      toolsUsed: writeJson(patch.toolsUsed ?? []),
      permissionChecks: writeJson(patch.permissionChecks ?? []),
      outputSummary: patch.outputSummary ?? null,
      shortfall: patch.shortfall ? writeJson(patch.shortfall) : null,
      error: patch.error ?? null,
    })
  }

  listRuns(opts: { taskId?: string; agentId?: string; limit?: number } = {}): AgentRun[] {
    const where: string[] = []
    const params: any[] = []
    if (opts.taskId) { where.push('task_id = ?'); params.push(opts.taskId) }
    if (opts.agentId) { where.push('agent_id = ?'); params.push(opts.agentId) }
    // rowid breaks the tie. An ISO timestamp has millisecond resolution, so two
    // runs started back-to-back can share one — and then "the most recent run"
    // is whichever the query happened to return first, which is how an agent
    // shows as errored after its retry already succeeded.
    const sql = `SELECT * FROM agent_runs ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
      + ' ORDER BY started_at DESC, rowid DESC LIMIT ?'
    params.push(opts.limit ?? 100)
    return (this.db.prepare(sql).all(...params) as Row[]).map((r) => ({
      id: r.id, agentId: r.agent_id, taskId: r.task_id,
      parentRunId: r.parent_run_id ?? undefined, status: r.status,
      startedAt: r.started_at, completedAt: r.completed_at ?? undefined,
      toolsUsed: readJson(r.tools_used_json, [] as string[]),
      permissionChecks: readJson(r.permission_checks_json, [] as string[]),
      inputSummary: r.input_summary ?? undefined,
      outputSummary: r.output_summary ?? undefined,
      shortfall: r.shortfall_json ? readJson(r.shortfall_json, undefined as any) : undefined,
      error: r.error ?? undefined,
    }))
  }

  // ── Approvals ──────────────────────────────────────────────────────────────

  createApproval(input: Omit<ApprovalRequest, 'id' | 'requestedAt' | 'status'>): ApprovalRequest {
    const approval: ApprovalRequest = {
      ...input, id: newId('approval'), status: 'pending', requestedAt: nowIso(),
    }
    this.db.prepare(`
      INSERT INTO approval_requests (id, title, description, requested_by_agent_id, related_task_id,
        related_goal_ids_json, action_type, risk_level, proposed_action_json, action_fingerprint,
        evidence_refs_json, expected_outcome, risks_json, reason_required, status,
        requested_at, resolved_at, expires_at, user_note)
      VALUES (@id, @title, @description, @agentId, @taskId,
        @goalIds, @actionType, @riskLevel, @action, @fingerprint,
        @evidenceRefs, @expectedOutcome, @risks, @reasonRequired, @status,
        @requestedAt, NULL, @expiresAt, NULL)
    `).run({
      id: approval.id, title: approval.title, description: approval.description,
      agentId: approval.requestedByAgentId, taskId: approval.relatedTaskId ?? null,
      goalIds: writeJson(approval.relatedGoalIds),
      actionType: approval.actionType, riskLevel: approval.riskLevel,
      action: writeJson(approval.proposedAction),
      fingerprint: approval.actionFingerprint,
      evidenceRefs: writeJson(approval.evidenceRefs),
      expectedOutcome: approval.expectedOutcome ?? null,
      risks: writeJson(approval.risks),
      reasonRequired: approval.reasonRequired,
      status: approval.status, requestedAt: approval.requestedAt,
      expiresAt: approval.expiresAt ?? null,
    })
    return approval
  }

  getApproval(id: string): ApprovalRequest | null {
    const r = this.db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(id) as Row | undefined
    return r ? this.toApproval(r) : null
  }

  listApprovals(opts: { status?: ApprovalRequest['status']; limit?: number } = {}): ApprovalRequest[] {
    const rows = opts.status
      ? this.db.prepare('SELECT * FROM approval_requests WHERE status = ? ORDER BY requested_at DESC LIMIT ?')
          .all(opts.status, opts.limit ?? 100)
      : this.db.prepare('SELECT * FROM approval_requests ORDER BY requested_at DESC LIMIT ?')
          .all(opts.limit ?? 100)
    return (rows as Row[]).map((r) => this.toApproval(r))
  }

  /**
   * Resolve an approval.
   *
   * Only a pending request may be resolved. Re-approving an already-resolved
   * request would let a denial be quietly overturned, or an approval be
   * re-used after it expired.
   */
  resolveApproval(id: string, status: 'approved' | 'denied' | 'cancelled' | 'expired', userNote?: string): ApprovalRequest {
    const existing = this.getApproval(id)
    if (!existing) throw new RecordNotFoundError(`no approval ${id}`)
    if (existing.status !== 'pending') {
      throw new IllegalTransitionError(`approval ${id} is already ${existing.status}`)
    }
    this.db.prepare('UPDATE approval_requests SET status=?, resolved_at=?, user_note=? WHERE id=?')
      .run(status, nowIso(), userNote ?? null, id)
    return { ...existing, status, resolvedAt: nowIso(), userNote }
  }

  /** Sweep pending requests past their expiry. Called on boot and periodically:
   *  a request that sits pending forever is an action silently never taken. */
  expireStaleApprovals(now: Date = new Date()): number {
    const stale = this.db.prepare(
      "SELECT id FROM approval_requests WHERE status='pending' AND expires_at IS NOT NULL AND expires_at <= ?",
    ).all(now.toISOString()) as Row[]
    for (const r of stale) {
      this.db.prepare("UPDATE approval_requests SET status='expired', resolved_at=? WHERE id=?")
        .run(now.toISOString(), r.id)
    }
    return stale.length
  }

  private toApproval(r: Row): ApprovalRequest {
    return {
      id: r.id, title: r.title, description: r.description,
      requestedByAgentId: r.requested_by_agent_id,
      relatedTaskId: r.related_task_id ?? undefined,
      relatedGoalIds: readJson(r.related_goal_ids_json, [] as string[]),
      actionType: r.action_type, riskLevel: r.risk_level,
      proposedAction: readJson(r.proposed_action_json, {} as Record<string, unknown>),
      actionFingerprint: r.action_fingerprint,
      evidenceRefs: readJson(r.evidence_refs_json, [] as string[]),
      expectedOutcome: r.expected_outcome ?? undefined,
      risks: readJson(r.risks_json, [] as string[]),
      reasonRequired: r.reason_required,
      status: r.status, requestedAt: r.requested_at,
      resolvedAt: r.resolved_at ?? undefined,
      expiresAt: r.expires_at ?? undefined,
      userNote: r.user_note ?? undefined,
    }
  }

  // ── Audit (append-only) ────────────────────────────────────────────────────

  appendAudit(input: Omit<AuditRecord, 'id' | 'at'> & { at?: string }): AuditRecord {
    const rec: AuditRecord = { ...input, id: newId('audit'), at: input.at ?? nowIso() }
    this.db.prepare(`
      INSERT INTO audit_records (id, at, actor_type, actor_id, agent_id, task_id, agent_run_id,
        action, target, context_refs_json, tools_used_json, permission_checked, approval_decision,
        result, error, retries, memory_candidate_ids_json, graph_update_ids_json)
      VALUES (@id, @at, @actorType, @actorId, @agentId, @taskId, @agentRunId,
        @action, @target, @contextRefs, @toolsUsed, @permissionChecked, @approvalDecision,
        @result, @error, @retries, @memoryCandidateIds, @graphUpdateIds)
    `).run({
      id: rec.id, at: rec.at, actorType: rec.actorType, actorId: rec.actorId,
      agentId: rec.agentId ?? null, taskId: rec.taskId ?? null, agentRunId: rec.agentRunId ?? null,
      action: rec.action, target: rec.target ?? null,
      contextRefs: writeJson(rec.contextRefs ?? []),
      toolsUsed: writeJson(rec.toolsUsed ?? []),
      permissionChecked: rec.permissionChecked ?? null,
      approvalDecision: rec.approvalDecision ?? null,
      result: rec.result, error: rec.error ?? null, retries: rec.retries ?? 0,
      memoryCandidateIds: writeJson(rec.memoryCandidateIds ?? []),
      graphUpdateIds: writeJson(rec.graphUpdateIds ?? []),
    })
    return rec
  }

  listAudit(opts: { taskId?: string; agentId?: string; limit?: number } = {}): AuditRecord[] {
    const where: string[] = []
    const params: any[] = []
    if (opts.taskId) { where.push('task_id = ?'); params.push(opts.taskId) }
    if (opts.agentId) { where.push('agent_id = ?'); params.push(opts.agentId) }
    const sql = `SELECT * FROM audit_records ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
      + ' ORDER BY at DESC LIMIT ?'
    params.push(opts.limit ?? 100)
    return (this.db.prepare(sql).all(...params) as Row[]).map((r) => ({
      id: r.id, at: r.at, actorType: r.actor_type, actorId: r.actor_id,
      agentId: r.agent_id ?? undefined, taskId: r.task_id ?? undefined,
      agentRunId: r.agent_run_id ?? undefined,
      action: r.action, target: r.target ?? undefined,
      contextRefs: readJson(r.context_refs_json, [] as string[]),
      toolsUsed: readJson(r.tools_used_json, [] as string[]),
      permissionChecked: r.permission_checked ?? undefined,
      approvalDecision: r.approval_decision ?? undefined,
      result: r.result, error: r.error ?? undefined, retries: r.retries ?? 0,
      memoryCandidateIds: readJson(r.memory_candidate_ids_json, [] as string[]),
      graphUpdateIds: readJson(r.graph_update_ids_json, [] as string[]),
    }))
  }

  // ── Learning records ───────────────────────────────────────────────────────

  createEvidence(input: Omit<FlowEvidence, 'id' | 'createdAt'>): FlowEvidence {
    const e: FlowEvidence = { ...input, id: newId('evidence'), createdAt: nowIso() }
    this.db.prepare(`
      INSERT INTO flow_evidence (id, claim, stance, kind, source_ref, excerpt, reliability,
        related_entity_ids_json, goal_ids_json, created_by_agent_id, task_id, created_at)
      VALUES (@id, @claim, @stance, @kind, @sourceRef, @excerpt, @reliability,
        @relatedEntityIds, @goalIds, @createdByAgentId, @taskId, @createdAt)
    `).run({
      ...e, excerpt: e.excerpt ?? null,
      createdByAgentId: e.createdByAgentId ?? null, taskId: e.taskId ?? null,
      relatedEntityIds: writeJson(e.relatedEntityIds), goalIds: writeJson(e.goalIds),
    })
    return e
  }

  listEvidence(opts: { taskId?: string; limit?: number } = {}): FlowEvidence[] {
    const rows = opts.taskId
      ? this.db.prepare('SELECT * FROM flow_evidence WHERE task_id = ? ORDER BY created_at DESC LIMIT ?')
          .all(opts.taskId, opts.limit ?? 100)
      : this.db.prepare('SELECT * FROM flow_evidence ORDER BY created_at DESC LIMIT ?').all(opts.limit ?? 100)
    return (rows as Row[]).map((r) => ({
      id: r.id, claim: r.claim, stance: r.stance, kind: r.kind,
      sourceRef: r.source_ref, excerpt: r.excerpt ?? undefined,
      reliability: r.reliability,
      relatedEntityIds: readJson(r.related_entity_ids_json, [] as string[]),
      goalIds: readJson(r.goal_ids_json, [] as string[]),
      createdByAgentId: r.created_by_agent_id ?? undefined,
      taskId: r.task_id ?? undefined, createdAt: r.created_at,
    }))
  }

  createMemoryCandidate(input: Omit<MemoryCandidate, 'id' | 'createdAt' | 'updatedAt'>): MemoryCandidate {
    const at = nowIso()
    const m: MemoryCandidate = { ...input, id: newId('evidence'), createdAt: at, updatedAt: at }
    this.db.prepare(`
      INSERT INTO memory_candidates (id, type, statement, reason, evidence_refs_json,
        created_by_agent_id, created_by_actor, task_id, confidence, goal_ids_json,
        related_entity_ids_json, decision_ids_json, lifecycle, approval_request_id,
        approved_at, approved_by, revalidate_after, created_at, updated_at)
      VALUES (@id, @type, @statement, @reason, @evidenceRefs,
        @createdByAgentId, @createdByActor, @taskId, @confidence, @goalIds,
        @relatedEntityIds, @decisionIds, @lifecycle, @approvalRequestId,
        @approvedAt, @approvedBy, @revalidateAfter, @createdAt, @updatedAt)
    `).run({
      ...m,
      evidenceRefs: writeJson(m.evidenceRefs),
      createdByAgentId: m.createdByAgentId ?? null,
      taskId: m.taskId ?? null,
      goalIds: writeJson(m.goalIds),
      relatedEntityIds: writeJson(m.relatedEntityIds),
      decisionIds: writeJson(m.decisionIds),
      approvalRequestId: m.approvalRequestId ?? null,
      approvedAt: m.approvedAt ?? null,
      approvedBy: m.approvedBy ?? null,
      revalidateAfter: m.revalidateAfter ?? null,
    })
    return m
  }

  listMemoryCandidates(opts: { lifecycle?: MemoryCandidate['lifecycle']; limit?: number } = {}): MemoryCandidate[] {
    const rows = opts.lifecycle
      ? this.db.prepare('SELECT * FROM memory_candidates WHERE lifecycle = ? ORDER BY updated_at DESC LIMIT ?')
          .all(opts.lifecycle, opts.limit ?? 100)
      : this.db.prepare('SELECT * FROM memory_candidates ORDER BY updated_at DESC LIMIT ?').all(opts.limit ?? 100)
    return (rows as Row[]).map((r) => ({
      id: r.id, type: r.type, statement: r.statement, reason: r.reason,
      evidenceRefs: readJson(r.evidence_refs_json, [] as string[]),
      createdByAgentId: r.created_by_agent_id ?? undefined,
      createdByActor: r.created_by_actor,
      taskId: r.task_id ?? undefined,
      confidence: r.confidence,
      goalIds: readJson(r.goal_ids_json, [] as string[]),
      relatedEntityIds: readJson(r.related_entity_ids_json, [] as string[]),
      decisionIds: readJson(r.decision_ids_json, [] as string[]),
      lifecycle: r.lifecycle,
      approvalRequestId: r.approval_request_id ?? undefined,
      approvedAt: r.approved_at ?? undefined,
      approvedBy: r.approved_by ?? undefined,
      revalidateAfter: r.revalidate_after ?? undefined,
      createdAt: r.created_at, updatedAt: r.updated_at,
    }))
  }

  setMemoryLifecycle(id: string, lifecycle: MemoryCandidate['lifecycle'], by?: 'user' | 'policy'): void {
    this.db.prepare(
      'UPDATE memory_candidates SET lifecycle=?, approved_at=?, approved_by=?, updated_at=? WHERE id=?',
    ).run(
      lifecycle,
      lifecycle === 'approved' ? nowIso() : null,
      lifecycle === 'approved' ? (by ?? 'user') : null,
      nowIso(), id,
    )
  }

  createOutcome(input: Omit<FlowOutcome, 'id' | 'recordedAt'>): FlowOutcome {
    const o: FlowOutcome = { ...input, id: newId('outcome'), recordedAt: nowIso() }
    this.db.prepare(`
      INSERT INTO flow_outcomes (id, decision_id, experiment_id, task_id, summary, expected,
        actual, verdict, measurements_json, goal_ids_json, recorded_at)
      VALUES (@id, @decisionId, @experimentId, @taskId, @summary, @expected,
        @actual, @verdict, @measurements, @goalIds, @recordedAt)
    `).run({
      ...o,
      decisionId: o.decisionId ?? null, experimentId: o.experimentId ?? null,
      taskId: o.taskId ?? null, expected: o.expected ?? null,
      measurements: writeJson(o.measurements), goalIds: writeJson(o.goalIds),
    })
    return o
  }

  /**
   * Retire a lesson without deleting it.
   *
   * `superseded` rather than a delete, for the same reason the tasks that
   * produced it are kept: a lesson the system once drew is part of the record
   * of what it believed, and removing the row would leave the outcomes it was
   * built on pointing at nothing.
   */
  setLessonStatus(id: string, status: FlowLesson['status']): void {
    this.db.prepare('UPDATE flow_lessons SET status=?, updated_at=? WHERE id=?')
      .run(status, nowIso(), id)
  }

  createLesson(input: Omit<FlowLesson, 'id' | 'createdAt' | 'updatedAt'>): FlowLesson {
    const at = nowIso()
    const l: FlowLesson = { ...input, id: newId('lesson'), createdAt: at, updatedAt: at }
    this.db.prepare(`
      INSERT INTO flow_lessons (id, statement, outcome_ids_json, evidence_refs_json, confidence,
        supporting_outcome_count, goal_ids_json, related_entity_ids_json, status, created_at, updated_at)
      VALUES (@id, @statement, @outcomeIds, @evidenceRefs, @confidence,
        @supportingOutcomeCount, @goalIds, @relatedEntityIds, @status, @createdAt, @updatedAt)
    `).run({
      ...l,
      outcomeIds: writeJson(l.outcomeIds), evidenceRefs: writeJson(l.evidenceRefs),
      goalIds: writeJson(l.goalIds), relatedEntityIds: writeJson(l.relatedEntityIds),
    })
    return l
  }

  createCriticReview(input: Omit<CriticReview, 'id' | 'createdAt'>): CriticReview {
    const r: CriticReview = { ...input, id: newId('review'), createdAt: nowIso() }
    this.db.prepare(`
      INSERT INTO critic_reviews (id, claim, supporting_evidence_json, contradicting_evidence_json,
        assumptions_json, risks_json, alternative_explanations_json, confidence, recommendation,
        recommended_next_test, subject_type, subject_id, created_at)
      VALUES (@id, @claim, @supporting, @contradicting, @assumptions, @risks, @alternatives,
        @confidence, @recommendation, @nextTest, @subjectType, @subjectId, @createdAt)
    `).run({
      id: r.id, claim: r.claim,
      supporting: writeJson(r.supportingEvidence),
      contradicting: writeJson(r.contradictingEvidence),
      assumptions: writeJson(r.assumptions),
      risks: writeJson(r.risks),
      alternatives: writeJson(r.alternativeExplanations),
      confidence: r.confidence, recommendation: r.recommendation,
      nextTest: r.recommendedNextTest ?? null,
      subjectType: r.subjectType, subjectId: r.subjectId,
      createdAt: r.createdAt,
    })
    return r
  }

  createExperiment(input: Omit<FlowExperiment, 'id' | 'createdAt' | 'updatedAt'>): FlowExperiment {
    const at = nowIso()
    const e: FlowExperiment = { ...input, id: newId('experiment'), createdAt: at, updatedAt: at }
    this.db.prepare(`
      INSERT INTO flow_experiments (id, title, domain, hypothesis, expected_outcome, variables_json,
        constraints_json, success_criteria_json, failure_criteria_json, execution_plan_json,
        measurements_json, status, result, interpretation, confidence, outcome_id,
        linked_goal_ids_json, linked_task_ids_json, created_at, updated_at)
      VALUES (@id, @title, @domain, @hypothesis, @expectedOutcome, @variables,
        @constraints, @successCriteria, @failureCriteria, @executionPlan,
        @measurements, @status, @result, @interpretation, @confidence, @outcomeId,
        @linkedGoalIds, @linkedTaskIds, @createdAt, @updatedAt)
    `).run({
      ...e,
      variables: writeJson(e.variables), constraints: writeJson(e.constraints),
      successCriteria: writeJson(e.successCriteria), failureCriteria: writeJson(e.failureCriteria),
      executionPlan: writeJson(e.executionPlan), measurements: writeJson(e.measurements),
      result: e.result ?? null, interpretation: e.interpretation ?? null,
      confidence: e.confidence ?? null, outcomeId: e.outcomeId ?? null,
      linkedGoalIds: writeJson(e.linkedGoalIds), linkedTaskIds: writeJson(e.linkedTaskIds),
    })
    return e
  }

  // ── Reading an experiment back, and closing it ─────────────────────────────
  //
  // There was an INSERT here and nothing else. No select, no update, no route,
  // no screen — so Flow Lab designed five experiments, the owner approved all
  // five, and every one of them sat at `active` with a null result for four
  // days because there was nowhere for a result to go.
  //
  // That is why Flow Lab had never completed anything. Its design is to stop at
  // approval on purpose — "the gap between designing and running is where the
  // user sits" — but the far side of that gap was never built, so the work had
  // no way to finish.

  private readExperiment(r: Row): FlowExperiment {
    return {
      id: r.id, title: r.title, domain: r.domain, hypothesis: r.hypothesis,
      expectedOutcome: r.expected_outcome,
      variables: readJson(r.variables_json, [] as string[]),
      constraints: readJson(r.constraints_json, [] as string[]),
      successCriteria: readJson(r.success_criteria_json, [] as string[]),
      failureCriteria: readJson(r.failure_criteria_json, [] as string[]),
      executionPlan: readJson(r.execution_plan_json, [] as string[]),
      measurements: readJson(r.measurements_json, [] as string[]),
      status: r.status,
      result: r.result ?? undefined,
      interpretation: r.interpretation ?? undefined,
      confidence: r.confidence ?? undefined,
      outcomeId: r.outcome_id ?? undefined,
      linkedGoalIds: readJson(r.linked_goal_ids_json, [] as string[]),
      linkedTaskIds: readJson(r.linked_task_ids_json, [] as string[]),
      createdAt: r.created_at, updatedAt: r.updated_at,
    }
  }

  getExperiment(id: string): FlowExperiment | null {
    const r = this.db.prepare('SELECT * FROM flow_experiments WHERE id = ?').get(id) as Row | undefined
    return r ? this.readExperiment(r) : null
  }

  listExperiments(opts: { status?: ExperimentStatus[]; taskId?: string; limit?: number } = {}): FlowExperiment[] {
    const where: string[] = []
    const params: any[] = []
    if (opts.status?.length) {
      where.push(`status IN (${opts.status.map(() => '?').join(',')})`)
      params.push(...opts.status)
    }
    params.push(opts.limit ?? 100)
    const rows = this.db.prepare(
      `SELECT * FROM flow_experiments ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`
      + ' ORDER BY created_at DESC, rowid DESC LIMIT ?',
    ).all(...params) as Row[]
    const all = rows.map((r) => this.readExperiment(r))
    // Filtered here rather than in SQL: the link is a JSON array, and a LIKE on
    // it would match an id that is a prefix of another.
    return opts.taskId ? all.filter((e) => e.linkedTaskIds.includes(opts.taskId!)) : all
  }

  /**
   * Record what happened, and close the experiment.
   *
   * The verdict is the caller's, not this method's. The criteria were written
   * down before the experiment ran precisely so that a person compares the
   * result against them afterwards — a store that inferred "succeeded" from the
   * prose would be doing the one thing the pre-declared criteria exist to
   * prevent.
   *
   * Refuses to conclude an experiment twice. A second result overwriting the
   * first is how an inconvenient outcome quietly becomes a convenient one, and
   * the whole point of this record is that it is the thing nobody gets to edit
   * after the fact.
   */
  concludeExperiment(
    id: string,
    input: { result: string; interpretation?: string; confidence?: number; outcomeId?: string },
  ): FlowExperiment {
    const existing = this.getExperiment(id)
    if (!existing) throw new Error(`no experiment ${id}`)
    if (existing.status === 'completed') {
      throw new Error(`experiment ${id} already concluded — its result is not editable`)
    }
    if (existing.status === 'cancelled') {
      throw new Error(`experiment ${id} was cancelled and cannot be concluded`)
    }
    const at = nowIso()
    this.db.prepare(`
      UPDATE flow_experiments
      SET status = 'completed', result = @result, interpretation = @interpretation,
          confidence = @confidence, outcome_id = @outcomeId, updated_at = @updatedAt
      WHERE id = @id
    `).run({
      id,
      result: input.result,
      interpretation: input.interpretation ?? null,
      confidence: input.confidence ?? null,
      outcomeId: input.outcomeId ?? null,
      updatedAt: at,
    })
    return this.getExperiment(id)!
  }

  createDecision(input: Omit<FlowDecision, 'id' | 'createdAt' | 'updatedAt'>): FlowDecision {
    const at = nowIso()
    const d: FlowDecision = { ...input, id: newId('decision'), createdAt: at, updatedAt: at }
    this.db.prepare(`
      INSERT INTO flow_decisions (id, question, context, goal_ids_json, related_task_ids_json,
        related_entity_ids_json, options_json, evidence_refs_json, assumptions_json, risks_json,
        critic_review_id, recommendation, confidence, user_decision, outcome_id, lesson_id,
        status, created_at, updated_at)
      VALUES (@id, @question, @context, @goalIds, @relatedTaskIds,
        @relatedEntityIds, @options, @evidenceRefs, @assumptions, @risks,
        @criticReviewId, @recommendation, @confidence, @userDecision, @outcomeId, @lessonId,
        @status, @createdAt, @updatedAt)
    `).run({
      ...d,
      goalIds: writeJson(d.goalIds), relatedTaskIds: writeJson(d.relatedTaskIds),
      relatedEntityIds: writeJson(d.relatedEntityIds), options: writeJson(d.options),
      evidenceRefs: writeJson(d.evidenceRefs), assumptions: writeJson(d.assumptions),
      risks: writeJson(d.risks),
      criticReviewId: d.criticReviewId ?? null, recommendation: d.recommendation ?? null,
      confidence: d.confidence ?? null, userDecision: d.userDecision ?? null,
      outcomeId: d.outcomeId ?? null, lessonId: d.lessonId ?? null,
    })
    return d
  }

  listLessons(limit = 100): FlowLesson[] {
    return (this.db.prepare('SELECT * FROM flow_lessons ORDER BY updated_at DESC LIMIT ?').all(limit) as Row[])
      .map((r) => ({
        id: r.id, statement: r.statement,
        outcomeIds: readJson(r.outcome_ids_json, [] as string[]),
        evidenceRefs: readJson(r.evidence_refs_json, [] as string[]),
        confidence: r.confidence,
        supportingOutcomeCount: r.supporting_outcome_count,
        goalIds: readJson(r.goal_ids_json, [] as string[]),
        relatedEntityIds: readJson(r.related_entity_ids_json, [] as string[]),
        status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
      }))
  }

  listOutcomes(limit = 100): FlowOutcome[] {
    return (this.db.prepare('SELECT * FROM flow_outcomes ORDER BY recorded_at DESC LIMIT ?').all(limit) as Row[])
      .map((r) => ({
        id: r.id, decisionId: r.decision_id ?? undefined,
        experimentId: r.experiment_id ?? undefined, taskId: r.task_id ?? undefined,
        summary: r.summary, expected: r.expected ?? undefined, actual: r.actual,
        verdict: r.verdict,
        measurements: readJson(r.measurements_json, [] as Array<{ name: string; value: number; unit?: string }>),
        goalIds: readJson(r.goal_ids_json, [] as string[]),
        recordedAt: r.recorded_at,
      }))
  }
}
