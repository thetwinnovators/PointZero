// src/pointzero/design/components/Misc.jsx — small building blocks:
// Card, Segmented control, Meter, EmptyState, Skeleton, Term (inline help).

import { useId, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { lookup } from '../../manifest/index.js'
import { ZERO } from './logoPaths.js'

// Corners (rollout, 2026-12-09): xl panels 18 px, md containers 10 px, card
// project cards 8 px, xs 4 px, none square.
const CARD_RADIUS = { xl: 'rounded-xl', md: 'rounded-md', card: 'rounded-card', xs: 'rounded-xs', none: 'rounded-none' }

/** A white surface with a soft shadow. `interactive` cards (ones you open) lift on hover. */
export function Card({ as: Tag = 'div', interactive = false, radius = 'xl', className = '', children, ...rest }) {
  const lift = interactive ? 'transition-[box-shadow,transform,border-color,translate] duration-200 ease-out-soft hover:-translate-y-0.5 hover:border-primary-soft hover:shadow-raised' : ''
  return <Tag className={`${CARD_RADIUS[radius] ?? CARD_RADIUS.xl} bg-page shadow-card ${lift} ${className}`} {...rest}>{children}</Tag>
}

/** A row of mutually exclusive options (e.g. Cards / Table). */
// A radio group (rollout, 2026-12-09): Tab reaches the chosen option only;
// the arrow keys, Home and End move and choose, as native radios do.
function moveSegment(e, options, value, onChange) {
  const i = options.findIndex((o) => o.value === value)
  const last = options.length - 1
  const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: last }[e.key]
  if (to === undefined) return
  e.preventDefault()
  const next = options[(to + options.length) % options.length]
  onChange(next.value)
  e.currentTarget.parentElement?.querySelector(`[data-segment="${CSS.escape(String(next.value))}"]`)?.focus()
}

export function Segmented({ pzId, label, value, options, onChange, size = 'md' }) {
  const lg = size === 'lg' // 40px, beside the 40px buttons
  const chosen = options.some((o) => o.value === value) ? value : options[0]?.value
  // 'bar': the dark tab bar of a project page's sections, like Analyse's results (user, 2026-12-06).
  const bar = size === 'bar'
  return (
    <div role="radiogroup" aria-label={label} className={bar ? 'pointer-events-auto flex max-w-full flex-wrap gap-1 rounded-xs bg-bar p-1 shadow-lift' : `inline-flex max-w-full flex-wrap gap-y-0.5 bg-line p-0.5 ${lg ? 'rounded-xs' : 'rounded-card'}`}>
      {options.map((o) => {
        const Icon = o.icon
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={o.value === chosen ? 0 : -1}
            data-segment={o.value}
            data-pz-id={pzId}
            data-pz-entity-id={o.value}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => moveSegment(e, options, chosen, onChange)}
            className={bar
              ? `inline-flex h-10 min-w-[9.5rem] items-center justify-center gap-1.5 rounded-xs px-7 text-body transition-[background-color,color] duration-200 ease-out-soft ${on ? 'bg-signal font-semibold text-page' : 'text-page hover:bg-page/10'}`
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
// never colour alone: solid (from the client, or done; public source in magenta),
// dashed (assumed, or unknown when empty), grey (can't find out). Each square
// names its thing on hover.
const UNIT_MARK = {
  'known-client': 'bg-primary',
  // Public source magenta, assumed light teal (user, 2026-12-09); assumed keeps its dashed edge.
  'known-public': 'border border-copilot bg-copilot',
  assumed: 'border border-dashed border-primary bg-primary-soft',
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

// The zero's inner window, where the pictogram shows what fills it.
const COUNTER = 'M28 18A2 2 0 0 1 30 16H50A2 2 0 0 1 52 18V46A2 2 0 0 1 50 48H30A2 2 0 0 1 28 46Z'

/** Is there a .0 button, or a link to another place, among these elements? */
function actionKinds(node, out = { agent: false, elsewhere: false }) {
  if (Array.isArray(node)) { node.forEach((n) => actionKinds(n, out)); return out }
  if (!node || typeof node !== 'object' || !node.props) return out
  if (node.props.variant === 'agent') out.agent = true
  if (node.props.to) out.elsewhere = true
  actionKinds(node.props.children, out)
  return out
}

/**
 * The .0 pictogram of an empty state (user, 2026-12-08: "use it for different
 * scenarios"), drawn from the PointZero mark. 'add': an empty zero, the dot
 * with a plus: nothing here yet, add it. 'agent': the dot in .0's
 * colour with sparks: .0 can draft it. 'elsewhere': the section's own
 * icon in the zero: what is missing comes from another place first.
 */
export function EmptyPictogram({ look = 'add', icon: Icon = null, size = 64 }) {
  if (look === 'elsewhere' && Icon) {
    return (
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" className="shrink-0">
        <rect x="2" y="42" width="14" height="14" rx="1.5" className="fill-signal" />
        <path d={ZERO} fillRule="evenodd" className="fill-primary-soft" />
        <path d={COUNTER} className="fill-primary-tint" />
        <Icon x={31} y={23} size={18} strokeWidth={2} className="text-primary" />
      </svg>
    )
  }
  if (look === 'agent') {
    return (
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" className="shrink-0">
        <path d={ZERO} fillRule="evenodd" className="fill-primary-soft" />
        <path d={COUNTER} className="fill-copilot-tint" />
        <path d="M34 26H46M34 32H46M34 38H41" strokeWidth="2.5" strokeLinecap="round" className="stroke-copilot-soft" />
        <rect x="2" y="42" width="14" height="14" rx="1.5" className="fill-copilot" />
        <path d="M9 37V32M3.5 39L1.5 36.5M14.5 39L16.5 36.5" strokeWidth="2" strokeLinecap="round" className="stroke-copilot" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" className="shrink-0">
      <path d="M24 9.5H56A2.5 2.5 0 0 1 58.5 12V52A2.5 2.5 0 0 1 56 54.5H26.6L21.5 49.4V12A2.5 2.5 0 0 1 24 9.5Z" strokeWidth="3" className="fill-page stroke-primary-soft" />
      <path d="M30 17.5H50A.5.5 0 0 1 50.5 18V46A.5.5 0 0 1 50 46.5H30A.5.5 0 0 1 29.5 46V18A.5.5 0 0 1 30 17.5Z" strokeWidth="2" className="fill-primary-tint stroke-primary-soft" />
      <rect x="2" y="42" width="14" height="14" rx="1.5" className="fill-signal" />
      <path d="M9 45.5V52.5M5.5 49H12.5" strokeWidth="2" strokeLinecap="round" className="stroke-page" />
    </svg>
  )
}

/**
 * `look` picks the pictogram; left out, it follows the way forward on offer:
 * a .0 button gives 'agent', a link elsewhere gives 'elsewhere', else 'add'.
 */
export function EmptyState({ icon: Icon, title, children, action, look = null }) {
  const kinds = actionKinds(action)
  const picked = look ?? (kinds.agent ? 'agent' : kinds.elsewhere ? 'elsewhere' : 'add')
  return (
    // No background (user, 2026-12-04, later: "remove background color"). No
    // dashed border and not a tall centred box: that read as a drag-and-drop
    // file uploader (user, 2026-12-04). A quiet note: the .0 pictogram on the
    // left, the words beside it, lined up with the text around it.
    <div className="flex items-start gap-5 py-2" data-pz-look={picked}>
      <EmptyPictogram look={picked} icon={Icon} />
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
