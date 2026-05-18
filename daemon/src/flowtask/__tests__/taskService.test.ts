import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initFlowTaskDb } from '../db.js'

function makeDb() {
  const dir = mkdtempSync(join(tmpdir(), 'flowtask-test-'))
  const db = new Database(join(dir, 'test.db'))
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true }) } }
}

describe('initFlowTaskDb', () => {
  it('creates all four tables', () => {
    const { db, cleanup } = makeDb()
    initFlowTaskDb(db)
    const tables = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all() as any[]).map((r) => r.name)
    expect(tables).toContain('flow_tasks')
    expect(tables).toContain('flow_task_runs')
    expect(tables).toContain('flow_task_checklist_items')
    expect(tables).toContain('flow_task_events')
    cleanup()
  })

  it('is idempotent — calling twice does not throw', () => {
    const { db, cleanup } = makeDb()
    expect(() => { initFlowTaskDb(db); initFlowTaskDb(db) }).not.toThrow()
    cleanup()
  })

  it('flow_tasks has next_run_at column', () => {
    const { db, cleanup } = makeDb()
    initFlowTaskDb(db)
    const cols = (db.prepare('PRAGMA table_info(flow_tasks)').all() as any[]).map((c) => c.name)
    expect(cols).toContain('next_run_at')
    cleanup()
  })
})
