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
    const { items } = await api.listItems({ limit: MAX_ITEMS })
    return items ?? []
  } catch {
    return lsRead()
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
    lsPersist(lsRead().filter((x) => x.id !== id))
  }
}

/**
 * Build a new VentureFlowItem object. Does NOT persist to storage.
 * Always follow with saveItem(item) to store it.
 */
export function createItem(title, problemStatement) {
  const now = new Date().toISOString()
  return {
    id:               `vf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    problemStatement,
    status:           'draft',
    assumptions:      [],
    shortSummary:     null,
    conceptTitle:     null,
    markdownOutput:   null,
    evidenceSummary:  [],
    toolsUsed:        [],
    runLogs:          [],
    createdAt:        now,
    updatedAt:        now,
    error:            null,
  }
}
