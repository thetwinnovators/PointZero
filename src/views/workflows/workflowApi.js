// src/views/workflows/workflowApi.js
// Thin HTTP client for the daemon's workflow endpoints.
// Same pattern as src/notifications/notificationsApi.js.

const BASE = '/api/daemon-proxy/workflows'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  const r = await fetch('/api/daemon/info')
  if (!r.ok) return ''
  const info = await r.json()
  _tokenCache = info.token ?? ''
  return _tokenCache
}

async function call(path, opts = {}) {
  const { method = 'GET', body, query } = opts
  const url = query
    ? `${BASE}${path}?${new URLSearchParams(
        Object.fromEntries(Object.entries(query).filter(([, v]) => v != null))
      )}`
    : `${BASE}${path}`
  const rawBody = body ? JSON.stringify(body) : undefined
  const contentHeader = body ? { 'content-type': 'application/json' } : {}

  async function attempt() {
    const token = await getToken()
    const headers = { ...contentHeader }
    if (token) headers['authorization'] = `Bearer ${token}`
    return fetch(url, { method, headers, body: rawBody })
  }

  let res = await attempt()
  if (res.status === 401) { _tokenCache = null; res = await attempt() }
  if (!res.ok) throw new Error(`workflowApi ${path}: HTTP ${res.status}`)
  const ct = res.headers.get('content-type') ?? ''
  if (res.status === 204 || !ct.includes('json')) return {}
  return res.json()
}

// Workflows
export const listWorkflows  = (q = {})     => call('',       { query: q })
export const getWorkflow    = (id)          => call(`/${id}`)
export const createWorkflow = (body)        => call('',       { method: 'POST',   body })
export const updateWorkflow = (id, body)    => call(`/${id}`, { method: 'PATCH',  body })
export const deleteWorkflow = (id)          => call(`/${id}`, { method: 'DELETE' })

// Runs
export const listRuns  = (id, q = {})        => call(`/${id}/runs`,          { query: q })
export const createRun = (id, body = {})     => call(`/${id}/runs`,          { method: 'POST',  body })
export const updateRun = (id, runId, body)   => call(`/${id}/runs/${runId}`, { method: 'PATCH', body })
