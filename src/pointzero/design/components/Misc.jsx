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
    <div role="radiogroup" aria-label={label} className={bar ? 'pointer-events-auto flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1 shadow-lift' : `inline-flex bg-line p-0.5 ${lg ? 'rounded-xs' : 'rounded-md'}`}>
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
              ? `inline-flex h-10 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-xs px-7 text-body transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-primary-tint font-semibold text-heading [&>svg]:text-primary' : 'text-page hover:bg-page/10'}`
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

/** A 0–1 bar with its value spelled out (never a bar alone). */
export function Meter({ value, label, valueText }) {
  const pct = Math.round(Math.max(0, Math.min(1, value ?? 0)) * 100)
  return (
    <div className="flex items-center gap-2">
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={valueText}
        className="h-1.5 w-16 overflow-hidden rounded-xs bg-line-field"
      >
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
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
