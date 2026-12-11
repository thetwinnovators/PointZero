// src/pointzero/design/components/SearchField.jsx — the one search box (component library, 2026-12-09).
//
// A text field with a search glass, a Clear button once there is text, and a
// result count read out politely as it changes. Esc clears it. The label can
// be visible or, when the context names it already, only for screen readers.
// Built from the same control styles as TextField.

import { useId } from 'react'
import { Search, X } from 'lucide-react'

export function SearchField({ pzId, label, hideLabel = false, value, onChange, placeholder, count = null, countLabel = 'results', className = '', ...rest }) {
  const id = useId()
  const has = String(value ?? '').length > 0
  const clear = () => onChange('')
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-label text-ink'}>{label}</label>
      <div className="relative">
        <Search size={16} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink" />
        <input
          id={id}
          type="search"
          data-pz-id={pzId}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && has) { e.preventDefault(); clear() } }}
          aria-describedby={count != null ? `${id}-count` : undefined}
          className="h-10 w-full rounded-none border border-line-field bg-page pl-9 pr-10 text-body text-ink shadow-[inset_0_1px_2px_var(--color-subtle)] transition-colors duration-150 ease-out-soft hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus [&::-webkit-search-cancel-button]:hidden"
          {...rest}
        />
        {has && (
          <button
            type="button"
            data-pz-id={pzId}
            data-pz-entity-id="clear"
            onClick={clear}
            aria-label="Clear search"
            className="absolute right-1 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center text-ink-soft hover:bg-primary-tint hover:text-heading focus-visible:outline-2 focus-visible:outline-focus"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
      </div>
      {count != null && (
        <p id={`${id}-count`} aria-live="polite" className="text-caption font-normal text-ink-soft">
          {count === 0 ? `No ${countLabel} for "${value}"` : `${count} ${count === 1 ? countLabel.replace(/s$/, '') : countLabel}`}
        </p>
      )}
    </div>
  )
}
