// src/pointzero/views/sprint/reveal.js — bring a control into view, even when it
// sits on a sub-tab that is not open: PhaseParts opens the sub-tab on
// 'pz:reveal', then the page scrolls to it.

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Open the sub-tab `el` is in, then scroll to it. */
export function revealAndScroll(el, { block = 'start' } = {}) {
  if (!el) return
  el.dispatchEvent(new CustomEvent('pz:reveal', { bubbles: true }))
  setTimeout(() => el.scrollIntoView?.({ behavior: reduced() ? 'auto' : 'smooth', block }), 60)
}

/** The same, by element id, once it is on the page (it may be rendering). */
export function revealById(id, { tries = 20 } = {}) {
  let n = 0
  const look = () => {
    const el = document.getElementById(id)
    if (el) { revealAndScroll(el); return }
    if (n++ < tries) setTimeout(look, 100)
  }
  setTimeout(look, 50)
}

/** Ask the header's Analysis menu to open (an empty result offers it). */
export const OPEN_ANALYSIS_EVENT = 'pz:open-analysis'
export const openAnalysis = () => window.dispatchEvent(new CustomEvent(OPEN_ANALYSIS_EVENT))
