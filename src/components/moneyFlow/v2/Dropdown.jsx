// src/components/moneyFlow/v2/Dropdown.jsx
//
// Custom dropdown for >6 options where pills don't fit (Redesign Spec §2.9).
// No native <select>. The menu renders in a portal with fixed positioning so it
// escapes any `overflow-hidden` ancestor (e.g. a glass MoneyCard) instead of
// being clipped. Click-outside + Esc to close; closes on page scroll/resize.
//
// `defaultOpen` opens the menu on mount (used by inline edit-in-place pickers so
// a single click reveals the options). `onClose` fires when the menu is
// dismissed without a selection, so callers can exit their editing state.

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Check } from 'lucide-react'

export default function Dropdown({ options = [], value, onChange, placeholder = 'Select…', className = '', defaultOpen = false, onClose }) {
  const [open, setOpen] = useState(defaultOpen)
  const [rect, setRect] = useState(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const r = triggerRef.current?.getBoundingClientRect()
    if (r) setRect({ left: r.left, top: r.bottom + 6, width: r.width })
    const close = () => {
      setOpen(false)
      onClose?.()
    }
    const onDoc = (e) => {
      if (triggerRef.current?.contains(e.target)) return
      if (menuRef.current?.contains(e.target)) return
      close()
    }
    const onKey = (e) => {
      if (e.key === 'Escape') close()
    }
    const onScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return // scrolling inside the menu is fine
      close()
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open, onClose])

  const selected = options.find((o) => o.value === value)

  return (
    <div className={`relative ${className}`}>
      <button aria-label="Expand"
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="glass-input w-full flex items-center justify-between gap-2 text-sm hover:border-[rgba(255,255,255,0.18)] transition-colors"
      >
        <span className={selected ? 'text-white' : 'text-[rgba(255,255,255,0.40)]'}>{selected ? selected.label : placeholder}</span>
        <ChevronDown size={15} className={`text-[rgba(255,255,255,0.50)] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && rect
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              style={{ position: 'fixed', left: rect.left, top: rect.top, width: rect.width, zIndex: 90 }}
              className="max-h-60 overflow-auto rounded-lg border border-[rgba(255,255,255,0.12)] bg-[#0b0d18] shadow-xl py-1"
            >
              {options.map((o) => {
                const active = o.value === value
                return (
                  <button aria-label="Confirm"
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      onChange?.(o.value)
                      setOpen(false)
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 py-2 text-sm text-left transition-colors ${
                      active ? 'text-[#5eead4]' : 'text-[rgba(255,255,255,0.80)] hover:bg-[rgba(255,255,255,0.06)]'
                    }`}
                  >
                    <span className="truncate">{o.label}</span>
                    {active ? <Check size={14} /> : null}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
