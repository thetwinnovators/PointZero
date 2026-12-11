// src/pointzero/views/components/ChipMenu.jsx — a tinted chip that opens a short
// menu of choices, each with its icon and a one-line hint. One component for
// where a fact came from (SourcePicker) and a hypothesis's evidence status
// (user, 2026-12-10: "Can we merge these components?"), so both look and work
// the same.
//
// options: [{ value, label, hint, Icon }], where Icon({ size, className }) draws
// the mark in its own colour. The menu (Menu.jsx) opens on click, Down or Up;
// arrow keys, Home, End and a typed letter move; Esc closes it and returns focus
// to the chip.

import { ChevronDown } from 'lucide-react'
import { MenuButton } from '../../design/components/Menu.jsx'

// Menu.jsx draws `icon` at 16 px with its own colour class; this wrapper keeps
// each mark's colour. One wrapper per icon, made once.
const WRAPPED = new WeakMap()
function optionIcon(Icon) {
  if (!Icon) return undefined
  if (!WRAPPED.has(Icon)) WRAPPED.set(Icon, function OptionMark({ size }) { return <Icon size={size} className="mt-0.5 shrink-0" /> })
  return WRAPPED.get(Icon)
}

export default function ChipMenu({
  menuPzId, pzId, itemPzId, entityId, menuLabel, chipLabel, title,
  options, value, text, chipIcon, tint, align = 'end', onChange,
}) {
  const current = options.find((o) => o.value === value)
  const Mark = chipIcon ?? current?.Icon
  const items = options.map((o) => ({
    id: o.value, label: o.label, hint: o.hint,
    icon: optionIcon(o.Icon),
    kind: 'radio', checked: o.value === value, pzId: itemPzId, entityId: o.value,
    onSelect: () => { if (o.value !== value) onChange(o.value) },
  }))
  return (
    <MenuButton
      pzId={menuPzId}
      menuLabel={menuLabel}
      items={items}
      align={align}
      trigger={(props) => (
        <button
          {...props}
          type="button"
          data-pz-id={pzId}
          data-pz-entity-id={entityId}
          title={title}
          aria-label={`${chipLabel}: ${text}. Change`}
          className={`inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-pill border pl-2.5 pr-2 text-caption transition-shadow duration-150 ease-out-soft hover:shadow-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${tint}`}
        >
          {Mark && <Mark size={14} className="shrink-0" />}
          {text}
          <ChevronDown size={14} strokeWidth={1.5} className={`transition-transform duration-150 ${props['aria-expanded'] ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      )}
    />
  )
}
