// daemon/src/flowtask/taskService.ts
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { Cron } from 'croner'
import { initFlowTaskDb } from './db.js'
import type {
  FlowTask, FlowTaskRun, ChecklistItem, TaskEvent,
  TaskCreateInput, TaskUpdateInput, TaskWithLatestRun, RunDetail,
} from './types.js'

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`
}

function rowToTask(row: any): FlowTask {
  return {
    id: row.id, title: row.title,
    description: row.description ?? null, goal: row.goal ?? null,
    scheduleType: row.schedule_type, cronExpr: row.cron_expr ?? null,
    scheduledAt: row.scheduled_at ?? null, timezone: row.timezone ?? 'UTC',
    enabled: Boolean(row.enabled), requiresApproval: Boolean(row.requires_approval),
    expectedDurationSec: row.expected_duration_sec ?? null,
    toolPlan: row.tool_plan_json ? JSON.parse(row.tool_plan_json) : null,
    nextRunAt: row.next_run_at ?? null,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function rowToRun(row: any): FlowTaskRun {
  return {
    id: row.id, taskId: row.task_id, status: row.status,
    startedAt: row.started_at ?? null, completedAt: row.completed_at ?? null,
    durationMs: row.duration_ms ?? null, resultSummary: row.result_summary ?? null,
    errorMessage: row.error_message ?? null, triggerType: row.trigger_type ?? 'scheduler',
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

function rowToChecklist(row: any): ChecklistItem {
  return {
    id: row.id, taskId: row.task_id, runId: row.run_id ?? null,
    label: row.label, orderIndex: row.order_index, status: row.status,
    toolRef: row.tool_ref ?? null, completedAt: row.completed_at ?? null,
    createdAt: row.created_at,
  }
}

function rowToEvent(row: any): TaskEvent {
  return {
    id: row.id, runId: row.run_id, eventType: row.event_type,
    message: row.message,
    metadata: row.metadata_json ? JSON.parse(row.metadata_json) : null,
    createdAt: row.created_at,
  }
}

export function computeNextRunAt(
  task: Pick<FlowTask, 'scheduleType' | 'cronExpr' | 'scheduledAt' | 'timezone'>
): number | null {
  if (task.scheduleType === 'cron' && task.cronExpr) {
    try {
      const cron = new Cron(task.cronExpr, { timezone: task.timezone ?? 'UTC' })
      const next = cron.nextRun()
      return next ? next.getTime() : null
    } catch {
      return null
    }
  }
  if (task.scheduleType === 'once' && task.scheduledAt) {
    return task.scheduledAt > Date.now() ? task.scheduledAt : null
  }
  return null
}

export class TaskService {
  // Expose db for test access via private field trick
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initFlowTaskDb(this.db)
  }

  close(): void { this.db.close() }

  // ── Tasks ──────────────────────────────────────────────────────────────────

  createTask(input: TaskCreateInput): FlowTask {
    const now = Date.now()
    const id = genId('task')
    const nextRunAt = computeNextRunAt({
      scheduleType: input.scheduleType,
      cronExpr: input.cronExpr ?? null,
      scheduledAt: input.scheduledAt ?? null,
      timezone: input.timezone ?? 'UTC',
    })
    this.db.prepare(`
      INSERT INTO flow_tasks
        (id, title, description, goal, schedule_type, cron_expr, scheduled_at,
         timezone, enabled, requires_approval, expected_duration_sec,
         tool_plan_json, next_run_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.title, input.description ?? null, input.goal ?? null,
      input.scheduleType, input.cronExpr ?? null, input.scheduledAt ?? null,
      input.timezone ?? 'UTC', input.enabled !== false ? 1 : 0,
      input.requiresApproval ? 1 : 0, input.expectedDurationSec ?? null,
      input.toolPlan ? JSON.stringify(input.toolPlan) : null,
      nextRunAt, now, now,
    )
    if (input.checklist?.length) {
      const stmt = this.db.prepare(`
        INSERT INTO flow_task_checklist_items
          (id, task_id, run_id, label, order_index, status, tool_ref, created_at)
        VALUES (?, ?, NULL, ?, ?, 'pending', ?, ?)
      `)
      input.checklist.forEach((item, i) => {
        stmt.run(genId('chk'), id, item.label, i, item.toolRef ?? null, now)
      })
    }
    return this.getTask(id)!
  }

  getTask(id: string): FlowTask | null {
    const row = this.db.prepare(`
      SELECT ft.id, ft.title, ft.description, ft.goal, ft.schedule_type, ft.cron_expr,
             ft.scheduled_at, ft.timezone, ft.enabled, ft.requires_approval,
             ft.expected_duration_sec, ft.tool_plan_json, ft.next_run_at,
             ft.created_at, ft.updated_at
      FROM flow_tasks ft
      WHERE ft.id = ?
    `).get(id)
    return row ? rowToTask(row) : null
  }

  getTaskWithLatestRun(id: string): TaskWithLatestRun | null {
    // Single query: read all task columns + denormalized run_count to avoid
    // a separate COUNT(*) query. Latest-run details still need a second fetch,
    // but we avoid the previously redundant COUNT subquery entirely.
    const taskRow = this.db.prepare(`
      SELECT ft.id, ft.title, ft.description, ft.goal, ft.schedule_type, ft.cron_expr,
             ft.scheduled_at, ft.timezone, ft.enabled, ft.requires_approval,
             ft.expected_duration_sec, ft.tool_plan_json, ft.next_run_at,
             ft.created_at, ft.updated_at,
             COALESCE(ft.run_count, 0) AS run_count
      FROM flow_tasks ft
      WHERE ft.id = ?
    `).get(id) as any | undefined
    if (!taskRow) return null
    const latestRunRow = this.db.prepare(
      `SELECT * FROM flow_task_runs WHERE task_id = ? ORDER BY created_at DESC LIMIT 1`
    ).get(id) as any | undefined
    return {
      ...rowToTask(taskRow),
      latestRun: latestRunRow ? rowToRun(latestRunRow) : null,
      runCount: taskRow.run_count ?? 0,
    }
  }

  listTasks(opts: { limit?: number; offset?: number; enabled?: boolean } = {}): TaskWithLatestRun[] {
    const conditions: string[] = []
    const params: any[] = []
    if (opts.enabled !== undefined) {
      conditions.push('ft.enabled = ?')
      params.push(opts.enabled ? 1 : 0)
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

    const rows = this.db.prepare(`
      SELECT ft.id, ft.title, ft.enabled, ft.requires_approval,
             ft.schedule_type, ft.cron_expr, ft.scheduled_at, ft.timezone,
             ft.expected_duration_sec, ft.next_run_at, ft.created_at, ft.updated_at,
             ft.last_run_status, ft.last_run_started_at, ft.last_run_duration_ms,
             COALESCE(ft.run_count, 0) AS run_count
      FROM flow_tasks ft
      ${where}
      ORDER BY ft.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, opts.limit ?? 100, opts.offset ?? 0) as any[]

    return rows.map((row) => ({
      ...rowToTask(row),
      latestRun: row.last_run_status ? {
        id:            null,
        taskId:        row.id,
        status:        row.last_run_status,
        startedAt:     row.last_run_started_at ?? null,
        completedAt:   null,
        durationMs:    row.last_run_duration_ms ?? null,
        resultSummary: null,
        errorMessage:  null,
        triggerType:   'scheduler' as const,
        createdAt:     0,
        updatedAt:     0,
      } : null,
      runCount: row.run_count ?? 0,
    }))
  }

  listTasksCursor(opts: {
    limit?: number
    cursor?: string | null
    enabled?: boolean
  } = {}): { tasks: TaskWithLatestRun[]; nextCursor: string | null; hasMore: boolean } {
    const limit = opts.limit ?? 25
    const conditions: string[] = []
    const params: any[] = []

    if (opts.enabled !== undefined) {
      conditions.push('ft.enabled = ?')
      params.push(opts.enabled ? 1 : 0)
    }
    if (opts.cursor) {
      // cursor is the created_at of the last row from the previous page
      conditions.push('ft.created_at < ?')
      params.push(Number(opts.cursor))
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

    // Fetch limit + 1 to detect hasMore without a separate COUNT query
    const rows = this.db.prepare(`
      SELECT ft.id, ft.title, ft.enabled, ft.requires_approval,
             ft.schedule_type, ft.cron_expr, ft.scheduled_at, ft.timezone,
             ft.expected_duration_sec, ft.next_run_at, ft.created_at, ft.updated_at,
             ft.last_run_status, ft.last_run_started_at, ft.last_run_duration_ms,
             COALESCE(ft.run_count, 0) AS run_count
      FROM flow_tasks ft
      ${where}
      ORDER BY ft.created_at DESC
      LIMIT ?
    `).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const tasks = pageRows.map((row) => ({
      ...rowToTask(row),
      latestRun: row.last_run_status ? {
        id:            null,
        taskId:        row.id,
        status:        row.last_run_status,
        startedAt:     row.last_run_started_at ?? null,
        completedAt:   null,
        durationMs:    row.last_run_duration_ms ?? null,
        resultSummary: null,
        errorMessage:  null,
        triggerType:   'scheduler' as const,
        createdAt:     0,
        updatedAt:     0,
      } : null,
      runCount: row.run_count ?? 0,
    }))

    const nextCursor = hasMore ? String(pageRows[pageRows.length - 1].created_at) : null
    return { tasks, nextCursor, hasMore }
  }

  listRunsCursor(taskId: string, opts: {
    limit?: number
    cursor?: string | null
  } = {}): { runs: FlowTaskRun[]; nextCursor: string | null; hasMore: boolean } {
    const limit = opts.limit ?? 20
    const params: any[] = [taskId]
    let cursorClause = ''
    if (opts.cursor) {
      cursorClause = 'AND created_at < ?'
      params.push(Number(opts.cursor))
    }
    // Fetch limit + 1 to detect hasMore
    const rows = this.db.prepare(
      `SELECT * FROM flow_task_runs WHERE task_id = ? ${cursorClause} ORDER BY created_at DESC LIMIT ?`
    ).all(...params, limit + 1) as any[]

    const hasMore = rows.length > limit
    const pageRows = hasMore ? rows.slice(0, limit) : rows
    const nextCursor = hasMore ? String(pageRows[pageRows.length - 1].created_at) : null
    return { runs: pageRows.map(rowToRun), nextCursor, hasMore }
  }

  updateTask(id: string, input: TaskUpdateInput): FlowTask | null {
    const now = Date.now()
    const existing = this.getTask(id)
    if (!existing) return null
    const sets: string[] = []
    const vals: any[] = []
    if (input.title !== undefined)            { sets.push('title = ?');               vals.push(input.title) }
    if ('description' in input)               { sets.push('description = ?');         vals.push(input.description ?? null) }
    if ('goal' in input)                      { sets.push('goal = ?');                vals.push(input.goal ?? null) }
    if (input.scheduleType !== undefined)     { sets.push('schedule_type = ?');       vals.push(input.scheduleType) }
    if ('cronExpr' in input)                  { sets.push('cron_expr = ?');           vals.push(input.cronExpr ?? null) }
    if ('scheduledAt' in input)               { sets.push('scheduled_at = ?');        vals.push(input.scheduledAt ?? null) }
    if (input.timezone !== undefined)         { sets.push('timezone = ?');            vals.push(input.timezone) }
    if (input.enabled !== undefined)          { sets.push('enabled = ?');             vals.push(input.enabled ? 1 : 0) }
    if (input.requiresApproval !== undefined) { sets.push('requires_approval = ?');   vals.push(input.requiresApproval ? 1 : 0) }
    if ('expectedDurationSec' in input)       { sets.push('expected_duration_sec = ?'); vals.push(input.expectedDurationSec ?? null) }
    if ('toolPlan' in input)                  { sets.push('tool_plan_json = ?');      vals.push(input.toolPlan ? JSON.stringify(input.toolPlan) : null) }
    const nextRunAt = computeNextRunAt({
      scheduleType: input.scheduleType ?? existing.scheduleType,
      cronExpr:     'cronExpr' in input    ? (input.cronExpr ?? null)    : existing.cronExpr,
      scheduledAt:  'scheduledAt' in input ? (input.scheduledAt ?? null) : existing.scheduledAt,
      timezone:     input.timezone ?? existing.timezone,
    })
    sets.push('next_run_at = ?'); vals.push(nextRunAt)
    sets.push('updated_at = ?');  vals.push(now)
    vals.push(id)
    if (sets.length > 0) {
      this.db.prepare(`UPDATE flow_tasks SET ${sets.join(', ')} WHERE id = ?`).run(...vals)
    }
    if (input.checklist !== undefined) {
      this.db.prepare(`DELETE FROM flow_task_checklist_items WHERE task_id = ? AND run_id IS NULL`).run(id)
      const stmt = this.db.prepare(`
        INSERT INTO flow_task_checklist_items
          (id, task_id, run_id, label, order_index, status, tool_ref, created_at)
        VALUES (?, ?, NULL, ?, ?, 'pending', ?, ?)
      `)
      input.checklist.forEach((item, i) => stmt.run(genId('chk'), id, item.label, i, item.toolRef ?? null, now))
    }
    return this.getTask(id)
  }

  enableTask(id: string): void {
    const task = this.getTask(id)
    if (!task) return
    const nextRunAt = computeNextRunAt(task)
    const now = Date.now()
    this.db.prepare(`UPDATE flow_tasks SET enabled = 1, next_run_at = ?, updated_at = ? WHERE id = ?`)
      .run(nextRunAt, now, id)
  }

  disableTask(id: string): void {
    const now = Date.now()
    this.db.prepare(`UPDATE flow_tasks SET enabled = 0, updated_at = ? WHERE id = ?`).run(now, id)
  }

  // ── Runs ───────────────────────────────────────────────────────────────────

  executeRun(taskId: string, triggerType: 'scheduler' | 'manual' | 'retry'): FlowTaskRun {
    const task = this.getTask(taskId)
    if (!task) throw new Error(`Task ${taskId} not found`)
    const now = Date.now()
    const runId = genId('run')
    this.db.prepare(`
      INSERT INTO flow_task_runs
        (id, task_id, status, started_at, trigger_type, created_at, updated_at)
      VALUES (?, ?, 'running', ?, ?, ?, ?)
    `).run(runId, taskId, now, triggerType, now, now)
    // Denormalize: mark task as running + increment run count in the same write
    this.db.prepare(`
      UPDATE flow_tasks
      SET last_run_status = 'running', last_run_started_at = ?,
          run_count = run_count + 1, updated_at = ?
      WHERE id = ?
    `).run(now, now, taskId)
    this._logEvent(runId, 'started', `Task "${task.title}" started (${triggerType})`)

    // Snapshot template checklist into this run
    const templateItems = this.db.prepare(
      `SELECT * FROM flow_task_checklist_items WHERE task_id = ? AND run_id IS NULL ORDER BY order_index`
    ).all(taskId) as any[]
    for (const item of templateItems) {
      const ts = Date.now()
      this.db.prepare(`
        INSERT INTO flow_task_checklist_items
          (id, task_id, run_id, label, order_index, status, tool_ref, completed_at, created_at)
        VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?)
      `).run(genId('chk'), taskId, runId, item.label, item.order_index, item.tool_ref ?? null, ts, ts)
      this._logEvent(runId, 'checklist_item_completed', `Step ${item.order_index + 1}: ${item.label}`)
    }

    const completedAt = Date.now()
    const durationMs = completedAt - now
    this.db.prepare(`
      UPDATE flow_task_runs
      SET status = 'completed', completed_at = ?, duration_ms = ?, result_summary = ?, updated_at = ?
      WHERE id = ?
    `).run(completedAt, durationMs, 'Completed successfully', completedAt, runId)
    this._logEvent(runId, 'completed', `Task "${task.title}" completed in ${durationMs}ms`)

    // Update next_run_at + denormalized last-run cache
    if (task.scheduleType === 'cron') {
      const nextRunAt = computeNextRunAt(task)
      this.db.prepare(`
        UPDATE flow_tasks
        SET next_run_at = ?, last_run_status = 'completed', last_run_duration_ms = ?, updated_at = ?
        WHERE id = ?
      `).run(nextRunAt, durationMs, completedAt, taskId)
    } else if (task.scheduleType === 'once') {
      this.db.prepare(`
        UPDATE flow_tasks
        SET next_run_at = NULL, enabled = 0,
            last_run_status = 'completed', last_run_duration_ms = ?, updated_at = ?
        WHERE id = ?
      `).run(durationMs, completedAt, taskId)
    } else {
      this.db.prepare(`
        UPDATE flow_tasks
        SET last_run_status = 'completed', last_run_duration_ms = ?, updated_at = ?
        WHERE id = ?
      `).run(durationMs, completedAt, taskId)
    }

    return rowToRun(this.db.prepare(`SELECT * FROM flow_task_runs WHERE id = ?`).get(runId))
  }

  getRunDetail(runId: string): RunDetail | null {
    const runRow = this.db.prepare(`SELECT * FROM flow_task_runs WHERE id = ?`).get(runId) as any | undefined
    if (!runRow) return null
    const run = rowToRun(runRow)
    const task = this.getTask(run.taskId)
    if (!task) return null
    const checklist = (this.db.prepare(
      `SELECT * FROM flow_task_checklist_items WHERE run_id = ? ORDER BY order_index`
    ).all(runId) as any[]).map(rowToChecklist)
    const events = (this.db.prepare(
      `SELECT * FROM flow_task_events WHERE run_id = ? ORDER BY created_at`
    ).all(runId) as any[]).map(rowToEvent)
    return { ...run, task, checklist, events }
  }

  listRuns(taskId: string, opts: { limit?: number; offset?: number } = {}): FlowTaskRun[] {
    return (this.db.prepare(
      `SELECT * FROM flow_task_runs WHERE task_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).all(taskId, opts.limit ?? 20, opts.offset ?? 0) as any[]).map(rowToRun)
  }

  getInbox(tab = 'all', opts: { limit?: number; offset?: number } = {}): TaskWithLatestRun[] {
    const now = Date.now()
    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
    const todayEnd   = new Date(); todayEnd.setHours(23, 59, 59, 999)

    const params: any[] = []
    let where = ''
    switch (tab) {
      case 'today':
        where = `WHERE ft.next_run_at >= ? AND ft.next_run_at <= ?`
        params.push(todayStart.getTime(), todayEnd.getTime())
        break
      case 'upcoming':
        where = `WHERE ft.next_run_at > ? AND ft.enabled = 1`
        params.push(now)
        break
      case 'running':
        where = `WHERE ft.last_run_status = 'running'`
        break
      case 'awaiting':
        where = `WHERE ft.requires_approval = 1 AND (ft.last_run_status IS NULL OR ft.last_run_status IN ('scheduled','queued','awaiting_approval'))`
        break
      case 'completed':
        where = `WHERE ft.last_run_status = 'completed'`
        break
      case 'failed':
        where = `WHERE ft.last_run_status = 'failed'`
        break
      default:
        where = ''
    }

    // Denormalized query — no correlated subqueries; last_run_status/run_count
    // are maintained on the task row by executeRun. Omits heavy fields
    // (tool_plan_json, description, goal) not needed for the inbox list view.
    const rows = this.db.prepare(`
      SELECT ft.id, ft.title, ft.enabled, ft.requires_approval,
             ft.schedule_type, ft.cron_expr, ft.scheduled_at, ft.timezone,
             ft.expected_duration_sec, ft.next_run_at, ft.created_at, ft.updated_at,
             ft.last_run_status, ft.last_run_started_at, ft.last_run_duration_ms,
             COALESCE(ft.run_count, 0) AS run_count
      FROM flow_tasks ft
      ${where}
      ORDER BY ft.next_run_at ASC NULLS LAST, ft.created_at DESC
      LIMIT ? OFFSET ?
    `).all(...params, opts.limit ?? 50, opts.offset ?? 0) as any[]

    return rows.map((row) => ({
      ...rowToTask(row),
      latestRun: row.last_run_status ? {
        id:            null,   // use getRunDetail for full run info
        taskId:        row.id,
        status:        row.last_run_status,
        startedAt:     row.last_run_started_at ?? null,
        completedAt:   null,
        durationMs:    row.last_run_duration_ms ?? null,
        resultSummary: null,
        errorMessage:  null,
        triggerType:   'scheduler' as const,
        createdAt:     0,
        updatedAt:     0,
      } : null,
      runCount: row.run_count ?? 0,
    }))
  }

  getCalendarTasks(from: number, to: number): Array<FlowTask & { nextRunAt: number }> {
    return (this.db.prepare(`
      SELECT ft.id, ft.title, ft.description, ft.goal, ft.schedule_type, ft.cron_expr,
             ft.scheduled_at, ft.timezone, ft.enabled, ft.requires_approval,
             ft.expected_duration_sec, ft.tool_plan_json, ft.next_run_at,
             ft.created_at, ft.updated_at
      FROM flow_tasks ft
      WHERE ft.next_run_at >= ? AND ft.next_run_at <= ?
      ORDER BY ft.next_run_at ASC
    `).all(from, to) as any[]).map((row) => ({ ...rowToTask(row), nextRunAt: row.next_run_at as number }))
  }

  getDueTasks(): FlowTask[] {
    // Project only the columns rowToTask needs; omit denormalized cache columns
    // and tool_plan_json — executeRun() re-reads the task anyway before running.
    return (this.db.prepare(`
      SELECT ft.id, ft.title, ft.description, ft.goal, ft.schedule_type, ft.cron_expr,
             ft.scheduled_at, ft.timezone, ft.enabled, ft.requires_approval,
             ft.expected_duration_sec, ft.tool_plan_json, ft.next_run_at,
             ft.created_at, ft.updated_at
      FROM flow_tasks ft
      WHERE ft.enabled = 1 AND ft.next_run_at IS NOT NULL AND ft.next_run_at <= ?
    `).all(Date.now()) as any[]).map(rowToTask)
  }

  private _logEvent(runId: string, eventType: string, message: string, metadata?: object): void {
    this.db.prepare(`
      INSERT INTO flow_task_events (run_id, event_type, message, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(runId, eventType, message, metadata ? JSON.stringify(metadata) : null, Date.now())
  }
}
