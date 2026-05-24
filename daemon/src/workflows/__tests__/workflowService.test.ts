// daemon/src/workflows/__tests__/workflowService.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { initWorkflowDb } from '../db.js'

describe('initWorkflowDb', () => {
  let db: Database.Database

  beforeEach(() => { db = new Database(':memory:') })
  afterEach(() => { db.close() })

  it('creates the workflows table', () => {
    initWorkflowDb(db)
    const row = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='workflows'`
    ).get()
    expect(row).toBeTruthy()
  })

  it('creates the workflow_runs table', () => {
    initWorkflowDb(db)
    const row = db.prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name='workflow_runs'`
    ).get()
    expect(row).toBeTruthy()
  })

  it('is idempotent — safe to call twice', () => {
    initWorkflowDb(db)
    expect(() => initWorkflowDb(db)).not.toThrow()
  })
})
