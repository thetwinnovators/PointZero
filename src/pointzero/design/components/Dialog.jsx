// src/pointzero/design/components/Dialog.jsx — a modal dialog: a titled white
// panel over a dimmed page. Escape, the Close button or a click on the dimmed
// page closes it; focus moves into it when it opens, stays inside it while
// it is open (Tab wraps), and returns to what opened it. It is rendered on
// document.body, so a transformed ancestor (the page's entrance animation)
// cannot trap it inside the page.

import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { PageAgentContext } from './pageAgent.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * `pzId` names the dialog. `close` is its Close button, made by the caller so
 * the button carries the caller's own anchor (an X icon button calling onClose).
 * `toolbar` sits under the title and stays put while the content scrolls, for
 * a search or filters that work on the whole list (user, 2026-12-09).
 * `side` is a column left of the content that also stays put, for a
 * SectionNav on a long list; it is hidden on narrow screens.
 */
export function Dialog({ open, title, description, onClose, pzId, close, width = 'max-w-[560px]', surface = 'bg-page', footer = null, toolbar = null, side = null, sideWidth = 'w-60', sideClass = '', height = '', headerClass = '', children }) {
  const box = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return undefined
    const back = document.activeElement
    box.current?.focus()
    return () => { if (back && typeof back.focus === 'function') back.focus() }
  }, [open])
  if (!open) return null

  function keys(e) {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return }
    if (e.key !== 'Tab') return
    const items = [...box.current.querySelectorAll(FOCUSABLE)]
    if (!items.length) return
    const first = items[0], last = items[items.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  return createPortal(
    <PageAgentContext.Provider value={null}>
    <div data-pz-id="dialog.backdrop" className="fixed inset-0 z-[90] flex items-center justify-center bg-ink/60 px-4 py-8" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={`${id}-h`} aria-describedby={description ? `${id}-d` : undefined} data-pz-id={pzId} tabIndex={-1} onKeyDown={keys}
        className={`flex max-h-full w-full ${width} ${height} flex-col overflow-hidden rounded-modal border border-line ${surface} shadow-raised outline-none`}>
        <header className={`flex items-start gap-3 px-6 pb-3 pt-5 ${headerClass}`}>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 id={`${id}-h`} className="text-h3 text-heading">{title}</h2>
            {description && <p id={`${id}-d`} className="text-caption font-normal text-ink-soft">{description}</p>}
          </div>
          {close}
        </header>
        {toolbar && <div className="shrink-0 px-6 pb-3">{toolbar}</div>}
        {side ? (
          <div className="flex min-h-0 flex-1">
            <div className={`hidden ${sideWidth} shrink-0 overflow-y-auto pb-6 pl-3 pt-2 md:block ${sideClass}`}>{side}</div>
            <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-y-auto px-6 pb-6 pt-2 md:pl-3">{children}</div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-6 pb-6 pt-2">{children}</div>
        )}
        {/* A bar under the scrolling content, for the dialog's own buttons (user, 2026-12-06). */}
        {footer && <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-page px-6 py-3">{footer}</footer>}
      </div>
    </div>
    </PageAgentContext.Provider>,
    document.body,
  )
}
