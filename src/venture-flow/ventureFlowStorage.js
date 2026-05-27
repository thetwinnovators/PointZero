// src/venture-flow/ventureFlowStorage.js
import * as api from './ventureFlowApi.js'

const STORAGE_KEY    = 'fm_vf_items'
const MIGRATED_KEY   = 'fm_vf_migrated'
const MAX_ITEMS      = 100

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
    console.warn('[ventureFlowStorage] corrupt fm_vf_items, resetting:', e)
    return []
  }
}

function lsPersist(items) {
  try {
    if (items.length > MAX_ITEMS)
      console.warn(`[VentureFlow] localStorage cap reached (${MAX_ITEMS}); oldest items dropped.`)
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-MAX_ITEMS)))
  } catch (e) {
    console.warn('[VentureFlow] localStorage write failed:', e)
  }
}

// ── Schema migration: v1 → v2 ────────────────────────────────────────────────

/**
 * Migrate a v1 item to v2 schema. Pure function, no side effects.
 * If already v2, returns as-is.
 */
function migrateV1ToV2(item) {
  if (item.schemaVersion === 2) return item

  // Item looks like a v2 item that was returned by the daemon without schemaVersion
  // preserved in its response (common if the daemon doesn't SELECT that column).
  // Stamp the version but don't touch existing status or stage fields.
  const hasStageData       = item.stage1 != null || item.stageErrors != null
  const hasRealStatus      = ['complete', 'failed', 'running'].includes(item.status)
  const hasProblemStatement = item.problemStatement != null  // always set by createItem()
  if (hasStageData || hasRealStatus || hasProblemStatement) {
    return { ...item, schemaVersion: 2 }
  }

  // True v1 legacy item — no stage data, status unknown — full migration.
  return {
    ...item,
    schemaVersion: 2,
    deepResearchEnabled: false,
    status: 'partial',           // forces re-run UI
    legacy: {
      markdownOutput: item.markdownOutput ?? '',
      ideaScore: item.ideaScore ?? null,
    },
  }
}

// ── One-shot migration: localStorage → daemon ─────────────────────────────────

async function migrateIfNeeded() {
  if (localStorage.getItem(MIGRATED_KEY) === '1') return
  const existing = lsRead()
  if (!existing.length) { localStorage.setItem(MIGRATED_KEY, '1'); return }
  try {
    await api.migrateItems(existing)
    localStorage.setItem(MIGRATED_KEY, '1')
    localStorage.removeItem(STORAGE_KEY)
    console.info(`[VentureFlow] Migrated ${existing.length} item(s) from localStorage to daemon.`)
  } catch (e) {
    console.warn('[VentureFlow] Migration to daemon failed (will retry next session):', e)
  }
}

// Fire and forget — callers don't need to await this
migrateIfNeeded()

// ── Public API ─────────────────────────────────────────────────────────────────

export async function loadItems() {
  try {
    const data = await api.listItems({ limit: MAX_ITEMS })
    if (!data?.items) return lsRead().map(migrateV1ToV2)
    return data.items.map(migrateV1ToV2)
  } catch {
    return lsRead().map(migrateV1ToV2)
  }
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
 * Build a new VentureFlowItem object (v2 schema). Does NOT persist to storage.
 * Always follow with saveItem(item) to store it.
 */
export function createItem(title, problemStatement) {
  const now = new Date().toISOString()
  return {
    id:                   `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    schemaVersion:        2,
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
