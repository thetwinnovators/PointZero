// src/pointzero/ui/BackToTop.jsx — Back to top on every page (user, 2026-12-11:
// "add back to top buttons on all of the pages"). The library's Back to top
// component (catalog: actions, back-to-top), shared from the app shell.
//
// It appears after one screen of scrolling, bottom right of the page column:
// clear of the .0 panel beside the page, above the footer, and above a
// sticky action bar while one is floating. Choosing it scrolls to the top
// (a jump with reduced motion) and puts focus on the page heading.
// Home stays as it is (frozen) and the print views have no use for it.

import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { ArrowUp } from 'lucide-react'
import Button from '../design/components/Button.jsx'
import { focusQuietly } from './arrival.js'

const GAP_PHONE = 16, GAP_DESKTOP = 32

/** Where the button sits: inside the page column, over the footer and any floating action bar. */
function place() {
  const main = document.getElementById('main')
  const gap = window.innerWidth >= 768 ? GAP_DESKTOP : GAP_PHONE
  const right = main ? Math.max(0, window.innerWidth - main.getBoundingClientRect().right) : 0
  const footer = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pz-footer-h')) || 0
  // A floating action bar (StickyActionBar sets data-stuck) owns the bottom edge: sit above it.
  let bar = 0
  for (const el of document.querySelectorAll('#main [data-stuck]')) {
    const r = el.getBoundingClientRect()
    if (r.height && r.bottom > window.innerHeight - footer - 2 && r.top < window.innerHeight) bar = Math.max(bar, r.height)
  }
  return { right: right + gap, bottom: footer + bar + gap }
}

export default function BackToTop() {
  const { pathname } = useLocation()
  const off = pathname === '/' || /\/print\//.test(pathname)
  const [pos, setPos] = useState(null)

  useEffect(() => {
    if (off) return undefined
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setPos(window.scrollY > window.innerHeight ? place() : null))
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    const main = document.getElementById('main')
    const ro = typeof ResizeObserver === 'function' && main ? new ResizeObserver(update) : null
    ro?.observe(main)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      ro?.disconnect()
    }
  }, [off, pathname])

  if (off || !pos) return null
  const go = () => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
    focusQuietly(document.querySelector('#main h1'))
  }
  return (
    <div className="fixed z-[20] print:hidden" style={{ right: pos.right, bottom: pos.bottom }}>
      <Button pzId="shell.top" variant="secondary" size="inner" icon={ArrowUp} onClick={go} className="shadow-card">Back to top</Button>
    </div>
  )
}
