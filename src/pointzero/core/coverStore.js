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
import { topicFor, assignBundled } from './covers.js'
import * as api from './api.js'

let state = { loaded: false, configured: false, covers: {}, busy: {} }
let initPromise = null
const tried = new Set()
let chain = Promise.resolve()
const listeners = new Set()

const set = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn() }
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
function bundledFor(id) {
  if (assignedFor !== state || !assigned) {
    assigned = assignBundled([...onScreen.values()].filter((it) => !state.covers[it.id]))
    assignedFor = state
  }
  return assigned[id] ?? null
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
  useEffect(() => {
    if (!id || !s.loaded || !s.configured || s.covers[id] || tried.has(id)) return
    tried.add(id)
    enqueue(item, false)
  }, [id, s.loaded, s.configured, s.covers]) // eslint-disable-line react-hooks/exhaustive-deps
  return { cover: id ? s.covers[id] ?? null : null, bundled: id ? bundledFor(id) : null, configured: s.configured, busy: !!(id && s.busy[id]) }
}

/** Pick a different photo for this project. */
export const changeCover = (item) => enqueue(item, true)

/** After the key changes in Settings: start over on the next page that shows cards. */
export function resetCovers() {
  initPromise = null
  tried.clear()
  state = { loaded: false, configured: false, covers: {}, busy: {} }
  for (const fn of listeners) fn()
}
