// src/pointzero/views/client/EmpathyMap.jsx — a persona's empathy map (user,
// 2026-12-02: each persona should include an empathy map). The classic four
// quadrants, Says, Thinks, Does and Feels, around the persona, with Pains and
// Gains below. Pains, Gains and Does are the persona's own "What gets in their
// way", "What they are trying to do" and "What they do today"
// (core/discovery.js EMPATHY). An empty quadrant says so: it is something to
// find out. Everything here is a hypothesis until research backs it.

import { MessageSquare, Brain, Hand, Heart, CircleMinus, CirclePlus } from 'lucide-react'
import { EMPATHY } from '../../core/discovery.js'

const ICON = { says: MessageSquare, thinks: Brain, behaviours: Hand, feels: Heart, frustrations: CircleMinus, goals: CirclePlus }
const Q = Object.fromEntries(EMPATHY.map((q) => [q.key, q]))

export default function EmpathyMap({ e }) {
  const filled = EMPATHY.filter((q) => String(e[q.key] ?? '').trim()).length
  return (
    <section data-pz-id="business.persona.empathy" data-pz-entity-id={e.id} aria-label="Empathy map" className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h4 className="text-body font-semibold text-ink">Empathy map</h4>
        <span className="text-caption font-normal text-ink-soft">{filled} of {EMPATHY.length} filled</span>
      </div>
      {/* One grid of six (user, 2026-12-09: "streamline the layout"): the four
          quadrants, then Pains and Gains on their tints in the same frame. */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line">
        {['says', 'thinks', 'behaviours', 'feels'].map((k) => <Quadrant key={k} q={Q[k]} value={e[k]} />)}
        <Quadrant q={Q.frustrations} value={e.frustrations} tone="bg-drop-tint" />
        <Quadrant q={Q.goals} value={e.goals} tone="bg-primary-tint" />
      </div>
    </section>
  )
}

function Quadrant({ q, value, tone = 'bg-page' }) {
  const Icon = ICON[q.key]
  const v = String(value ?? '').trim()
  // Several entries, one per line (user, 2026-12-05); Says and Thinks read as the persona's voice.
  const lines = v.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const voiced = q.key === 'says' || q.key === 'thinks'
  const say = (l) => (voiced ? `\u201C${l.replace(/^["\u201C]|["\u201D]$/g, '')}\u201D` : l)
  return (
    <div className={`flex flex-col gap-1 px-3 py-2.5 ${tone}`}>
      <span className="inline-flex items-center gap-1.5 text-caption font-semibold text-ink" title={q.hint}>
        <Icon size={14} strokeWidth={1.5} aria-hidden="true" className="text-primary" />
        {q.label}
      </span>
      {lines.length > 1
        ? <ul className={`flex flex-col gap-1.5 text-caption font-normal leading-relaxed text-ink ${voiced ? '' : 'list-disc pl-5'}`}>{lines.map((l, i) => <li key={i}>{say(l)}</li>)}</ul>
        : v ? <p className="text-caption font-normal leading-relaxed text-ink">{say(v)}</p> : <p className="text-caption font-normal text-ink-soft">Not known yet: {q.hint.toLowerCase()}.</p>}
    </div>
  )
}
