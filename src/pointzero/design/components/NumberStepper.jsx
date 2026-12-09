// src/pointzero/design/components/NumberStepper.jsx — a number box with minus and plus
// (component library, phase 5, 2026-12-09).
//
// A Textbox variant, built on the WAI-ARIA spin button pattern: the box has
// role="spinbutton" with aria-valuenow, -valuemin and -valuemax. Up and Down
// change by `step`, Page Up and Page Down by ten steps, Home and End go to the
// limits. The minus and plus buttons are for pointers and touch, so they are
// out of the tab order (as the pattern advises) and stop at the limits. Typed
// text is kept as typed while the box has focus and is brought inside the
// limits when it loses focus. `unit` (optional) sits after the number.

import { useId, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { FieldShell } from './FieldShell.jsx'
import { CONTROL, fieldTone, describedBy, subEntity } from './fieldStyles.js'

const clamp = (n, min, max) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
const decimals = (step) => (String(step).split('.')[1] ?? '').length

const STEP_BUTTON = 'inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-none border bg-page text-ink-soft hover:bg-primary-tint hover:text-heading active:bg-primary-soft disabled:cursor-not-allowed disabled:bg-subtle disabled:text-ink-muted disabled:hover:bg-subtle'

export function NumberStepper({ pzId, label, hint, error, required, value, onChange, min, max, step = 1, unit, disabled = false, readOnly = false, className = '', ...rest }) {
  const id = useId()
  const [draft, setDraft] = useState(null)
  const num = value === '' || value == null ? null : Number(value)
  const shown = draft ?? (num == null ? '' : String(num))
  const locked = disabled || readOnly
  const round = (n) => Number(n.toFixed(decimals(step)))

  const set = (n) => { setDraft(null); onChange?.(round(clamp(n, min, max))) }
  const by = (k) => set((num ?? min ?? 0) + k * step)

  function onKeyDown(e) {
    if (locked) return
    const keys = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }
    if (e.key in keys) { e.preventDefault(); by(keys[e.key]) }
    else if (e.key === 'Home' && min != null) { e.preventDefault(); set(min) }
    else if (e.key === 'End' && max != null) { e.preventDefault(); set(max) }
  }

  function onType(e) {
    const t = e.target.value.replace(/[^\d.-]/g, '')
    setDraft(t)
    if (t === '') onChange?.('')
    else if (!Number.isNaN(Number(t)) && t !== '-' && !t.endsWith('.')) onChange?.(Number(t))
  }

  function onBlur() {
    if (draft == null) return
    if (draft === '' || Number.isNaN(Number(draft))) { setDraft(null); return }
    set(Number(draft))
  }

  const edge = fieldTone({ error, filled: num != null, disabled })
  const atMin = num != null && min != null && num <= min
  const atMax = num != null && max != null && num >= max
  const unitId = unit ? `${id}-unit` : null

  return (
    <FieldShell id={id} label={label} hint={hint} error={error} required={required}>
      <div className={`flex w-fit items-stretch ${className}`}>
        <button type="button" tabIndex={-1} data-pz-id={pzId} data-pz-entity-id={subEntity(rest, 'decrease')}
          onClick={() => by(-1)} disabled={locked || atMin} aria-label={`Decrease ${label ?? 'value'}`} title={`Decrease by ${step}`}
          className={`${STEP_BUTTON} border-r-0 ${error ? 'border-drop-accent' : 'border-line-field'}`}>
          <Minus size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        <div className="relative">
          <input
            id={id}
            type="text"
            inputMode={decimals(step) ? 'decimal' : 'numeric'}
            role="spinbutton"
            data-pz-id={pzId}
            value={shown}
            onChange={onType}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
            disabled={disabled}
            readOnly={readOnly}
            autoComplete="off"
            aria-valuenow={num ?? undefined}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(id, { error, hint, extra: unitId })}
            aria-required={required || undefined}
            className={`${CONTROL} h-9 w-24 text-right tabular-nums ${unit ? 'pr-12' : ''} ${edge}`}
            {...rest}
          />
          {unit && <span id={unitId} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-caption font-normal text-ink-soft">{unit}</span>}
        </div>
        <button type="button" tabIndex={-1} data-pz-id={pzId} data-pz-entity-id={subEntity(rest, 'increase')}
          onClick={() => by(1)} disabled={locked || atMax} aria-label={`Increase ${label ?? 'value'}`} title={`Increase by ${step}`}
          className={`${STEP_BUTTON} border-l-0 ${error ? 'border-drop-accent' : 'border-line-field'}`}>
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </FieldShell>
  )
}
