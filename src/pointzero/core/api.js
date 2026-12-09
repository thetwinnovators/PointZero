// src/pointzero/core/api.js
// HTTP client for the PointZero server's sprint routes (daemon/src/pointzero/sprints/routes.ts).

const BASE = '/api'

let _tokenCache = null
const PAIR_KEY = 'pointzero.pairing'

/**
 * Another device on Tailscale (daemon tailnet.ts) pairs once by opening the
 * link PointZero prints, …/?pair=CODE: the code is kept on that device and
 * taken out of the address bar. This computer never needs it.
 */
function pairingCode() {
  if (typeof window === 'undefined') return ''
  try {
    const url = new URL(window.location.href)
    const fromLink = url.searchParams.get('pair')
    if (fromLink) {
      window.localStorage?.setItem(PAIR_KEY, fromLink)
      url.searchParams.delete('pair')
      window.history?.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
      return fromLink
    }
    return window.localStorage?.getItem(PAIR_KEY) ?? ''
  } catch { return '' }
}

export async function getToken() {
  if (_tokenCache) return _tokenCache
  const pair = pairingCode()
  const r = await fetch(pair ? `/api/info?pair=${encodeURIComponent(pair)}` : '/api/info')
  if (r.status === 403) {
    let detail = ''
    try { detail = (await r.json())?.error ?? '' } catch { /* no JSON body */ }
    throw Object.assign(new Error(detail || 'This device is not paired. Open the pairing link shown where PointZero runs.'), { status: 403 })
  }
  if (!r.ok) return ''
  const info = await r.json()
  _tokenCache = info.token ?? ''
  return _tokenCache
}

async function call(path, opts = {}) {
  const { method = 'GET', body, query, signal } = opts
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
    return fetch(url, { method, headers, body: rawBody, ...(signal ? { signal } : {}) })
  }

  // `unreachable` marks the server not answering (no connection, or the dev
  // proxy's bare 5xx); without it, the server answered and refused.
  let res
  try {
    res = await attempt()
    if (res.status === 401) { _tokenCache = null; res = await attempt() }
  } catch (err) {
    if (err?.name === 'AbortError' || err?.status === 403) throw err   // 403: this device is not paired (getToken)
    throw Object.assign(new Error(`The PointZero server could not be reached (${err?.message ?? err}).`), { unreachable: true, cause: err })
  }
  if (!res.ok) {
    // The server explains refusals ({ error: "Web research is off for this
    // project…" }); keep its words, so the person sees the cause and the fix.
    let detail = ''
    let answered = false
    try { const body = await res.json(); answered = true; detail = body?.error ?? '' } catch { /* no JSON body */ }
    const unreachable = [502, 503, 504].includes(res.status) || (res.status >= 500 && !answered)
    throw Object.assign(new Error(detail || `PointZero API ${path}: HTTP ${res.status}`), { status: res.status, ...(unreachable ? { unreachable: true } : {}) })
  }
  if (res.status === 204) return {}
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return {}
  return res.json()
}

export const listItems    = (q = {})  => call('/sprints',            { query: q })
// The one model setting (daemon llm/modelSetting.ts): research, cover phrases
// and Idea Scout use the model chosen in Settings, as the browser does.
export const getServerModel  = ()      => call('/model')
export const saveServerModel = (model) => call('/model', { method: 'PUT', body: { model } })
// Card cover photos from Unsplash (daemon covers/unsplash.ts). The server
// writes the search phrase with the local model; the browser sends only the
// fallback topic word.
export const getCoverSettings  = ()          => call('/covers/settings')
export const saveCoverSettings = (accessKey) => call('/covers/settings', { method: 'PUT', body: { accessKey } })
export const listCovers        = ()          => call('/covers')

