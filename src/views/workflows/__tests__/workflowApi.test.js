// src/views/workflows/__tests__/workflowApi.test.js
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

function ok(body, status = 200) {
  return Promise.resolve({
    ok: true,
    status,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve(body),
  })
}

beforeEach(() => {
  mockFetch.mockReset()
  vi.resetModules()
})

describe('workflowApi', () => {
  it('listWorkflows calls GET /api/daemon-proxy/workflows', async () => {
    mockFetch.mockReturnValue(ok({ workflows: [], total: 0 }))
    const { listWorkflows } = await import('../workflowApi.js')
    await listWorkflows()
    // calls[0] = token fetch (/api/daemon/info), calls[1] = actual request
    const url = mockFetch.mock.calls[1][0]
    expect(url).toContain('/api/daemon-proxy/workflows')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'GET' })
  })

  it('createWorkflow calls POST /api/daemon-proxy/workflows', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wf_new', name: 'My WF' }, 201))
    const { createWorkflow } = await import('../workflowApi.js')
    await createWorkflow({ name: 'My WF' })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows')
    expect(opts.method).toBe('POST')
    expect(opts.body).toContain('"My WF"')
  })

  it('updateWorkflow calls PATCH /api/daemon-proxy/workflows/:id', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wf_1', enabled: false }))
    const { updateWorkflow } = await import('../workflowApi.js')
    await updateWorkflow('wf_1', { enabled: false })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1')
    expect(opts.method).toBe('PATCH')
  })

  it('deleteWorkflow calls DELETE /api/daemon-proxy/workflows/:id', async () => {
    mockFetch.mockReturnValue(ok({}, 204))
    const { deleteWorkflow } = await import('../workflowApi.js')
    await deleteWorkflow('wf_1')
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1')
    expect(opts.method).toBe('DELETE')
  })

  it('createRun calls POST /api/daemon-proxy/workflows/:id/runs', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wfrun_abc', status: 'pending' }, 201))
    const { createRun } = await import('../workflowApi.js')
    await createRun('wf_1')
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1/runs')
    expect(opts.method).toBe('POST')
  })

  it('updateRun calls PATCH /api/daemon-proxy/workflows/:id/runs/:runId', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wfrun_abc', status: 'success' }))
    const { updateRun } = await import('../workflowApi.js')
    await updateRun('wf_1', 'wfrun_abc', { status: 'success', completedAt: Date.now() })
    const [url, opts] = mockFetch.mock.calls[1]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1/runs/wfrun_abc')
    expect(opts.method).toBe('PATCH')
  })

  it('listRuns calls GET /api/daemon-proxy/workflows/:id/runs', async () => {
    mockFetch.mockReturnValue(ok({ runs: [] }))
    const { listRuns } = await import('../workflowApi.js')
    await listRuns('wf_1')
    const url = mockFetch.mock.calls[1][0]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1/runs')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'GET' })
  })

  it('getWorkflow calls GET /api/daemon-proxy/workflows/:id', async () => {
    mockFetch.mockReturnValue(ok({ id: 'wf_1', name: 'WF' }))
    const { getWorkflow } = await import('../workflowApi.js')
    await getWorkflow('wf_1')
    const url = mockFetch.mock.calls[1][0]
    expect(url).toContain('/api/daemon-proxy/workflows/wf_1')
    expect(mockFetch.mock.calls[1][1]).toMatchObject({ method: 'GET' })
  })
})
