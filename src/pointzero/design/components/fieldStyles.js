// src/pointzero/design/components/fieldStyles.js — shared looks for the newer input components
// (component library, phase 5, 2026-12-09).
//
// The same control as Field.jsx (square corners, inset shade, teal edge once
// filled, error edge wins), so a password, stepper, combo box, multi-select,
// listbox or tag input sits beside a TextField without looking different.

export const CONTROL = 'w-full rounded-none border px-3 text-body text-ink shadow-[inset_0_1px_2px_var(--color-subtle)] transition-colors duration-150 ease-out-soft motion-reduce:transition-none hover:border-ink focus-visible:outline-2 focus-visible:outline-focus focus-visible:outline-offset-0 disabled:bg-subtle disabled:text-ink-muted'

/** A box that holds chips and an input: the box draws the edge and the focus ring. */
export const BOX = 'flex w-full flex-wrap items-center gap-1.5 rounded-none border px-2 py-1 text-body text-ink shadow-[inset_0_1px_2px_var(--color-subtle)] transition-colors duration-150 ease-out-soft motion-reduce:transition-none hover:border-ink has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-focus has-[input:focus-visible]:outline-offset-0'

/** Edge and fill: an error wins, then filled (teal edge on light teal), then empty. */
export function fieldTone({ error, filled, disabled = false }) {
  if (disabled) return 'border-line bg-subtle text-ink-muted'
  if (error) return 'border-drop-accent bg-page'
  if (filled) return 'border-primary pz-field-filled'
  return 'border-line-field bg-page'
}

/** The aria-describedby value for a field with a hint or error under it. */
export function describedBy(id, { error, hint, extra } = {}) {
  return [error || hint ? `${id}-msg` : null, extra].filter(Boolean).join(' ') || undefined
}

/** Builds a sub-element's entity id from the field's own, so two fields on one page never share one. */
export function subEntity(rest, part) {
  const base = rest?.['data-pz-entity-id']
  return base ? `${base}-${part}` : part
}