// Backups of your projects (daemon backup/): kept in <home>/backups on this computer.
export const listBackups   = ()   => call('/backups')
export const createBackup  = ()   => call('/backups', { method: 'POST' })
export const checkBackup   = (id) => call(`/backups/${encodeURIComponent(id)}/check`)
// Every service that can send something off this computer, with its state (daemon outside.ts).
export const getOutsideServices = () => call('/outside')
export const restoreBackup = (id) => call(`/backups/${encodeURIComponent(id)}/restore`, { method: 'POST', body: { confirm: true } })
export const chooseCover       = (id, topic, again = false) => call(`/covers/${id}`, { method: 'POST', body: { topic, again } })
// Image generation for Copilot (daemon images/). The server holds the
// provider's credentials; the browser sees only whether they are set.
export const getImageSettings  = ()      => call('/images/settings')
export const saveImageSettings = (patch) => call('/images/settings', { method: 'PUT', body: patch })
export const testImageProvider = ()      => call('/images/test', { method: 'POST' })
export const getImageQuota     = ()      => call('/images/quota')
/** Make images; abort `signal` to cancel (the server stops the provider call and gives back the quota). */
export const generateImages    = (body, signal) => call('/images/generate', { method: 'POST', body, signal })
export const getImageMeta      = (id)    => call(`/images/${id}/meta`)
/** Save to Media: keep the image, with alt text the person wrote ('person') or accepted from a model ('ai'). */
export const saveImageToMedia  = (id, { alt = '', altBy = 'person' } = {}) => call(`/images/${encodeURIComponent(id)}/save`, { method: 'POST', body: { alt, altBy } })
export const listSavedImages   = ()      => call('/images/saved')

/** A generated image's bytes, as a Blob (the token cannot go on an <img src>). */
export async function imageBlob(id) {
  const token = await getToken()
  const res = await fetch(`${BASE}/images/${encodeURIComponent(id)}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new Error(`The image could not be loaded (HTTP ${res.status}).`)
  return res.blob()
}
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
// ── Web research for one sprint (daemon/src/pointzero/research/routes.ts) ──
/** Web research settings: { searxngUrl, freshMonths, agingMonths, engines }. */
// The person's preferences, kept by the server so they follow them to every browser (user, 2026-12-07).
// Who a client proposal is from, and its rates (user, 2026-12-07); kept by this server.
export const getProposalSettings  = ()      => call('/proposal/settings')
export const saveProposalSettings = (patch) => call('/proposal/settings', { method: 'PUT', body: patch })
export const getPreferences  = ()      => call('/preferences')
export const savePreferences = (patch) => call('/preferences', { method: 'PUT', body: patch })
export const getResearchSettings  = ()      => call('/research/settings')
/** Save research settings; refused with the reason when invalid. */
export const saveResearchSettings = (patch) => call('/research/settings', { method: 'PUT', body: patch })
/** The search service's last health check: { health: { ok, message, failedEngines, … } }. */
export const researchHealth = ()  => call('/research/health')
/** Check the search service now. */
export const testResearch   = ()  => call('/research/test', { method: 'POST', body: {} })
/** Proposed queries per pillar, for the person to edit: { queries: { Pillar: [{ query, category }] } }. */
export const planResearch   = (id, pillars) => call(`/sprints/${id}/research/queries`, { method: 'POST', body: { pillars } })
/** Start a run: { pillars, queries?, timeRange? } → { runId }. Refused (409) when research is off for the sprint. */
export const startResearch  = (id, body) => call(`/sprints/${id}/research`, { method: 'POST', body })
export const getResearchRun = (id, runId) => call(`/sprints/${id}/research/runs/${runId}`)
export const cancelResearch = (id, runId) => call(`/sprints/${id}/research/runs/${runId}/cancel`, { method: 'POST', body: {} })

/** Record a Copilot event in the local audit log (PRD §9.7). Best effort: a failed write never blocks the action. */
export const auditCopilot = (entry) => call('/copilot/audit', { method: 'POST', body: entry }).catch(() => null)
export const listCopilotAudit = (sprintId, limit = 500) => call('/copilot/audit', { query: { sprintId, limit } })

/** Idea Scout: drafts cited ideas from the sprints already saved. */
export const scoutIdeas   = ()        => call('/sprints/scout',      { method: 'POST', body: {} })

/**
 * The sprint as a PDF, rendered by the server (Playwright). Not through
 * `call`, which parses JSON and would throw the bytes away.
 */
export async function exportSprintPdf(id, { skip = [], format = 'pdf' } = {}) {
  const token = await getToken()
  const headers = {}
  if (token) headers['authorization'] = `Bearer ${token}`
  // Sections left out in the report panel (user, 2026-12-03); a client report
  // also comes as HTML or Markdown (user, 2026-12-07).
  const params = [skip.length ? `skip=${encodeURIComponent(skip.join(','))}` : '', format !== 'pdf' ? `format=${format}` : ''].filter(Boolean)
  const q = params.length ? `?${params.join('&')}` : ''
  let res = await fetch(`${BASE}/sprints/${id}/export-pdf${q}`, { headers })
  if (res.status === 401) {
    _tokenCache = null
    const fresh = await getToken()
    res = await fetch(`${BASE}/sprints/${id}/export-pdf${q}`, {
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

/**
 * One output's HTML as a PDF, printed by the server (user, 2026-12-04). Throws
 * with `status` set, so a server without the route (404) can be told apart.
 */
export async function exportHtmlPdf(html, title, { slides = false, author = '', outline = null } = {}) {
  // `slides`: a 16:9 deck, one slide per page, with its own footers and bookmarks (the client proposal).
  const send = async (token) => fetch(`${BASE}/export/${slides ? 'slides-pdf' : 'html-pdf'}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    // `author` and `outline` (bookmark titles, one per page) only for a slide deck.
    body: JSON.stringify(slides ? { html, title, author, outline } : { html, title }),
  })
  let res = await send(await getToken())
  if (res.status === 401) { _tokenCache = null; res = await send(await getToken()) }
  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try { const body = await res.json(); if (body?.error) detail = body.error } catch { /* not JSON */ }
    throw Object.assign(new Error(detail), { status: res.status })
  }
  return res.blob()
}

