// src/flow-globe/savedRoutes.js
// Saved flight routes. Canonical state now lives in the synced store
// (globeSavedRoutes) so routes persist reliably and sync across browsers on the
// same machine. The daemon is mirrored best-effort for any server-side use.
// These async wrappers keep their original signatures (returning the full list)
// so existing callers — FlightSearch and the Flow.AI save_route action — keep
// working unchanged.

import { globeApi } from './globeApi.js'
import {
  getState,
  addGlobeSavedRoute,
  removeGlobeSavedRoute,
} from '../store/useStore.js'

export async function getSavedRoutes() {
  return getState().globeSavedRoutes || []
}

export async function addRoute(route) {
  // The store de-dupes by origin/dest; ensure an id so it's addressable.
  const withId = route.id != null ? route : { ...route, id: Math.random().toString(36).slice(2) }
  addGlobeSavedRoute(withId)
  globeApi.addRoute(withId)   // best-effort daemon mirror (offline-safe)
  return getState().globeSavedRoutes || []
}

export async function removeRoute(id) {
  removeGlobeSavedRoute(id)
  globeApi.deleteRoute(id)    // best-effort daemon mirror
  return getState().globeSavedRoutes || []
}
