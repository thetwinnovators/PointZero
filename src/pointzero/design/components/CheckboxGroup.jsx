// src/pointzero/design/components/CheckboxGroup.jsx — several independent yes/no choices under one name
// (component library, 2026-12-09).
//
// A fieldset of Field.jsx Checkboxes. With `selectAll`, a first checkbox
// ticks or clears every enabled option and shows the mixed (indeterminate)
// state when only some are ticked; its description counts them ("2 of 5
// selected"), so the state is never told by the mark alone. Disabled
// options keep their value and are left out of select all.

import { Checkbox } from './Field.jsx'
import { Fieldset } from './Fieldset.jsx'

/**
 * @param {object} p
 * @param {string} p.pzId       anchor shared by every checkbox; each adds its value as entity id
 * @param {string} [p.entityId] prefix for the entity ids, when one screen has two groups
 * @param {{ value: string, label: string, description?: string, disabled?: boolean }[]} p.options
 * @param {string[]} p.value    the ticked values
 * @param {(next: string[]) => void} p.onChange
 * @param {string} [p.selectAll] label of the select-all checkbox, such as "All sections"
 */
export function CheckboxGroup({ pzId, entityId = '', legend, hint, error, required = false, hideLegend = false, options, value = [], onChange, selectAll = null, disabled = false, className = '' }) {
  const ent = (v) => (entityId ? `${entityId}-${v}` : v)
  const chosen = new Set(value)
  const usable = options.filter((o) => !o.disabled && !disabled)
  const onCount = usable.filter((o) => chosen.has(o.value)).length
  const all = usable.length > 0 && onCount === usable.length
  const mixed = onCount > 0 && !all

  // Keep the options' order in the value, whatever order they were ticked in.
  const ordered = (set) => options.map((o) => o.value).filter((v) => set.has(v))
  const toggle = (v, on) => {
    const next = new Set(value)
    if (on) next.add(v); else next.delete(v)
    onChange(ordered(next))
  }
  const toggleAll = () => {
    const next = new Set(value)
    for (const o of usable) { if (all) next.delete(o.value); else next.add(o.value) }
    onChange(ordered(next))
  }

  return (
    <Fieldset legend={legend} hint={hint} error={error} required={required} hideLegend={hideLegend} className={className}>
      {selectAll && (
        <Checkbox
          pzId={pzId}
          data-pz-entity-id={ent('all')}
          // The mixed state is a DOM property, not an attribute; set it whenever this renders.
          ref={(el) => { if (el) el.indeterminate = mixed }}
          label={selectAll}
          description={`${onCount} of ${usable.length} selected`}
          checked={all}
          disabled={disabled || usable.length === 0}
          onChange={toggleAll}
        />
      )}
      <div className={`flex flex-col gap-2 ${selectAll ? 'pl-6' : ''}`}>
        {options.map((o) => (
          <Checkbox
            key={o.value}
            pzId={pzId}
            data-pz-entity-id={ent(o.value)}
            label={o.label}
            description={o.description}
            checked={chosen.has(o.value)}
            disabled={disabled || o.disabled}
            aria-invalid={error ? true : undefined}
            onChange={(e) => toggle(o.value, e.target.checked)}
          />
        ))}
      </div>
    </Fieldset>
  )
}
