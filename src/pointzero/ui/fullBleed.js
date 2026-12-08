// src/pointzero/ui/fullBleed.js — measures the page column for full-width
// blocks (base.css .pz-bleed; user, 2026-12-04). The workspace's outer element
// gets --pz-page-w, its width in px, kept current as the window or the Agent .0
// panel changes it. A CSS size container would do this without script, but it
// would also trap fixed-position overlays inside it (the file viewer in Define).

import { useEffect } from 'react'

export function usePageWidth(ref) {
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const set = () => el.style.setProperty('--pz-page-w', `${el.clientWidth}px`)
    set()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', set)
      return () => window.removeEventListener('resize', set)
    }
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
}
