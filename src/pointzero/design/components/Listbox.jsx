// src/pointzero/design/components/Listbox.jsx — a list you can see and pick from in place
// (component library, phase 5, 2026-12-09).
//
// The WAI-ARIA listbox: one tab stop (the list), with aria-activedescendant
// pointing at the highlighted option.
//   Down / Up     move; with one choice, the choice moves too
//   Home / End    first or last option
//   Space         pick or unpick the highlighted option (several choices)
//   Enter         pick the highlighted option
//   a letter      jump to the next option that starts with it
// Picked options show a tick and semibold text, not colour alone. Options can
// be disabled ({ disabled: true }): they are skipped and read as unavailable.
// `multiple` makes `value` an array.

import { useEffect, useId, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import { FieldShell } from './FieldShell.jsx'
import { subEntity } from './fieldStyles.js'

export function Listbox({ pzId, label, hint, error, required, options, value, onChange, multiple = false, disabled = false, maxHeight = 240, className = '', ...rest }) {
  const id = useId()
  const listRef = useRef(null)
  const chosen = multiple ? (value ?? []) : [value]
  const isOn = (o) => chosen.includes(o.value)
  const first = Math.max(0, options.findIndex((o) => isOn(o) && !o.disabled))
  const [active, setActive] = useState(first)
  const [focused, setFocused] = useState(false)
  const base = subEntity(rest, 'opt')

  useEffect(() => {
    if (focused) listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, focused])

  function choose(o, i) {
    if (!o || o.disabled || disabled) return
    setActive(i)
    if (multiple) onChange?.(isOn(o) ? chosen.filter((v) => v !== o.value) : [...chosen, o.value])
    else onChange?.(o.value)
  }

  /** The next enabled option from `i` in direction `dir`, or `i` if there is none. */
  function step(i, dir) {
    for (let j = i + dir; j >= 0 && j < options.length; j += dir) if (!options[j].disabled) return j
    return i
  }

  function move(to) {
    setActive(to)
    if (!multiple && options[to] && !options[to].disabled) onChange?.(options[to].value)
  }

  function onKeyDown(e) {
    if (disabled) return
    if (e.key === 'ArrowDown') { e.preventDefault(); move(step(active, 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(step(active, -1)) }
    else if (e.key === 'Home') { e.preventDefault(); move(step(-1, 1)) }
    else if (e.key === 'End') { e.preventDefault(); move(step(options.length, -1)) }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); choose(options[active], active) }
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase()
      const n = options.length
      for (let d = 1; d <= n; d++) {
        const j = (active + d) % n
        if (!options[j].disabled && String(options[j].label).toLowerCase().startsWith(k)) { move(j); break }
      }
    }
  }

  return (
    <FieldShell id={id} label={label} labelFor={false} hint={hint} error={error} required={required} counter={multiple && chosen.length ? `${chosen.length} picked` : null} className={className}>
      <ul
        ref={listRef}
        id={id}
        role="listbox"
        tabIndex={disabled ? -1 : 0}
        data-pz-id={pzId}
        aria-labelledby={label ? `${id}-label` : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        aria-multiselectable={multiple || undefined}
        aria-activedescendant={focused && options.length ? `${id}-opt-${active}` : undefined}
        aria-disabled={disabled || undefined}
        aria-invalid={error ? true : undefined}
        aria-required={required || undefined}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{ maxHeight }}
        className={`overflow-y-auto rounded-none border py-1 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus ${disabled ? 'border-line bg-subtle' : error ? 'border-drop-accent bg-page' : 'border-line-field bg-page'}`}
        {...rest}
      >
        {options.map((o, i) => {
          const on = isOn(o)
          const hi = focused && i === active
          const off = o.disabled || disabled
          return (
            <li key={o.value} id={`${id}-opt-${i}`} role="option" aria-selected={on} aria-disabled={o.disabled || undefined} data-active={hi}
              data-pz-id={pzId} data-pz-entity-id={`${base}-${o.value}`}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => { listRef.current?.focus(); choose(o, i) }}
              className={`flex items-center gap-2.5 px-3 py-2 text-body ${off ? 'cursor-not-allowed text-ink-muted' : 'cursor-pointer text-ink hover:bg-tray'} ${on && !disabled ? 'bg-primary-tint font-semibold' : ''} ${hi ? 'outline-2 -outline-offset-2 outline-focus' : ''}`}>
              <span className="inline-flex w-4 flex-shrink-0 justify-center">
                {on && <Check size={16} strokeWidth={1.5} aria-hidden="true" className={off ? 'text-ink-muted' : 'text-primary'} />}
              </span>
              <span className="min-w-0 flex-1">{o.label}</span>
              {o.note && <span className="flex-shrink-0 text-caption font-normal text-ink-soft">{o.note}</span>}
            </li>
          )
        })}
      </ul>
    </FieldShell>
  )
}
