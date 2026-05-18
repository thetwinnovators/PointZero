// src/flowtask/flowtaskApi.js
const BASE = '/api/daemon-proxy/flowtask'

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
      ).toString()}`
    : `${BASE}${path}`
  const token = await getToken()
  const headers = { ...(body ? { 'content-type': 'application/json' } : {}) }
  if (token) headers['authorization'] = `Bearer ${token}`
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined })
  if (res.status === 401) {
    _tokenCache = null  // invalidate stale token (e.g. daemon restarted) and retry once
    return call(path, opts)
  }
  if (!res.ok) throw new Error(`flowtask ${path}: HTTP ${res.status}`)
  return res.json()
}

// Tasks
export const listTasks   = (q = {})       => call('/tasks', { query: q })
export const createTask  = (body)          => call('/tasks', { method: 'POST', body })
export const getTask     = (id)            => call(`/tasks/${id}`)
export const updateTask  = (id, body)      => call(`/tasks/${id}`, { method: 'PATCH', body })
export const enableTask  = (id)            => call(`/tasks/${id}/enable`, { method: 'POST' })
export const disableTask = (id)            => call(`/tasks/${id}/disable`, { method: 'POST' })
export const runNow      = (id)            => call(`/tasks/${id}/run-now`, { method: 'POST' })
export const getTaskRuns = (id, q = {})    => call(`/tasks/${id}/runs`, { query: q })

// Runs
export const getRunDetail = (id)           => call(`/task-runs/${id}`)
export const retryRun     = (id)           => call(`/task-runs/${id}/retry`, { method: 'POST' })

// Inbox + Calendar
export const getInbox    = (q = {})        => call('/inbox', { query: q })
export const getCalendar = (q = {})        => call('/calendar', { query: q })
