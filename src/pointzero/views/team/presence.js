// src/pointzero/views/team/presence.js — who is "here" in the simulated team,
// which phase each one is on, and whom you are following. Kept for this visit
// only; the team itself is saved by core/team.js.

import { useCallback, useSyncExternalStore } from 'react'
import { loadTeam, saveTeam, onTeamChange } from '../../core/team.js'

let state = { people: {}, following: null }
const subs = new Set()
const emit = () => { for (const fn of subs) fn() }

export const getPresence = () => state
export function subscribePresence(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}
export const usePresence = () => useSyncExternalStore(subscribePresence, getPresence, getPresence)

/** Change one person's presence: { here, phase }. */
export function setPerson(id, patch) {
  state = { ...state, people: { ...state.people, [id]: { ...state.people[id], ...patch } } }
  emit()
}

/** A person leaves (removed from the project): no presence, and no longer followed. */
export function dropPerson(id) {
  const people = { ...state.people }
  delete people[id]
  state = { people, following: state.following === id ? null : state.following }
  emit()
}

export function follow(id) {
  if (state.following === id) return
  state = { ...state, following: id }
  emit()
}
export const stopFollowing = () => follow(null)

/** Everyone gone: for a new project, or a test. */
export function resetPresence() {
  state = { people: {}, following: null }
  emit()
}

/* ── The team itself, saved with the project in this browser ───────────── */

const teams = new Map()

/** The project's team, kept current across the page: [members, save(list)]. */
export function useTeam(projectId) {
  const get = useCallback(() => {
    if (!teams.has(projectId)) teams.set(projectId, loadTeam(projectId))
    return teams.get(projectId)
  }, [projectId])
  const sub = useCallback((fn) => onTeamChange((pid) => { if (pid === projectId) fn() }), [projectId])
  const members = useSyncExternalStore(sub, get, get)
  const save = useCallback((list) => { teams.set(projectId, list); saveTeam(projectId, list) }, [projectId])
  return [members, save]
}
