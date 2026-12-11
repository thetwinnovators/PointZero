// src/pointzero/design/components/FieldShell.jsx — the form field frame for the newer inputs
// (component library, phase 5, 2026-12-09).
//
// Label above, hint or error below, counter at the right: the same layout as
// the Frame inside Field.jsx, which is not exported. The hint or error line
// is Fieldset.jsx's FieldMessage, the one shared by every newer control. Password, Input stepper,
// Combo box, Multi-select, Listbox and Tag input sit inside it. The label has
// the id `${id}-label` and the message `${id}-msg`, so a control can point at
// them. An error carries an icon and says how to fix it; colour is never the
// only sign.
//
// RemovableChip is the chip with a Remove button, shared by Multi-select and
// Tag input.

import { X } from 'lucide-react'
import { FieldMessage } from './Fieldset.jsx'

export function FieldShell({ id, label, hideLabel = false, labelFor = true, hint, error, counter, required, className = '', children }) {
  const labelCls = hideLabel ? 'sr-only' : 'text-body font-semibold text-ink'
  const text = <>{label}{required && <span aria-hidden="true"> *</span>}</>
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label && (labelFor
        ? <label id={`${id}-label`} htmlFor={id} className={labelCls}>{text}</label>
        : <span id={`${id}-label`} className={labelCls}>{text}</span>)}
      {children}
      {(error || hint || counter) && (
        <div className="flex items-start justify-between gap-3">
          {error || hint ? <FieldMessage id={`${id}-msg`} hint={hint} error={error} /> : <span />}
          {counter && <span className="text-caption font-normal text-ink-soft tabular-nums">{counter}</span>}
        </div>
      )}
    </div>
  )
}

/** A small pill with its text and, unless disabled, a Remove button named after it. */
export function RemovableChip({ pzId, entityId, label, onRemove, disabled = false }) {
  return (
    <span className="inline-flex h-7 max-w-full items-center gap-1 rounded-pill bg-primary-tint pl-2.5 pr-1 text-caption text-ink">
      <span className="truncate">{label}</span>
      {disabled ? <span className="w-1.5" aria-hidden="true" /> : (
        <button
          type="button"
          data-pz-id={pzId}
          data-pz-entity-id={entityId}
          onClick={onRemove}
          aria-label={`Remove ${label}`}
          title={`Remove ${label}`}
          className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-none text-ink-soft hover:bg-primary-soft hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus"
        >
          <X size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      )}
    </span>
  )
}
