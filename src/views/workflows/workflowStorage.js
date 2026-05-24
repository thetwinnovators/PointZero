// src/views/workflows/workflowStorage.js
// localStorage CRUD for per-workflow user overrides (currently: isPinned).

const STORAGE_KEY = 'flowagent.workflows.overrides'

export function getWorkflowOverrides() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
  } catch {
    return {}
  }
}

export function setWorkflowPin(id, isPinned) {
  const overrides = getWorkflowOverrides()
  if (isPinned) {
    overrides[id] = { ...overrides[id], isPinned: true }
  } else {
    const { isPinned: _removed, ...rest } = overrides[id] ?? {}
    if (Object.keys(rest).length > 0) {
      overrides[id] = rest
    } else {
      delete overrides[id]
    }
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides))
}

export function getPinnedIds() {
  const overrides = getWorkflowOverrides()
  return Object.entries(overrides)
    .filter(([, v]) => v.isPinned === true)
    .map(([id]) => id)
}

// ── Schedule enabled state ─────────────────────────────────────────────────────

const SCHEDULE_KEY = 'flowagent.workflows.schedule'

/** Returns saved enabled IDs, or `defaults` if nothing stored yet. */
export function getEnabledScheduleIds(defaults) {
  try {
    const stored = JSON.parse(localStorage.getItem(SCHEDULE_KEY) ?? 'null')
    if (Array.isArray(stored)) return stored
  } catch {}
  return defaults
}

/** Toggles a single ID in the list, persists, and returns the new array. */
export function toggleScheduleEnabled(id, currentIds) {
  const enabled = !currentIds.includes(id)
  const next = enabled
    ? [...new Set([...currentIds, id])]
    : currentIds.filter((x) => x !== id)
  localStorage.setItem(SCHEDULE_KEY, JSON.stringify(next))
  return next
}