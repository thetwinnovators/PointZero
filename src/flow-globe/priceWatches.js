// src/flow-globe/priceWatches.js
// Thin async wrapper — canonical state in daemon SQLite.

import { globeApi } from './globeApi.js'

const LS_KEY = 'flowagent_price_watches'

export async function getWatches() {
  const data = await globeApi.getWatches()
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]') } catch { return [] }
}

export async function addWatch(watch) {
  const data = await globeApi.addWatch(watch)
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  const existing = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]')
  const next = [watch, ...existing]
  localStorage.setItem(LS_KEY, JSON.stringify(next))
  return next
}

export async function removeWatch(id) {
  const data = await globeApi.deleteWatch(id)
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  const next = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]').filter(x => x.id !== id)
  localStorage.setItem(LS_KEY, JSON.stringify(next))
  return next
}

export async function patchWatch(id, updates) {
  const data = await globeApi.patchWatch(id, updates)
  if (data != null) {
    localStorage.setItem(LS_KEY, JSON.stringify(data))
    return data
  }
  const next = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]')
    .map(x => x.id === id ? { ...x, ...updates } : x)
  localStorage.setItem(LS_KEY, JSON.stringify(next))
  return next
}
