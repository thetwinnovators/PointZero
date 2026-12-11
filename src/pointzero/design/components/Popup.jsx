// src/pointzero/design/components/Popup.jsx — a small panel anchored to a button
// (component library, 2026-12-09). Replaces the hand-built panels (Report,
// Outputs, Analysis, Open assumptions, the source and account menus' frames).
//
// Non-modal: the page stays usable. It opens below its trigger (put both in a
// `relative` wrapper, the popup right after the trigger in the DOM, so it is
// next in reading and tab order). On open, focus moves to its first control;
// Esc closes it and returns focus to the trigger; a click outside closes it
// and leaves focus where you clicked; tabbing out of it closes it. The
// trigger carries aria-expanded and aria-controls.
//
// PopupTip is a first-run hint built from it: tinted, a title, one or two
// lines and Dismiss. It does not take focus, since it appears on its own.

import { useEffect, useId, useRef } from 'react'
import Button from './Button.jsx'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

const PLACE = {
  'bottom-start': 'left-0 top-full mt-2',
  'bottom-end': 'right-0 top-full mt-2',
  'top-start': 'left-0 bottom-full mb-2',
}

/**
 * `anchorRef` is the trigger. `label` (or `labelledBy`) names the popup.
 * `onClose(why)`: 'escape', 'away' or 'tab'.
 */
export function Popup({ pzId, id, open, onClose, anchorRef, label, labelledBy, placement = 'bottom-start', takeFocus = true, className = 'w-80 border-line bg-page', children }) {
  const box = useRef(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose })

  useEffect(() => {
    if (!open) return undefined
    if (takeFocus) (box.current?.querySelector(FOCUSABLE) ?? box.current)?.focus()
    const inside = (el) => box.current?.contains(el) || anchorRef?.current?.contains(el)
    const away = (e) => { if (!inside(e.target)) closeRef.current('away') }
    const key = (e) => {
      if (e.key !== 'Escape') return
      const hadFocus = inside(document.activeElement)
      closeRef.current('escape')
      if (hadFocus) anchorRef?.current?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [open, takeFocus, anchorRef])

  if (!open) return null
  const leave = (e) => {
    const next = e.relatedTarget
    if (next && !box.current?.contains(next) && !anchorRef?.current?.contains(next)) onClose('tab')
  }
  return (
    <div ref={box} id={id} role="dialog" aria-label={labelledBy ? undefined : label} aria-labelledby={labelledBy} data-pz-id={pzId} tabIndex={-1} onBlur={leave}
      className={`absolute ${PLACE[placement] ?? PLACE['bottom-start']} flex max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-md border p-4 text-ink shadow-pop outline-none ${className}`}
      style={{ zIndex: 'var(--z-popover)' }}>
      {children}
    </div>
  )
}

/**
 * A first-run hint beside the control it explains. `step` and `steps` show
 * "Tip 1 of 3" with a Next tip button (`onNext`); Dismiss closes it for good.
 */
export function PopupTip({ pzId, open, onClose, anchorRef, title, step = null, steps = null, onNext = null, placement = 'bottom-start', children }) {
  const hid = useId()
  const up = placement.startsWith('top')
  const right = placement.endsWith('end')
  return (
    <Popup pzId={pzId} open={open} onClose={onClose} anchorRef={anchorRef} labelledBy={`${hid}-h`} placement={placement} takeFocus={false}
      className="w-72 border-primary-soft bg-primary-tint">
      <span aria-hidden="true" className={`absolute h-3 w-3 rotate-45 border-primary-soft bg-primary-tint ${up ? '-bottom-1.5 border-b border-r' : '-top-1.5 border-l border-t'} ${right ? 'right-5' : 'left-5'}`} />
      <p id={`${hid}-h`} className="text-label text-heading">{title}</p>
      <div className="text-caption font-normal text-ink">{children}</div>
      <div className="flex flex-wrap items-center gap-2">
        {steps && <span className="mr-auto text-caption font-normal text-ink-soft">Tip {step} of {steps}</span>}
        {onNext && <Button pzId={pzId} data-pz-entity-id="tip-next" variant="secondary" size="sm" onClick={onNext}>Next tip</Button>}
        <Button pzId={pzId} data-pz-entity-id="tip-dismiss" variant={onNext ? 'tertiary' : 'secondary'} size="sm" onClick={() => { onClose('dismiss'); anchorRef?.current?.focus() }}>Dismiss</Button>
      </div>
    </Popup>
  )
}
