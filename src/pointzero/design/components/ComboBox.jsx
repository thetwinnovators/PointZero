// src/pointzero/design/components/ComboBox.jsx — type to narrow a list, then pick one
// (component library, phase 5, 2026-12-09).
//
// The WAI-ARIA editable combo box with list autocomplete: the text box has
// role="combobox" and points at a role="listbox" popup through aria-controls
// and aria-activedescendant, so focus stays in the box while the arrow keys
// move through the options.
//   Down / Up        open the list, then move through it (Alt+Down opens only)
//   Enter            pick the highlighted option
//   Esc              close the list; pressed again, put back the picked label
//   Tab, or leaving  close the list; text that matches an option exactly picks it
// Nothing matches: the list offers "Show all" instead of going blank (no dead ends).
// The chevron button is for pointers, out of the tab order, as the pattern advises.
//
// OptionPopup is the listbox popup itself, shared with MultiSelect.

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, RotateCcw } from 'lucide-react'
import { FieldShell } from './FieldShell.jsx'
import { CONTROL, fieldTone, describedBy, subEntity } from './fieldStyles.js'

const norm = (s) => String(s ?? '').trim().toLowerCase()

/**
 * The popup list. `items` are options ({ value, label, note? }) or, when
 * nothing matches, one { all: true } item that clears the filter.
 */
export function OptionPopup({ id, labelId, pzId, entityBase, items, active, isSelected, onPick, onHover, multiple = false, query = '', total = 0 }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, items.length])
  return (
    <ul
      ref={ref}
      id={id}
      role="listbox"
      aria-labelledby={labelId}
      aria-multiselectable={multiple || undefined}
      className="absolute left-0 right-0 top-full z-(--z-dropdown) mt-1 max-h-64 overflow-y-auto rounded-sm border border-line bg-page py-1 shadow-pop"
    >
      {items.map((o, i) => {
        const on = i === active
        if (o.all) {
          return (
            <li key="all" id={`${id}-opt-${i}`} role="option" aria-selected={false} data-active={on}
              data-pz-id={pzId} data-pz-entity-id={`${entityBase}-show-all`}
              onPointerDown={(e) => e.preventDefault()} onPointerEnter={() => onHover(i)} onClick={() => onPick(o)}
              className={`flex cursor-pointer items-start gap-2.5 px-3 py-2 text-body text-ink ${on ? 'bg-primary-tint' : ''}`}>
              <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" className="mt-1 flex-shrink-0 text-primary" />
              <span>{`Nothing matches "${query}". `}<span className="font-semibold text-primary">Show all {total}</span></span>
            </li>
          )
        }
        const sel = isSelected(o)
        return (
          <li key={o.value} id={`${id}-opt-${i}`} role="option" aria-selected={sel} aria-disabled={o.disabled || undefined} data-active={on}
            data-pz-id={pzId} data-pz-entity-id={`${entityBase}-opt-${o.value}`}
            onPointerDown={(e) => e.preventDefault()} onPointerEnter={() => onHover(i)} onClick={() => !o.disabled && onPick(o)}
            className={`flex items-center gap-2.5 px-3 py-2 text-body ${o.disabled ? 'cursor-not-allowed text-ink-muted' : 'cursor-pointer text-ink'} ${on ? 'bg-primary-tint' : ''} ${sel ? 'font-semibold' : ''}`}>
            <span className="inline-flex w-4 flex-shrink-0 justify-center">
              {sel && <Check size={16} strokeWidth={1.5} aria-hidden="true" className="text-primary" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            {o.note && <span className="flex-shrink-0 text-caption font-normal text-ink-soft">{o.note}</span>}
          </li>
        )
      })}
    </ul>
  )
}

export function ComboBox({ pzId, label, hideLabel = false, hint, error, required, options, value, onChange, placeholder, disabled = false, className = '', ...rest }) {
  const id = useId()
  const listId = `${id}-list`
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(null)
  const [active, setActive] = useState(0)
  const input = useRef(null)

  const picked = options.find((o) => o.value === value) ?? null
  const q = norm(text)
  const filtered = q ? options.filter((o) => norm(o.label).includes(q) || norm(o.note).includes(q)) : options
  const items = filtered.length ? filtered : q ? [{ all: true }] : []
  const shown = open && items.length > 0
  const base = subEntity(rest, 'list')

  const startAt = () => Math.max(0, filtered.indexOf(picked))
  const close = () => { setOpen(false); setText(null) }
  function pick(o) {
    if (o.all) { setText(''); setActive(0); return }
    onChange?.(o.value)
    close()
  }
  function openList(at) { setOpen(true); setActive(at) }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!shown) openList(startAt())
      else if (!e.altKey) setActive((a) => Math.min(a + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) openList(startAt())
      else setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (shown && items[active]) { e.preventDefault(); pick(items[active]) }
    } else if (e.key === 'Escape') {
      if (shown) { e.preventDefault(); setOpen(false) } else if (text != null) { e.preventDefault(); setText(null) }
    } else if (e.key === 'Tab') {
      close()
    }
  }

  function onBlur() {
    const exact = q && options.find((o) => norm(o.label) === q && !o.disabled)
    if (exact && exact.value !== value) onChange?.(exact.value)
    close()
  }

  const filled = !!picked && text == null
  return (
    <FieldShell id={id} label={label} hideLabel={hideLabel} hint={hint} error={error} required={required} className={className}>
      <div className="relative">
        <input
          ref={input}
          id={id}
          type="text"
          role="combobox"
          data-pz-id={pzId}
          value={text ?? picked?.label ?? ''}
          placeholder={placeholder}
          onChange={(e) => { setText(e.target.value); openList(0) }}
          onClick={() => (shown ? setOpen(false) : openList(startAt()))}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={shown}
          aria-controls={listId}
          aria-activedescendant={shown ? `${listId}-opt-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { error, hint })}
          aria-required={required || undefined}
          className={`${CONTROL} h-9 cursor-pointer pr-10 focus:cursor-text ${fieldTone({ error, filled, disabled })}`}
          {...rest}
        />
        <button
          type="button"
          tabIndex={-1}
          data-pz-id={pzId}
          data-pz-entity-id={subEntity(rest, 'toggle')}
          disabled={disabled}
          aria-label={`Show options for ${label ?? 'this field'}`}
          aria-expanded={shown}
          aria-controls={listId}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => { input.current?.focus(); if (shown) setOpen(false); else openList(startAt()) }}
          className="absolute right-0.5 top-1/2 inline-flex h-8 w-9 -translate-y-1/2 items-center justify-center rounded-none text-ink-soft hover:bg-primary-tint hover:text-heading disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent"
        >
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className={`transition-transform duration-150 motion-reduce:transition-none ${shown ? 'rotate-180' : ''}`} />
        </button>
        {shown && (
          <OptionPopup id={listId} labelId={`${id}-label`} pzId={pzId} entityBase={base} items={items} active={active}
            isSelected={(o) => o.value === value} onPick={pick} onHover={setActive} query={text ?? ''} total={options.length} />
        )}
        <p className="sr-only" aria-live="polite">{shown && text != null ? (filtered.length ? `${filtered.length} ${filtered.length === 1 ? 'option' : 'options'}` : 'No options match') : ''}</p>
      </div>
    </FieldShell>
  )
}
