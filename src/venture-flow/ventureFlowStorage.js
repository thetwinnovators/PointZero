// src/venture-flow/ventureFlowStorage.js
const STORAGE_KEY = 'fm_vf_items'
const MAX_ITEMS   = 100

function read(fallback) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : fallback
  } catch { return fallback }
}

function persist(items) {
  try {
    if (items.length > MAX_ITEMS) {
      console.warn(`[VentureFlow] Item cap reached (${MAX_ITEMS}); oldest items will be dropped.`)
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(-MAX_ITEMS)))
  } catch (e) {
    console.warn('[VentureFlow] localStorage write failed:', e)
  }
}

export function loadItems() {
  return read([])
}

export function saveItem(item) {
  const items = loadItems()
  const idx = items.findIndex((x) => x.id === item.id)
  if (idx >= 0) items[idx] = { ...items[idx], ...item }
  else items.push(item)
  persist(items)
}

export function deleteItem(id) {
  persist(loadItems().filter((x) => x.id !== id))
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
    status:           'draft',   // 'draft' | 'running' | 'complete' | 'failed'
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
