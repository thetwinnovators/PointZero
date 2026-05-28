// src/flow-globe/savedRoutes.js
// Thin async wrapper — all state is canonical in the daemon SQLite DB.
// localStorage is used as an offline write-buffer only.

import { globeApi } from './globeApi.js'

const LS_KEY = 'flowagent_saved_routes'

export async function getSavedRoutes() {
  const data = await globeApi.getRoutes()
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') } catch { return [] }
}

export async function addRoute(route) {
  const data = await globeApi.addRoute(route)
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  // Offline fallback
  const existing = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]')
    .filter(r => !(r.origin === route.origin && r.dest === route.dest))
  const next = [route, ...existing]
  localStorage.setItem(LS_KEY, JSON.stringify(next))
  return next
}

export async function removeRoute(id) {
  const data = await globeApi.deleteRoute(id)
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  const next = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]').filter(x => x.id !== id)
  localStorage.setItem(LS_KEY, JSON.stringify(next))
  return next
}
