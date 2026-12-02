// src/pointzero/core/storage.js
import * as api from './api.js'
import { rescueLocalKits } from './buildKitStore.js'

const STORAGE_KEY    = 'pz_sprints'
const MIGRATED_KEY   = 'pz_sprints_imported'
const MAX_ITEMS      = 100
// Matches the server (daemon/src/pointzero/sprints/fields.ts).
export const SCHEMA_VERSION = 11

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

function lsPersist(items) {
  try {
    if (items.length > MAX_ITEMS)
      console.warn(`[PointZero] localStorage cap reached (${MAX_ITEMS}); oldest items dropped.`)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-MAX_ITEMS)))
  } catch (e) {
    console.warn('[PointZero] localStorage write failed:', e)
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
  // Launch Kits that exist only in this browser's localStorage are copied onto
  // their items on the daemon (build_kit_json). Only when the daemon answered:
  // the fallback store is this browser's own copy and needs no rescue.
  const rescued = await rescueLocalKits(items, api.upsertItem)
  if (rescued.length) console.info(`[PointZero] Saved ${rescued.length} Launch Kit(s) from this browser to the daemon.`)
  return items
}

export async function saveItem(item) {
  try {
    await api.upsertItem(item)
  } catch {
    const items = lsRead()
    const idx = items.findIndex((x) => x.id === item.id)
    if (idx >= 0) items[idx] = { ...items[idx], ...item }
    else items.push(item)
    lsPersist(items)
  }
}

export async function deleteItem(id) {
  try {
    await api.deleteItem(id)
  } catch {
    // Daemon offline — remove from localStorage fallback store
    const items = lsRead().filter((x) => x.id !== id)
    lsPersist(items)
  }
}

/**
 * Build a new SprintItem object (v2 schema). Does NOT persist to storage.
 * Always follow with saveItem(item) to store it.
 */
export function createItem(title, problemStatement, { mode = 'idea' } = {}) {
  const now = new Date().toISOString()
  return {
    id:                   `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion:        SCHEMA_VERSION,
    projectMode:          mode,   // 'idea' or 'client_discovery'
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
