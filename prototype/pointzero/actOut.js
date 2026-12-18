// prototype/pointzero/actOut.js — acting out a person on the page.
//
// The prototype has one viewer, so the other people in a project (a manager
// who signs, the viewer inviting teammates) are acted out (user, 2026-12-18):
// a cursor with a name moves to each control the app already has and uses it,
// as a person would. Nothing is set behind a form's back.

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const find = (sel) => document.querySelector(sel)

export async function waitFor(sel, ms = 15000, what = 'The page did not open.') {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const el = find(sel)
    if (el) return el
    await sleep(200)
  }
  throw new Error(what)
}

/** Set a field the way typing does, so the app sees the change. */
export function setNative(el, value) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value)
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
}

/** Type into a field a few characters at a time, so it reads as typing. */
export async function typeInto(el, text) {
  const step = Math.max(1, Math.ceil(text.length / 50))
  for (let n = step; n < text.length + step; n += step) { setNative(el, text.slice(0, n)); await sleep(25) }
}

/**
 * A person's cursor: a teammate's arrow and name tag (as in PresenceLayer.jsx).
 * `colour` 1 to 6, the app's presence colours (literal class names, so Tailwind finds them).
 */
const FILL = { 1: 'fill-presence-1', 2: 'fill-presence-2', 3: 'fill-presence-3', 4: 'fill-presence-4', 5: 'fill-presence-5', 6: 'fill-presence-6' }
const BG = { 1: 'bg-presence-1', 2: 'bg-presence-2', 3: 'bg-presence-3', 4: 'bg-presence-4', 5: 'bg-presence-5', 6: 'bg-presence-6' }
export function makeCursor(label, colour = 3) {
  const root = document.createElement('div')
  root.setAttribute('aria-hidden', 'true')
  root.className = 'pointer-events-none fixed left-0 top-0 z-[95] transition-transform duration-700 ease-out-soft motion-reduce:transition-none'
  root.innerHTML = `
    <svg width="22" height="26" viewBox="0 0 22 26" class="${FILL[colour]} stroke-page drop-shadow-sm" stroke-width="2" stroke-linejoin="round"><path d="M2 2 L2 21 L7.5 16 L11 24 L14.5 22.5 L11 14.5 L18.5 14.5 Z" /></svg>
    <span class="absolute left-5 top-5 inline-flex items-center whitespace-nowrap rounded-xs ${BG[colour]} px-1.5 py-0.5 text-caption font-semibold text-page"></span>`
  root.querySelector('span').textContent = label
  root.style.transform = `translate(${window.innerWidth - 160}px, ${window.innerHeight - 80}px)`
  document.body.appendChild(root)
  return {
    async to(el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      await sleep(450)
      const r = el.getBoundingClientRect()
      root.style.transform = `translate(${Math.round(r.left + Math.min(24, r.width / 2))}px, ${Math.round(r.top + r.height / 2)}px)`
      await sleep(800)
    },
    remove() { root.remove() },
  }
}
