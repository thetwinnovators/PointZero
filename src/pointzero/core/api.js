// src/pointzero/core/api.js
// HTTP client for the PointZero server's sprint routes (daemon/src/pointzero/sprints/routes.ts).

const BASE = '/api'

let _tokenCache = null
async function getToken() {
  if (_tokenCache) return _tokenCache
  const r = await fetch('/api/info')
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
  if (!res.ok) throw new Error(`PointZero API ${path}: HTTP ${res.status}`)
  if (res.status === 204) return {}
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return {}
  return res.json()
}

export const listItems    = (q = {})  => call('/sprints',            { query: q })
export const getItem      = (id)      => call(`/sprints/${id}`)
export const upsertItem   = (item)    => call(`/sprints/${item.id}`, { method: 'PUT', body: item })
export const deleteItem   = (id)      => call(`/sprints/${id}`,      { method: 'DELETE' })
/** Items this browser saved while the server was down. */
export const migrateItems = (items)   => call('/sprints/import',     { method: 'POST', body: { items } })
/**
 * One web search through the server's research service (the browser never
 * calls SearXNG itself). Returns { results: [{ title, url, domain, snippet,
 * publishedDate, engine }], failedEngines, timeRangeIgnored, cachedAt }.
 */
export const researchSearch = (query, { timeRange = 'any', categories } = {}) =>
  call('/research/search', { method: 'POST', body: { query, timeRange, ...(categories ? { categories } : {}) } })
/** Idea Scout: drafts cited ideas from the sprints already saved. */
export const scoutIdeas   = ()        => call('/sprints/scout',      { method: 'POST', body: {} })

/**
 * The sprint as a PDF, rendered by the server (Playwright). Not through
 * `call`, which parses JSON and would throw the bytes away.
 */
export async function exportSprintPdf(id) {
  const token = await getToken()
  const headers = {}
  if (token) headers['authorization'] = `Bearer ${token}`
  let res = await fetch(`${BASE}/sprints/${id}/export-pdf`, { headers })
  if (res.status === 401) {
    _tokenCache = null
    const fresh = await getToken()
    res = await fetch(`${BASE}/sprints/${id}/export-pdf`, {
      headers: fresh ? { authorization: `Bearer ${fresh}` } : {},
    })
  }
  if (!res.ok) {
    // The server sends JSON on failure and a PDF on success.
    let detail = `HTTP ${res.status}`
    try {
      const body = await res.json()
      if (body?.error) detail = body.error
    } catch { /* not JSON: the status is all there is */ }
    throw new Error(detail)
  }
  return res.blob()
}
