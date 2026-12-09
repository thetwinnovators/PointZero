// src/pointzero/core/coverStore.js — Unsplash cover photos for project cards
// (user, 2026-12-02), shared by every card on the page.
//
// With an Unsplash Access Key in Settings, a project without a photo gets one:
// the server writes a short search phrase with the local model and searches
// Unsplash (daemon covers/unsplash.ts). Requests go one at a time, so a page
// of new projects does not queue many model calls at once. A chosen photo is
// kept on the server; "Change photo" picks another for the same phrase. With
// no key, or when a search fails, the card keeps its bundled cover (covers.js).

import { useEffect, useSyncExternalStore } from 'react'
import { topicFor, assignBundled, matchesFor, COVERS, FALLBACK } from './covers.js'
import * as api from './api.js'
import { readOwn, writeOwn, patternCover } from './coverOwn.js'

// Photos you asked for on a card that had none (user, 2026-12-02: a small
// button on an empty cover): a bundled photo no other card on the page shows,
// the best fit first (never a duplicate: user, 2026-12-02). A photo you added
// is kept for that card, so the cards around it share out the rest. Kept in
// this browser: { [id]: coverKey }.
const PINS_KEY = 'pz_card_photo_pins'
const readPins = () => { try { const v = JSON.parse(localStorage.getItem(PINS_KEY) || '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
const writePins = (pins) => { try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)) } catch { /* not remembered */ } }

// Each card keeps the banner it first showed (user, 2026-12-06: "the project
// card image banner never changes"): an Unsplash photo or a bundled one, kept
// in this browser. Only Change photo, adding a photo, or your own cover
// replace it. { [id]: { kind: 'photo', cover } | { kind: 'bundled', key } }.
const LOCK_KEY = 'pz_card_cover_lock'
const readLocks = () => { try { const v = JSON.parse(localStorage.getItem(LOCK_KEY) || '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
const writeLocks = (locks) => { try { localStorage.setItem(LOCK_KEY, JSON.stringify(locks)) } catch { /* not remembered */ } }

let state = { loaded: false, configured: false, covers: {}, busy: {}, pins: readPins(), own: readOwn(), locks: readLocks() }
let initPromise = null
const tried = new Set()
let chain = Promise.resolve()
const listeners = new Set()

const set = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn() }
function lock(id, entry) {
  const locks = { ...state.locks, [id]: entry }
  writeLocks(locks)
  set({ locks })
}
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const snapshot = () => state

function init() {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const { configured } = await api.getCoverSettings()
        const { covers } = configured ? await api.listCovers() : { covers: {} }
        set({ loaded: true, configured: !!configured, covers: covers ?? {} })
      } catch {
        set({ loaded: true, configured: false })
      }
    })()
  }
  return initPromise
}

function enqueue(item, again) {
  const id = item.id
  set({ busy: { ...state.busy, [id]: true } })
  chain = chain.then(async () => {
    try {
      const { cover } = await api.chooseCover(id, topicFor(item), again)
      if (cover) set({ covers: { ...state.covers, [id]: cover } })
    } catch { /* the bundled cover stays */ }
    finally {
      const busy = { ...state.busy }; delete busy[id]; set({ busy })
    }
  })
  return chain
}

// The cards on screen, so the bundled photos can be shared out with none on
// two cards (user, 2026-12-02). Recomputed when a card comes or goes, or an
// Unsplash photo arrives (a card with one needs no bundled photo).
let onScreen = new Map()
let assigned = null
let assignedFor = null
const ALL = [...COVERS, FALLBACK]
const byKey = (k) => ALL.find((c) => c.key === k) ?? null
function compute() {
  if (assignedFor === state && assigned) return assigned
  const cards = [...onScreen.values()].filter((it) => !state.covers[it.id] && !state.own[it.id] && state.locks[it.id]?.kind !== 'photo')
  const taken = new Set()
  const out = {}
  // A card's kept bundled photo first: it never moves to another card.
  for (const it of cards) {
    const k = state.locks[it.id]?.kind === 'bundled' ? state.locks[it.id].key : null
    if (k && byKey(k)) { taken.add(k); out[it.id] = byKey(k) }
  }
  // Pinned photos next, in a fixed order; a second card pinned to the same
  // photo (from before the rule covered the button) loses it.
  for (const it of cards.filter((c) => state.pins[c.id] && !out[c.id]).sort((x, y) => String(x.id).localeCompare(String(y.id)))) {
    const k = state.pins[it.id]
    // A photo pinned before the fit rule (user, 2026-12-02) counts only if it fits the title.
    const fits = matchesFor(it).some((m) => m.cover.key === k)
    if (byKey(k) && fits && !taken.has(k)) { taken.add(k); out[it.id] = byKey(k) }
  }
  Object.assign(out, assignBundled(cards.filter((c) => !out[c.id]), taken))
  assigned = out
  assignedFor = state
  return assigned
}
function bundledFor(id) {
  return compute()[id] ?? null
}
/**
 * The bundled photos that fit `item` and no other card on screen shows, best
 * fit first. Only photos whose topic is in the project's title or problem
 * (user, 2026-12-02: the image has to fit the title of the card); an
 * unrelated photo is never offered just because it is free.
 */
