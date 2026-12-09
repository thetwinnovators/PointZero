// src/pointzero/design/components/RadioGroup.jsx — one choice from a few (component library, 2026-12-09).
//
// Native radio buttons sharing one name inside a fieldset, so the browser
// gives the WAI-ARIA radio group keyboard for free: Tab enters the group at
// the chosen option, arrow keys move and choose, Tab leaves. Two looks:
//
//   RadioGroup  a list of round marks with labels (and an optional line each)
//   RadioCards  each option a bordered box with an icon, like the coding tool
//               picker on Build and the start questions on Home. The real
//               radio is visually hidden inside the box; the box shows the
//               focus ring and, when chosen, a teal border plus a check or a
//               filled mark, so colour is never the only signal.

import { useId } from 'react'
import { Check } from 'lucide-react'
import { Fieldset } from './Fieldset.jsx'

const FOCUS_WITHIN = 'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus'

/**
 * @param {object} p
 * @param {string} p.pzId       anchor shared by every option; each adds its value as entity id
 * @param {string} [p.entityId] prefix for the entity ids, when one screen has two groups
 * @param {{ value: string, label: string, description?: string, disabled?: boolean }[]} p.options
 * @param {string|null} p.value the chosen value, or null for none yet
 * @param {(value: string) => void} p.onChange
 * @param {boolean} [p.inline]  options side by side (two or three short labels)
 */
export function RadioGroup({ pzId, entityId = '', legend, hint, error, required = false, hideLegend = false, options, value, onChange, disabled = false, inline = false, className = '' }) {
  const name = useId()
  const ent = (v) => (entityId ? `${entityId}-${v}` : v)
  return (
    <Fieldset legend={legend} hint={hint} error={error} required={required} hideLegend={hideLegend} className={className}>
      <div className={inline ? 'flex flex-wrap gap-x-6 gap-y-2' : 'flex flex-col gap-2'}>
        {options.map((o) => {
          const id = `${name}-${o.value}`
          const off = disabled || o.disabled
          return (
            <div key={o.value} className="flex items-start gap-2">
              <input
                id={id}
                type="radio"
                name={name}
                value={o.value}
                checked={value === o.value}
                onChange={() => onChange(o.value)}
                disabled={off}
                data-pz-id={pzId}
                data-pz-entity-id={ent(o.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={o.description ? `${id}-desc` : undefined}
                className="mt-[3px] h-4 w-4 flex-shrink-0 cursor-pointer accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed"
              />
              <label htmlFor={id} className={`select-none text-body ${off ? 'cursor-not-allowed text-ink-muted' : 'cursor-pointer text-ink'}`}>
                {o.label}
                {o.description && <span id={`${id}-desc`} className="block text-caption font-normal text-ink-soft">{o.description}</span>}
              </label>
            </div>
          )
        })}
      </div>
    </Fieldset>
  )
}

/**
 * Radio cards: the same group, each option a box with an icon.
 * @param {{ value: string, label: string, description?: string, icon?: import('react').ComponentType, disabled?: boolean }[]} p.options
 * @param {'compact'|'card'} [p.look]  compact: 40 px boxes in a row, a check when chosen (the coding
 *        tool picker); card: a box with a mark, an icon and a line of description (the start questions)
 * @param {1|2|3} [p.columns]  card look only: columns from the small breakpoint up (1: one option a line)
 */
export function RadioCards({ pzId, entityId = '', legend, hint, error, required = false, hideLegend = false, options, value, onChange, disabled = false, look = 'card', columns = 2, className = '' }) {
  const name = useId()
  const ent = (v) => (entityId ? `${entityId}-${v}` : v)
  const compact = look === 'compact'
  const grid = compact ? 'flex flex-wrap gap-2' : columns === 1 ? 'grid gap-3' : `grid gap-3 sm:grid-cols-2 ${columns === 3 ? 'lg:grid-cols-3' : ''}`
  return (
    <Fieldset legend={legend} hint={hint} error={error} required={required} hideLegend={hideLegend} className={className}>
      <div className={grid}>
        {options.map((o) => {
          const on = value === o.value
          const off = disabled || o.disabled
          const Icon = o.icon
          const id = `${name}-${o.value}`
          const frame = off
            ? 'cursor-not-allowed border-line bg-subtle text-ink-muted'
            : on
              ? 'cursor-pointer border-primary bg-primary-tint text-heading shadow-[inset_0_0_0_1px_var(--color-primary)]'
              : `cursor-pointer bg-page text-ink hover:border-ink ${error ? 'border-drop-accent' : 'border-line-field'}`
          const radio = (
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={on}
              onChange={() => onChange(o.value)}
              disabled={off}
              data-pz-id={pzId}
              data-pz-entity-id={ent(o.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={o.description ? `${id}-desc` : undefined}
              className="sr-only"
            />
          )
          if (compact) {
            return (
              <label key={o.value} className={`inline-flex h-10 items-center gap-2 rounded-none border px-4 text-body transition-[background-color,border-color,color] duration-150 ease-out-soft motion-reduce:transition-none ${on ? 'font-semibold' : ''} ${frame} ${FOCUS_WITHIN}`}>
                {radio}
                {Icon && <Icon size={20} strokeWidth={1.5} aria-hidden="true" className={on ? 'text-primary' : off ? 'text-ink-muted' : 'text-ink-soft'} />}
                {o.label}
                {on && <Check size={16} strokeWidth={2} aria-hidden="true" className="text-primary" />}
                {/* Compact boxes have no room for the line; screen readers still hear it. */}
                {o.description && <span id={`${id}-desc`} className="sr-only">{o.description}</span>}
              </label>
            )
          }
          return (
            <label key={o.value} className={`flex items-start gap-3 rounded-card border p-4 transition-[background-color,border-color] duration-150 ease-out-soft motion-reduce:transition-none ${frame} ${FOCUS_WITHIN}`}>
              {radio}
              {/* Round via the pill token: allowed for radio marks (user, 2026-12-03). */}
              <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-pill border-2 bg-page ${on ? 'border-primary' : 'border-ink-muted'}`}>
                {on && <span className="h-2.5 w-2.5 rounded-pill bg-primary" />}
              </span>
              {Icon && <Icon size={20} strokeWidth={1.5} aria-hidden="true" className={`mt-0.5 shrink-0 ${on ? 'text-primary' : off ? 'text-ink-muted' : 'text-ink'}`} />}
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-body font-semibold">{o.label}</span>
                {o.description && <span id={`${id}-desc`} className={`text-caption font-normal ${off ? 'text-ink-muted' : 'text-ink-soft'}`}>{o.description}</span>}
              </span>
            </label>
          )
        })}
      </div>
    </Fieldset>
  )
}
