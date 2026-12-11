// src/pointzero/design/components/PasswordField.jsx — a key or password box with Show and Hide
// (component library, phase 5, 2026-12-09).
//
// A Textbox variant for API keys in Settings. Hidden by default; the eye
// button after the text shows or hides it and says which (aria-pressed).
// Never pre-filled by PointZero, never autocompleted or spell-checked, and it
// goes back to hidden when the box is emptied.

import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { FieldShell } from './FieldShell.jsx'
import { CONTROL, fieldTone, describedBy, subEntity } from './fieldStyles.js'

export function PasswordField({ pzId, label, hint, error, counter, required, value, onChange, disabled = false, readOnly = false, className = '', ...rest }) {
  const id = useId()
  const [shown, setShown] = useState(false)
  const filled = String(value ?? '').length > 0
  const visible = shown && filled
  const name = label || 'the key'
  const change = (e) => { if (e.target.value === '') setShown(false); onChange?.(e) }
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} counter={counter} required={required}>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          data-pz-id={pzId}
          value={value}
          onChange={change}
          disabled={disabled}
          readOnly={readOnly}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { error, hint })}
          aria-required={required || undefined}
          className={`${CONTROL} h-9 pr-11 ${visible ? 'font-data' : ''} ${fieldTone({ error, filled, disabled })} ${className}`}
          {...rest}
        />
        <button
          type="button"
          data-pz-id={pzId}
          data-pz-entity-id={subEntity(rest, 'toggle')}
          onClick={() => setShown((s) => !s)}
          disabled={disabled || !filled}
          aria-pressed={visible}
          aria-controls={id}
          aria-label={`Show ${name}`}
          title={visible ? `Hide ${name}` : `Show ${name}`}
          className="absolute right-0.5 top-1/2 inline-flex h-8 w-9 -translate-y-1/2 items-center justify-center rounded-none text-ink-soft hover:bg-primary-tint hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted disabled:hover:bg-transparent"
        >
          {visible ? <EyeOff size={16} strokeWidth={1.5} aria-hidden="true" /> : <Eye size={16} strokeWidth={1.5} aria-hidden="true" />}
        </button>
      </div>
    </FieldShell>
  )
}
