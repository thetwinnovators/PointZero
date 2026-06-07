// src/lib/flowAI/tools/flowGlobe.js
//
// Flow Globe tools (§3). Read-only reads of globe state from the synced store.
// Flow Globe internals are locked for modification — these only READ. Keys
// default to empty so nothing throws when the globe has no saved data.

import { getState } from '../../../store/useStore.js'

function arr(v) {
  return Array.isArray(v) ? v : []
}

// Fallback to the legacy standalone key if the store slice hasn't been populated
// yet this session (e.g. a read that happens before any Globe panel mounted to
// run the one-time migration).
function lsArr(key) {
  try { return arr(JSON.parse(localStorage.getItem(key) || '[]')) } catch { return [] }
}

export function getSavedRoutes() {
  const s = getState() || {}
  let routes = arr(s.globeSavedRoutes)
  if (!routes.length) routes = lsArr('flowagent_saved_routes')
  return { count: routes.length, routes, source: routes.length ? 'store' : 'no_data' }
}

export function getPriceAlerts() {
  const s = getState() || {}
  let alerts = arr(s.globePriceWatches)
  if (!alerts.length) alerts = lsArr('flowagent_price_watches')
  return { count: alerts.length, alerts, source: alerts.length ? 'store' : 'no_data' }
}

export function getPlannedTrips() {
  const s = getState() || {}
  const trips = arr(s.plannedTrips || s.flowGlobeTrips)
  return { count: trips.length, trips, source: trips.length ? 'store' : 'no_data' }
}
