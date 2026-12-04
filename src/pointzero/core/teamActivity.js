// src/pointzero/core/teamActivity.js — what the simulated teammates did, for
// the Project audit (user, 2026-12-04: "simulate the invited user's
// actions/activities in the Project audit"). Kept per project in this
// browser, newest 200. Your own team changes (invite, permission, remove)
// are recorded here too. Like the rest of the simulation, nothing is sent.

const key = (projectId) => `pz_team_activity_${projectId}`
const listeners = new Set()
const cache = new Map()
const MAX = 200

export function loadTeamActivity(projectId) {
  if (!projectId) return []
  if (cache.has(projectId)) return cache.get(projectId)
  let list = []
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(key(projectId)) ?? '[]')
    if (Array.isArray(raw)) list = raw.filter((e) => e && e.at && e.title)
  } catch { /* unreadable: start empty */ }
  cache.set(projectId, list)
  return list
}

let seq = 0
/**
 * Adds one activity: { actor: 'team'|'you', who, colour, photo?, title, body?, where?, kind? }.
 * `at` is now unless given.
 */
export function recordTeam(projectId, entry) {
  if (!projectId || !entry?.title) return
  const e = { id: `team_${Date.now().toString(36)}_${(seq++).toString(36)}`, at: entry.at ?? new Date().toISOString(), kind: 'event', actor: 'team', ...entry }
  const list = [e, ...loadTeamActivity(projectId)].slice(0, MAX)
  cache.set(projectId, list)
  try { globalThis.localStorage?.setItem(key(projectId), JSON.stringify(list)) } catch { /* private mode: this visit only */ }
  for (const fn of listeners) fn(projectId)
}

export function onTeamActivity(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Clips a quote or a card's heading for the audit. */
export const clipText = (s, n = 90) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}
