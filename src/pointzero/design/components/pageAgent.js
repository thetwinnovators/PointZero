// src/pointzero/design/components/pageAgent.js — one .0 button per page
// (user, 2026-12-09: "Never 2 .0 buttons on one page. Place a single
// .0 button on the very top right corner of every page on the same row
// as the title"). Inside a page that provides this store, every Button with
// variant "agent" registers its action here instead of drawing itself; the
// page draws one button (views/sprint/PageAgent.jsx). A dialog sets the
// context back to null, so its own buttons stay where they are.

import { createContext } from 'react'

export const PageAgentContext = createContext(null)

/** The stage the page is in, as the navigation names it, shown above the page title (user, 2026-12-09). */
export const PageEyebrowContext = createContext(null)

/** Where a page title sits: the page's one .0 button goes in the first of these. */
export const PageTitleContext = createContext(null)

export function createPageAgentStore() {
  const actions = new Map()
  let slots = []
  const subs = new Set()
  let snap = { actions: [], slots: [] }
  const emit = () => {
    snap = { actions: [...actions.entries()].map(([id, a]) => ({ id, ...a })), slots: [...slots] }
    subs.forEach((f) => f())
  }
  return {
    // A Map keeps an action's first position when it is updated, so the order holds.
    set(id, action) { actions.set(id, action); emit() },
    remove(id) { if (actions.delete(id)) emit() },
    addSlot(el) { if (!slots.includes(el)) { slots = [...slots, el]; emit() } },
    removeSlot(el) { if (slots.includes(el)) { slots = slots.filter((s) => s !== el); emit() } },
    subscribe(f) { subs.add(f); return () => subs.delete(f) },
    get: () => snap,
  }
}

// The page on screen, so the .0 chat can do what the page's own .0 button
// does (user, 2026-12-09: "I need ask.0 to understand my request so that it
// can properly execute the task"). One page at a time; the last one wins.
let active = null
export function setActivePageAgent(store) {
  active = store
  return () => { if (active === store) active = null }
}

/** What .0 can do on the page on screen: [{ id, label, title, disabled }], each once. */
export function activePageActions() {
  if (!active) return []
  const seen = new Set()
  return active.get().actions.filter((a) => {
    const k = String(a.label ?? '').toLowerCase().replace(/\b(the|a|an|them|it|with \.0)\b/g, ' ').replace(/\s+/g, ' ').trim()
    if (!k || seen.has(k)) return false
    seen.add(k); return true
  }).map((a) => ({ id: a.id, label: a.label, title: a.title ?? null, disabled: !!a.disabled }))
}

/** Run one of them, as a click on the page's .0 button would. `navigate` follows a link action. */
export function runPageAction(id, navigate) {
  const a = active?.get().actions.find((x) => x.id === id)
  if (!a || a.disabled) return false
  const { onClick, to } = a.latest?.current ?? {}
  onClick?.()
  if (to) navigate?.(to)
  return true
}

/** The plain text of a button's label, for the page button and the chooser. */
export function textOf(node) {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.props?.children)
}
