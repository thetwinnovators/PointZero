// src/agent-watch/landscape/Modal.jsx
//
// The shell every detail dialog on the landscape sits in.
//
// These were side panels — fixed to the right edge at 430px, against a scene
// that uses the full width. That put the longest content on the page (agent
// names, run summaries, the sentence explaining why something stopped) into
// the narrowest column on the page, which is backwards.
//
// ── Why this is one component and not a CSS class ───────────────────────────
//
// A side panel can be a class: you position it and you are done. A modal has
// behaviour — a scrim that dismisses, an Escape key, a click-outside that does
// not fire when you drag a text selection past the edge. Three files render
// dialogs here, and three copies of that behaviour would drift within a month;
// the first two would get the Escape key and the third would not, and nobody
// would notice until they were stuck in it.

// ── Why this renders through a portal ───────────────────────────────────────
//
// `.page-transition`, an ancestor of everything on this page, carries a
// transform. It is the identity matrix — the animation has finished — but any
// transform other than `none` makes an element the containing block for its
// `position: fixed` descendants. So a scrim with `inset: 0` rendered in place
// covers the content area and nothing else: measured live, 1646×1032 inside a
// 2142×1270 viewport, leaving the left rail and the header undimmed and still
// clickable. That is a dialog that only looks modal.
//
// A portal to document.body puts the scrim outside the transformed subtree, and
// `fixed` resolves against the viewport again.

import { useEffect } from 'react'
import { createPortal } from 'react-dom'

/**
 * How many modals are currently open, and what the page scrolled like before
 * the first one.
 *
 * A per-instance save/restore is the obvious implementation and it is wrong the
 * moment two modals overlap, even briefly: the second captures the `hidden` the
 * first had already set, and restores THAT when it closes. The page is then
 * left unscrollable with no modal on screen and nothing to explain it — caught
 * live, closing an agent dialog while a New Work dialog had been opened over it
 * left `body { overflow: hidden }` behind.
 *
 * Counting means only the first modal records the real value and only the last
 * one restores it.
 */
let openModals = 0
let scrollBefore = ''

export default function Modal({ label, onClose, children, width }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // The page behind must not scroll while a modal owns the screen.
  useEffect(() => {
    if (openModals === 0) {
      scrollBefore = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    openModals++
    return () => {
      openModals = Math.max(0, openModals - 1)
      if (openModals === 0) document.body.style.overflow = scrollBefore
    }
  }, [])

  return createPortal((
    <div
      className="landscape-scrim"
      // mousedown on the scrim ITSELF, not anywhere that bubbles to it. A plain
      // onClick closes the dialog when a text selection started inside it and
      // finished outside — you lose the thing you were reading by reading it.
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}
    >
      <div
        className="landscape-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={width ? { width: `min(${width}, 100%)` } : undefined}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  ), document.body)
}
