// src/lib/flowAI/glow.js
//
// Putting a blue outline round the thing somebody was looking for.
//
// ── Why it waits ─────────────────────────────────────────────────────────────
//
// Navigation is a React render away, and the rail entry for a route somebody
// has never visited may not be mounted when the event fires. So this retries
// briefly rather than looking once and giving up — and gives up eventually
// rather than polling for ever, because an element that has not appeared in a
// second is not going to.

const ATTEMPT_MS = 60
const GIVE_UP_AFTER_MS = 1500
/** Slightly longer than the animation, so nothing is left looking different
 *  from the rest of the rail. */
const REMOVE_AFTER_MS = 3200

// Applied as inline style rather than a class.
//
// The rail entry is a NavLink whose className is a function of isActive, so
// arriving at the route re-renders it and React writes the class list back —
// taking any class added here with it. That is exactly the moment the glow is
// wanted, so it never survived to be seen. React is not setting `style` on
// these elements, so inline properties stay put.
const GLOW_STYLE = {
  animation: 'fm-locate-glow 2.8s ease-out 1 both',
  outline: '2px solid rgba(59,130,246,0)',
  outlineOffset: '2px',
  borderRadius: '8px',
}

const REDUCED_STYLE = {
  outline: '2px solid rgba(96,165,250,0.9)',
  outlineOffset: '2px',
  borderRadius: '8px',
  boxShadow: '0 0 10px 3px rgba(59,130,246,0.35)',
}

function prefersReducedMotion() {
  try {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  } catch { return false }
}

/** The left rail entry for a route. The rail already tags every entry. */
export function railSelector(route) {
  return `[data-fm-entity="nav-link"][data-fm-entity-id="${CSS.escape(route)}"]`
}

/**
 * Find the element for `route` and glow it.
 *
 * Returns a function that cancels the search, for a caller that navigates
 * somewhere else before it lands.
 */
export function glowRoute(route, opts = {}) {
  if (typeof document === 'undefined' || !route) return () => {}

  const selector = opts.selector || railSelector(route)
  const started = Date.now()
  let timer = null
  let cancelled = false

  const attempt = () => {
    if (cancelled) return
    const el = document.querySelector(selector)
    if (el) {
      const style = prefersReducedMotion() ? REDUCED_STYLE : GLOW_STYLE
      // Cleared and reapplied, so asking twice runs the animation again rather
      // than doing nothing because the properties are already set.
      for (const k of Object.keys(GLOW_STYLE)) el.style.removeProperty(k)
      void el.offsetWidth
      Object.assign(el.style, style)
      try {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      } catch { /* older engines: being outlined is still better than nothing */ }
      setTimeout(() => {
        for (const k of Object.keys({ ...GLOW_STYLE, ...REDUCED_STYLE })) {
          el.style.removeProperty(k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))
        }
      }, REMOVE_AFTER_MS)
      return
    }
    if (Date.now() - started > GIVE_UP_AFTER_MS) return
    timer = setTimeout(attempt, ATTEMPT_MS)
  }

  attempt()
  return () => { cancelled = true; if (timer) clearTimeout(timer) }
}
