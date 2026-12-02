// src/pointzero/views/home/ModeCards.jsx — the two kinds of project, as two
// cards to choose from (Client Discovery update §2.4, CD-1). Native radio
// buttons underneath, so arrow keys, focus and screen readers work as for any
// radio group; the card is the label.

import { Lightbulb, Building2, Check } from 'lucide-react'
import { MODES } from '../../core/clientDiscovery.js'

const ICON = { idea: Lightbulb, client_discovery: Building2 }

export default function ModeCards({ value, onChange }) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="sr-only">What kind of project?</legend>
      <ModeCard pzId="home.mode.idea" m={MODES.idea} value={value} onChange={onChange} />
      <ModeCard pzId="home.mode.client" m={MODES.client_discovery} value={value} onChange={onChange} />
    </fieldset>
  )
}

function ModeCard({ pzId, m, value, onChange }) {
  const Icon = ICON[m.key]
  const on = value === m.key
  return (
    <label
      data-pz-id={pzId}
      className={`group relative flex cursor-pointer items-start gap-3 rounded-md border bg-page p-4 transition-[border-color,box-shadow] duration-200 ease-out-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'border-primary shadow-raised' : 'border-line shadow-card hover:border-ink-muted hover:shadow-raised'}`}
    >
      <input type="radio" name="project-mode" value={m.key} checked={on} onChange={() => onChange(m.key)} className="sr-only" />
      <span aria-hidden="true" className={`inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-md border ${on ? 'border-primary bg-primary-tint text-primary' : 'border-line bg-subtle text-ink'}`}>
        <Icon size={18} strokeWidth={1.5} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 pr-6">
        <span className="text-body font-semibold text-ink">{m.title}</span>
        <span className="text-caption font-normal text-ink">{m.text}</span>
      </span>
      <span aria-hidden="true" className={`absolute right-3 top-3 inline-flex h-5 w-5 items-center justify-center rounded-pill border ${on ? 'border-primary bg-primary text-page' : 'border-ink-muted bg-page text-page'}`}>
        {on && <Check size={12} strokeWidth={2} />}
      </span>
    </label>
  )
}
