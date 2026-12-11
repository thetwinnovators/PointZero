// src/pointzero/design/components/MultiSelect.jsx — pick several from a known list
// (component library, phase 5, 2026-12-09).
//
// A Combo box whose list allows several choices (aria-multiselectable), with
// each choice shown as a removable chip before the text. Picking an option
// adds it or, if it is already picked, takes it off; the list stays open so
// you can pick more. Backspace in an empty box removes the last chip. Every
// change is read out politely ("Added Clinic owner. 3 picked.").
//   Down / Up   open the list, then move through it
//   Enter       add or remove the highlighted option
//   Esc         close the list; pressed again, clear the typed text

import { useId, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { FieldShell, RemovableChip } from './FieldShell.jsx'
import { OptionPopup } from './ComboBox.jsx'
import { BOX, fieldTone, describedBy, subEntity } from './fieldStyles.js'

const norm = (s) => String(s ?? '').trim().toLowerCase()

export function MultiSelect({ pzId, label, hint, error, required, options, value = [], onChange, placeholder, disabled = false, className = '', ...rest }) {
  const id = useId()
  const listId = `${id}-list`
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [active, setActive] = useState(0)
  const [notice, setNotice] = useState('')
  const input = useRef(null)

  const byValue = (v) => options.find((o) => o.value === v)
  const picked = value.map(byValue).filter(Boolean)
  const q = norm(text)
  const filtered = q ? options.filter((o) => norm(o.label).includes(q) || norm(o.note).includes(q)) : options
  const items = filtered.length ? filtered : q ? [{ all: true }] : []
  const shown = open && items.length > 0
  const base = subEntity(rest, 'list')

  function toggle(o) {
    if (o.all) { setText(''); setActive(0); return }
    const has = value.includes(o.value)
    const next = has ? value.filter((v) => v !== o.value) : [...value, o.value]
    onChange?.(next)
    setNotice(`${has ? 'Removed' : 'Added'} ${o.label}. ${next.length} picked.`)
    if (q) { setText(''); setActive(Math.max(0, options.indexOf(o))) }
  }
  function remove(v) {
    const o = byValue(v)
    const next = value.filter((x) => x !== v)
    onChange?.(next)
    setNotice(`Removed ${o?.label ?? v}. ${next.length} picked.`)
    input.current?.focus()
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!shown) { setOpen(true); setActive(0) } else setActive((a) => Math.min(a + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!shown) { setOpen(true); setActive(0) } else setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      if (shown && items[active]) { e.preventDefault(); toggle(items[active]) }
    } else if (e.key === 'Escape') {
      if (shown) { e.preventDefault(); setOpen(false) } else if (text) { e.preventDefault(); setText('') }
    } else if (e.key === 'Backspace' && text === '' && value.length) {
      e.preventDefault()
      remove(value[value.length - 1])
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required} counter={value.length ? `${value.length} picked` : null} className={className}>
      <div className="relative">
        <div className={`${BOX} min-h-9 pr-10 ${fieldTone({ error, filled: value.length > 0, disabled })}`}>
          {picked.map((o) => (
            <RemovableChip key={o.value} pzId={pzId} entityId={`${base}-remove-${o.value}`} label={o.label} onRemove={() => remove(o.value)} disabled={disabled} />
          ))}
          <input
            ref={input}
            id={id}
            type="text"
            role="combobox"
            data-pz-id={pzId}
            value={text}
            placeholder={picked.length ? '' : placeholder}
            onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0) }}
            onClick={() => setOpen((o) => !o)}
            onKeyDown={onKeyDown}
            onBlur={() => { setOpen(false); setText('') }}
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
            className="h-7 min-w-24 flex-1 bg-transparent px-1 text-body text-ink outline-none placeholder:text-ink-soft disabled:cursor-not-allowed"
            {...rest}
          />
        </div>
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
          onClick={() => { input.current?.focus(); setOpen((o) => !o); setActive(0) }}
          className="absolute right-0.5 top-0.5 inline-flex h-8 w-9 items-center justify-center rounded-none text-ink-soft hover:bg-primary-tint hover:text-heading disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent"
        >
          <ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" className={`transition-transform duration-150 motion-reduce:transition-none ${shown ? 'rotate-180' : ''}`} />
        </button>
        {shown && (
          <OptionPopup id={listId} labelId={`${id}-label`} pzId={pzId} entityBase={base} items={items} active={active} multiple
            isSelected={(o) => value.includes(o.value)} onPick={toggle} onHover={setActive} query={text} total={options.length} />
        )}
        <p className="sr-only" aria-live="polite">{notice}</p>
      </div>
    </FieldShell>
  )
}
