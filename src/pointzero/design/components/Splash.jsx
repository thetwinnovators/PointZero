// src/pointzero/design/components/Splash.jsx — the load sequence before the
// first screen (user, 2026-12-02): the PointZero logo builds itself, then the
// splash lifts away to show the page that loaded underneath it.
//
//   0.00 s  the teal point drops onto the baseline
//   0.25 s  the zero draws its outline, then fills
//   0.95 s  the wordmark rises in, letter by letter
//   1.70 s  the splash fades and lifts away (360 ms)
//
// Once per browser session, so moving around the app never replays it; not
// on print pages, in tests or under automation. With reduced motion the logo
// shows still for a moment and the splash simply goes. Palette colours only;
// the timings live in base.css (.pz-splash*).

import { useEffect, useState } from 'react'
import { ZERO, WORDMARK, LOCKUP_WIDTH } from './logoPaths.js'

const KEY = 'pz.splash.seen'
const HOLD_MS = 1700       // the sequence, before the splash leaves
const LEAVE_MS = 360

function shouldShow() {
  if (typeof window === 'undefined' || import.meta.env?.MODE === 'test' || navigator.webdriver) return false
  if (/\/print\//.test(window.location.pathname)) return false
  try { return !window.sessionStorage.getItem(KEY) } catch { return true }
}

export default function Splash() {
  const [phase, setPhase] = useState(() => (shouldShow() ? 'show' : 'gone'))   // show → leave → gone
  useEffect(() => {
    if (phase !== 'show') return undefined
    try { window.sessionStorage.setItem(KEY, '1') } catch { /* shown again next time; harmless */ }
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
    <div className={`pz-splash fixed inset-0 z-[100] flex items-center justify-center bg-subtle ${phase === 'leave' ? 'pz-splash-leave pointer-events-none' : ''}`}
      role="status" aria-label="Loading PointZero">
      <svg viewBox={`0 0 ${LOCKUP_WIDTH} 64`} width="320" height={Math.round((320 * 64) / LOCKUP_WIDTH)} aria-hidden="true" focusable="false" className="max-w-[80vw] overflow-visible">
        <rect x="4" y="46" width="10" height="10" rx="1" className="pz-splash-point fill-primary" />
        <path d={ZERO} fillRule="evenodd" pathLength="1" className="pz-splash-zero fill-ink stroke-ink" />
        <g className="fill-ink">
          {WORDMARK.map((d, i) => <path key={d} d={d} className="pz-splash-letter" style={{ animationDelay: `${950 + i * 45}ms` }} />)}
        </g>
      </svg>
    </div>
  )
}
