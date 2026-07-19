// src/store/knowledgeStorage.js
// Daemon-first persistence client for documents + folders (knowledge store) —
// Phase 1 of the localStorage → SQLite migration. Mirrors the
// ventureFlowStorage/ventureFlowApi pattern:
//   - talks to the daemon through the Vite proxy (/api/daemon-proxy/knowledge)
//   - bearer token fetched once from /api/daemon/info, refreshed on 401
//   - one-shot localStorage → daemon migration guarded by fm_knowledge_migrated
//   - degrades gracefully when the daemon is unreachable OR the routes 404
//     (the user may be running an older daemon build without /knowledge/*):
//     both behave exactly like offline — no migrated flag, retry next launch.
//
// A "document" here is the merged frontend object: DocumentMeta plus an
// optional `content` key holding the documentContents entry
// ({ plainText, raw, normalizedMarkdown }).

const BASE = '/api/daemon-proxy/knowledge'
export const MIGRATED_KEY = 'fm_knowledge_migrated'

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
  if (!res.ok) {
    const err = new Error(`knowledgeStorage ${path}: HTTP ${res.status}`)
    err.status = res.status
    throw err
  }
  if (res.status === 204) return {}
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.includes('json')) return {}
  return res.json()
}

// The daemon counts as "unavailable" (silent fallback, localStorage remains
// the store) when: the network request failed, the proxy couldn't reach it
// (502/503), the route doesn't exist on an old daemon build (404), or auth is
// misconfigured (401 even after a token refresh). Anything else — 400/500 —
// means the new routes ARE live and something is genuinely wrong, which the
// caller should surface.
function isUnavailable(err) {
  const s = err?.status
  if (s === 404 || s === 502 || s === 503 || s === 401) return true
  return s == null // fetch itself rejected — network/daemon down
}

// ── Reads ─────────────────────────────────────────────────────────────────────

/**
 * Light document list + folders in one shot. Returns { documents, folders }
 * (documents carry full meta but NO content body) or null when the daemon is
 * unavailable in any way — callers treat null as "stay on localStorage".
 */
export async function fetchAll() {
  try {
    const [docsRes, foldersRes] = await Promise.all([
      call('/documents', { query: { light: '1' } }),
      call('/folders'),
    ])
    return {
      documents: Array.isArray(docsRes?.documents) ? docsRes.documents : [],
      folders:   Array.isArray(foldersRes?.folders) ? foldersRes.folders : [],
    }
  } catch {
    return null
  }
}

/** Full document (meta + content) or null when unavailable / not found. */
export async function fetchDocument(id) {
  try {
    return await call(`/documents/${encodeURIComponent(id)}`)
  } catch {
    return null
  }
}

/** Daemon-side counts + migratedAt, or null when unavailable. */
export async function getStatus() {
  try {
    return await call('/status')
  } catch {
    return null
  }
}

// ── Writes ────────────────────────────────────────────────────────────────────
// Unavailable daemons resolve quietly ({ ok: false, unavailable: true }) — the
// localStorage dual-write is the safety net. Real failures (400/500 from a
// live daemon) throw so the store can surface a visible error.

export async function saveDocument(doc) {
  if (!doc?.id) return { ok: false }
  try {
    const saved = await call(`/documents/${encodeURIComponent(doc.id)}`, { method: 'PUT', body: doc })
    return { ok: true, doc: saved }
  } catch (err) {
    if (isUnavailable(err)) return { ok: false, unavailable: true }
    throw err
  }
}

export async function deleteDocument(id) {
  try {
    await call(`/documents/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return { ok: true }
  } catch (err) {
    // A 404 here is either an old daemon build or an already-absent row —
    // in both cases there is nothing to delete on the daemon.
    if (isUnavailable(err)) return { ok: false, unavailable: true }
    throw err
  }
}

export async function saveFolder(folder) {
  if (!folder?.id) return { ok: false }
  try {
    const saved = await call(`/folders/${encodeURIComponent(folder.id)}`, { method: 'PUT', body: folder })
    return { ok: true, folder: saved }
  } catch (err) {
    if (isUnavailable(err)) return { ok: false, unavailable: true }
    throw err
  }
}

export async function deleteFolder(id) {
  try {
    await call(`/folders/${encodeURIComponent(id)}`, { method: 'DELETE' })
    return { ok: true }
  } catch (err) {
    if (isUnavailable(err)) return { ok: false, unavailable: true }
    throw err
  }
}

/** Bulk upsert (used by migration and by backup-import restore). Throws on real errors. */
export async function migrate(documents = [], folders = []) {
  return call('/migrate', { method: 'POST', body: { documents, folders } })
}

// ── One-shot migration ────────────────────────────────────────────────────────

/**
 * Copy the current localStorage documents/folders up to the daemon exactly
 * once. Guards:
 *  - local flag fm_knowledge_migrated short-circuits repeats;
 *  - server-side status check — if the daemon already has migratedAt stamped
 *    (migrated from another browser/session), just set the local flag;
 *  - unavailable daemon (offline OR old build without the routes → 404) sets
 *    NO flag, so the migration retries on a later launch.
 * NEVER deletes or clears local data — this only copies up.
 */
export async function migrateIfNeeded(documents = [], folders = []) {
  try {
    if (localStorage.getItem(MIGRATED_KEY) === '1') return { migrated: true, skipped: true }

    if (!documents.length && !folders.length) {
      // Nothing to copy — future writes reach the daemon via the dual-write
      // path, and fetchAll() reconciliation pushes anything created offline.
      localStorage.setItem(MIGRATED_KEY, '1')
      return { migrated: true, empty: true }
    }

    const status = await getStatus()
    if (!status) return { migrated: false, unavailable: true }

    if (status.migratedAt) {
      localStorage.setItem(MIGRATED_KEY, '1')
      return { migrated: true, alreadyMigrated: true }
    }

    const res = await migrate(documents, folders)
    localStorage.setItem(MIGRATED_KEY, '1')
    console.info(
      `[knowledge] migrated ${documents.length} document(s) + ${folders.length} folder(s) to the daemon store`,
      res?.migrated ?? res,
    )
    return { migrated: true, counts: res?.migrated ?? null }
  } catch (err) {
    console.warn('[knowledge] migration to daemon failed (will retry on a later launch):', err)
    return { migrated: false, error: err }
  }
}

/** Test hook — clears the module token cache. */
export function _resetTokenCache() { _tokenCache = null }
