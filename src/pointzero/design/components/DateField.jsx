// src/pointzero/design/components/DateField.jsx — dates and times (component library, 2026-12-09).
//
// The browser's own date and time inputs inside the Form field look of
// Field.jsx (label above, hint or error below, square box, teal when
// filled). No date library: the browser draws the calendar, handles typing
// in the user's locale and gives the keyboard and screen reader support.
// Values are ISO strings: "2026-12-14" for dates, "10:30" for times.
//
//   DateField       one date; its calendar is the browser's picker
//   TimeField       one time of day; `step` in seconds (900 = 15 minutes)
//   DateRangeField  From and To in a fieldset; To cannot be before From,
//                   and the span is written out ("Covers 5 days")

import { useId } from 'react'
import { FieldMessage, Fieldset } from './Fieldset.jsx'

// Same control as Field.jsx's text fields.
const CONTROL = 'h-9 w-full rounded-none border px-3 text-body text-ink tabular-nums shadow-[inset_0_1px_2px_var(--color-subtle)] transition-colors duration-150 ease-out-soft motion-reduce:transition-none hover:border-ink focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-0 disabled:bg-subtle disabled:text-ink-muted'

function tone(bad, value) {
  if (bad) return 'border-drop-accent bg-page'
  if (value != null && String(value).trim() !== '') return 'border-primary pz-field-filled'
  return 'border-line-field bg-page'
}

/**
 * @param {object} p
 * @param {'date'|'time'} [p.type]
 * @param {boolean} [p.invalid]  error border without a message of its own (a group shows the message)
 */
export function DateField({ pzId, label, hint, error, required = false, invalid = false, type = 'date', value, className = '', ...rest }) {
  const id = useId()
  const msg = error || hint ? `${id}-msg` : undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body font-semibold text-ink">
        {label}{required && <span aria-hidden="true"> *</span>}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        data-pz-id={pzId}
        aria-invalid={error || invalid ? true : undefined}
        aria-describedby={msg}
        aria-required={required || undefined}
        className={`${CONTROL} ${tone(error || invalid, value)} ${className}`}
        {...rest}
      />
      <FieldMessage id={msg} hint={hint} error={error} />
    </div>
  )
}

/** A time of day. Same props as DateField; `step` in seconds. */
export function TimeField(props) {
  return <DateField {...props} type="time" />
}

const DAY = 24 * 60 * 60 * 1000

/** "14 December 2026", from "2026-12-14", in the reader's language. */
function longDate(iso) {
  const d = new Date(`${iso}T00:00:00`)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
}

/**
 * @param {object} p
 * @param {string} p.start  "YYYY-MM-DD" or ""
 * @param {string} p.end
 * @param {(next: { start: string, end: string }) => void} p.onChange
 * @param {string} [p.entityId]  prefix for the two entity ids (`-start`, `-end`)
 */
export function DateRangeField({ pzId, entityId = 'range', legend, hint, error, required = false, start, end, onChange, min, max, startLabel = 'From', endLabel = 'To', disabled = false, readOnly = false }) {
  // ISO dates compare correctly as strings.
  const backwards = !!(start && end && end < start)
  const days = start && end && !backwards ? Math.round((Date.parse(end) - Date.parse(start)) / DAY) + 1 : null
  const problem = error ?? (backwards ? `The To date is before ${longDate(start)}. Pick a To date on or after it.` : null)
  const note = hint ?? (days ? `Covers ${days} ${days === 1 ? 'day' : 'days'}.` : null)
  return (
    <Fieldset legend={legend} hint={note} error={problem} required={required}>
      <div className="grid gap-4 sm:grid-cols-2">
        <DateField pzId={pzId} data-pz-entity-id={`${entityId}-start`} label={startLabel} value={start} min={min} max={end || max}
          invalid={!!problem} disabled={disabled} readOnly={readOnly} required={required}
          onChange={(e) => onChange({ start: e.target.value, end })} />
        <DateField pzId={pzId} data-pz-entity-id={`${entityId}-end`} label={endLabel} value={end} min={start || min} max={max}
          invalid={!!problem} disabled={disabled} readOnly={readOnly} required={required}
          onChange={(e) => onChange({ start, end: e.target.value })} />
      </div>
    </Fieldset>
  )
}
