// src/venture-flow/ventureFlowApi.js
// Thin HTTP client for the daemon's venture-flow endpoints.
// Same pattern as src/views/workflows/workflowApi.js.

const BASE = '/api/daemon-proxy/venture-flow'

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
  if (!res.ok) throw new Error(`ventureFlowApi ${path}: HTTP ${res.status}`)
  if (res.status === 204) return {}
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return {}
  return res.json()
}

export const listItems    = (q = {})    => call('/items',       { query: q })
export const getItem      = (id)        => call(`/items/${id}`)
export const upsertItem   = (item)      => call(`/items/${item.id}`, { method: 'PUT', body: item })
export const deleteItem   = (id)        => call(`/items/${id}`, { method: 'DELETE' })
export const migrateItems = (items)     => call('/migrate',     { method: 'POST', body: { items } })
// Idea Scout: daemon agent that drafts cited venture ideas from the user's
// research. Radar signals/clusters ride along (localStorage-only data the
// daemon can't reach itself). 404s on pre-scout daemon builds.
export const scoutIdeas   = (extras = {}) => call('/scout',     { method: 'POST', body: extras })

/**
 * The sprint as a PDF, rendered by the daemon.
 *
 * Not through `call`, which parses JSON and would throw the bytes away. The
 * export used to be built here in the browser and handed to the print dialog;
 * it is rendered server-side now, through the same Playwright pipeline and the
 * same brand as the repository report, so what comes back is a finished file
 * rather than an invitation to print one.
 */
export async function exportSprintPdf(id) {
  const token = await getToken()
  const headers = {}
  if (token) headers['authorization'] = `Bearer ${token}`
  let res = await fetch(`${BASE}/items/${id}/export-pdf`, { headers })
  if (res.status === 401) {
    _tokenCache = null
    const fresh = await getToken()
    res = await fetch(`${BASE}/items/${id}/export-pdf`, {
      headers: fresh ? { authorization: `Bearer ${fresh}` } : {},
    })
  }
  if (!res.ok) {
    // The daemon sends JSON on failure and a PDF on success, so the message is
    // worth reading rather than reporting the status alone.
    let detail = `HTTP ${res.status}`
    try {
      const body = await res.json()
      if (body?.error) detail = body.error
    } catch { /* not JSON — the status is all there is */ }
    throw new Error(detail)
  }
  return res.blob()
}
