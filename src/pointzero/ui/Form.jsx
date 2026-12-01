// src/pointzero/ui/Form.jsx
// Canonical form primitives — §8.9 of the PointZero design language spec.
//
// Named exports: Input, Textarea, Select
//
// Usage:
//   <Input  label="Field Label" id="field-id" error="Error msg" {...inputProps} />
//   <Textarea label="..." rows={4} {...textareaProps} />
//   <Select label="..." error="..." {...selectProps}><option>...</option></Select>

import { useId } from 'react'

// ---------------------------------------------------------------------------
// Shared style constants
// ---------------------------------------------------------------------------

// Base classes applied to all field elements
const FIELD_BASE = [
  // Layout
  'w-full px-3 py-2',
  // Shape
  'rounded-lg',
  // Colours (design-token driven)
  'bg-[color:var(--color-surface-inset)]',
  'border border-[color:var(--color-border-default)]',
  'text-sm text-[color:var(--color-text-primary)]',
  // Placeholder
  'placeholder:text-[color:var(--color-text-quaternary)]',
  // Transition
  'transition-[border-color,background,box-shadow] duration-[120ms] ease-out',
  // Focus ring — accent border + subtle glow
  'focus:outline-none',
  'focus:border-[color:var(--color-accent-primary)]',
  'focus:shadow-[0_0_0_2px_var(--color-accent-glow)]',
].join(' ')

// Override border/glow to danger colour when an error is present
const FIELD_ERROR = [
  'border-[color:var(--color-danger)]',
  'focus:border-[color:var(--color-danger)]',
  'focus:shadow-[0_0_0_2px_var(--color-danger-glow)]',
].join(' ')

const LABEL_CLASS =
  'text-xs text-[color:var(--color-text-tertiary)] mb-1.5 block select-none'

const ERROR_CLASS = 'mt-1 text-xs text-[color:var(--color-danger)]'

// ---------------------------------------------------------------------------
// Helper: merge field class strings
// ---------------------------------------------------------------------------
function fieldClass(extra = '', hasError = false) {
  return [FIELD_BASE, hasError ? FIELD_ERROR : '', extra].filter(Boolean).join(' ')
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
export function Input({ label, id: idProp, error, className = '', ...rest }) {
  const generatedId = useId()
  const id = idProp ?? (label ? generatedId : undefined)

  return (
    <div className="flex flex-col">
      {label && (
        <label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </label>
      )}
      <input
        id={id}
        className={fieldClass(className, Boolean(error))}
        {...rest}
      />
      {error && <p className={ERROR_CLASS}>{error}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Textarea
// ---------------------------------------------------------------------------
export function Textarea({
  label,
  id: idProp,
  error,
  rows = 4,
  className = '',
  ...rest
}) {
  const generatedId = useId()
  const id = idProp ?? (label ? generatedId : undefined)

  return (
    <div className="flex flex-col">
      {label && (
        <label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        className={fieldClass(className, Boolean(error))}
        {...rest}
      />
      {error && <p className={ERROR_CLASS}>{error}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Select
// ---------------------------------------------------------------------------

// The global `.glass-input` CSS already defines the select chevron SVG
// background, appearance:none, and option colours. We apply it alongside
// our spec-token classes so the chevron is inherited for free.
const SELECT_EXTRA = [
  // Chevron via global CSS
  'glass-input',
  // Ensure appearance:none is present even if glass-input is absent
  'appearance-none',
  // Slightly more right padding to clear the chevron icon
  'pr-8',
  // Cursor hint
  'cursor-pointer',
].join(' ')

export function Select({
  label,
  id: idProp,
  error,
  className = '',
  children,
  ...rest
}) {
  const generatedId = useId()
  const id = idProp ?? (label ? generatedId : undefined)

  return (
    <div className="flex flex-col">
      {label && (
        <label htmlFor={id} className={LABEL_CLASS}>
          {label}
        </label>
      )}
      <select
        id={id}
        className={fieldClass([SELECT_EXTRA, className].filter(Boolean).join(' '), Boolean(error))}
        {...rest}
      >
        {children}
      </select>
      {error && <p className={ERROR_CLASS}>{error}</p>}
    </div>
  )
}
