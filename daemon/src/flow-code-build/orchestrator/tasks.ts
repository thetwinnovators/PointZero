/**
 * Implementation as units that survive a restart.
 *
 * ── Why a list in a variable was not enough ──────────────────────────────
 *
 * The eight layers of implementation were a `for` loop over a constant, and
 * what had been built was a `layersDone` array in the function's scope. So a
 * phase that died on its sixth layer began again at the first — and the work
 * was still on disk, so the second attempt met a workspace that already had
 * what it was being asked to create. A model reading that writes something
 * different the second time, and the two halves disagree.
 *
 * A timeout at 420 seconds on the seventh layer therefore cost all seven. That
 * is the cost this removes: a task that finished is finished, and a resume
 * starts at the first one that is not.
 *
 * ── What a task has to carry ─────────────────────────────────────────────
 *
 * Its goal, so a resume can state it without the conversation that produced
 * it. The files it was expected to touch and the ones it did, so "did this do
 * what it said" is answerable. A checkpoint — the last mutation before it
 * began — so undoing exactly this task is possible. And its validation: what
 * would show it worked, and whether that was observed.
 *
 * `retries` is on the row rather than in memory for the same reason the
 * no-progress count is: a restart must not hand a failing task a fresh three
 * attempts.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'
export type ValidationState = 'passed' | 'failed' | 'not_run'

export interface BuildTask {
  id: string
  runId: string
  phase: string
  ordinal: number
  /** Stable within a run — this is what a resume matches on. */
  key: string
  goal: string
  expectedFiles: string[]
  actualFiles: string[]
  /** The last mutation before this task started; null when it began empty. */
  checkpointMutationId: string | null
  validationPlan: string | null
  validationState: ValidationState
  validationDetail: string | null
  status: TaskStatus
  retries: number
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface TaskPlanEntry {
  key: string
  goal: string
  expectedFiles?: string[]
  validationPlan?: string
}

export interface TaskStore {
  /**
   * Write the plan, keeping anything already there.
   *
   * Idempotent on purpose: a resume calls this with the same plan and must
   * find the tasks it left, not a second copy of them. The unique index on
   * (run_id, phase, task_key) is what makes that a guarantee rather than a
   * habit.
   */
  plan(runId: string, phase: string, entries: TaskPlanEntry[]): BuildTask[]
  /** Every task of a phase, in order. */
  forPhase(runId: string, phase: string): BuildTask[]
  /** The first task not yet finished, or null when they all are. */
  next(runId: string, phase: string): BuildTask | null
  start(id: string, checkpointMutationId: string | null): BuildTask
  finish(id: string, params: FinishTaskParams): BuildTask
  get(id: string): BuildTask | null
  /** Put a task back to pending so it can be attempted again. */
  reopen(id: string): BuildTask
}

export interface FinishTaskParams {
  status: TaskStatus
  actualFiles?: string[]
  validationState?: ValidationState
  validationDetail?: string | null
}

const toTask = (r: Record<string, unknown>): BuildTask => ({
  id: r.id as string,
  runId: r.run_id as string,
  phase: r.phase as string,
  ordinal: Number(r.ordinal),
  key: r.task_key as string,
  goal: r.goal as string,
  expectedFiles: JSON.parse((r.expected_files_json as string) || '[]'),
  actualFiles: JSON.parse((r.actual_files_json as string) || '[]'),
  checkpointMutationId: (r.checkpoint_mutation_id as string) ?? null,
  validationPlan: (r.validation_plan as string) ?? null,
  validationState: r.validation_state as ValidationState,
  validationDetail: (r.validation_detail as string) ?? null,
  status: r.status as TaskStatus,
  retries: Number(r.retries ?? 0),
  startedAt: (r.started_at as string) ?? null,
  finishedAt: (r.finished_at as string) ?? null,
  createdAt: r.created_at as string,
})

export function createTaskStore(db: Database.Database): TaskStore {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO fcb_tasks
      (id, run_id, phase, ordinal, task_key, goal, expected_files_json, actual_files_json,
       checkpoint_mutation_id, validation_plan, validation_state, validation_detail,
       status, retries, started_at, finished_at, created_at)
    VALUES (?,?,?,?,?,?,?,'[]',NULL,?,'not_run',NULL,'pending',0,NULL,NULL,?)
  `)
  const listPhase = db.prepare(
    'SELECT * FROM fcb_tasks WHERE run_id = ? AND phase = ? ORDER BY ordinal',
  )
  const byId = db.prepare('SELECT * FROM fcb_tasks WHERE id = ?')
  const markStarted = db.prepare(`
    UPDATE fcb_tasks SET status = 'running', started_at = ?, checkpoint_mutation_id = ?
     WHERE id = ?
  `)
  const markFinished = db.prepare(`
    UPDATE fcb_tasks
       SET status = ?, actual_files_json = ?, validation_state = ?, validation_detail = ?,
           finished_at = ?
     WHERE id = ?
  `)
  const markReopened = db.prepare(`
    UPDATE fcb_tasks
       SET status = 'pending', retries = retries + 1, finished_at = NULL
     WHERE id = ?
  `)

  const store: TaskStore = {
    plan(runId, phase, entries) {
      const now = new Date().toISOString()
      const write = db.transaction(() => {
        entries.forEach((entry, i) => {
          insert.run(
            randomUUID(), runId, phase, i, entry.key, entry.goal,
            JSON.stringify(entry.expectedFiles ?? []),
            entry.validationPlan ?? null,
            now,
          )
        })
      })
      write()
      return store.forPhase(runId, phase)
    },

    forPhase: (runId, phase) =>
      (listPhase.all(runId, phase) as Record<string, unknown>[]).map(toTask),

    next(runId, phase) {
      /*
       * `running` counts as unfinished, not as in progress.
       *
       * A task left running is one whose process went away mid-flight — a
       * daemon restart, a crash. Treating it as finished would skip it; this
       * hands it back to be attempted again, which is what resuming means.
       */
      return store.forPhase(runId, phase)
        .find((t) => t.status === 'pending' || t.status === 'running') ?? null
    },

    start(id, checkpointMutationId) {
      markStarted.run(new Date().toISOString(), checkpointMutationId, id)
      return store.get(id)!
    },

    finish(id, params) {
      markFinished.run(
        params.status,
        JSON.stringify(params.actualFiles ?? []),
        params.validationState ?? 'not_run',
        params.validationDetail ?? null,
        new Date().toISOString(),
        id,
      )
      return store.get(id)!
    },

    get(id) {
      const row = byId.get(id) as Record<string, unknown> | undefined
      return row ? toTask(row) : null
    },

    reopen(id) {
      markReopened.run(id)
      return store.get(id)!
    },
  }

  return store
}
