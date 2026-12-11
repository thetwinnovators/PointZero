// src/pointzero/views/client/SourcePicker.jsx — where a Define fact came from, as
// one chip beside the field's label that opens a short menu (UX review X1,
// user 2026-12-08: "improve the look and feel"). It replaced four always-on
// choices under every field. The chip uses the same icon, word and tint as the
// tracker's BasisBadge, so one source looks the same everywhere. Its colours are
// the What you know legend's (user, 2026-12-09), from BASIS[...].cls. The chip
// and menu are ChipMenu, shared with a hypothesis's status (user, 2026-12-10).

import { FileText } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'
import { BASIS_ICON } from './basisIcons.js'
import { shortSource } from './sourceText.js'
import { PointIcon } from '../../design/components/Logo.jsx'
import ChipMenu from '../components/ChipMenu.jsx'

const SOURCE_OPTIONS = [
  { value: 'known-client', label: 'From client', hint: 'In their files, or they told you' },
  { value: 'known-public', label: 'Public source', hint: 'A website or report you can cite' },
  { value: 'assumed', label: 'Assumed', hint: 'Your own belief, to check' },
  { value: 'assumed-ai', label: 'AI assumed', hint: '.0 guessed it, to check' },
  // User, 2026-12-08: a way to say a fact cannot be found, so PointZero stops asking for it.
  { value: 'unavailable', label: "Can't find out", hint: 'Nobody can say. Left out of what you know' },
]

function markFor(value) {
  return function SourceMark({ size = 14, className = 'shrink-0' }) {
    if (value === 'assumed-ai') return <PointIcon size={size} className={`${className} text-primary`} aria-hidden="true" />
    const Icon = BASIS_ICON[value] ?? BASIS_ICON.unknown
    return <Icon size={size} strokeWidth={1.5} className={className} aria-hidden="true" />
  }
}
const MARK = Object.fromEntries([...SOURCE_OPTIONS.map((o) => o.value), 'unknown'].map((v) => [v, markFor(v)]))

/**
 * `value` is the chosen source (one of SOURCE_OPTIONS). `unknown` shows the chip
 * as Unknown when the answer only says it is missing; the menu still shows the
 * chosen source, so nothing is lost.
 */
export function SourcePicker({ pzId, fieldLabel, value, unknown = false, allowUnavailable = false, onChange }) {
  const options = (allowUnavailable ? SOURCE_OPTIONS : SOURCE_OPTIONS.filter((o) => o.value !== 'unavailable'))
    .map((o) => ({ ...o, Icon: MARK[o.value] }))
  const shown = unknown || !options.some((o) => o.value === value) ? 'unknown' : value
  const text = shown === 'unknown' ? BASIS.unknown.short : options.find((o) => o.value === value).label
  const tint = (BASIS[shown === 'assumed-ai' ? 'assumed' : shown] ?? BASIS.unknown).cls
  return (
    <ChipMenu menuPzId="frame.intake.basis.menu" pzId="frame.intake.basis.chip" itemPzId={pzId}
      menuLabel={`Where "${fieldLabel}" came from`} chipLabel={`Where "${fieldLabel}" came from`}
      options={options} value={value} chipIcon={MARK[shown]}
      text={text} tint={tint} onChange={onChange} />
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
