// src/pointzero/design/components/Tag.jsx — Tag and Chip (component library,
// 2026-12-09). Badge.jsx keeps the badges, which say a state.
//
//   Badge       a state: a tinted fill with an icon (VerdictBadge, StatusChip, Chip in Badge.jsx)
//   Tag         a label: an outline pill, no fill, so it never reads as a state or a button
//   FilterChip  a filter you turn on and off: a button with aria-pressed; on, it is
//               filled and shows a check, so the state is shape as well as colour
//   PickChip    something you picked, with a Remove button (tag input, multi-select)
//   ChoiceChips one choice from a row of chips: a radio group, the chosen chip filled
//
// All are small pills (rounded-pill) with 14 px text. Chips are 32 px tall, a
// comfortable hit area; tags are 24 px, since you do not press them.

import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'

const TAG_TONES = {
  neutral: 'border-line-field text-ink',
  primary: 'border-primary-soft text-ink',
  agent: 'border-agent-line text-ink',
}

/** A label on something: a keyword, an audience, a source type. Not interactive. */
export function Tag({ icon: Icon = null, tone = 'neutral', children, className = '' }) {
  return (
    <span className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-pill border bg-page px-2.5 text-caption font-normal ${TAG_TONES[tone] ?? TAG_TONES.neutral} ${className}`}>
      {Icon && <Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-ink-soft" />}
      {children}
    </span>
  )
}

/**
 * A filter you switch on and off. `count` (optional) is how many items it
 * would show. Group several in a role="group" with a label.
 */
export function FilterChip({ pzId, entityId, pressed, onPressedChange, count = null, disabled = false, children }) {
  return (
    <button
      type="button"
      data-pz-id={pzId}
      data-pz-entity-id={entityId}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={() => onPressedChange(!pressed)}
      className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-pill border px-3 text-caption font-semibold transition-[background-color,border-color] duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none disabled:cursor-not-allowed disabled:border-line disabled:bg-page disabled:text-ink-muted ${pressed ? 'border-primary bg-primary-tint text-heading hover:bg-primary-soft' : 'border-line-field bg-page text-ink hover:border-ink-muted hover:bg-tray'}`}
    >
      {pressed && <Check size={16} strokeWidth={1.5} aria-hidden="true" className="-ml-0.5 shrink-0 text-primary" />}
      {children}
      {count != null && <span className="font-normal tabular-nums text-ink-soft">{count}</span>}
    </button>
  )
}

/** Something picked, with its own Remove button. `label` is the plain-text name, for the button's name. */
export function PickChip({ pzId, entityId, label, onRemove, children = null }) {
  return (
    <span className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-pill border border-primary-soft bg-primary-tint pl-3 pr-1 text-caption font-semibold text-heading">
      {children ?? label}
      <button
        type="button"
        data-pz-id={pzId}
        data-pz-entity-id={entityId}
        onClick={onRemove}
        aria-label={`Remove ${label}`}
        className="inline-flex h-6 w-6 items-center justify-center rounded-pill text-ink hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
      >
        <X size={16} strokeWidth={1.5} aria-hidden="true" />
      </button>
    </span>
  )
}

// One choice from a row of chips (rollout, 2026-12-09): a radio group, so Tab
// reaches the chosen chip and the arrow keys, Home and End move and choose.
// The chosen chip is filled in the dot colour (user, 2026-12-09). `count`
// (optional) is how many items the choice would show. size "sm" is 28 px with
// 13 px text, for dense panels such as the Project audit.
// Focus the chosen chip after the screen redraws: a choice may move the row
// (the Projects toolbar is drawn in another place when nothing matches), so
// the row that renders with that choice takes the focus, new or not.
let pendingFocus = null
function focusChoice(label, value) {
  pendingFocus = { label, value }
}

function moveChoice(e, label, options, value, onChange) {
  const i = options.findIndex((o) => o.value === value)
  const last = options.length - 1
  const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: last }[e.key]
  if (to === undefined) return
  e.preventDefault()
  const next = options[(to + options.length) % options.length]
  onChange(next.value)
  focusChoice(label, next.value)
}

/**
 * @param {{ value: string, label: import('react').ReactNode, count?: number, entityId?: string, title?: string }[]} p.options
 */
export function ChoiceChips({ pzId, label, value, options, onChange, size = 'md', className = '' }) {
  const sm = size === 'sm'
  const chosen = options.some((o) => o.value === value) ? value : options[0]?.value
  const row = useRef(null)
  useEffect(() => {
    if (pendingFocus?.label !== label || pendingFocus.value !== chosen) return
    pendingFocus = null
    row.current?.querySelector(`[data-choice="${CSS.escape(String(chosen))}"]`)?.focus()
  })
  return (
    <div ref={row} role="radiogroup" aria-label={label} className={`flex flex-wrap ${sm ? 'gap-1.5' : 'gap-2'} ${className}`}>
      {options.map((o) => {
        const on = o.value === chosen
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
            data-pz-id={pzId} data-pz-entity-id={o.entityId ?? o.value} data-choice={o.value} title={o.title}
            onClick={() => { onChange(o.value); focusChoice(label, o.value) }} onKeyDown={(e) => moveChoice(e, label, options, chosen, onChange)}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-pill border font-semibold transition-colors duration-150 ease-out-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none ${sm ? 'h-7 px-3 text-chip' : 'h-9 px-4 text-caption'} ${on ? 'border-signal bg-signal text-page' : 'border-line bg-page text-heading hover:border-primary hover:bg-primary-tint'}`}>
            {o.label}
            {o.count != null && <span className={`font-data font-normal tabular-nums ${on ? 'text-page' : 'text-ink-soft'}`}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}
