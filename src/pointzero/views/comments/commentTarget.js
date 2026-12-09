// src/pointzero/views/comments/commentTarget.js — what a comment is about:
// the control under the pointer, its name, a quote of what it says, and
// finding it on screen again for the pins.

import { PHASE_LABELS } from '../../core/sprintFlow.js'
import { manifest } from '../../manifest/index.js'

export const OURS = '[data-pz-comment-ui], [data-pz-guide], [data-pz-id="copilot.panel"]'
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const css = (v) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(v) : String(v).replace(/"/g, '\\"'))

/** A thing that can carry a comment: a control with an id, in the page or an open dialog. */
export function commentable(node) {
  const el = node?.closest?.('[data-pz-id]')
  if (!el || el.closest(OURS)) return null
  if (!el.closest('main, [role="dialog"]')) return null
  return el
}

/** What a comment on this element is about, for the box, the tab and the pin. */
export function describe(el, host) {
  const anchor = el.dataset.pzId
  const c = manifest.components.find((x) => x.id === anchor || (x.aliases ?? []).includes(anchor))
  const own = clip(el.querySelector('h2, h3, h4, legend, label')?.textContent, 80)
  const label = c ? (own && own !== c.label ? `${c.label}: ${own}` : c.label) : own || anchor
  const field = el.matches('input, textarea, select') ? el : el.querySelector('textarea, input:not([type="checkbox"]):not([type="radio"])')
  const quote = clip(field?.value || el.innerText, 160)
  return { anchor, entity: el.dataset.pzEntityId ?? null, label: clip(label, 120), quote, where: PHASE_LABELS[host?.phase] ?? '' }
}

/** The element a thread is about, if it is on screen now (no side effects, unlike locate). */
export function onScreen(anchor, entity) {
  const top = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1) ?? null
  return [...document.querySelectorAll(`[data-pz-id="${css(anchor)}"]`)].find((e) => {
    if (e.closest(OURS) || (entity && e.dataset.pzEntityId !== entity)) return false
    if (top && !top.contains(e)) return false
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight
  }) ?? null
}
