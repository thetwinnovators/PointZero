// src/pointzero/ui/StickyActionBar.jsx — the actions at the end of a long
// form (user, 2026-12-03). While the form scrolls under it, it is a solid,
// light bar across the full width of the page column, just above the
// footer, so it stands out from the glass panels. At the end of the form it
// settles into place as a glass panel, like the sections above it.
//
// A marker after the bar tells the two apart: off screen (below the
// footer) means the bar is floating; on screen means it has settled.

import { useEffect, useRef, useState } from 'react'

const footerHeight = () =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pz-footer-h')) || 45

export default function StickyActionBar({ children, full = false }) {
  const bar = useRef(null)
  const end = useRef(null)
  const [stuck, setStuck] = useState(false)
  const [edge, setEdge] = useState({ l: 0, r: 0 })

  // Floating or settled.
  useEffect(() => {
    const el = end.current
    if (!el || typeof IntersectionObserver !== 'function') return undefined
    const io = new IntersectionObserver(([e]) => {
      const bottom = e.rootBounds?.bottom ?? window.innerHeight
      setStuck(!e.isIntersecting && e.boundingClientRect.top >= bottom - 1)
    }, { rootMargin: `0px 0px -${footerHeight()}px 0px` })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // How far the page column (main) reaches past the form on each side, so
  // the floating bar can span it while its buttons stay lined up with the form.
  // In a project the column is the work area beside the phase rail
  // (`data-pz-bar-span`), so the bar does not run under the rail.
  const span = () => (full ? null : bar.current?.closest('[data-pz-bar-span]')) ?? document.getElementById('main')
  useEffect(() => {
    const measure = () => {
      const col = bar.current?.parentElement
      const main = span()
      if (!col || !main) return
      // The column's content box: the bar sits inside its padding.
      const c = col.getBoundingClientRect(), m = main.getBoundingClientRect(), cs = getComputedStyle(col)
      const left = c.left + (parseFloat(cs.paddingLeft) || 0), right = c.right - (parseFloat(cs.paddingRight) || 0)
      setEdge({ l: Math.max(0, Math.round(left - m.left)), r: Math.max(0, Math.round(m.right - right)) })
    }
    measure()
    window.addEventListener('resize', measure)
    const main = span()
    const ro = typeof ResizeObserver === 'function' && main ? new ResizeObserver(measure) : null
    ro?.observe(main)
    return () => { window.removeEventListener('resize', measure); ro?.disconnect() }
  }, [full]) // eslint-disable-line react-hooks/exhaustive-deps

  // Both states set the same properties, so the change morphs (user, 2026-12-03).
  const solid = stuck || full
  const l = solid ? edge.l : 0, r = solid ? edge.r : 0
  const wide = {
    marginLeft: -l, marginRight: -r,
    paddingLeft: `calc(${l}px + var(--bar-x))`, paddingRight: `calc(${r}px + var(--bar-x))`,
  }

  return (
    <>
      <div
        ref={bar}
        data-stuck={solid || undefined}
        style={wide}
        className={`sticky bottom-[var(--pz-footer-h,45px)] z-10 ${full ? 'mt-auto' : ''} flex flex-col gap-1 py-2 [--bar-x:1.25rem] md:[--bar-x:1.75rem] transition-[margin,padding,background-color,box-shadow,border-color,backdrop-filter] duration-300 ease-out-soft motion-reduce:transition-none ${
          solid ? 'border border-transparent border-t-line bg-page shadow-bar' : 'pz-glass rounded-none'}`}
      >
        {children}
      </div>
      <span ref={end} aria-hidden="true" className="-mt-5 block h-px" />
    </>
  )
}
