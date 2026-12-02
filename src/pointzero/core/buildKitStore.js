// src/pointzero/core/buildKitStore.js
//
// Build Kit (Launch Kit) state: where it lives, and how it reaches the server.
//
// The kit is persisted on the item as `item.buildKit`, which the daemon stores
// in `build_kit_json` (allowlisted in routes.ts, mapped in
// sprints/service.ts). Until 2026-12-01 nothing on the client wrote that
// field, so every kit lived only in browser storage under `pz_launch_kits`:
// per origin, outside the SQLite backup, and absent from the PDF export.
//
// Browser storage is kept as a local cache (it is what the tab reads while it
// works), but it is no longer the only copy:
//  - kits saved earlier stay on the item (the Launch kit screen was removed, user 2026-12-02);
//  - `rescueLocalKits` copies any kit that exists only in this browser onto
//    its item, once, the first time items are loaded from the daemon;
//  - `hydrateKitState` seeds the cache from the server copy, so a browser
//    that has never seen the kit (another port, cleared storage) starts from
//    the saved kit instead of an empty one.
//
// No imports on purpose: storage.js depends on this module and should stay
// free of the kit's UI and generation code.

export const KIT_STORAGE_KEY = 'pz_launch_kits'

function readAllKits(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(KIT_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

function writeAllKits(all, storage = globalThis.localStorage) {
  try { storage?.setItem(KIT_STORAGE_KEY, JSON.stringify(all)) } catch { /* quota — the server copy is authoritative */ }
}

const isKit = (k) => Boolean(k) && typeof k === 'object' && !Array.isArray(k)

/** Kit state for one venture item from the local cache, or null when none exists. */
export function loadKitState(itemId, storage = globalThis.localStorage) {
  if (!itemId) return null
  const kit = readAllKits(storage)[itemId]
  return isKit(kit) ? kit : null
}

/**
 * Merge `patch` into the cached kit for `itemId` and stamp generatedAt.
 * Shape: { generatedAt, documents: [docIds], tasksCreated: n, artifacts: {…} }.
 * `artifacts` entries merge per-key; `documents` is replaced when provided
 * (callers pass the already-deduped list).
 */
export function saveKitState(itemId, patch, storage = globalThis.localStorage) {
  if (!itemId) return null
  const all = readAllKits(storage)
  const prev = isKit(all[itemId]) ? all[itemId] : { documents: [], tasksCreated: 0, artifacts: {} }
  const next = {
    ...prev,
    ...patch,
    generatedAt: new Date().toISOString(),
    documents: Array.isArray(patch?.documents) ? patch.documents : (prev.documents ?? []),
    tasksCreated: typeof patch?.tasksCreated === 'number' ? patch.tasksCreated : (prev.tasksCreated ?? 0),
    artifacts: { ...(prev.artifacts ?? {}), ...(patch?.artifacts ?? {}) },
  }
  all[itemId] = next
  writeAllKits(all, storage)
  return next
}

/**
 * Seed the local cache from the server copy when this browser has none.
 * Never overwrites a local kit. Returns the kit now in the cache (or null).
 */
export function hydrateKitState(item, storage = globalThis.localStorage) {
  if (!item?.id) return null
  const local = loadKitState(item.id, storage)
  if (local) return local
  if (!isKit(item.buildKit)) return null
  const all = readAllKits(storage)
  all[item.id] = item.buildKit
  writeAllKits(all, storage)
  return item.buildKit
}

/**
 * Copy kits that exist only in this browser onto their items on the server.
 * For each loaded item with no `buildKit` and a cached kit, calls
 * `save({ ...item, buildKit })`. A failed save is left for the next load.
 * Returns the ids that were rescued.
 */
export async function rescueLocalKits(items, save, storage = globalThis.localStorage) {
  const kits = readAllKits(storage)
  const rescued = []
  for (const item of items ?? []) {
    if (!item?.id || isKit(item.buildKit) || !isKit(kits[item.id])) continue
    try {
      await save({ ...item, buildKit: kits[item.id] })
      item.buildKit = kits[item.id]
      rescued.push(item.id)
    } catch { /* stays local; retried on the next load */ }
  }
  return rescued
}
