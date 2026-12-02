// src/pointzero/views/home/ModeCards.jsx — the two kinds of project (Client
// Discovery update §2.4, CD-1), as a two-segment tab strip (user, 2026-12-02:
// tabs instead of two big cards, to streamline the form). Frosted glass, so
// the waves show through (user, 2026-12-02): a translucent white track, the
// chosen kind a brighter pane. Each kind's description is its tooltip, to keep
// the form short enough for a laptop screen. Native radio buttons underneath,
// so arrow keys, focus and screen readers work as for any radio group.

import { Lightbulb, Building2 } from 'lucide-react'
import { MODES } from '../../core/clientDiscovery.js'

const ICON = { idea: Lightbulb, client_discovery: Building2 }

export default function ModeCards({ value, onChange }) {
  return (
    <fieldset>
      <legend className="sr-only">What kind of project?</legend>
      <div className="grid grid-cols-2 gap-1 rounded-md border border-page/70 bg-page/30 p-1 backdrop-blur-md">
        <ModeTab pzId="home.mode.idea" m={MODES.idea} value={value} onChange={onChange} />
        <ModeTab pzId="home.mode.client" m={MODES.client_discovery} value={value} onChange={onChange} />
      </div>
    </fieldset>
  )
}

function ModeTab({ pzId, m, value, onChange }) {
  const Icon = ICON[m.key]
  const on = value === m.key
  return (
    <label
      data-pz-id={pzId}
      title={m.text}
      className={`flex cursor-pointer items-center justify-center gap-2 rounded-sm px-3 py-2 text-body transition-[background-color,box-shadow,color] duration-200 ease-out-soft has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${on ? 'bg-page/80 font-semibold text-ink shadow-tab backdrop-blur-sm' : 'font-medium text-ink hover:bg-page/50'}`}
    >
      <input type="radio" name="project-mode" value={m.key} checked={on} onChange={() => onChange(m.key)} className="sr-only" />
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" className={on ? 'text-primary' : 'text-ink'} />
      <span className="truncate">{m.title}</span>
    </label>
  )
}
