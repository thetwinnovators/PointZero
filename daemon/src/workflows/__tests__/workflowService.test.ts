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

import { WorkflowService } from '../workflowService.js'

describe('WorkflowService CRUD', () => {
  let svc: WorkflowService

  beforeEach(() => { svc = new WorkflowService(':memory:') })
  afterEach(() => { svc.close() })

  it('creates and retrieves a workflow', () => {
    const wf = svc.createWorkflow({ name: 'Test Workflow', createdBy: 'user' })
    expect(wf.id).toMatch(/^wf_/)
    expect(wf.name).toBe('Test Workflow')
    expect(wf.scheduleType).toBe('manual')
    expect(wf.enabled).toBe(true)
    expect(wf.steps).toEqual([])
    const fetched = svc.getWorkflow(wf.id)
    expect(fetched?.id).toBe(wf.id)
  })

  it('returns null for unknown id', () => {
    expect(svc.getWorkflow('wf_nonexistent')).toBeNull()
  })

  it('lists workflows', () => {
    svc.createWorkflow({ name: 'A', createdBy: 'system' })
    svc.createWorkflow({ name: 'B', createdBy: 'user' })
    const { workflows } = svc.listWorkflows()
    expect(workflows.length).toBe(2)
  })

  it('updates a workflow name and steps', () => {
    const wf = svc.createWorkflow({ name: 'Original', createdBy: 'user' })
    const updated = svc.updateWorkflow(wf.id, {
      name: 'Renamed',
      steps: [{ id: 's1', type: 'ai', label: 'Draft post', detail: '' }],
    })
    expect(updated?.name).toBe('Renamed')
    expect(updated?.steps[0]?.label).toBe('Draft post')
  })

  it('deletes a workflow', () => {
    const wf = svc.createWorkflow({ name: 'ToDelete', createdBy: 'user' })
    svc.deleteWorkflow(wf.id)
    expect(svc.getWorkflow(wf.id)).toBeNull()
  })

  it('upsertSystemWorkflow is idempotent — does not overwrite user edits to name', () => {
    const wf = svc.upsertSystemWorkflow({ id: 'wf_sys_1', name: 'System WF', isSystem: true, createdBy: 'system' })
    svc.updateWorkflow(wf.id, { name: 'User-Renamed' })
    svc.upsertSystemWorkflow({ id: 'wf_sys_1', name: 'System WF', isSystem: true, createdBy: 'system' })
    // name should remain as user renamed it
    const fetched = svc.getWorkflow(wf.id)
    expect(fetched?.name).toBe('User-Renamed')
  })

  it('upsertSystemWorkflow seeds cronExpr + next_run_at when the existing row has cron_expr NULL', () => {
    // Simulate a pre-existing row created before cron seeding existed
    svc.createWorkflow({ id: 'wf_sys_cron', name: 'Digest', scheduleType: 'cron', isSystem: true, createdBy: 'system' })
    expect(svc.getWorkflow('wf_sys_cron')?.cronExpr).toBeNull()
    expect(svc.getWorkflow('wf_sys_cron')?.nextRunAt).toBeNull()

    svc.upsertSystemWorkflow({
      id: 'wf_sys_cron', name: 'Digest', scheduleType: 'cron',
      cronExpr: '0 8 * * 1-5', timezone: 'Europe/London', isSystem: true, createdBy: 'system',
    })
    const seeded = svc.getWorkflow('wf_sys_cron')
    expect(seeded?.cronExpr).toBe('0 8 * * 1-5')
    expect(seeded?.timezone).toBe('Europe/London')
    expect(seeded?.nextRunAt).toBeGreaterThan(Date.now())
  })

  it('upsertSystemWorkflow never overwrites a user-set cronExpr', () => {
    svc.createWorkflow({ id: 'wf_sys_cron2', name: 'Digest', scheduleType: 'cron', cronExpr: '30 6 * * *', isSystem: true, createdBy: 'system' })
    svc.upsertSystemWorkflow({
      id: 'wf_sys_cron2', name: 'Digest', scheduleType: 'cron',
      cronExpr: '0 8 * * 1-5', isSystem: true, createdBy: 'system',
    })
    expect(svc.getWorkflow('wf_sys_cron2')?.cronExpr).toBe('30 6 * * *')
  })

  it('upsertSystemWorkflow does not seed cronExpr when the user switched the schedule to manual', () => {
    svc.createWorkflow({ id: 'wf_sys_cron3', name: 'Digest', scheduleType: 'cron', isSystem: true, createdBy: 'system' })
    svc.updateWorkflow('wf_sys_cron3', { scheduleType: 'manual' })
    svc.upsertSystemWorkflow({
      id: 'wf_sys_cron3', name: 'Digest', scheduleType: 'cron',
      cronExpr: '0 8 * * 1-5', isSystem: true, createdBy: 'system',
    })
    expect(svc.getWorkflow('wf_sys_cron3')?.cronExpr).toBeNull()
  })
})

describe('WorkflowService run tracking', () => {
  let svc: WorkflowService

  beforeEach(() => { svc = new WorkflowService(':memory:') })
  afterEach(() => { svc.close() })

  it('creates, reads, and updates a run', () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const run = svc.createRun(wf.id, 'manual')
    expect(run.id).toMatch(/^wfrun_/)
    expect(run.status).toBe('pending')
    expect(run.workflowId).toBe(wf.id)

    const updated = svc.updateRun(run.id, {
      status: 'success',
      completedAt: Date.now(),
      durationMs: 1500,
      resultSummary: 'Done',
    })
    expect(updated?.status).toBe('success')
    expect(updated?.durationMs).toBe(1500)
  })

  it('mirrors last_outcome to parent workflow on success', () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const run = svc.createRun(wf.id, 'manual')
    svc.updateRun(run.id, { status: 'success', completedAt: Date.now() })
    const refreshed = svc.getWorkflow(wf.id)
    expect(refreshed?.lastOutcome).toBe('success')
    expect(refreshed?.lastRunAt).toBeGreaterThan(0)
  })

  it('createRun throws for unknown workflow', () => {
    expect(() => svc.createRun('wf_unknown', 'manual')).toThrow('not found')
  })
})

describe('WorkflowService getDueWorkflows', () => {
  let svc: WorkflowService

  beforeEach(() => { svc = new WorkflowService(':memory:') })
  afterEach(() => { svc.close() })

  it('returns nothing when no workflows are due', () => {
    expect(svc.getDueWorkflows()).toEqual([])
  })

  it('returns only enabled workflows with next_run_at in the past', () => {
    // Create one workflow with next_run_at in the past (due)
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    // Manually set next_run_at to 1 ms ago (simulating a past cron fire)
    ;(svc as any).db.prepare(
      `UPDATE workflows SET next_run_at = ? WHERE id = ?`
    ).run(Date.now() - 1, wf.id)

    const due = svc.getDueWorkflows()
    expect(due.length).toBe(1)
    expect(due[0]?.id).toBe(wf.id)
  })

  it('does not return disabled workflows', () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    ;(svc as any).db.prepare(
      `UPDATE workflows SET enabled = 0, next_run_at = ? WHERE id = ?`
    ).run(Date.now() - 1, wf.id)

    expect(svc.getDueWorkflows()).toEqual([])
  })
})
