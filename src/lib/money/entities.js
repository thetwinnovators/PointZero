// src/lib/money/entities.js
//
// Money Flow "dashboards" — one per entity the user tracks (e.g. Personal,
// Business). A small reactive store backed by localStorage so the shell switcher
// and any screen can read the active entity and stay in sync, without touching
// the global useStore. Data is still shared mock for now; this owns the
// entity list + which one is active so the UI can toggle between them.

import { useSyncExternalStore } from 'react'

const KEY = 'mf2.entities'
const listeners = new Set()
const DEFAULTS = { list: [{ id: 'personal', name: 'Personal', kind: 'personal' }], activeId: 'personal' }

function read() {
  if (typeof localStorage === 'undefined') return DEFAULTS
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (v && Array.isArray(v.list) && v.list.length) {
      const list = v.list.map((e) => ({ ...e, kind: e.kind || 'personal' }))
      const activeId = list.some((e) => e.id === v.activeId) ? v.activeId : list[0].id
      return { list, activeId }
    }
  } catch {
    /* ignore parse / quota errors */
  }
  return DEFAULTS
}

let state = read()

function persist() {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
    } catch {
      /* ignore quota / private mode */
    }
  }
  listeners.forEach((fn) => fn())
}

function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
}

export function getState() {
  return state
}
export function subscribe(fn) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function setActiveEntity(id) {
  if (id === state.activeId || !state.list.some((e) => e.id === id)) return
  state = { ...state, activeId: id }
  persist()
}
export function addEntity(name, kind = 'personal') {
  const clean = (name || '').trim()
  if (!clean) return null
  let id = slug(clean) || `entity-${state.list.length + 1}`
  while (state.list.some((e) => e.id === id)) id = `${id}-${state.list.length + 1}`
  const next = { id, name: clean, kind }
  state = { list: [...state.list, next], activeId: id }
  persist()
  return next
}
export function renameEntity(id, name) {
  const clean = (name || '').trim()
  if (!clean) return
  state = { ...state, list: state.list.map((e) => (e.id === id ? { ...e, name: clean } : e)) }
  persist()
}
export function removeEntity(id) {
  if (state.list.length <= 1) return // always keep at least one dashboard
  const list = state.list.filter((e) => e.id !== id)
  if (list.length === state.list.length) return
  const activeId = state.activeId === id ? list[0].id : state.activeId
  state = { list, activeId }
  persist()
}
export function useEntities() {
  return useSyncExternalStore(subscribe, getState, getState)
}
