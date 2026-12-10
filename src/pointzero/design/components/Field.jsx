// src/pointzero/design/components/Field.jsx — text inputs with inline validation.
//
// Label above, hint or error below, linked by aria-describedby. An error
// states the cause and the fix (PRD §7.8); it is shown with an icon, not by
// colour alone. Borders use ink-muted so the control meets 3:1 (WCAG 1.4.11).

import { useId } from 'react'
import { AlertCircle } from 'lucide-react'
import { AiPill } from './Origin.jsx'
import { useImprove } from '../../ui/ImproveWithZero.jsx'
import DictateButton from '../../ui/DictateButton.jsx'

// Square corners on text fields (user, 2026-12-05: "should have a 0px curve radius").
const CONTROL = 'w-full rounded-none border px-3 text-body text-ink shadow-[inset_0_1px_2px_var(--color-subtle)] transition-colors duration-150 ease-out-soft hover:border-ink focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-0 disabled:bg-subtle disabled:text-ink-muted'

/**
 * Border and fill (user, 2026-12-02): empty is white with the usual border; a
 * filled field has a teal border on a very light teal (base.css
 * .pz-field-filled), whoever filled it. One the AI filled (`aiFilled`) also
 * shows an AI pill inside the box. An error always wins.
 */
/** The AI pill inside a field the AI filled in. */
// The shared AI pill (user, 2026-12-03), placed inside the box.
function FieldAiPill({ className = '' }) {
  return <AiPill detail="Filled in by the AI. Check it." className={`pointer-events-none absolute ${className}`} />
}

const showAi = (aiFilled, value) => !!aiFilled && value != null && String(value).trim() !== ''

function tone({ error, value }) {
  if (error) return 'border-drop-accent bg-page'
  const filled = value != null && String(value).trim() !== ''
  if (filled) return 'border-primary pz-field-filled'
  return 'border-line-field bg-page'
}

// `action` (optional) sits at the right end of the label row. A text area
// puts its action (dictation's microphone) inside the box instead, at the
// bottom right, so it is noticed (user, 2026-12-02). Labels are body size,
// semibold (user, 2026-12-02); `lead` makes the label 18 px, for the one
// prompt that leads a page (user, 2026-12-03).
// `aside` sits at the end of the label row, before any `action` (for example
// Frame's source chip, user 2026-12-08).
function Frame({ id, label, hint, error, counter, required, action, aside, lead = false, children }) {
  const labelEl = label && (
    <label htmlFor={id} className={`${lead ? 'text-lead' : 'text-body'} font-semibold text-ink`}>
      {label}{required && <span aria-hidden="true"> *</span>}
    </label>
  )
  return (
    <div className="flex flex-col gap-1.5">
      {action || aside
        ? <div className="flex items-end justify-between gap-3">{labelEl ?? <span />}<div className="flex items-center gap-2">{aside}{action}</div></div>
        : labelEl}
      {children}
      {(error || hint || counter) && (
        <div className="flex items-start justify-between gap-3">
          {error ? (
            <p id={`${id}-msg`} className="flex items-start gap-1.5 text-caption text-ink-soft" role="status">
              <AlertCircle size={14} strokeWidth={1.5} className="mt-px flex-shrink-0 text-drop-accent" aria-hidden="true" />
              {error}
            </p>
          ) : hint ? (
            <p id={`${id}-msg`} className="text-caption font-normal text-ink-soft">{hint}</p>
          ) : <span />}
          {counter && <span className="text-caption font-normal text-ink-soft tabular-nums">{counter}</span>}
        </div>
      )}
    </div>
  )
}

