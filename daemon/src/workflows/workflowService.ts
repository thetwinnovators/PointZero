// daemon/src/workflows/workflowService.ts
import Database from 'better-sqlite3'
import { randomBytes } from 'node:crypto'
import { Cron } from 'croner'
import { initWorkflowDb } from './db.js'
import type {
  Workflow, WorkflowRun, WorkflowCreateInput, WorkflowUpdateInput,
  WorkflowStepRun, WorkflowStepRunStatus,
} from './types.js'

function genId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function rowToWorkflow(row: any): Workflow {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    category: row.category ?? null,
    triggerType: row.trigger_type,
    scheduleType: row.schedule_type,
    cronExpr: row.cron_expr ?? null,
    scheduledAt: row.scheduled_at ?? null,
    timezone: row.timezone ?? 'UTC',
    enabled: Boolean(row.enabled),
    requiresApproval: Boolean(row.requires_approval),
    isTemplate: Boolean(row.is_template),
    isPinned: Boolean(row.is_pinned),
    isSystem: Boolean(row.is_system),
    steps: row.steps_json ? JSON.parse(row.steps_json) : [],
    requiredTools: row.required_tools_json ? JSON.parse(row.required_tools_json) : [],
    requiredIntegrations: row.required_integrations_json ? JSON.parse(row.required_integrations_json) : [],
    nextRunAt: row.next_run_at ?? null,
    lastRunAt: row.last_run_at ?? null,
    lastOutcome: row.last_outcome ?? null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function rowToRun(row: any): WorkflowRun {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    status: row.status,
    triggerType: row.trigger_type,
    startedAt: row.started_at ?? null,
    completedAt: row.completed_at ?? null,
    durationMs: row.duration_ms ?? null,
    resultSummary: row.result_summary ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function rowToStepRun(row: any): WorkflowStepRun {
  return {
    id: row.id,
    runId: row.run_id,
    stepId: row.step_id,
    stepType: row.step_type,
    status: row.status,
    startedAt: row.started_at ?? null,
    endedAt: row.ended_at ?? null,
    error: row.error ?? null,
    outputDigest: row.output_digest ?? null,
  }
}

export function computeNextRunAt(
  wf: Pick<Workflow, 'scheduleType' | 'cronExpr' | 'scheduledAt' | 'timezone'>
): number | null {
  if (wf.scheduleType === 'cron' && wf.cronExpr) {
    try {
      const cron = new Cron(wf.cronExpr, { timezone: wf.timezone ?? 'UTC' })
      const next = cron.nextRun()
      return next ? next.getTime() : null
    } catch {
      return null
    }
  }
  if (wf.scheduleType === 'once' && wf.scheduledAt) {
    return wf.scheduledAt > Date.now() ? wf.scheduledAt : null
  }
  return null
}

export class WorkflowService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    initWorkflowDb(this.db)
  }

  close(): void { this.db.close() }

  // ── CRUD ──────────────────────────────────────────────────────────────────

  createWorkflow(input: WorkflowCreateInput): Workflow {
    const now = Date.now()
    const id = input.id ?? genId('wf')
    const slug = input.slug ?? slugify(input.name)
    const scheduleType = input.scheduleType ?? 'manual'
    const nextRunAt = computeNextRunAt({
      scheduleType,
      cronExpr: input.cronExpr ?? null,
      scheduledAt: input.scheduledAt ?? null,
      timezone: input.timezone ?? 'UTC',
    })
    this.db.prepare(`
      INSERT INTO workflows
        (id, name, slug, description, category, trigger_type, schedule_type,
         cron_expr, scheduled_at, timezone, enabled, requires_approval,
         is_template, is_pinned, is_system,
         steps_json, required_tools_json, required_integrations_json,
         next_run_at, last_run_at, last_outcome, created_by, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      id, input.name, slug,
      input.description ?? null, input.category ?? null,
      input.triggerType ?? scheduleType, scheduleType,
      input.cronExpr ?? null, input.scheduledAt ?? null,
      input.timezone ?? 'UTC',
      input.enabled !== false ? 1 : 0,
      input.requiresApproval ? 1 : 0,
      input.isTemplate ? 1 : 0,
      input.isPinned ? 1 : 0,
      input.isSystem ? 1 : 0,
      JSON.stringify(input.steps ?? []),
      JSON.stringify(input.requiredTools ?? []),
      JSON.stringify(input.requiredIntegrations ?? []),
      nextRunAt, null, null,
      input.createdBy ?? 'user',
      now, now,
    )
    return this.getWorkflow(id)!
  }

  getWorkflow(id: string): Workflow | null {
    const row = this.db.prepare(`SELECT * FROM workflows WHERE id = ?`).get(id)
    return row ? rowToWorkflow(row) : null
  }

  listWorkflows(opts: { limit?: number; offset?: number; isSystem?: boolean; enabled?: boolean } = {}): { workflows: Workflow[]; total: number } {
    const conditions: string[] = []
    const params: any[] = []
    if (opts.isSystem !== undefined) { conditions.push('is_system = ?'); params.push(opts.isSystem ? 1 : 0) }
    if (opts.enabled !== undefined) { conditions.push('enabled = ?'); params.push(opts.enabled ? 1 : 0) }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
    const limit = opts.limit ?? 100
    const offset = opts.offset ?? 0
    const total = (this.db.prepare(`SELECT COUNT(*) as c FROM workflows ${where}`).get(...params) as any).c
    const rows = this.db.prepare(
      `SELECT * FROM workflows ${where} ORDER BY is_pinned DESC, name ASC LIMIT ? OFFSET ?`
    ).all(...params, limit, offset) as any[]
    return { workflows: rows.map(rowToWorkflow), total }
  }

  updateWorkflow(id: string, input: WorkflowUpdateInput): Workflow | null {
    const existing = this.getWorkflow(id)
    if (!existing) return null
    const now = Date.now()
    const scheduleType = input.scheduleType ?? existing.scheduleType
    const cronExpr = 'cronExpr' in input ? input.cronExpr : existing.cronExpr
    const scheduledAt = 'scheduledAt' in input ? input.scheduledAt : existing.scheduledAt
    const nextRunAt = computeNextRunAt({
      scheduleType,
      cronExpr: cronExpr ?? null,
      scheduledAt: scheduledAt ?? null,
      timezone: input.timezone ?? existing.timezone,
    })
    const sets: string[] = []
    const vals: any[] = []
    const maybe = (col: string, val: any) => { sets.push(`${col} = ?`); vals.push(val) }
    if ('name' in input) maybe('name', input.name)
    if ('slug' in input) maybe('slug', input.slug)
    if ('description' in input) maybe('description', input.description ?? null)
    if ('category' in input) maybe('category', input.category ?? null)
    if ('triggerType' in input) maybe('trigger_type', input.triggerType)
    if ('scheduleType' in input) { maybe('schedule_type', scheduleType); maybe('next_run_at', nextRunAt) }
    else { maybe('next_run_at', nextRunAt) }
    if ('cronExpr' in input) maybe('cron_expr', cronExpr)
    if ('scheduledAt' in input) maybe('scheduled_at', scheduledAt)
    if ('timezone' in input) maybe('timezone', input.timezone)
    if ('enabled' in input) maybe('enabled', input.enabled ? 1 : 0)
    if ('requiresApproval' in input) maybe('requires_approval', input.requiresApproval ? 1 : 0)
    if ('isTemplate' in input) maybe('is_template', input.isTemplate ? 1 : 0)
    if ('isPinned' in input) maybe('is_pinned', input.isPinned ? 1 : 0)
    if ('steps' in input) maybe('steps_json', JSON.stringify(input.steps))
    if ('requiredTools' in input) maybe('required_tools_json', JSON.stringify(input.requiredTools))
    if ('requiredIntegrations' in input) maybe('required_integrations_json', JSON.stringify(input.requiredIntegrations))
    if (!sets.length) return existing
    maybe('updated_at', now)
    this.db.prepare(`UPDATE workflows SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
    return this.getWorkflow(id)
  }

  deleteWorkflow(id: string): void {
    this.db.prepare(`DELETE FROM workflows WHERE id = ?`).run(id)
  }

  /**
   * Upsert a system workflow. On conflict: updates non-user-facing metadata
   * (category, trigger_type, required_tools, required_integrations, is_system,
   * is_template) but leaves name, description, steps, cron, enabled UNCHANGED
   * so user customisations survive re-seeding.
   */
  upsertSystemWorkflow(input: WorkflowCreateInput & { id: string }): Workflow {
    const existing = this.getWorkflow(input.id)
    if (!existing) return this.createWorkflow(input)
    // Only update the metadata fields that the user can't meaningfully edit
    this.db.prepare(`
      UPDATE workflows
      SET category = ?, trigger_type = ?, required_tools_json = ?,
          required_integrations_json = ?, is_system = 1, is_template = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      input.category ?? existing.category,
      input.triggerType ?? existing.triggerType,
      JSON.stringify(input.requiredTools ?? existing.requiredTools),
      JSON.stringify(input.requiredIntegrations ?? existing.requiredIntegrations),
      input.isTemplate ? 1 : 0,
      Date.now(),
      input.id,
    )
    // Seed a cron expression ONLY when the existing row has none and the user
    // hasn't flipped the schedule away from cron — user edits always win.
    if (
      input.cronExpr &&
      existing.cronExpr == null &&
      existing.scheduleType === 'cron'
    ) {
      const timezone = existing.timezone === 'UTC' && input.timezone
        ? input.timezone
        : existing.timezone
      const nextRunAt = computeNextRunAt({
        scheduleType: 'cron',
        cronExpr: input.cronExpr,
        scheduledAt: existing.scheduledAt,
        timezone,
      })
      this.db.prepare(`
        UPDATE workflows SET cron_expr = ?, timezone = ?, next_run_at = ?, updated_at = ? WHERE id = ?
      `).run(input.cronExpr, timezone, nextRunAt, Date.now(), input.id)
    }
    return this.getWorkflow(input.id)!
  }

  // ── Runs ──────────────────────────────────────────────────────────────────

  createRun(workflowId: string, triggerType: WorkflowRun['triggerType'] = 'manual'): WorkflowRun {
    if (!this.getWorkflow(workflowId)) throw new Error(`Workflow ${workflowId} not found`)
    const now = Date.now()
    const id = genId('wfrun')
    this.db.prepare(`
      INSERT INTO workflow_runs (id, workflow_id, status, trigger_type, created_at, updated_at)
      VALUES (?, ?, 'pending', ?, ?, ?)
    `).run(id, workflowId, triggerType, now, now)
    return this.getRun(id)!
  }

  getRun(id: string): WorkflowRun | null {
    const row = this.db.prepare(`SELECT * FROM workflow_runs WHERE id = ?`).get(id)
    return row ? rowToRun(row) : null
  }

  updateRun(id: string, patch: {
    status?: WorkflowRun['status']
    startedAt?: number
    completedAt?: number
    durationMs?: number
    resultSummary?: string
    errorMessage?: string
  }): WorkflowRun | null {
    const now = Date.now()
    const sets: string[] = ['updated_at = ?']
    const vals: any[] = [now]
    if ('status' in patch) { sets.push('status = ?'); vals.push(patch.status) }
    if ('startedAt' in patch) { sets.push('started_at = ?'); vals.push(patch.startedAt) }
    if ('completedAt' in patch) { sets.push('completed_at = ?'); vals.push(patch.completedAt) }
    if ('durationMs' in patch) { sets.push('duration_ms = ?'); vals.push(patch.durationMs) }
    if ('resultSummary' in patch) { sets.push('result_summary = ?'); vals.push(patch.resultSummary) }
    if ('errorMessage' in patch) { sets.push('error_message = ?'); vals.push(patch.errorMessage) }
    // After building sets and vals but before running the UPDATE:
    if (sets.length === 1) return this.getRun(id) // only updated_at — skip the write
    this.db.prepare(`UPDATE workflow_runs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)

    // Mirror outcome onto the workflow row so the list view shows last status
    const run = this.getRun(id)
    if (run && (patch.status === 'success' || patch.status === 'partial' || patch.status === 'failure')) {
      this.db.prepare(`
        UPDATE workflows SET last_run_at = ?, last_outcome = ?, updated_at = ? WHERE id = ?
      `).run(patch.completedAt ?? now, patch.status, now, run.workflowId)
    }
    return run
  }

  listRuns(workflowId: string, opts: { limit?: number; offset?: number } = {}): WorkflowRun[] {
    const rows = this.db.prepare(`
      SELECT * FROM workflow_runs WHERE workflow_id = ?
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(workflowId, opts.limit ?? 20, opts.offset ?? 0) as any[]
    return rows.map(rowToRun)
  }

  /** Returns all enabled workflows whose next_run_at <= now. Used by WorkflowScheduler. */
  getDueWorkflows(): Workflow[] {
    const now = Date.now()
    const rows = this.db.prepare(`
      SELECT * FROM workflows
      WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
    `).all(now) as any[]
    return rows.map(rowToWorkflow)
  }

  /** Advance next_run_at after a scheduler tick so the workflow doesn't re-fire immediately. */
  advanceNextRunAt(id: string): void {
    const wf = this.getWorkflow(id)
    if (!wf) return
    const next = computeNextRunAt(wf)
    this.db.prepare(`UPDATE workflows SET next_run_at = ?, updated_at = ? WHERE id = ?`)
      .run(next, Date.now(), id)
  }

  // ── Executor support ──────────────────────────────────────────────────────

  /**
   * Atomically claim a pending run: pending → running. Returns true only when
   * this caller won the transition (changes === 1), so two executors can never
   * both run the same row.
   */
  claimRun(id: string): boolean {
    const now = Date.now()
    const res = this.db.prepare(`
      UPDATE workflow_runs SET status = 'running', started_at = ?, updated_at = ?
      WHERE id = ? AND status = 'pending'
    `).run(now, now, id)
    return res.changes === 1
  }

  /** Oldest-first pending runs across all workflows. */
  listPendingRuns(limit = 20): WorkflowRun[] {
    const rows = this.db.prepare(`
      SELECT * FROM workflow_runs WHERE status = 'pending'
      ORDER BY created_at ASC LIMIT ?
    `).all(limit) as any[]
    return rows.map(rowToRun)
  }

  /** True when the workflow already has a run in flight (running or parked on approval). */
  hasActiveRun(workflowId: string): boolean {
    const row = this.db.prepare(`
      SELECT id FROM workflow_runs
      WHERE workflow_id = ? AND status IN ('running', 'awaiting_approval')
      LIMIT 1
    `).get(workflowId)
    return Boolean(row)
  }

  /** Number of runs for this workflow that reached a terminal state since `sinceTs`. */
  countRunsCompletedSince(workflowId: string, sinceTs: number): number {
    const row = this.db.prepare(`
      SELECT COUNT(*) AS c FROM workflow_runs
      WHERE workflow_id = ? AND completed_at IS NOT NULL AND completed_at >= ?
    `).get(workflowId, sinceTs) as any
    return row.c
  }

  setWorkflowEnabled(id: string, enabled: boolean): void {
    this.db.prepare(`UPDATE workflows SET enabled = ?, updated_at = ? WHERE id = ?`)
      .run(enabled ? 1 : 0, Date.now(), id)
  }

  // ── Step runs ─────────────────────────────────────────────────────────────

  createStepRun(input: {
    runId: string
    stepId: string
    stepType: string
    status?: WorkflowStepRunStatus
    startedAt?: number
  }): WorkflowStepRun {
    const id = genId('wfstep')
    this.db.prepare(`
      INSERT INTO workflow_step_runs (id, run_id, step_id, step_type, status, started_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, input.runId, input.stepId, input.stepType, input.status ?? 'running', input.startedAt ?? Date.now())
    return this.getStepRun(id)!
  }

  getStepRun(id: string): WorkflowStepRun | null {
    const row = this.db.prepare(`SELECT * FROM workflow_step_runs WHERE id = ?`).get(id)
    return row ? rowToStepRun(row) : null
  }

  updateStepRun(id: string, patch: {
    status?: WorkflowStepRunStatus
    endedAt?: number
    error?: string | null
    outputDigest?: string | null
  }): void {
    const sets: string[] = []
    const vals: any[] = []
    if ('status' in patch)       { sets.push('status = ?');        vals.push(patch.status ?? null) }
    if ('endedAt' in patch)      { sets.push('ended_at = ?');      vals.push(patch.endedAt ?? null) }
    if ('error' in patch)        { sets.push('error = ?');         vals.push(patch.error ?? null) }
    if ('outputDigest' in patch) { sets.push('output_digest = ?'); vals.push(patch.outputDigest ?? null) }
    if (!sets.length) return
    this.db.prepare(`UPDATE workflow_step_runs SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id)
  }

  listStepRuns(runId: string): WorkflowStepRun[] {
    // rowid = insertion order — started_at ties within the same millisecond
    const rows = this.db.prepare(`
      SELECT * FROM workflow_step_runs WHERE run_id = ? ORDER BY rowid ASC
    `).all(runId) as any[]
    return rows.map(rowToStepRun)
  }

  // ── Boot recovery ─────────────────────────────────────────────────────────

  /**
   * Clean up runs stranded by a daemon crash/restart:
   * - 'running' runs older than `runningStaleMs` → 'failure' ("daemon restart")
   * - 'pending' runs older than `pendingStaleMs` → 'cancelled'
   */
  recoverStaleRuns(opts: { runningStaleMs?: number; pendingStaleMs?: number } = {}): { failed: number; cancelled: number } {
    const now = Date.now()
    const runningCutoff = now - (opts.runningStaleMs ?? 10 * 60_000)
    const pendingCutoff = now - (opts.pendingStaleMs ?? 24 * 60 * 60_000)
    const failed = this.db.prepare(`
      UPDATE workflow_runs
      SET status = 'failure', error_message = 'daemon restart', completed_at = ?, updated_at = ?
      WHERE status = 'running' AND COALESCE(started_at, created_at) < ?
    `).run(now, now, runningCutoff).changes
    const cancelled = this.db.prepare(`
      UPDATE workflow_runs
      SET status = 'cancelled', error_message = 'expired before execution', completed_at = ?, updated_at = ?
      WHERE status = 'pending' AND created_at < ?
    `).run(now, now, pendingCutoff).changes
    return { failed, cancelled }
  }
}
