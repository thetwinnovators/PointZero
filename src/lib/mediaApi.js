// src/lib/mediaApi.js
// Thin HTTP client for the daemon's /media/* routes.
// All calls go through /api/daemon-proxy/ which the Vite middleware transparently proxies.

const BASE = '/api/daemon-proxy/media'

async function _getHeaders() {
  const r = await fetch('/api/daemon/info')
  if (!r.ok) throw { code: 'daemon_offline', message: 'Start the FlowAgent daemon to generate media.' }
  const info = await r.json()
  if (!info?.token) throw { code: 'daemon_offline', message: 'Start the FlowAgent daemon to generate media.' }
  return { 'Authorization': `Bearer ${info.token}`, 'Content-Type': 'application/json' }
}

async function _post(path, body) {
  const headers = await _getHeaders()
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

async function _get(path) {
  const headers = await _getHeaders()
  const res = await fetch(`${BASE}${path}`, { headers })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

async function _delete(path) {
  const { 'Content-Type': _ct, ...authHeader } = await _getHeaders()
  // DELETE has no body — omit Content-Type to avoid Fastify's empty-JSON-body error
  const res = await fetch(`${BASE}${path}`, { method: 'DELETE', headers: authHeader })
  const data = await res.json()
  if (!res.ok) throw { code: data.code ?? 'error', message: data.message ?? data.error ?? `HTTP ${res.status}` }
  return data
}

export const daemonGenerateImage  = (p) => _post('/generate-image', p)
export const daemonGenerateVideo  = (p) => _post('/generate-video', p)
export const daemonGetJob         = (id) => _get(`/job/${id}`)
export const daemonCancelJob      = (id) => _post(`/job/${id}/cancel`, {})
export const daemonDeleteJob      = (id) => _delete(`/job/${id}`)
export const daemonGetProviders   = ()  => _get('/providers')

export async function daemonListJobs(limit = 50) {
  const data = await _get(`/jobs?limit=${limit}`)
  return data.jobs ?? []
}
