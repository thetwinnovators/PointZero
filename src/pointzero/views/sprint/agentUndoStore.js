// src/pointzero/views/sprint/agentUndoStore.js — the .0 changes you can undo
// in this browser tab, per project, newest first (core/agentUndo.js). Kept in
// memory: a reload starts a new list. Shown on the Activities tab of the .0
// panel and as Undo on each .0 result.

import { useSyncExternalStore } from 'react'
import { agentChange, changeSize } from '../../core/agentUndo.js'

const MAX = 30
const EMPTY = []
let byProject = new Map()
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn() }

/** Record what .0 did; null when it changed nothing. */
export function recordAgent(projectId, label, before, after, opts) {
  if (!projectId) return null
  const change = agentChange(before, after, opts)
  if (!change) return null
  const entry = { id: `au_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, label, at: new Date().toISOString(), size: changeSize(change), change, undone: false }
  byProject = new Map(byProject).set(projectId, [entry, ...(byProject.get(projectId) ?? [])].slice(0, MAX))
  emit()
  return entry
}

export const agentEntry = (projectId, id) => (byProject.get(projectId) ?? []).find((e) => e.id === id) ?? null

export function markUndone(projectId, id) {
  byProject = new Map(byProject).set(projectId, (byProject.get(projectId) ?? []).map((e) => (e.id === id ? { ...e, undone: true } : e)))
  emit()
}

function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }

/** The project's .0 changes, newest first. */
export function useAgentChanges(projectId) {
  return useSyncExternalStore(subscribe, () => byProject.get(projectId) ?? EMPTY)
}

/**
 * Run a .0 action through the project hook so it can be undone; `s` without
 * agentDo (a test, an old caller) just runs it. Returns { result, entry }.
 */
export async function agentRun(s, label, fn, opts) {
  if (typeof s?.agentDo !== 'function') return { result: await fn(), entry: null }
  return s.agentDo(label, fn, opts)
}

/** Undo for a toast, or none. */
export const undoFor = (s, entry) => (entry && typeof s?.undoActions === 'function' ? s.undoActions(entry) : undefined)

// The open project's undo, so the .0 panel can undo outside the page (useSprint sets it).
const undoers = new Map()
export function setUndoer(projectId, fn) {
  if (fn) undoers.set(projectId, fn)
  else undoers.delete(projectId)
  return () => { if (undoers.get(projectId) === fn) undoers.delete(projectId) }
}
export const undoInProject = (projectId, entryId) => undoers.get(projectId)?.(entryId)

/** For tests. */
export function resetAgentChanges() { byProject = new Map(); emit() }
