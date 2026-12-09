// src/pointzero/design/components/SkipLink.jsx — "Skip to content" (component library, 2026-12-09).
//
// The first thing in the tab order: hidden until it has keyboard focus, then
// shown at the top left of its positioned container. Enter moves focus to the
// target (made focusable with tabindex -1 if it is not) and scrolls to it, so
// the next Tab continues from there. The app shell has its own, the same look,
// in PointZeroApp.jsx (target #main).

export function SkipLink({ pzId, target = 'main', className = '', children = 'Skip to content', ...rest }) {
  const go = (e) => {
    const el = document.getElementById(target)
    if (!el) return
    e.preventDefault()
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1')
    el.focus({ preventScroll: true })
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' })
  }
  return (
    <a href={`#${target}`} data-pz-id={pzId} onClick={go}
      {...rest} className={`sr-only font-semibold focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-page focus:px-3 focus:py-2 focus:text-primary focus:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${className}`}>
      {children}
    </a>
  )
}
