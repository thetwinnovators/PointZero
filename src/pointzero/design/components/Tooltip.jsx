// src/pointzero/design/components/Tooltip.jsx — a short label for an icon-only
// button (component library, 2026-12-09; approved: icon-only buttons only).
//
// WAI-ARIA tooltip pattern: it shows on hover and on keyboard focus, stays
// while the pointer is over the button or the tooltip, and Esc hides it.
// The button keeps its own aria-label (its name); the tooltip is linked with
// aria-describedby, so put the same words in it, plus a shortcut if there is
// one: "Settings (G then S)". Never put anything only here that the person
// needs to do the task.

import { cloneElement, useEffect, useId, useState } from 'react'

const PLACE = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  'bottom-end': 'top-full right-0 mt-2',
}

/** `children` is one icon-only button; `text` is what the tooltip says. */
export function Tooltip({ text, placement = 'top', forceOpen = false, children }) {
  const id = useId()
  const [show, setShow] = useState(false)
  const shown = forceOpen || show

  useEffect(() => {
    if (!show) return undefined
    const key = (e) => { if (e.key === 'Escape') setShow(false) }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [show])

  return (
    <span className="relative inline-flex" onMouseEnter={() => setShow(true)} onMouseLeave={() => setShow(false)} onFocus={() => setShow(true)} onBlur={() => setShow(false)}>
      {cloneElement(children, { 'aria-describedby': id })}
      <span role="tooltip" id={id} hidden={!shown}
        className={`absolute ${PLACE[placement] ?? PLACE.top} w-max max-w-60 rounded-sm bg-bar px-2.5 py-1.5 text-caption font-normal text-page shadow-pop`}
        style={{ zIndex: 'var(--z-popover)' }}>
        {text}
      </span>
    </span>
  )
}
