// src/components/moneyFlow/v2/Autocomplete.jsx
//
// Combo input (Redesign Spec §2.9). Opens on focus showing top presets, filters
// as the user types, arrow-key navigation, Enter/Tab selects, Esc closes. Free
// text always allowed on blur. Previously-typed values append to a per-field
// personal suggestion list (persisted in localStorage) and surface first.

import { useEffect, useMemo, useRef, useState } from 'react'

const lsKey = (f) => `mf2_ac_${f}`

function loadPersonal(field) {
  if (!field || typeof localStorage === 'undefined') return []
  try {
    const v = JSON.parse(localStorage.getItem(lsKey(field)) || '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}
function savePersonal(field, list) {
  if (!field || typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(lsKey(field), JSON.stringify(list.slice(0, 20)))
  } catch {
    /* ignore quota / private-mode errors */
  }
}

export default function Autocomplete({
  value = '',
  onChange,
  presets = [],
  fieldKey,
  placeholder = '',
  maxVisible = 5,
  className = '',
}) {
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(-1)
  const [personal, setPersonal] = useState(() => loadPersonal(fieldKey))
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  // Personal suggestions first, then presets, de-duped case-insensitively.
  const merged = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const item of [...personal, ...presets]) {
      const k = String(item).toLowerCase()
      if (!seen.has(k)) {
        seen.add(k)
        out.push(String(item))
      }
    }
    return out
  }, [personal, presets])

  const q = (value || '').trim().toLowerCase()
  const filtered = (q ? merged.filter((o) => o.toLowerCase().includes(q)) : merged).slice(0, maxVisible)

  const remember = (val) => {
    const trimmed = (val || '').trim()
    if (!trimmed) return
    if (presets.some((p) => p.toLowerCase() === trimmed.toLowerCase())) return
    const next = [trimmed, ...personal.filter((p) => p.toLowerCase() !== trimmed.toLowerCase())].slice(0, 20)
    setPersonal(next)
    savePersonal(fieldKey, next)
  }
  const commit = (val) => {
    onChange?.(val)
    remember(val)
    setOpen(false)
    setActiveIdx(-1)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActiveIdx((i) => Math.min(i + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => Math.max(i - 1, 0))
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (open && activeIdx >= 0 && filtered[activeIdx]) {
        if (e.key === 'Enter') e.preventDefault()
        commit(filtered[activeIdx])
      } else {
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      setActiveIdx(-1)
    }
  }

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange?.(e.target.value)
          setOpen(true)
          setActiveIdx(-1)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => remember(value)}
        onKeyDown={onKeyDown}
        className="glass-input w-full text-sm placeholder:text-[rgba(255,255,255,0.35)] outline-none focus:border-[rgba(217,70,239,0.45)] transition-colors"
      />
      {open && filtered.length > 0 ? (
        <div
          role="listbox"
          className="absolute z-30 mt-1.5 w-full max-h-56 overflow-auto rounded-lg border border-[rgba(255,255,255,0.12)] bg-[#0b0d18] shadow-xl py-1"
        >
          {filtered.map((o, i) => (
            <button
              key={o}
              type="button"
              role="option"
              aria-selected={i === activeIdx}
              onMouseDown={(e) => {
                e.preventDefault() // keep input focus so blur doesn't pre-empt selection
                commit(o)
              }}
              onMouseEnter={() => setActiveIdx(i)}
              className={`w-full px-3.5 py-2 text-sm text-left transition-colors ${
                i === activeIdx ? 'bg-[rgba(255,255,255,0.07)] text-white' : 'text-[rgba(255,255,255,0.80)]'
              }`}
            >
              {o}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