// `icon` (optional) sits inside the box at the left, e.g. a search glass; with
// no visible `label`, pass `aria-label` (user, 2026-12-03).
export function TextField({ pzId, label, hint, error, counter, required, aside, lead = false, aiFilled = false, icon: Icon = null, className = '', ...rest }) {
  const id = useId()
  return (
    <Frame id={id} label={label} hint={hint} error={error} counter={counter} required={required} aside={aside} lead={lead}>
      <div className="relative">
        {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink" />}
        <input
          id={id}
          data-pz-id={pzId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          aria-required={required || undefined}
          className={`${CONTROL} h-9 ${Icon ? 'pl-9' : ''} ${showAi(aiFilled, rest.value) ? 'pr-14' : ''} ${tone({ error, value: rest.value, aiFilled })} ${className}`}
          {...rest}
        />
        {showAi(aiFilled, rest.value) && <FieldAiPill className="right-2 top-1/2 -translate-y-1/2" />}
      </div>
    </Frame>
  )
}

/** Adds dictated words to a text area's value, through its own onChange. */
function appendDictated(rest, text) {
  const cur = String(rest.value ?? '')
  const next = cur.trim() ? `${cur.trimEnd()} ${text}` : text
  rest.onChange?.({ target: { value: next }, currentTarget: { value: next } })
}

/**
 * Long boxes take dictation (user, 2026-12-04): a text area of 3 rows or
 * more, or one with `dictate`, gets the Dictate button inside the box,
 * unless it brings its own `action` or `dictate={false}`.
 */
export function TextArea({ pzId, label, hint, error, counter, required, action, aside, dictate, lead = false, aiFilled = false, className = '', ...rest }) {
  const id = useId()
  const wantsDictate = !action && dictate !== false && (dictate || Number(rest.rows ?? 0) >= 3) && typeof rest.onChange === 'function' && !rest.readOnly
  // Improve with .0 sits beside Dictate (user, 2026-12-10): a draft under the box, applied only when you choose.
  const improve = useImprove({ value: rest.value, label: typeof label === 'string' ? label : rest['aria-label'], entityId: pzId, disabled: rest.disabled,
    onApply: (t) => rest.onChange?.({ target: { value: t }, currentTarget: { value: t } }) })
  if (wantsDictate) {
    // Named plainly "Dictate": the box's own label stays the only thing called by it.
    action = (
      <span className="flex items-center gap-1">
        {improve.button}
        <DictateButton pzId="field.dictate" entityId={pzId} disabled={rest.disabled} onText={(t) => appendDictated(rest, t)} />
      </span>
    )
  }
  return (
    <Frame id={id} label={label} hint={hint} error={error} counter={counter} required={required} aside={aside} lead={lead}>
      <div className="relative">
        <textarea
          id={id}
          data-pz-id={pzId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${id}-msg` : undefined}
          aria-required={required || undefined}
          className={`${CONTROL} py-2 ${action ? 'pb-12' : ''} ${showAi(aiFilled, rest.value) ? 'pr-14' : ''} ${tone({ error, value: rest.value, aiFilled })} ${className}`}
          {...rest}
        />
        {showAi(aiFilled, rest.value) && <FieldAiPill className="right-3 top-2" />}
        {action && <span className="absolute bottom-2 right-5 rounded-none bg-page">{action}</span>}
      </div>
      {wantsDictate && improve.panel}
    </Frame>
  )
}

/**
 * A native select with the same label, hint and error as the text fields. `options` are { value, label }.
 * `size="sm"` is 32 px with 14 px text, for dense rows and filters. With no visible
 * label, pass `aria-label`. Set its width on a wrapper: the box fills it.
 */
export function SelectField({ pzId, label, hint, error, required, options, size = 'md', className = '', ...rest }) {
  const id = useId()
  return (
    <Frame id={id} label={label} hint={hint} error={error} required={required}>
      <select
        id={id}
        data-pz-id={pzId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        aria-required={required || undefined}
        className={`${CONTROL} ${size === 'sm' ? 'h-8 text-caption!' : 'h-9'} cursor-pointer bg-page ${error ? 'border-drop-accent' : 'border-line-field'} ${className}`}
        {...rest}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Frame>
  )
}

// size "sm": a 14 px label, for a dense list such as the Outputs panel (user, 2026-12-09).
export function Checkbox({ pzId, label, description, size = 'md', className = '', ...rest }) {
  const id = useId()
  return (
    <div className={`flex items-start gap-2 ${className}`}>
      <input
        id={id}
        type="checkbox"
        data-pz-id={pzId}
        aria-describedby={description ? `${id}-desc` : undefined}
        className={`${size === 'sm' ? 'mt-[2px]' : 'mt-[3px]'} h-4 w-4 flex-shrink-0 cursor-pointer rounded-xs accent-primary`}
        {...rest}
      />
      <label htmlFor={id} className={`cursor-pointer select-none ${size === 'sm' ? 'text-caption' : 'text-body'} text-ink`}>
        {label}
        {description && <span id={`${id}-desc`} className="block text-caption font-normal text-ink-soft">{description}</span>}
      </label>
    </div>
  )
}
