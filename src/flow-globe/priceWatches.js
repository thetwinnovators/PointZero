// src/flow-globe/priceWatches.js
// Flight price alerts ("watches"). Canonical state now lives in the synced store
// (globePriceWatches) so alerts persist reliably and sync across browsers on the
// same machine. The daemon is mirrored best-effort for any server-side use.
// These async wrappers keep their original signatures (returning the full list)
// so FlightSearch keeps working unchanged.

import { globeApi } from './globeApi.js'
import {
  getState,
  addGlobePriceWatch,
  patchGlobePriceWatch,
  removeGlobePriceWatch,
} from '../store/useStore.js'

export async function getWatches() {
  return getState().globePriceWatches || []
}

export async function addWatch(watch) {
  addGlobePriceWatch(watch)
  globeApi.addWatch(watch)        // best-effort daemon mirror (offline-safe)
  return getState().globePriceWatches || []
}

export async function removeWatch(id) {
  removeGlobePriceWatch(id)
  globeApi.deleteWatch(id)        // best-effort daemon mirror
  return getState().globePriceWatches || []
}

export async function patchWatch(id, updates) {
  patchGlobePriceWatch(id, updates)
  globeApi.patchWatch(id, updates) // best-effort daemon mirror
  return getState().globePriceWatches || []
}
