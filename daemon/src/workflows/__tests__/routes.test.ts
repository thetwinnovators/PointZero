// daemon/src/workflows/__tests__/routes.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import { WorkflowService } from '../workflowService.js'
import { registerWorkflowRoutes } from '../routes.js'

function buildApp(svc: WorkflowService) {
  const app = Fastify({ logger: false })
  const requireAuth = (_req: any, _reply: any) => true  // skip auth in tests
  registerWorkflowRoutes(app, svc, requireAuth)
  return app
}

describe('GET /workflows', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('returns empty list when no workflows', async () => {
    const res = await app.inject({ method: 'GET', url: '/workflows' })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ workflows: [], total: 0 })
  })

  it('returns created workflow', async () => {
    svc.createWorkflow({ name: 'Test WF', createdBy: 'user' })
    const res = await app.inject({ method: 'GET', url: '/workflows' })
    const body = JSON.parse(res.body)
    expect(body.workflows.length).toBe(1)
    expect(body.workflows[0].name).toBe('Test WF')
  })
})

describe('POST /workflows', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('creates a workflow and returns 201', async () => {
    const res = await app.inject({
      method: 'POST', url: '/workflows',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'New WF', createdBy: 'user' }),
    })
    expect(res.statusCode).toBe(201)
    const body = JSON.parse(res.body)
    expect(body.id).toMatch(/^wf_/)
    expect(body.name).toBe('New WF')
  })

  it('returns 400 when name missing', async () => {
    const res = await app.inject({
      method: 'POST', url: '/workflows',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ description: 'no name' }),
    })
    expect(res.statusCode).toBe(400)
  })
})

describe('GET /workflows/:id', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'GET', url: '/workflows/wf_nope' })
    expect(res.statusCode).toBe(404)
  })

  it('returns the workflow', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'GET', url: `/workflows/${wf.id}` })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).id).toBe(wf.id)
  })
})

describe('PATCH /workflows/:id', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('updates enabled field', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({
      method: 'PATCH', url: `/workflows/${wf.id}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: false }),
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).enabled).toBe(false)
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({
      method: 'PATCH', url: '/workflows/wf_nope',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    })
    expect(res.statusCode).toBe(404)
  })
})

describe('DELETE /workflows/:id', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('deletes a workflow and returns 204', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'DELETE', url: `/workflows/${wf.id}` })
    expect(res.statusCode).toBe(204)
    expect(svc.getWorkflow(wf.id)).toBeNull()
  })

  it('returns 404 for unknown id', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/workflows/wf_nope' })
    expect(res.statusCode).toBe(404)
  })
})

describe('GET /workflows/:id/runs', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('returns empty runs list', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'GET', url: `/workflows/${wf.id}/runs` })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toMatchObject({ runs: [] })
  })

  it('returns 404 for unknown workflow', async () => {
    const res = await app.inject({ method: 'GET', url: '/workflows/wf_nope/runs' })
    expect(res.statusCode).toBe(404)
  })
})

describe('POST /workflows/:id/runs', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('creates a run and returns 201', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({ method: 'POST', url: `/workflows/${wf.id}/runs` })
    expect(res.statusCode).toBe(201)
    expect(JSON.parse(res.body).workflowId).toBe(wf.id)
    expect(JSON.parse(res.body).status).toBe('pending')
  })

  it('returns 404 for unknown workflow', async () => {
    const res = await app.inject({ method: 'POST', url: '/workflows/wf_nope/runs' })
    expect(res.statusCode).toBe(404)
  })
})

describe('PATCH /workflows/:id/runs/:runId', () => {
  let svc: WorkflowService
  let app: ReturnType<typeof buildApp>

  beforeEach(() => { svc = new WorkflowService(':memory:'); app = buildApp(svc) })
  afterEach(async () => { await app.close(); svc.close() })

  it('updates run status to success and mirrors to workflow', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const run = svc.createRun(wf.id, 'manual')
    const res = await app.inject({
      method: 'PATCH', url: `/workflows/${wf.id}/runs/${run.id}`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'success', completedAt: Date.now(), durationMs: 1500, resultSummary: 'Done' }),
    })
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body).status).toBe('success')
    // Verify workflow lastOutcome mirrored
    expect(svc.getWorkflow(wf.id)?.lastOutcome).toBe('success')
  })

  it('returns 404 for unknown runId', async () => {
    const wf = svc.createWorkflow({ name: 'WF', createdBy: 'user' })
    const res = await app.inject({
      method: 'PATCH', url: `/workflows/${wf.id}/runs/wfrun_nope`,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'success' }),
    })
    expect(res.statusCode).toBe(404)
  })
})
