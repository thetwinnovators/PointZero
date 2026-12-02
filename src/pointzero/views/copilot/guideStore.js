// src/pointzero/views/copilot/guideStore.js — what Show me, tours, the
// right-click menu and the shortcut sheet are showing. One small store so
// every entry point (Copilot answers, Help, the menu, shortcuts) drives the
// same layer (GuideLayer.jsx).

let state = { spot: null, tour: null, menu: null, sheet: false, notice: null }
const listeners = new Set()
const emit = () => { for (const fn of listeners) fn(state) }
const set = (patch) => { state = { ...state, ...patch }; emit() }

export function subscribeGuide(fn) { listeners.add(fn); fn(state); return () => listeners.delete(fn) }
export function getGuide() { return state }

/** Highlight a control: { anchor, entity?, label? }. The layer finds it, navigating or revealing first if needed. */
export function showMe(anchor, opts = {}) { set({ spot: { anchor, entity: opts.entity ?? null, label: opts.label ?? null, at: Date.now() }, menu: null }) }

/**
 * Start a tour, optionally from a step: a manifest tour by id, or a tour made
 * on the spot ({ id, title, steps: [{ anchor, entity?, route?, text }] }), as
 * the replay of a Do it for me run is.
 */
export function startTour(tour, step = 0) {
  set(typeof tour === 'string' ? { tour: { id: tour, step }, menu: null } : { tour: { id: tour.id, def: tour, step }, menu: null })
}
export function tourStep(step) { if (state.tour) set({ tour: { ...state.tour, step } }) }

/** End Show me and any tour. */
export function endGuide() { set({ spot: null, tour: null, notice: null }) }

export function openMenu(menu) { set({ menu }) }
export function closeMenu() { set({ menu: null }) }

export function openSheet() { set({ sheet: true, menu: null }) }
export function closeSheet() { set({ sheet: false }) }

/** A short message from the guide layer (taking you to…, why it is hidden). */
export function setNotice(notice) { set({ notice }) }

// ── Finding controls on the page ──

const css = (v) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'))
export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** The on-screen element for an anchor (and instance), visible ones first. */
export function locate(anchor, entity = null) {
  if (!anchor || typeof document === 'undefined') return null
  const all = [...document.querySelectorAll(`[data-pz-id="${css(anchor)}"]`)].filter((e) => !e.closest('[data-pz-guide]'))
  const pick = entity ? all.filter((e) => e.dataset.pzEntityId === String(entity)) : all
  return pick.find((e) => e.getClientRects().length > 0) ?? pick[0] ?? null
}

export const waitFor = (fn, ms) => new Promise((resolve) => {
  const start = Date.now()
  const tick = () => { const v = fn(); if (v || Date.now() - start > ms) resolve(v ?? null); else setTimeout(tick, 80) }
  tick()
})

