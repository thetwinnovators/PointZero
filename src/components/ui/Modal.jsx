import { useEffect, useRef, useId } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

const SIZE_CLASSES = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-3xl',
  full: 'max-w-full',
}

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

export function Modal({ open, onClose, title, size = 'md', footer, children }) {
  const containerRef = useRef(null)
  const previousFocusRef = useRef(null)
  const headingId = useId()

  // Body scroll lock
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [open])

  // Esc to close (safety-net window listener)
  useEffect(() => {
    if (!open) return
    function onKey(e) {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Focus trap: save previous focus, move focus into modal on open
  useEffect(() => {
    if (!open) return

    previousFocusRef.current = document.activeElement

    // Defer so the portal has mounted
    const frameId = requestAnimationFrame(() => {
      if (!containerRef.current) return
      const first = containerRef.current.querySelector(FOCUSABLE)
      if (first) first.focus()
    })

    return () => {
      cancelAnimationFrame(frameId)
      // Restore focus on close
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus()
      }
    }
  }, [open])

  if (!open) return null

  const sizeClass = SIZE_CLASSES[size] ?? SIZE_CLASSES.md

  function handleKeyDown(e) {
    if (e.key === 'Escape') { onClose?.(); return }
    if (e.key !== 'Tab') return
    const focusable = Array.from(
      containerRef.current?.querySelectorAll(FOCUSABLE) ?? []
    ).filter(el => !el.disabled)
    if (!focusable.length) { e.preventDefault(); return }
    const first = focusable[0], last = focusable[focusable.length - 1]
    if (e.shiftKey) {
      if (document.activeElement === first) { e.preventDefault(); last.focus() }
    } else {
      if (document.activeElement === last) { e.preventDefault(); first.focus() }
    }
  }

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6"
    >
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? headingId : undefined}
        className={`glass-panel-strong relative w-full ${sizeClass} max-h-[80vh] overflow-y-auto rounded-xl border border-[color:var(--color-border-strong)] shadow-[0_16px_48px_rgba(0,0,0,0.5)]`}
      >
        {/* Top shimmer line matching ConfirmDialog aesthetic */}
        <div className="absolute top-0 left-[12%] right-[12%] h-px bg-gradient-to-r from-transparent via-white/40 to-transparent pointer-events-none z-10" />

        {/* Header */}
        <div className="px-6 py-5 flex items-center justify-between gap-3">
          {title && (
            <h2
              id={headingId}
              className="text-base font-semibold text-[color:var(--color-text-primary)]"
            >
              {title}
            </h2>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex-shrink-0 p-1.5 rounded-md text-white/50 hover:text-white/80 hover:bg-white/8 transition-colors focus-visible:ring-2 focus-visible:ring-[color:var(--color-accent-primary)] focus-visible:ring-offset-1 focus-visible:outline-none"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className={`px-6 pt-5 ${footer ? 'pb-2' : 'pb-5'}`}>
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="px-6 pb-5 mt-4 pt-4 border-t border-[color:var(--color-border-faint)] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}

export default Modal
