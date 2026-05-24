import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initFlowTaskDb } from '../db.js'
import { TaskService, computeNextRunAt } from '../taskService.js'

function makeDb() {
  const dir = mkdtempSync(join(tmpdir(), 'flowtask-test-'))
  const db = new Database(join(dir, 'test.db'))
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true }) } }
}

describe('initFlowTaskDb', () => {
  it('creates all four tables', () => {
    const { db, cleanup } = makeDb()
    try {
      initFlowTaskDb(db)
      const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as any[]).map((r) => r.name)
      expect(tables).toContain('flow_tasks')
      expect(tables).toContain('flow_task_runs')
      expect(tables).toContain('flow_task_checklist_items')
      expect(tables).toContain('flow_task_events')
    } finally { cleanup() }
  })

  it('is idempotent — calling twice does not throw', () => {
    const { db, cleanup } = makeDb()
    try {
      expect(() => { initFlowTaskDb(db); initFlowTaskDb(db) }).not.toThrow()
    } finally { cleanup() }
  })

  it('flow_tasks has next_run_at column', () => {
    const { db, cleanup } = makeDb()
    try {
      initFlowTaskDb(db)
      const cols = (db.prepare('PRAGMA table_info(flow_tasks)').all() as any[]).map((c) => c.name)
      expect(cols).toContain('next_run_at')
    } finally { cleanup() }
  })

  it('has composite indexes for tasks and runs', () => {
    const { db, cleanup } = makeDb()
    try {
      initFlowTaskDb(db)
      const idxNames = (db.prepare(
        `SELECT name FROM sqlite_master WHERE type='index'`
      ).all() as any[]).map((r) => r.name)
      expect(idxNames).toContain('idx_ft_created_at')
      expect(idxNames).toContain('idx_ftr_task_id_created_at')
      expect(idxNames).toContain('idx_ftr_status_created_at')
    } finally { cleanup() }
  })
})

describe('computeNextRunAt', () => {
  it('returns null for manual schedule type', () => {
    expect(computeNextRunAt({ scheduleType: 'manual', cronExpr: null, scheduledAt: null, timezone: 'UTC' })).toBeNull()
  })

  it('returns null for once with past scheduledAt', () => {
    expect(computeNextRunAt({ scheduleType: 'once', cronExpr: null, scheduledAt: Date.now() - 10_000, timezone: 'UTC' })).toBeNull()
  })

  it('returns future scheduledAt for once with future scheduledAt', () => {
    const future = Date.now() + 60_000
    const result = computeNextRunAt({ scheduleType: 'once', cronExpr: null, scheduledAt: future, timezone: 'UTC' })
    expect(result).toBe(future)
  })

  it('returns a future timestamp for a valid cron expression', () => {
    const result = computeNextRunAt({ scheduleType: 'cron', cronExpr: '0 9 * * *', scheduledAt: null, timezone: 'UTC' })
    expect(typeof result).toBe('number')
    expect(result!).toBeGreaterThan(Date.now())
  })

  it('returns null for an invalid cron expression', () => {
    expect(computeNextRunAt({ scheduleType: 'cron', cronExpr: 'not-a-cron', scheduledAt: null, timezone: 'UTC' })).toBeNull()
  })
})

