// Reduced motion, for a scene whose motion is SMIL.
//
// The landscape animates with <animate> and <animateMotion>, which are on the
// SVG timeline, not the CSS one — a `prefers-reduced-motion` media block cannot
// stop them, whatever it says about `animation: none`. The SVG timeline has its
// own control, and this is it.
//
// Pausing at t=0 leaves every animated attribute at its declared starting value,
// so a paused scene is the scene's own resting state rather than an arbitrary
// frozen frame.

import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia(QUERY).matches,
  )

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(QUERY)
    const onChange = (e) => setReduced(e.matches)
    // addListener is the pre-2021 spelling; some embedded webviews still only
    // have that one, and a page that throws here would take the scene with it.
    if (mq.addEventListener) mq.addEventListener('change', onChange)
    else if (mq.addListener) mq.addListener(onChange)
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange)
      else if (mq.removeListener) mq.removeListener(onChange)
    }
  }, [])

  return reduced
}

/**
 * Hold an <svg> element's animation timeline still while the user prefers
 * reduced motion. SMIL added to a paused document stays paused, so this keeps
 * holding as the scene re-renders with new runtime state.
 */
export function usePausedSvgTimeline(ref, paused, deps = []) {
  useEffect(() => {
    const svg = ref.current
    // pauseAnimations exists only where SMIL does. Without it there is nothing
    // running to stop, so there is nothing to fall back to.
    if (!svg || typeof svg.pauseAnimations !== 'function') return
    if (paused) svg.pauseAnimations()
    else svg.unpauseAnimations()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, ...deps])
}
