// src/lib/flowAI/tools/flowAgent.js
//
// Flow Agent tools (§3). Active tasks + recent news + notification history.
// Reads existing store slices (e.g. briefs) where present; otherwise empty.

import { getState } from '../../../store/useStore.js'

const DAY = 86_400_000

export function getActiveTasks() {
  const s = getState() || {}
  const tasks = Array.isArray(s.activeTasks) ? s.activeTasks : Array.isArray(s.tasks) ? s.tasks : []
  return { count: tasks.length, tasks, source: tasks.length ? 'store' : 'no_data' }
}

export function getRecentNews({ days = 7 } = {}) {
  const s = getState() || {}
  const briefs = s.briefs && typeof s.briefs === 'object' ? Object.values(s.briefs) : []
  const cutoff = Date.now() - days * DAY
  const recent = briefs
    .filter((b) => Number(b?.createdAt || b?.ts || 0) >= cutoff)
    .map((b) => ({ id: b.id, title: b.title || b.headline || '', createdAt: b.createdAt || b.ts || null }))
  return { days, count: recent.length, items: recent.slice(0, 20), source: briefs.length ? 'briefs' : 'no_data' }
}

export function getNotificationHistory({ days = 7 } = {}) {
  // No persisted notification history store in this build (§8 adds dispatch log).
  return { days, count: 0, items: [], source: 'no_data' }
}
