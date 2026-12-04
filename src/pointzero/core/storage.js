// src/pointzero/core/storage.js
import * as api from './api.js'
import { rescueLocalKits } from './buildKitStore.js'
import { showToast } from '../ui/toastStore.js'
import { withOutputStatus } from './outputState.js'

const STORAGE_KEY    = 'pz_sprints'
const MIGRATED_KEY   = 'pz_sprints_imported'
// Pending saves the server refused when they were sent later: kept, not lost.
const REJECTED_KEY   = 'pz_sprints_rejected'
const MAX_ITEMS      = 100
// Matches the server (daemon/src/pointzero/sprints/fields.ts).
export const SCHEMA_VERSION = 18

// ── localStorage helpers (fallback) ───────────────────────────────────────────

function lsRead() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // Coerce required fields so downstream code doesn't blow up on partial/corrupt rows
    return parsed
      .filter((x) => x && typeof x === 'object' && x.id)
      .map((x) => ({
        id:            String(x.id),
        title:         String(x.title ?? ''),
        ideaScore:     Number.isFinite(Number(x.ideaScore)) ? Number(x.ideaScore) : null,
        markdownOutput: typeof x.markdownOutput === 'string' ? x.markdownOutput : '',
        createdAt:     x.createdAt ?? null,
        ...x,
      }))
  } catch (e) {
    console.warn('[PointZero] corrupt pz_sprints, resetting:', e)
    return []
  }
}

/**
 * Write the fallback store. Returns false when something was not kept (rows
 * past the cap, or the browser refused the write); the person is told, since
 * those rows are changes the server has not seen.
 */
function lsPersist(items) {
  const dropped = items.length > MAX_ITEMS ? items.slice(0, items.length - MAX_ITEMS) : []
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-MAX_ITEMS)))
  } catch (e) {
    console.warn('[PointZero] localStorage write failed:', e)
    showToast({ severity: 'error', title: 'Could not keep your change in this browser', body: `The PointZero server is not answering and this browser refused to store the change (${e?.message ?? e}). Keep this tab open and start the server.`, durationMs: 12000 })
    return false
  }
  if (dropped.length) {
    console.warn(`[PointZero] localStorage cap reached (${MAX_ITEMS}); ${dropped.length} oldest item(s) dropped:`, dropped.map((x) => x.id))
    showToast({ severity: 'error', title: 'Older offline changes were dropped', body: `This browser keeps at most ${MAX_ITEMS} projects while the PointZero server is not answering, so ${dropped.length} older one(s) were not kept: ${dropped.map((x) => x.title || x.id).join(', ')}. Start the server to save the rest.`, durationMs: 12000 })
    return false
  }
  return true
}

/** The server is not answering (see api.js), as opposed to answering with a refusal. */
const isUnreachable = (e) => !!e?.unreachable

/** Keep one item in the fallback store (merged into its row). */
function lsUpsert(item) {
  const items = lsRead()
  const idx = items.findIndex((x) => x.id === item.id)
  if (idx >= 0) items[idx] = { ...items[idx], ...item }
  else items.push(item)
  return lsPersist(items)
}

/** Drop one item from the fallback store, once the server holds it. */
function lsForget(id) {
  if (localStorage.getItem(MIGRATED_KEY) !== '1') return  // still waiting for the first import
  const items = lsRead()
  if (items.some((x) => x.id === id)) lsPersist(items.filter((x) => x.id !== id))
}

function keepRejected(item, error) {
  try {
    const rows = JSON.parse(localStorage.getItem(REJECTED_KEY) ?? '[]')
    const list = Array.isArray(rows) ? rows.filter((x) => x?.item?.id !== item.id) : []
    list.push({ item, error: String(error?.message ?? error), at: new Date().toISOString() })
    localStorage.setItem(REJECTED_KEY, JSON.stringify(list))
  } catch (e) {
    console.warn('[PointZero] could not keep a refused offline save:', e)
  }
}

// ── Schema migration: v1 → v2 ────────────────────────────────────────────────

