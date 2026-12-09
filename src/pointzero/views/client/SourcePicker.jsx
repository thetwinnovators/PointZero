// src/pointzero/views/client/SourcePicker.jsx — where a Define fact came from, as
// one chip beside the field's label that opens a short menu (UX review X1,
// user 2026-12-08: "improve the look and feel"). It replaced four always-on
// choices under every field. The chip uses the same icon, word and tint as the
// tracker's BasisBadge, so one source looks the same everywhere. Its colours are
// the What you know legend's (user, 2026-12-09), from BASIS[...].cls.

import { ChevronDown, FileText } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'
import { BASIS_ICON } from './basisIcons.js'
import { shortSource } from './sourceText.js'
import { PointIcon } from '../../design/components/Logo.jsx'
import { MenuButton } from '../../design/components/Menu.jsx'

const SOURCE_OPTIONS = [
  { value: 'known-client', label: 'From client', hint: 'In their files, or they told you' },
  { value: 'known-public', label: 'Public source', hint: 'A website or report you can cite' },
  { value: 'assumed', label: 'Assumed', hint: 'Your own belief, to check' },
  { value: 'assumed-ai', label: 'AI assumed', hint: '.0 guessed it, to check' },
  // User, 2026-12-08: a way to say a fact cannot be found, so PointZero stops asking for it.
  { value: 'unavailable', label: "Can't find out", hint: 'Nobody can say. Left out of what you know' },
]

function Mark({ value, size = 14, className = 'shrink-0' }) {
  if (value === 'assumed-ai') return <PointIcon size={size} className={`${className} text-primary`} aria-hidden="true" />
  const Icon = BASIS_ICON[value] ?? BASIS_ICON.unknown
  return <Icon size={size} strokeWidth={1.5} className={className} aria-hidden="true" />
}

// One icon per option for the menu (Menu.jsx draws `icon` at 16 px). The
// menu's own colour class is left out, so each mark keeps its colour.
const OPTION_ICON = Object.fromEntries(SOURCE_OPTIONS.map((o) => [o.value, function OptionMark({ size }) { return <Mark value={o.value} size={size} className="mt-0.5 shrink-0" /> }]))

/**
 * `value` is the chosen source (one of SOURCE_OPTIONS). `unknown` shows the chip
 * as Unknown when the answer only says it is missing; the menu still shows the
 * chosen source, so nothing is lost.
 */
export function SourcePicker({ pzId, fieldLabel, value, unknown = false, allowUnavailable = false, onChange }) {
  const options = allowUnavailable ? SOURCE_OPTIONS : SOURCE_OPTIONS.filter((o) => o.value !== 'unavailable')
  const shown = unknown ? 'unknown' : value
  const current = options.find((o) => o.value === value)
  const chipText = unknown ? BASIS.unknown.short : (current?.label ?? BASIS.unknown.short)
  const tint = (BASIS[shown === 'assumed-ai' ? 'assumed' : shown] ?? BASIS.unknown).cls
  const items = options.map((o) => ({
    id: o.value, label: o.label, hint: o.hint, icon: OPTION_ICON[o.value],
    kind: 'radio', checked: o.value === value, pzId, entityId: o.value,
    onSelect: () => onChange(o.value),
  }))

  // The menu (Menu.jsx) opens on click, Down or Up; arrow keys, Home, End and
  // a typed letter move; Esc closes it and returns focus to the chip.
  return (
    <MenuButton
      pzId="frame.intake.basis.menu"
      menuLabel={`Where "${fieldLabel}" came from`}
      items={items}
      align="end"
      trigger={(props) => (
        <button
          {...props}
          type="button"
          data-pz-id="frame.intake.basis.chip"
          aria-label={`Where "${fieldLabel}" came from: ${chipText}. Change`}
          className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-pill border pl-2.5 pr-2 text-caption transition-shadow duration-150 ease-out-soft hover:shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${tint}`}
        >
          <Mark value={shown} />
          {chipText}
          <ChevronDown size={14} strokeWidth={1.5} className={`transition-transform duration-150 ${props['aria-expanded'] ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
    />
  )
}

export function SourceLine({ pzId, entityId, source }) {
  return (
    <p data-pz-id={pzId} data-pz-entity-id={entityId} title={source} className="flex min-w-0 items-center gap-1.5 text-caption font-normal text-ink-soft">
      <FileText size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{shortSource(source)}</span>
      <span className="sr-only">. Full source: {source}</span>
    </p>
  )
}
