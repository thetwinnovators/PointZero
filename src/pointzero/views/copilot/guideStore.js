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
  const seen = pick.find((e) => e.getClientRects().length > 0)
  if (seen) return seen
  // On a page part that is hidden (a Problem definition tab): ask it to open (user, 2026-12-06).
  pick[0]?.dispatchEvent(new CustomEvent('pz:reveal', { bubbles: true }))
  return pick[0] ?? null
}

/**
 * The nearest visible part of the page that holds `anchor`, for a control
 * that is not on screen right now: its parent area (validate.form.type →
 * validate.form), else the shallowest visible control of that area, else
 * the page's main region. Show me then points there instead of leaving you
 * without the visual context (user, 2026-12-03).
 */
export function locateNear(anchor) {
  if (!anchor || typeof document === 'undefined') return null
  const seen = (e) => !e.closest('[data-pz-guide]') && e.getClientRects().length > 0
  const parts = anchor.split('.')
  for (let i = parts.length - 1; i >= 1; i--) {
    const pre = css(parts.slice(0, i).join('.'))
    const exact = [...document.querySelectorAll(`[data-pz-id="${pre}"]`)].find(seen)
    if (exact) return exact
    const kin = [...document.querySelectorAll(`[data-pz-id^="${pre}."]`)].filter(seen)
    if (kin.length) return kin.sort((a, b) => a.dataset.pzId.split('.').length - b.dataset.pzId.split('.').length)[0]
  }
  return [...document.querySelectorAll('main')].find(seen) ?? null
}

export const waitFor = (fn, ms) => new Promise((resolve) => {
  const start = Date.now()
  const tick = () => { const v = fn(); if (v || Date.now() - start > ms) resolve(v ?? null); else setTimeout(tick, 80) }
  tick()
})