/**
 * Migrate a v1 item to v2 schema. Pure function, no side effects.
 * If already v2, returns as-is.
 *
 * C2: Uses the `looksLikeV1` heuristic — v1 items had a top-level
 * `markdownOutput` string and no `schemaVersion`. Everything else is a v2
 * item the daemon returned without its schemaVersion column; stamp it but
 * don't override any existing status.
 *
 * C3: The legacy migration sentinel is now `'legacy'` instead of `'partial'`
 * so it can't be confused with a runtime status. Items already stored with
 * `status: 'partial'` are converted on read via the backward-compat branch.
 */
function migrateV1ToV2(item) {
  // 2 and later are current; 3 is PointZero's first release (see SCHEMA_VERSION).
  if (item.schemaVersion >= 2) return item

  // Backward-compat: items persisted before the partial→legacy rename.
  if (item.status === 'partial') {
    return { ...item, schemaVersion: SCHEMA_VERSION, status: 'legacy' }
  }

  // C2: True v1 item — had a top-level markdownOutput string, no schemaVersion.
  const looksLikeV1 = !item.schemaVersion && typeof item.markdownOutput === 'string'
  if (looksLikeV1) {
    return {
      ...item,
      schemaVersion: SCHEMA_VERSION,
      deepResearchEnabled: false,
      status: 'legacy',          // C3: was 'partial' — renamed
      legacy: {
        markdownOutput: item.markdownOutput ?? '',
        ideaScore: item.ideaScore ?? null,
      },
    }
  }

  // Everything else is a v2 item the daemon returned without schemaVersion stamped.
  // Preserve all existing fields — especially status and stage data.
  return { ...item, schemaVersion: SCHEMA_VERSION }
}

// ── One-shot migration: localStorage → daemon ─────────────────────────────────
// S2: Replaced module-level fire-and-forget with an on-demand promise that is
// triggered only when loadItems() is first called. This avoids the race where
// any page that imports this module would trigger a daemon POST on every load,
// and prevents the race between migrateIfNeeded() and the first loadItems() call.

let _migrationPromise = null

function migrateOnce() {
  if (_migrationPromise) return _migrationPromise
  _migrationPromise = (async () => {
    if (localStorage.getItem(MIGRATED_KEY) === '1') return
    const existing = lsRead()
    if (!existing.length) { localStorage.setItem(MIGRATED_KEY, '1'); return }
    await api.migrateItems(existing)
    localStorage.setItem(MIGRATED_KEY, '1')
    localStorage.removeItem(STORAGE_KEY)
    console.info(`[PointZero] Migrated ${existing.length} item(s) from localStorage to daemon.`)
  })().catch((e) => {
    console.warn('[PointZero] Migration to daemon failed (will retry on next loadItems call):', e)
    _migrationPromise = null  // allow retry
  })
  return _migrationPromise
}

// ── Saves made while the server was down ───────────────────────────────────────
// After the first import, every row in pz_sprints is a save the server has not
// seen. When the server answers again they are sent, oldest first; a row older
// than the server's copy (the server stamps updatedAt when it stores) is
// already there or superseded, and is dropped.

async function serverCopy(id, listed) {
  const hit = listed.find((x) => x.id === id)
  if (hit) return hit
  try { return await api.getItem(id) } catch (e) {
    if (e?.status === 404) return null
    throw e
  }
}

async function flushPending(listed) {
  if (localStorage.getItem(MIGRATED_KEY) !== '1') return []
  const pending = lsRead()
  if (!pending.length) return []
  const sent = []
  for (const local of pending) {
    try {
      const server = await serverCopy(local.id, listed)
      const newer = !server || !local.updatedAt || !server.updatedAt || local.updatedAt > server.updatedAt
      if (newer) sent.push(migrateV1ToV2((await api.upsertItem(local)) ?? local))
    } catch (e) {
      if (isUnreachable(e)) break          // gone again: keep the rest for next time
      console.warn(`[PointZero] the server refused a save made offline (${local.id}); kept under ${REJECTED_KEY}:`, e)
      keepRejected(local, e)
      showToast({ severity: 'error', title: 'A change made offline was refused', body: `“${local.title || local.id}”: ${e?.message ?? e}`, durationMs: 12000 })
    }
    lsForget(local.id)
  }
  if (sent.length) console.info(`[PointZero] Sent ${sent.length} change(s) made while the server was down.`)
  return sent
}