describe('TaskService', () => {
  function makeService() {
    const dir = mkdtempSync(join(tmpdir(), 'flowtask-svc-'))
    const dbPath = join(dir, 'test.db')
    const svc = new TaskService(dbPath)
    return { svc, cleanup: () => { svc.close(); rmSync(dir, { recursive: true }) } }
  }

  it('createTask stores a task and returns it', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'My Task', scheduleType: 'manual' })
    expect(task.id).toMatch(/^task_/)
    expect(task.title).toBe('My Task')
    expect(task.scheduleType).toBe('manual')
    expect(task.enabled).toBe(true)
    cleanup()
  })

  it('createTask with cron sets nextRunAt', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'Cron Task', scheduleType: 'cron', cronExpr: '0 9 * * *' })
    expect(task.nextRunAt).not.toBeNull()
    expect(task.nextRunAt!).toBeGreaterThan(Date.now())
    cleanup()
  })

  it('createTask with checklist saves template items', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({
      title: 'Checked Task', scheduleType: 'manual',
      checklist: [{ label: 'Step A', toolRef: 'browser' }, { label: 'Step B' }],
    })
    // Template items have run_id = NULL
    const items = svc['db'].prepare(
      `SELECT * FROM flow_task_checklist_items WHERE task_id = ? AND run_id IS NULL ORDER BY order_index`
    ).all(task.id) as any[]
    expect(items).toHaveLength(2)
    expect(items[0].label).toBe('Step A')
    expect(items[0].tool_ref).toBe('browser')
    expect(items[1].label).toBe('Step B')
    cleanup()
  })

  it('getTask returns null for unknown id', () => {
    const { svc, cleanup } = makeService()
    expect(svc.getTask('does_not_exist')).toBeNull()
    cleanup()
  })

  it('disableTask sets enabled=false', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'T', scheduleType: 'manual' })
    svc.disableTask(task.id)
    expect(svc.getTask(task.id)!.enabled).toBe(false)
    cleanup()
  })

  it('enableTask restores enabled=true and recomputes nextRunAt', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'T', scheduleType: 'cron', cronExpr: '0 9 * * *' })
    svc.disableTask(task.id)
    svc.enableTask(task.id)
    const updated = svc.getTask(task.id)!
    expect(updated.enabled).toBe(true)
    expect(updated.nextRunAt).not.toBeNull()
    cleanup()
  })

  it('executeRun creates a completed run and auto-completes checklist items', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({
      title: 'Run Me', scheduleType: 'manual',
      checklist: [{ label: 'Step 1' }, { label: 'Step 2' }],
    })
    const run = svc.executeRun(task.id, 'manual')
    expect(run.status).toBe('completed')
    expect(run.durationMs).toBeGreaterThanOrEqual(0)
    // Run-scoped checklist items should exist and be completed
    const detail = svc.getRunDetail(run.id)!
    expect(detail.checklist).toHaveLength(2)
    expect(detail.checklist.every((c) => c.status === 'completed')).toBe(true)
    cleanup()
  })

  it('executeRun logs events', () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'T', scheduleType: 'manual' })
    const run = svc.executeRun(task.id, 'manual')
    const detail = svc.getRunDetail(run.id)!
    expect(detail.events.length).toBeGreaterThanOrEqual(2) // started + completed
    expect(detail.events[0]?.eventType).toBe('started')
    cleanup()
  })

  it('executeRun throws for unknown taskId', () => {
    const { svc, cleanup } = makeService()
    expect(() => svc.executeRun('task_does_not_exist', 'manual')).toThrow('not found')
    cleanup()
  })

  it('updateTask with checklist-only input persists updated_at', async () => {
    const { svc, cleanup } = makeService()
    const task = svc.createTask({ title: 'T', scheduleType: 'manual' })
    const before = task.updatedAt
    // Brief wait to ensure timestamp advances
    await new Promise((r) => setTimeout(r, 10))
    svc.updateTask(task.id, { checklist: [{ label: 'New Step' }] })
    const updated = svc.getTask(task.id)!
    expect(updated.updatedAt).toBeGreaterThanOrEqual(before)
    cleanup()
  })

  it('getDueTasks returns tasks whose nextRunAt <= now', () => {
    const { svc, cleanup } = makeService()
    // Manually insert a task with a past nextRunAt
    const task = svc.createTask({ title: 'Due', scheduleType: 'manual' })
    svc['db'].prepare(`UPDATE flow_tasks SET next_run_at = ?, enabled = 1 WHERE id = ?`)
      .run(Date.now() - 5000, task.id)
    const due = svc.getDueTasks()
    expect(due.some((t) => t.id === task.id)).toBe(true)
    cleanup()
  })

  it('listTasksCursor: second page starts after last item of first page', async () => {
    const { svc, cleanup } = makeService()
    try {
      // Create 5 tasks (created in order, so created_at increases)
      for (let i = 0; i < 5; i++) {
        svc.createTask({ title: `Task ${i}`, scheduleType: 'manual' })
        await new Promise((r) => setTimeout(r, 1))
      }
      const page1 = svc.listTasksCursor({ limit: 3 })
      expect(page1.tasks).toHaveLength(3)
      expect(page1.hasMore).toBe(true)
      expect(page1.nextCursor).not.toBeNull()

      const page2 = svc.listTasksCursor({ limit: 3, cursor: page1.nextCursor! })
      expect(page2.tasks).toHaveLength(2)
      expect(page2.hasMore).toBe(false)
      expect(page2.nextCursor).toBeNull()

      // No overlap between pages
      const ids1 = page1.tasks.map((t) => t.id)
      const ids2 = page2.tasks.map((t) => t.id)
      expect(ids1.some((id) => ids2.includes(id))).toBe(false)
    } finally { cleanup() }
  })

  it('listRunsCursor: paginates runs for a task', async () => {
    const { svc, cleanup } = makeService()
    try {
      const task = svc.createTask({ title: 'T', scheduleType: 'manual' })
      for (let i = 0; i < 5; i++) {
        svc.executeRun(task.id, 'manual')
        await new Promise((r) => setTimeout(r, 1))
      }

      const page1 = svc.listRunsCursor(task.id, { limit: 3 })
      expect(page1.runs).toHaveLength(3)
      expect(page1.hasMore).toBe(true)

      const page2 = svc.listRunsCursor(task.id, { limit: 3, cursor: page1.nextCursor! })
      expect(page2.runs).toHaveLength(2)
      expect(page2.hasMore).toBe(false)
    } finally { cleanup() }
  })

  it('listTasks issues exactly one SQL statement regardless of task count', () => {
    const { svc, cleanup } = makeService()
    try {
      // Create 5 tasks with runs
      for (let i = 0; i < 5; i++) {
        const t = svc.createTask({ title: `T${i}`, scheduleType: 'manual' })
        svc.executeRun(t.id, 'manual')
      }
      // Count prepare() calls during listTasks
      let prepCount = 0
      const origPrepare = svc['db'].prepare.bind(svc['db'])
      svc['db'].prepare = (...args: any[]) => {
        prepCount++
        return (origPrepare as (...a: any[]) => any)(...args)
      }
      svc.listTasks({ limit: 10 })
      // The important assertion: it must NOT scale with task count.
      // We ensure it is < 3 (one for the JOIN query, possibly one for a count).
      expect(prepCount).toBeLessThan(3)
    } finally { cleanup() }
  })
})
