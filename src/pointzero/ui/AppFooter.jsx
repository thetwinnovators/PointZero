// src/pointzero/ui/AppFooter.jsx — the footer on every page (user,
// 2026-12-02): always in view, stuck to the bottom of the window on the
// palette's light neutral grey (user: neutral, not too dark), with the full logo. It sticks within the page column,
// so it never covers the Copilot panel. No links: every place is already one
// step away in the header, and the app has no duplicate links to one place.
// The slogan sits beside the logo. It says where the work lives and which app guide is loaded. Not on the
// print pages.

import { useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import { LogoLockup } from '../design/components/Logo.jsx'
import { version } from '../manifest/index.js'

/** The slogan beside the logo (user, 2026-12-02: add a slogan). */
export const SLOGAN = 'Start from zero. Leave with a plan.'

export default function AppFooter() {
  const { pathname } = useLocation()
  const ref = useRef(null)
  // Its height, for bars that stick just above it (the start's actions, user 2026-12-03).
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver !== 'function') return undefined
    const set = () => document.documentElement.style.setProperty('--pz-footer-h', `${el.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => ro.disconnect()
  }, [pathname])
  if (pathname.includes('/print/')) return null
  return (
    <footer ref={ref} className="sticky bottom-0 z-20 border-t border-line bg-subtle text-ink print:hidden">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6 py-2.5 text-caption font-normal">
        <span className="inline-flex items-center gap-4">
          <LogoLockup height={24} brightDot /><span className="sr-only">PointZero</span>
          <span aria-hidden="true" className="h-4 w-px bg-ink-muted" />
          <span className="text-body font-semibold text-ink">{SLOGAN}</span>
        </span>
        <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>Your projects and settings stay on this computer.</span>
          <span>App guide <span className="pz-code">{version}</span></span>
        </span>
      </div>
    </footer>
  )
}