// ── Public API ─────────────────────────────────────────────────────────────────

export async function loadItems() {
  await migrateOnce()   // S2: triggers only on first call; no-ops if already done
  let items
  try {
    const data = await api.listItems({ limit: MAX_ITEMS })
    if (!data?.items) return lsRead().map(migrateV1ToV2)
    items = data.items.map(migrateV1ToV2)
  } catch {
    return lsRead().map(migrateV1ToV2)
  }
  for (const saved of await flushPending(items)) {
    const idx = items.findIndex((x) => x.id === saved.id)
    if (idx >= 0) items[idx] = saved
    else items.unshift(saved)
  }
  // Launch Kits that exist only in this browser's localStorage are copied onto
  // their items on the daemon (build_kit_json). Only when the daemon answered:
  // the fallback store is this browser's own copy and needs no rescue.
  const rescued = await rescueLocalKits(items, api.upsertItem)
  if (rescued.length) console.info(`[PointZero] Saved ${rescued.length} Launch Kit(s) from this browser to the daemon.`)
  return items
}

/**
 * One sprint by id: from the server, which holds every project (the list stops
 * at MAX_ITEMS); this browser's copy when the server is not answering. Null
 * when it exists in neither.
 */
export async function loadItem(id) {
  try {
    const item = await api.getItem(id)
    return item?.id ? migrateV1ToV2(item) : null
  } catch (e) {
    if (e?.status === 404) return null
    if (!isUnreachable(e)) throw e
    const local = lsRead().find((x) => x.id === id)
    return local ? migrateV1ToV2(local) : null
  }
}

/**
 * Save to the server. Only when the server is not answering does the change
 * go to this browser, to be sent when it answers again (loadItems). A refusal
 * (a 400 for a missing field, say) is thrown, so the person sees it.
 */
export async function saveItem(given) {
  // What each output was made from, for stale outputs (outputState.js, CP-14).
  const item = withOutputStatus(given)
  try {
    await api.upsertItem(item)
  } catch (e) {
    if (!isUnreachable(e)) throw e
    lsUpsert(item)
    return
  }
  lsForget(item.id)   // the server now holds this version; an older offline copy must not be sent over it
}

/**
 * Keep this change in the browser at once (synchronously), to be sent on the
 * next load: for the page closing, when a request may not finish. A save that
 * does land removes it again.
 */
export function stashItem(item) {
  lsUpsert(withOutputStatus(item))
}

export async function deleteItem(id) {
  try {
    await api.deleteItem(id)
  } catch (e) {
    if (!isUnreachable(e) && e?.status !== 404) throw e
    // Daemon offline — remove from localStorage fallback store
    const items = lsRead().filter((x) => x.id !== id)
    lsPersist(items)
    return
  }
  lsForget(id)
}

/**
 * Build a new SprintItem object (v2 schema). Does NOT persist to storage.
 * Always follow with saveItem(item) to store it.
 */
export function createItem(title, problemStatement, { mode = 'idea', type = null } = {}) {
  const now = new Date().toISOString()
  return {
    id:                   `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion:        SCHEMA_VERSION,
    projectMode:          mode,   // 'idea' or 'client_discovery': which workspace opens
    projectType:          type ?? (mode === 'client_discovery' ? 'client' : 'idea'),   // 'idea' | 'client' | 'mixed'
    title,
    problemStatement,
    deepResearchEnabled:  false,
    status:               'draft',
    compositeScore:       null,
    runLogs:              [],
    createdAt:            now,
    updatedAt:            now,
    error:                null,
  }
}
