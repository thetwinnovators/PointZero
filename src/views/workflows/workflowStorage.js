// src/views/workflows/workflowStorage.js
// Workflow user preferences (pins, schedule state).
// Primary store: daemon via workflowApi.js.
// Fallback: localStorage — used when daemon is offline.

import * as api from './workflowApi.js'
import { saveLocal } from '../../lib/storage/saveLocal.js'

const STORAGE_KEY = 'flowagent.workflows.overrides'
const SCHEDULE_KEY = 'flowagent.workflows.schedule'

// ── localStorage helpers (offline fallback) ──────────────────────────────────

function getOverrides() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') } catch { return {} }
}
function saveOverrides(o) { localStorage.setItem(STORAGE_KEY, JSON.stringify(o)) }
function getStoredScheduleIds() {
  try {
    const s = JSON.parse(localStorage.getItem(SCHEDULE_KEY) ?? 'null')
    return Array.isArray(s) ? s : null
  } catch { return null }
}

// ── Pin ───────────────────────────────────────────────────────────────────────

export async function setWorkflowPin(id, isPinned) {
  // Optimistic localStorage update (works offline)
  const overrides = getOverrides()
  if (isPinned) {
    overrides[id] = { ...overrides[id], isPinned: true }
  } else {
    const { isPinned: _r, ...rest } = overrides[id] ?? {}
    if (Object.keys(rest).length > 0) overrides[id] = rest
    else delete overrides[id]
  }
  saveOverrides(overrides)
  // Best-effort daemon sync
  try { await api.updateWorkflow(id, { isPinned }) } catch {}
}

export function getPinnedIds() {
  const overrides = getOverrides()
  return Object.entries(overrides)
    .filter(([, v]) => v.isPinned === true)
    .map(([id]) => id)
}

// ── Schedule toggle ───────────────────────────────────────────────────────────

export function getEnabledScheduleIds(defaults) {
  const stored = getStoredScheduleIds()
  return stored ?? defaults
}

export async function toggleScheduleEnabled(id, currentIds) {
  const enabled = !currentIds.includes(id)
  const next = enabled
    ? [...new Set([...currentIds, id])]
    : currentIds.filter((x) => x !== id)
  // A schedule that did not save means a workflow silently stops running at
  // the time somebody set it for.
  saveLocal(SCHEDULE_KEY, next, { matters: true, what: 'The workflow schedule' })
  // Daemon sync — daemon recalculates nextRunAt based on workflow's cronExpr
  try { await api.updateWorkflow(id, { enabled }) } catch {}
  return next
}

// Kept for backwards compatibility (sync callers may read overrides)
export function getWorkflowOverrides() { return getOverrides() }

// ── One-time migration: prune removed workflow ids ────────────────────────────

const PRUNED_IDS = ['wf_output_validator']

export function pruneRemovedWorkflows() {
  // Overrides (pins)
  const overrides = getOverrides()
  let changed = false
  for (const id of PRUNED_IDS) {
    if (id in overrides) { delete overrides[id]; changed = true }
  }
  if (changed) saveOverrides(overrides)

  // Schedule
  const stored = getStoredScheduleIds()
  if (stored) {
    const pruned = stored.filter((id) => !PRUNED_IDS.includes(id))
    if (pruned.length !== stored.length) {
      localStorage.setItem(SCHEDULE_KEY, JSON.stringify(pruned))
    }
  }
}
