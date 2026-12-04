// src/pointzero/views/copilot/HumanCursor.jsx — the Copilot cursor: it fades
// out of the Copilot logo, then glides to each target on a steady arc
// (cursorMotion.js), so you can follow where it goes and learn the way there.
// Used by Do it for me (ControlLayer); decorative, never takes clicks.

import { useEffect, useRef, useState } from 'react'
import { humanPath, moveDuration, bendFor, logoPoint } from './cursorMotion.js'

const frame = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(Date.now()), 16))
const cancelFrame = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id))

/**
 * target: { x, y } to glide to. maxMs: the longest a move may take (0: jump,
 * for reduced motion or instant speed). ripple: a counter; each increase
 * shows a click. caption: what it is doing, under the label.
 */
export default function HumanCursor({ target, maxMs, ripple = 0, caption = '', label = 'Agent .0' }) {
  const at = useRef(null)            // where the cursor is now
  const [pos, setPos] = useState(null)
  const [born, setBorn] = useState(true)

  useEffect(() => {
    if (!target) return undefined
    // The first move starts at the Copilot logo; later ones where it is.
    const from = at.current ?? logoPoint() ?? target
    const path = humanPath(from, target, bendFor(from, target))
    const ms = moveDuration(Math.hypot(target.x - from.x, target.y - from.y), maxMs)
    let start = null
    let id = 0
    const tick = (now) => {
      if (start === null) start = now
      const t = ms ? Math.min(1, (now - start) / ms) : 1
      const p = path(t)
      at.current = p
      setPos(p)
      if (t < 1) id = frame(tick)
      else setBorn(false)
    }
    id = frame(tick)
    return () => cancelFrame(id)
  }, [target?.x, target?.y, maxMs]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!pos) return null
  return (
    <div className="absolute left-0 top-0" style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }} data-testid="copilot-cursor">
      <div className={born ? 'pz-cursor-born' : ''}>
        <svg width="22" height="26" viewBox="0 0 22 26" aria-hidden="true" className="fill-copilot stroke-page drop-shadow-sm" strokeWidth="2" strokeLinejoin="round">
          <path d="M2 2 L2 21 L7.5 16 L11 24 L14.5 22.5 L11 14.5 L18.5 14.5 Z" />
        </svg>
        {ripple > 0 && <span key={ripple} aria-hidden="true" className="pz-ripple absolute left-0.5 top-0.5 h-8 w-8 rounded-md border-2 border-copilot" />}
        <span className="absolute left-5 top-5 whitespace-nowrap rounded-xs bg-copilot px-1.5 py-0.5 text-caption text-page">{label}</span>
      </div>
      {caption && <span className="absolute left-5 top-11 w-max max-w-[280px] rounded-xs border border-line bg-page px-2 py-1 text-caption font-normal text-ink-soft shadow-pop transition-opacity duration-300">{caption}</span>}
    </div>
  )
}
