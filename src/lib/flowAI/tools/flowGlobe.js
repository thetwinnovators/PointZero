// src/lib/flowAI/tools/flowGlobe.js
//
// Flow Globe tools (§3). Read-only reads of globe state from the store. Flow
// Globe internals are locked for modification — these only READ. Keys default to
// empty so nothing throws when the globe has no saved data.

import { getState } from '../../../store/useStore.js'

function arr(v) {
  return Array.isArray(v) ? v : []
}

export function getSavedRoutes() {
  const s = getState() || {}
  const routes = arr(s.savedRoutes || s.flowGlobeRoutes)
  return { count: routes.length, routes, source: routes.length ? 'store' : 'no_data' }
}

export function getPriceAlerts() {
  const s = getState() || {}
  const alerts = arr(s.priceAlerts || s.flowGlobeAlerts)
  return { count: alerts.length, alerts, source: alerts.length ? 'store' : 'no_data' }
}

export function getPlannedTrips() {
  const s = getState() || {}
  const trips = arr(s.plannedTrips || s.flowGlobeTrips)
  return { count: trips.length, trips, source: trips.length ? 'store' : 'no_data' }
}
