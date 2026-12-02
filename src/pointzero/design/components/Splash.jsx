// src/pointzero/design/components/Splash.jsx — the load sequence before the
// first screen (user, 2026-12-02): the PointZero logo builds itself, then the
// splash lifts away to show the page that loaded underneath it.
//
//   0.00 s  the teal point blinks three times on the baseline (user, 2026-12-02)
//   1.25 s  the zero draws its outline, then fills
//   1.95 s  the wordmark rises in, letter by letter
//   2.70 s  a thin light outline wipes across the finished logo, left to
//           right, and the logo settles into a soft teal glow (user, 2026-12-02)
//   3.60 s  the splash fades and lifts away (360 ms)
//
// Every time the landing page (/) is loaded or refreshed (user, 2026-12-02);
// not when another page is opened directly, not when moving around inside
// the app, and not in tests or under automation. With reduced motion the logo
// shows still for a moment and the splash simply goes. Palette colours only;
// the timings live in base.css (.pz-splash*).

import { useEffect, useLayoutEffect, useState } from 'react'
import { ZERO, WORDMARK, LOCKUP_WIDTH } from './logoPaths.js'

const HOLD_MS = 3600       // the sequence and the gleam, before the splash leaves
const LETTERS_AT = 1950    // ms: when the wordmark starts
const LEAVE_MS = 360

function shouldShow() {
  if (typeof window === 'undefined' || import.meta.env?.MODE === 'test' || navigator.webdriver) return false
  return window.location.pathname === '/'
}

export default function Splash() {
  const [phase, setPhase] = useState(() => (shouldShow() ? 'show' : 'gone'))   // show → leave → gone
  // While the splash is up, the page's own entrance animations wait
  // (base.css, html[data-pz-splash]); they play as it lifts away.
  useLayoutEffect(() => {
    const root = document.documentElement
    if (phase === 'show') root.dataset.pzSplash = ''
    else delete root.dataset.pzSplash
    return () => { delete root.dataset.pzSplash }
  }, [phase])
  useEffect(() => {
    if (phase !== 'show') return undefined
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const t1 = setTimeout(() => setPhase('leave'), still ? 400 : HOLD_MS)
    return () => clearTimeout(t1)
  }, [phase])
  useEffect(() => {
    if (phase !== 'leave') return undefined
    const t2 = setTimeout(() => setPhase('gone'), LEAVE_MS)
    return () => clearTimeout(t2)
  }, [phase])
  if (phase === 'gone') return null

  return (
    <div className={`pz-splash fixed inset-0 z-[100] flex items-center justify-center bg-canvas ${phase === 'leave' ? 'pz-splash-leave pointer-events-none' : ''}`}
      role="status" aria-label="Loading PointZero">
      {/* Bigger (user, 2026-12-02): 560 px wide, at most 80% of a narrow screen. */}
      <svg viewBox={`0 0 ${LOCKUP_WIDTH} 64`} width="560" height={Math.round((560 * 64) / LOCKUP_WIDTH)} aria-hidden="true" focusable="false" className="pz-splash-logo h-auto max-w-[80vw] overflow-visible">
        <rect x="2" y="42" width="14" height="14" rx="1.5" className="pz-splash-point fill-primary" />
        <path d={ZERO} fillRule="evenodd" pathLength="1" className="pz-splash-zero fill-ink stroke-ink" />
        <g className="fill-ink">
          {WORDMARK.map((d, i) => <path key={d} d={d} className="pz-splash-letter" style={{ animationDelay: `${LETTERS_AT + i * 45}ms` }} />)}
        </g>
        {/* The gleam (user, 2026-12-02): a thin bright outline of every shape,
            revealed by a soft band that wipes once across the logo, left to right. */}
        <defs>
          <mask id="pz-splash-wipe" maskUnits="userSpaceOnUse" x="-40" y="-20" width={LOCKUP_WIDTH + 80} height="104">
            {/* Inside the mask: Chrome does not paint a gradient referenced from outside it here. */}
            <linearGradient id="pz-splash-shine" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" className="pz-splash-shine-edge" />
              <stop offset="0.35" className="pz-splash-shine-core" />
              <stop offset="0.65" className="pz-splash-shine-core" />
              <stop offset="1" className="pz-splash-shine-edge" />
            </linearGradient>
            <g className="pz-splash-gleam" style={{ '--pz-wipe-to': `${LOCKUP_WIDTH + 40}px` }}>
              <rect x="-24" y="-12" width="24" height="88" fill="url(#pz-splash-shine)" transform="skewX(-18)" />
            </g>
          </mask>
        </defs>
        <g className="pz-splash-outline" mask="url(#pz-splash-wipe)">
          <rect x="2" y="42" width="14" height="14" rx="1.5" />
          <path d={ZERO} />
          {WORDMARK.map((d) => <path key={d} d={d} />)}
        </g>
      </svg>
    </div>
  )
}
