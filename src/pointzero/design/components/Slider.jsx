// src/pointzero/design/components/Slider.jsx — pick a value, or a range, on a scale (component library, 2026-12-09).
//
// Native range inputs, so the WAI-ARIA slider keyboard comes with them:
// arrow keys step, Page Up and Page Down jump, Home and End go to the ends.
// The current value is always written out beside the label, and the same
// words go to aria-valuetext, so a screen reader announces "3, sometimes
// painful" rather than a bare number. The visible value is aria-hidden to
// avoid hearing it twice. Teal via accent-color; square focus ring.
//
//   Slider       one value: a pain rating, a score weight
//   RangeSlider  a low and a high value: two sliders in a fieldset ("Lowest",
//                "Highest"), each kept on its own side of the other, which is
//                easier to reach by keyboard and touch than two thumbs on one track

import { useId } from 'react'
import { FieldMessage, Fieldset } from './Fieldset.jsx'

const TRACK = 'h-6 w-full cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed'

function Ends({ min, max, format, minLabel, maxLabel }) {
  return (
    <div aria-hidden="true" className="flex justify-between gap-4 text-caption font-normal text-ink-soft">
      <span>{minLabel ?? format(min)}</span>
      <span className="text-right">{maxLabel ?? format(max)}</span>
    </div>
  )
}

/**
 * @param {object} p
 * @param {number} p.value
 * @param {(value: number) => void} p.onChange
 * @param {(value: number) => string} [p.format]  the value in words; shown and announced
 * @param {string} [p.minLabel]  words under the low end ("1, not painful"); defaults to format(min)
 * @param {string} [p.maxLabel]  words under the high end
 */
export function Slider({ pzId, label, hint, error, min = 0, max = 100, step = 1, value, onChange, format = String, minLabel, maxLabel, disabled = false, className = '', ...rest }) {
  const id = useId()
  const msg = error || hint ? `${id}-msg` : undefined
  const text = format(value)
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-end justify-between gap-3">
        <label htmlFor={id} className="text-body font-semibold text-ink">{label}</label>
        <span aria-hidden="true" className={`text-body font-semibold tabular-nums ${disabled ? 'text-ink-muted' : 'text-heading'}`}>{text}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
        data-pz-id={pzId}
        aria-valuetext={text}
        aria-invalid={error ? true : undefined}
        aria-describedby={msg}
        className={`${TRACK} ${className}`}
        {...rest}
      />
      <Ends min={min} max={max} format={format} minLabel={minLabel} maxLabel={maxLabel} />
      <FieldMessage id={msg} hint={hint} error={error} />
    </div>
  )
}

/**
 * @param {[number, number]} p.value  [low, high]
 * @param {(next: [number, number]) => void} p.onChange
 * @param {string} [p.entityId]  prefix for the two entity ids (`-low`, `-high`)
 */
export function RangeSlider({ pzId, entityId = 'range', legend, hint, error, required = false, min = 0, max = 100, step = 1, value, onChange, format = String, minLabel, maxLabel, lowLabel = 'Lowest', highLabel = 'Highest', disabled = false }) {
  const id = useId()
  const [lo, hi] = value
  const row = (which, v, set) => (
    <div className="grid grid-cols-[5.5rem_1fr] items-center gap-3">
      <label htmlFor={`${id}-${which}`} className={`text-caption font-semibold ${disabled ? 'text-ink-muted' : 'text-ink'}`}>{which === 'low' ? lowLabel : highLabel}</label>
      <input
        id={`${id}-${which}`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onChange={(e) => set(Number(e.target.value))}
        disabled={disabled}
        data-pz-id={pzId}
        data-pz-entity-id={`${entityId}-${which}`}
        aria-valuetext={format(v)}
        aria-invalid={error ? true : undefined}
        className={TRACK}
      />
    </div>
  )
  return (
    <Fieldset legend={legend} hint={hint} error={error} required={required}>
      <p aria-hidden="true" className={`text-body font-semibold tabular-nums ${disabled ? 'text-ink-muted' : 'text-heading'}`}>{format(lo)} to {format(hi)}</p>
      {row('low', lo, (v) => onChange([Math.min(v, hi), hi]))}
      {row('high', hi, (v) => onChange([lo, Math.max(v, lo)]))}
      <div className="pl-[6.25rem]"><Ends min={min} max={max} format={format} minLabel={minLabel} maxLabel={maxLabel} /></div>
    </Fieldset>
  )
}