// ── Attachments (unattended update §3) ──
// Copilot reads files only through retrieveAttachments: the server returns
// passages from files marked "Copilot can read", and names (never text) of
// stored-only files that might help.
export const attachmentInfo = () => call('/attachments/info')
export const listAttachments = (id) => call(`/sprints/${id}/attachments`)
export const uploadAttachment = (id, { name, data, permission }) => call(`/sprints/${id}/attachments`, { method: 'POST', body: { name, data, permission } })
export const setAttachmentPermission = (id, aid, permission) => call(`/sprints/${id}/attachments/${aid}`, { method: 'PATCH', body: { permission } })
export const deleteAttachment = (id, aid) => call(`/sprints/${id}/attachments/${aid}`, { method: 'DELETE' })
export const attachmentText = (id, aid) => call(`/sprints/${id}/attachments/${aid}/text`)
/** The file laid out as written: { kind: 'html', html } | { kind: 'text', ext, text } | { kind: 'passages' }. */
export const attachmentLayout = (id, aid) => call(`/sprints/${id}/attachments/${aid}/layout`)
export const retrieveAttachments = (id, query, { k, allowOnce, only, start } = {}) => call(`/sprints/${id}/attachments/retrieve`, { method: 'POST', body: { query, k, allowOnce, only, start } })
// .0's notes on a file it may read (fileKnowledge.js); the server refuses them for a stored-only file.
export const saveAttachmentNotes = (id, aid, notes) => call(`/sprints/${id}/attachments/${aid}/notes`, { method: 'PUT', body: { notes } })

/** The attached file itself, as a Blob (for Download). */
export async function attachmentFile(id, aid) {
  const token = await getToken()
  const res = await fetch(`${BASE}/sprints/${id}/attachments/${aid}/file`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
  if (!res.ok) throw new Error(`The file could not be downloaded (HTTP ${res.status}).`)
  return res.blob()
}
