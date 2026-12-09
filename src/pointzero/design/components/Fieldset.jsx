// src/pointzero/design/components/Fieldset.jsx — a named group of controls (component library, 2026-12-09).
//
// A fieldset whose legend looks like a Field.jsx label (body size, semibold),
// with the same hint or error line underneath. The line is tied to the
// group with aria-describedby, so a screen reader hears it on entering the
// group. An error carries an icon and says how to fix it, never colour alone.
// Used by CheckboxGroup, RadioGroup, RadioCards, RangeSlider and DateRangeField.

import { useId } from 'react'
import { AlertCircle } from 'lucide-react'

/** The hint or error under a field or group, drawn as Field.jsx draws it. Renders nothing without either. */
export function FieldMessage({ id, hint = null, error = null }) {
  if (error) {
    return (
      <p id={id} className="flex items-start gap-1.5 text-caption text-ink-soft" role="status">
        <AlertCircle size={16} strokeWidth={1.5} className="mt-px flex-shrink-0 text-error-accent" aria-hidden="true" />
        {error}
      </p>
    )
  }
  if (hint) return <p id={id} className="text-caption font-normal text-ink-soft">{hint}</p>
  return null
}

/**
 * @param {object} p
 * @param {string} p.legend      names the group; read before each control in it
 * @param {string} [p.hint]      one line under the group
 * @param {string} [p.error]     replaces the hint: the cause and the fix
 * @param {boolean} [p.hideLegend]  when the screen already names the group visibly
 */
export function Fieldset({ legend, hint = null, error = null, required = false, hideLegend = false, className = '', children }) {
  const id = useId()
  const msg = error || hint ? `${id}-msg` : undefined
  return (
    <fieldset aria-describedby={msg} className={`flex min-w-0 flex-col gap-2 ${className}`}>
      <legend className={hideLegend ? 'sr-only' : 'mb-1.5 text-body font-semibold text-ink'}>
        {legend}{required && <><span aria-hidden="true"> *</span><span className="sr-only"> (required)</span></>}
      </legend>
      {children}
      <FieldMessage id={msg} hint={hint} error={error} />
    </fieldset>
  )
}
