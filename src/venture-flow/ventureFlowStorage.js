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
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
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
