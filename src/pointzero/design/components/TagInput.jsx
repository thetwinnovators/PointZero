// src/pointzero/design/components/TagInput.jsx — free words as removable tags
// (component library, phase 5, 2026-12-09).
//
// For keywords and audiences: words that are not on a fixed list (use
// MultiSelect when they are).
//   Enter or a comma   adds the typed text as a tag (pasting "a, b, c" adds three)
//   Backspace          in an empty box, removes the last tag
//   each tag           has its own Remove button, named after the tag
// A tag already there is not added twice; the box says so. `max` caps the
// number of tags, and the box says how to make room. Every change is read
// out politely.

import { useId, useRef, useState } from 'react'
import { FieldShell, RemovableChip } from './FieldShell.jsx'
import { BOX, fieldTone, describedBy, subEntity } from './fieldStyles.js'

const norm = (s) => String(s ?? '').trim().toLowerCase()

export function TagInput({ pzId, label, hint, error, required, value = [], onChange, placeholder, max = null, maxLength = 40, disabled = false, readOnly = false, className = '', ...rest }) {
  const id = useId()
  const [text, setText] = useState('')
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState(null)
  const input = useRef(null)
  const base = subEntity(rest, 'tag')
  const locked = disabled || readOnly
  const full = max != null && value.length >= max

  function add(raw) {
    const words = String(raw).split(',').map((w) => w.trim().slice(0, maxLength)).filter(Boolean)
    if (!words.length) return
    const next = [...value]
    const added = []
    let dup = null
    for (const w of words) {
      if (max != null && next.length >= max) { setProblem(`You can add up to ${max}. Remove one to add "${w}".`); break }
      if (next.some((t) => norm(t) === norm(w))) { dup = w; continue }
      next.push(w); added.push(w)
    }
    if (added.length) {
      onChange?.(next)
      setNotice(`Added ${added.join(', ')}. ${next.length} ${next.length === 1 ? 'tag' : 'tags'}.`)
      if (!(max != null && next.length >= max && words.length > added.length)) setProblem(null)
    }
    if (dup && !added.length) setProblem(`"${dup}" is already a tag.`)
    setText('')
  }

  function remove(i) {
    const t = value[i]
    const next = value.filter((_, j) => j !== i)
    onChange?.(next)
    setNotice(`Removed ${t}. ${next.length} ${next.length === 1 ? 'tag' : 'tags'}.`)
    setProblem(null)
    input.current?.focus()
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' || e.key === ',') {
      if (text.trim()) { e.preventDefault(); add(text) } else if (e.key === ',') e.preventDefault()
    } else if (e.key === 'Backspace' && text === '' && value.length) {
      e.preventDefault()
      remove(value.length - 1)
    }
  }

  function onType(e) {
    const v = e.target.value
    setProblem(null)
    if (v.includes(',')) add(v)
    else setText(v)
  }

  const message = error ?? problem
  return (
    <FieldShell id={id} label={label} labelFor={!readOnly} hint={hint} error={message} required={required} counter={max != null ? `${value.length} of ${max}` : null} className={className}>
      <div className={`${BOX} min-h-9 ${fieldTone({ error: message, filled: value.length > 0, disabled })}`}>
        {value.map((t, i) => (
          <RemovableChip key={`${t}-${i}`} pzId={pzId} entityId={`${base}-remove-${i}`} label={t} onRemove={() => remove(i)} disabled={locked} />
        ))}
        {!readOnly && (
          <input
            ref={input}
            id={id}
            type="text"
            data-pz-id={pzId}
            value={text}
            placeholder={value.length ? (full ? '' : 'Add another') : placeholder}
            onChange={onType}
            onKeyDown={onKeyDown}
            disabled={disabled}
            maxLength={maxLength}
            autoComplete="off"
            enterKeyHint="enter"
            aria-invalid={message ? true : undefined}
            aria-describedby={describedBy(id, { error: message, hint, extra: `${id}-keys` })}
            aria-required={required || undefined}
            className="h-7 min-w-32 flex-1 bg-transparent px-1 text-body text-ink outline-none placeholder:text-ink-soft disabled:cursor-not-allowed"
            {...rest}
          />
        )}
      </div>
      <span id={`${id}-keys`} className="sr-only">Press Enter or type a comma to add. Backspace removes the last tag.</span>
      <p className="sr-only" aria-live="polite">{notice}</p>
    </FieldShell>
  )
}
