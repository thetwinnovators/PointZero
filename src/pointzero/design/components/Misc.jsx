// src/pointzero/design/components/Misc.jsx — small building blocks:
// Card, Segmented control, Meter, EmptyState, Skeleton, Term (inline help).

import { useId, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { lookup } from '../../manifest/index.js'

/** A white surface with a soft shadow. `interactive` cards (ones you open) lift on hover. */
export function Card({ as: Tag = 'div', interactive = false, className = '', children, ...rest }) {
  const lift = interactive ? 'transition-[box-shadow,transform,border-color,translate] duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-primary-soft hover:shadow-raised' : ''
  return <Tag className={`rounded-xl bg-page shadow-card ${lift} ${className}`} {...rest}>{children}</Tag>
}

/** A row of mutually exclusive options (e.g. Cards / Table). */
export function Segmented({ pzId, label, value, options, onChange, size = 'md' }) {
  const lg = size === 'lg' // 40px, beside the 40px buttons
  // 'bar': the dark tab bar of a project page's sections, like Analyse's results (user, 2026-12-06).
  const bar = size === 'bar'
  return (
    <div role="radiogroup" aria-label={label} className={bar ? 'pointer-events-auto flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1 shadow-lift' : `inline-flex bg-line p-0.5 ${lg ? 'rounded-xs' : 'rounded-card'}`}>
      {options.map((o) => {
        const Icon = o.icon
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-pz-id={pzId}
            data-pz-entity-id={o.value}
            onClick={() => onChange(o.value)}
            className={bar
              ? `inline-flex h-10 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-xs px-7 text-body transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-title font-semibold text-page' : 'text-page hover:bg-page/10'}`
              : `inline-flex items-center gap-1.5 ${lg ? 'h-9 rounded-xs px-3' : 'h-7 rounded-sm px-2.5'} text-caption transition-[background-color,box-shadow,color] duration-150 ease-out-soft ${on ? 'bg-page text-heading shadow-tab [&>svg]:text-primary' : 'text-ink-soft hover:bg-page/60'}`}
          >
            {Icon && <Icon size={bar ? 16 : 14} strokeWidth={1.5} aria-hidden="true" />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// One square per thing counted, never a horizontal bar (user, 2026-12-08: "no
// horizontal bar graphs any where"). Shape and fill carry the state, so it is
// never colour alone: solid (from the client, or done), ring (public source),
// dashed (assumed, or unknown when empty), grey (can't find out). Each square
// names its thing on hover.
const UNIT_MARK = {
  'known-client': 'bg-primary',
  'known-public': 'border border-primary bg-primary-tint',
  assumed: 'border border-dashed border-ink-soft bg-park-tint',
  unknown: 'border border-dashed border-ink-muted bg-page',   // 3.1:1 on white, the floor for a mark
  unavailable: 'border border-ink-muted bg-line-field',       // can't find out: left out of the percentage
  done: 'bg-primary',
  open: 'border border-ink-muted bg-page',
}
const UNIT_PX = { sm: 8, md: 12, lg: 18 }

/**
 * `units`: [{ key, state, title }] with state one of UNIT_MARK's keys. `pct`
 * (0–100) is what the meter reports to assistive technology; `cols` wraps the
 * squares into rows (a 6 × 2 block on a card).
 */
export function UnitMeter({ units, label, valueText, pct, size = 'sm', cols, className = '' }) {
  const px = UNIT_PX[size] ?? UNIT_PX.sm
  const n = cols ?? units.length
  return (
    <span
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={valueText}
      className={`inline-grid shrink-0 ${size === 'lg' ? 'gap-1' : 'gap-0.5'} ${className}`}
      style={{ gridTemplateColumns: `repeat(${n}, ${px}px)` }}
    >
      {units.map((u, i) => (
        <span key={u.key ?? i} title={u.title} className={`block rounded-xs ${UNIT_MARK[u.state] ?? UNIT_MARK.open}`} style={{ width: px, height: px }} />
      ))}
    </span>
  )
}

/** One square on its own, for a legend. Decorative: the words beside it carry the meaning. */
export function UnitMark({ state, size = 'md' }) {
  const px = UNIT_PX[size] ?? UNIT_PX.md
  return <span aria-hidden="true" className={`block shrink-0 rounded-xs ${UNIT_MARK[state] ?? UNIT_MARK.open}`} style={{ width: px, height: px }} />
}

/** `done` of `total`, as squares: done first, then open. */
function countUnits(done, total, what = 'item') {
  return Array.from({ length: Math.max(0, total) }, (_, i) => ({ key: i, state: i < done ? 'done' : 'open', title: `${what} ${i + 1}: ${i < done ? 'yes' : 'not yet'}` }))
}

/**
 * A count with its value spelled out (never a mark alone). Pass `done` and
 * `total` for whole things (pillars); a bare `value` (0–1) shows ten squares,
 * one per tenth.
 */
export function Meter({ value, label, valueText, done, total, what }) {
  const whole = Number.isFinite(done) && Number.isFinite(total) && total > 0
  const frac = whole ? done / total : Math.max(0, Math.min(1, value ?? 0))
  const units = whole ? countUnits(done, total, what) : countUnits(Math.round(frac * 10), 10, 'Tenth')
  return (
    <div className="flex items-center gap-2">
      <UnitMeter units={units} label={label} valueText={valueText} pct={Math.round(frac * 100)} />
      <span className="text-caption font-normal tabular-nums text-ink-soft">{valueText}</span>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    // No background (user, 2026-12-04, later: "remove background color"; the
    // light teal is now only behind the icon). No dashed border and not a tall
    // centred box: that read as a drag-and-drop file uploader (user,
    // 2026-12-04). A quiet note: the icon on the left, the words beside it,
    // lined up with the text around it.
    <div className="flex items-start gap-4 py-2">
      {Icon && (
        <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-sm bg-primary-tint">
          <Icon size={20} strokeWidth={1.5} className="text-primary" />
        </span>
      )}
      <div className="flex min-w-0 flex-col items-start gap-1">
        <h2 className="text-h3 text-heading">{title}</h2>
        {children && <p className="max-w-[70ch] text-body text-ink">{children}</p>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  )
}

export function Skeleton({ className = '' }) {
  return <div className={`pz-skeleton rounded-sm ${className}`} aria-hidden="true" />
}

/**
 * A scoring term with its definition on hover or focus (PRD §6.3). The text
 * comes from the manifest's concept entry, the same text Copilot explains
 * from; the component never carries its own copy.
 */
export function Term({ concept, children }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const entry = lookup(concept)
  if (!entry) return <>{children}</>
  return (
    <span className="relative inline-flex items-center gap-1">
      {children}
      <button
        type="button"
        data-pz-id="help.term"
        data-pz-entity-id={concept}
        aria-label={`What is ${entry.term}?`}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
        className="inline-flex h-4 w-4 items-center justify-center rounded-xs text-primary"
      >
        <HelpCircle size={13} strokeWidth={1.5} aria-hidden="true" />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          // Dark, so it stands out from the cards (user, 2026-12-05).
          className="absolute left-0 top-full z-30 mt-1 w-64 rounded-xs bg-bar p-3 text-caption font-normal text-page shadow-raised"
        >
          <span className="block font-semibold">{entry.term}</span>
          {entry.definition}
        </span>
      )}
    </span>
  )
}