function freeFor(item) {
  const shown = new Set(Object.entries(compute()).filter(([id, c]) => c && id !== item.id).map(([, c]) => c.key))
  return matchesFor(item).map((m) => m.cover).filter((c) => !shown.has(c.key))
}
function show(item) {
  onScreen = new Map(onScreen).set(item.id, item)
  set({})
}
function hide(id) {
  if (!onScreen.has(id)) return
  onScreen = new Map(onScreen); onScreen.delete(id)
  set({})
}

/**
 * For one project's card: { cover (its Unsplash photo or null), bundled (the
 * bundled photo it may show, or null for a plain cover), configured, busy },
 * fetching an Unsplash photo once when it has none.
 */
export function useCover(item) {
  const s = useSyncExternalStore(subscribe, snapshot)
  const id = item?.id
  useEffect(() => { init() }, [])
  useEffect(() => {
    if (!id) return undefined
    show(item)
    return () => hide(id)
  }, [id, item?.title, item?.conceptTitle, item?.problemStatement]) // eslint-disable-line react-hooks/exhaustive-deps
  const kept = id ? s.locks[id] ?? null : null
  useEffect(() => {
    if (!id || kept || !s.loaded || !s.configured || s.covers[id] || tried.has(id)) return
    tried.add(id)
    enqueue(item, false)
  }, [id, kept, s.loaded, s.configured, s.covers]) // eslint-disable-line react-hooks/exhaustive-deps
  // While its Unsplash photo is on its way, a new card shows no bundled one, so nothing swaps.
  const pending = !kept && s.configured && !!id && !s.covers[id] && (!s.loaded || !tried.has(id) || !!s.busy[id])
  const o = id ? s.own[id] ?? null : null
  // Removed on the overview (user, 2026-12-09): no photo at all, the PointZero banner instead.
  const none = o?.kind === 'none'
  const bundled = id && !pending && !none ? bundledFor(id) : null
  const cover = id && !none ? (kept?.kind === 'photo' ? kept.cover : s.covers[id] ?? null) : null
  // Keep what the card first shows, once the choice is settled.
  useEffect(() => {
    if (!id || kept || o || !s.loaded || pending) return
    if (cover) lock(id, { kind: 'photo', cover })
    else if (bundled) lock(id, { kind: 'bundled', key: bundled.key })
  }, [id, kept, o, s.loaded, pending, cover, bundled])
  // Your own cover (coverOwn.js): an upload, or a pattern drawn from the title.
  const own = o ? { kind: o.kind, src: o.kind === 'pattern' ? patternCover(item.title ?? item.conceptTitle ?? id, o.salt ?? 0) : o.src ?? null } : null
  // Something to add: an Unsplash search, or a built-in photo that fits and no other card shows.
  const canAdd = !pending && !cover && !own && !bundled && !!id && (s.configured || freeFor(item).length > 0)
  return { cover, bundled, own, configured: s.configured, busy: !!(id && s.busy[id]), canAdd }
}

/** Put a free bundled photo that fits on this card, the best fit first. False when none fits or each one that does is on another card. */
export function pinBundled(item) {
  const [pick] = freeFor(item)
  if (!pick) return false
  const pins = { ...state.pins, [item.id]: pick.key }
  writePins(pins)
  set({ pins })
  lock(item.id, { kind: 'bundled', key: pick.key })
  return true
}

/**
 * Fill an empty cover: search Unsplash when a key is set, and fall back to a
 * bundled photo that fits when there is no key or the search finds nothing.
 * Returns false when nothing fitting was found.
 */
export async function fillCover(item) {
  if (state.configured) await enqueue(item, true)
  if (state.covers[item.id]) { lock(item.id, { kind: 'photo', cover: state.covers[item.id] }); return true }
  return pinBundled(item)
}

/**
 * When no photo fits (user, 2026-12-03): put your own cover on this card,
 * `{ kind: 'upload', src }` or `{ kind: 'pattern', salt }`; null takes it off.
 * False when the browser would not store it.
 */
export function setOwnCover(id, entry) {
  const own = { ...state.own }
  if (entry) own[id] = entry; else delete own[id]
  if (!writeOwn(own)) return false
  set({ own })
  return true
}

/** Pick a different photo for this project; the card then keeps that one. */
export async function changeCover(item) {
  await enqueue(item, true)
  if (state.covers[item.id]) lock(item.id, { kind: 'photo', cover: state.covers[item.id] })
}

/** After the key changes in Settings: start over on the next page that shows cards. */
export function resetCovers() {
  initPromise = null
  tried.clear()
  state = { loaded: false, configured: false, covers: {}, busy: {}, pins: readPins(), own: readOwn(), locks: readLocks() }
  for (const fn of listeners) fn()
}
