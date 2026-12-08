// src/pointzero/views/client/SourcePicker.jsx — where a Define fact came from, as
// one chip beside the field's label that opens a short menu (UX review X1,
// user 2026-12-08: "improve the look and feel"). It replaced four always-on
// choices under every field. The chip uses the same icon, word and tint as the
// tracker's BasisBadge, so one source looks the same everywhere.

import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, FileText } from 'lucide-react'
import { BASIS } from '../../core/clientDiscovery.js'
import { BASIS_ICON } from './basisIcons.js'
import { shortSource } from './sourceText.js'
import { PointIcon } from '../../design/components/Logo.jsx'

const SOURCE_OPTIONS = [
  { value: 'known-client', label: 'From client', hint: 'In their files, or they told you' },
  { value: 'known-public', label: 'Public source', hint: 'A website or report you can cite' },
  { value: 'assumed', label: 'Assumed', hint: 'Your own belief, to check' },
  { value: 'assumed-ai', label: 'AI assumed', hint: 'Agent .0 guessed it, to check' },
  // User, 2026-12-08: a way to say a fact cannot be found, so PointZero stops asking for it.
  { value: 'unavailable', label: "Can't find out", hint: 'Nobody can say. Left out of what you know' },
]

function Mark({ value, size = 14 }) {
  if (value === 'assumed-ai') return <PointIcon size={size} className="shrink-0 text-primary" aria-hidden="true" />
  const Icon = BASIS_ICON[value] ?? BASIS_ICON.unknown
  return <Icon size={size} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
}

/**
 * `value` is the chosen source (one of SOURCE_OPTIONS). `unknown` shows the chip
 * as Unknown when the answer only says it is missing; the menu still shows the
 * chosen source, so nothing is lost.
 */
export function SourcePicker({ pzId, fieldLabel, value, unknown = false, allowUnavailable = false, onChange }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const trigger = useRef(null)
  const items = useRef([])
  const menuId = useId()
  const options = allowUnavailable ? SOURCE_OPTIONS : SOURCE_OPTIONS.filter((o) => o.value !== 'unavailable')
  const shown = unknown ? 'unknown' : value
  const current = options.find((o) => o.value === value)
  const chipText = unknown ? BASIS.unknown.short : (current?.label ?? BASIS.unknown.short)
  const tint = (BASIS[shown === 'assumed-ai' ? 'assumed' : shown] ?? BASIS.unknown).cls

  useEffect(() => {
    if (!open) return undefined
    const i = Math.max(0, options.findIndex((o) => o.value === value))
    items.current[i]?.focus()
    const away = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open, value])

  const close = (refocus = true) => { setOpen(false); if (refocus) trigger.current?.focus() }
  const pick = (v) => { onChange(v); close() }
  const onMenuKey = (e) => {
    const i = items.current.indexOf(document.activeElement)
    const n = options.length
    if (e.key === 'ArrowDown') { e.preventDefault(); items.current[(i + 1) % n]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items.current[(i - 1 + n) % n]?.focus() }
    else if (e.key === 'Home') { e.preventDefault(); items.current[0]?.focus() }
    else if (e.key === 'End') { e.preventDefault(); items.current[n - 1]?.focus() }
    else if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') close(false)
  }

  return (
    <div ref={wrap} className="relative">
      <button
        ref={trigger}
        type="button"
        data-pz-id="frame.intake.basis.chip"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`Where "${fieldLabel}" came from: ${chipText}. Change`}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true) } }}
        className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-pill border pl-2.5 pr-2 text-caption font-normal text-ink transition-[border-color,box-shadow] duration-150 ease-out-soft hover:border-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${tint}`}
      >
        <Mark value={shown} />
        {chipText}
        <ChevronDown size={14} strokeWidth={1.5} className={`text-ink-soft transition-transform duration-150 ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={menuId}
          data-pz-id="frame.intake.basis.menu"
          role="menu"
          aria-label={`Where "${fieldLabel}" came from`}
          onKeyDown={onMenuKey}
          className="absolute right-0 top-full z-30 mt-1 flex w-72 flex-col rounded-md border border-line bg-page py-1 shadow-card"
        >
          {options.map((o, i) => {
            const on = o.value === value
            return (
              <button
                key={o.value}
                ref={(el) => { items.current[i] = el }}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                tabIndex={-1}
                data-pz-id={pzId}
                data-pz-entity-id={o.value}
                onClick={() => pick(o.value)}
                className={`flex items-start gap-2.5 px-3 py-2 text-left outline-none hover:bg-subtle focus-visible:bg-subtle ${on ? 'text-heading' : 'text-ink'}`}
              >
                <span className="mt-0.5"><Mark value={o.value} size={16} /></span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`text-caption ${on ? 'font-semibold' : 'font-normal'}`}>{o.label}</span>
                  <span className="text-caption font-normal text-ink-soft">{o.hint}</span>
                </span>
                {on && <Check size={16} strokeWidth={1.75} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
    </div>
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
