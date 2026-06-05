// src/components/moneyFlow/v2/InfoTip.jsx
//
// Small "ⓘ" affordance that reveals a contextual tooltip on hover / focus.
// The tooltip is rendered through a portal to <body> with fixed positioning so
// it is never clipped by an ancestor's `overflow-hidden` (e.g. MoneyCard) — the
// same escape hatch the Dropdown primitive uses. Closes on scroll / resize so a
// stale bubble never floats over the page.

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Info } from 'lucide-react'

export default function InfoTip({ children, label = 'More info', size = 13, className = '' }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const id = `infotip-${useId().replace(/:/g, '')}`

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (r) setPos({ left: r.left + r.width / 2, top: r.bottom + 8 })
  }
  const show = () => {
    place()
    setOpen(true)
  }
  const hide = () => setOpen(false)

  useEffect(() => {
    if (!open) return undefined
    const onMove = () => hide()
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [open])

  return (
    <span className={`relative inline-flex ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[rgba(255,255,255,0.3)] transition-colors hover:text-[#5eead4] focus:text-[#5eead4] focus:outline-none focus-visible:ring-1 focus-visible:ring-[rgba(45,212,191,0.5)]"
      >
        <Info size={size} aria-hidden="true" />
      </button>
      {open && pos
        ? createPortal(
            <div
              id={id}
              role="tooltip"
              style={{ position: 'fixed', left: `${pos.left}px`, top: `${pos.top}px`, transform: 'translateX(-50%)', zIndex: 70, maxWidth: '264px' }}
              className="pointer-events-none rounded-lg border border-[rgba(255,255,255,0.12)] bg-[rgba(11,14,22,0.98)] px-3 py-2 text-xs leading-relaxed text-[rgba(255,255,255,0.82)] shadow-[0_8px_28px_rgba(0,0,0,0.5)]"
            >
              {children}
            </div>,
            document.body,
          )
        : null}
    </span>
  )
}
