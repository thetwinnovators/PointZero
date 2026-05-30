// src/components/ui/ContextMenu.jsx
// Portal-based right-click context menu. Glassmorphic dark-purple brand.

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

export function ContextMenu({ open, x, y, items = [], onClose }) {
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    const esc   = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown',   esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown',   esc)
    }
  }, [open, onClose])

  if (!open) return null

  // Clamp to viewport
  const W = 240
  const H = items.filter(it => !it.divider).length * 36 + items.filter(it => it.divider).length * 9 + 12
  const left = Math.min(x, window.innerWidth  - W - 8)
  const top  = Math.min(y, window.innerHeight - H - 8)

  return createPortal(
    <>
      {/* Transparent backdrop — captures any click/mousedown outside the menu */}
      <div className="fixed inset-0 z-[9998]" onMouseDown={onClose} onClick={onClose} />
      <div
        ref={ref}
        role="menu"
        aria-label="Context menu"
        className="fixed z-[9999] min-w-[220px] py-1.5 rounded-xl border text-sm select-none"
        style={{
          left,
          top,
          background:     '#0c0c0c',
          border:         '1px solid rgba(255,255,255,0.10)',
          boxShadow:      '0 8px 32px rgba(0,0,0,0.70)',
        }}
      >
      {items.map((it, i) =>
        it.divider ? (
          <div key={i} className="my-1 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }} />
        ) : (
          <button
            key={i}
            role="menuitem"
            disabled={it.disabled}
            onClick={(e) => { e.stopPropagation(); it.onClick?.(); onClose() }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2.5 text-[13px] transition-colors duration-75 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ color: it.danger ? '#f87171' : 'rgba(255,255,255,0.82)' }}
            onMouseEnter={e => { if (!it.disabled) e.currentTarget.style.background = it.danger ? 'rgba(248,113,113,0.08)' : 'rgba(45,212,191,0.07)'; e.currentTarget.style.color = it.danger ? '#fca5a5' : it.disabled ? '' : '#2dd4bf' }}
            onMouseLeave={e => { e.currentTarget.style.background = ''; e.currentTarget.style.color = it.danger ? '#f87171' : 'rgba(255,255,255,0.82)' }}
          >
            {it.icon ? <it.icon size={13} className="flex-shrink-0" /> : <span className="w-[13px]" />}
            <span className="flex-1">{it.label}</span>
            {it.shortcut && (
              <span className="text-[10px] font-mono" style={{ color: 'rgba(255,255,255,0.3)' }}>{it.shortcut}</span>
            )}
          </button>
        )
      )}
    </div>
    </>,
    document.body
  )
}
