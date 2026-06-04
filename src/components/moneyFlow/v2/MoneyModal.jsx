// src/components/moneyFlow/v2/MoneyModal.jsx
//
// Lightweight centered modal for Money Flow v2 (import, add goal, …). Portals to
// <body>, dims the background, closes on Escape or backdrop click. Opaque panel
// (no backdrop-filter) to stay within the project's CSS rules.

import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export default function MoneyModal({ open, onClose, title, children, maxWidth = 'max-w-lg' }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center p-4" role="dialog" aria-modal="true" style={{ fontFamily: 'var(--font-sans)' }}>
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />
      <div className={`relative w-full ${maxWidth} rounded-2xl border border-[rgba(255,255,255,0.12)] bg-[#0b0d18] p-6 text-white shadow-2xl`}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 text-[rgba(255,255,255,0.4)] transition-colors hover:text-white">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}
