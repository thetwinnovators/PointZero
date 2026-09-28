import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export default function DraggableModal({ children, title, onClose, initialPosition }) {
  const headingId = useId()
  const modalRef = useRef(null)
  const dragState = useRef(null)
  const [pos, setPos] = useState(initialPosition ?? null)   // null = center on mount

  // Center on mount
  useEffect(() => {
    if (pos !== null || !modalRef.current) return
    const rect = modalRef.current.getBoundingClientRect()
    setPos({
      x: (window.innerWidth  - rect.width)  / 2,
      y: (window.innerHeight - rect.height) / 2,
    })
  }, [pos])

  // Drag logic — only from .modal-drag-handle
  function handleMouseDown(e) {
    const handle = e.currentTarget.closest('.modal-drag-handle')
    if (!handle) return
    // Don't start drag on close button or interactive elements
    if (e.target.closest('button')) return
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPos: pos ?? { x: 0, y: 0 },
    }
    e.preventDefault()
  }

  useEffect(() => {
    function onMouseMove(e) {
      if (!dragState.current) return
      const dx = e.clientX - dragState.current.startX
      const dy = e.clientY - dragState.current.startY
      const raw = {
        x: dragState.current.startPos.x + dx,
        y: dragState.current.startPos.y + dy,
      }
      // Clamp to viewport
      const rect = modalRef.current?.getBoundingClientRect()
      const w = rect?.width  ?? 400
      const h = rect?.height ?? 300
      setPos({
        x: Math.max(0, Math.min(window.innerWidth  - w, raw.x)),
        y: Math.max(0, Math.min(window.innerHeight - h, raw.y)),
      })
    }
    function onMouseUp() { dragState.current = null }
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup',  onMouseUp)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup',  onMouseUp)
    }
  }, [])

  // ── Escape closes it ──────────────────────────────────────────────────────
  //
  // This carries role="dialog" and aria-modal="true", which tells assistive
  // technology that everything behind it is unavailable — and the only way out
  // was clicking the overlay. A keyboard user who opened it was held there.
  //
  // Escape is the convention every other modal in this app already follows; it
  // was simply missing here.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const style = pos
    ? { position: 'fixed', left: pos.x, top: pos.y }
    : { position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }

  return createPortal(
    <>
      <div className="modal-overlay" onClick={onClose} aria-hidden="true" />
      <div
        ref={modalRef}
        className="draggable-modal canvas-card"
        style={style}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-drag-handle" onMouseDown={handleMouseDown}>
          <span id={headingId} className="text-sm font-semibold text-[color:var(--color-text-primary)] truncate">
            {title}
          </span>
          {onClose && (
            <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
          )}
        </header>
        <div className="modal-body">
          {children}
        </div>
      </div>
    </>,
    document.body
  )
}
