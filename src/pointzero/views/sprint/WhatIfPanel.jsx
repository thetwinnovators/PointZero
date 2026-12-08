// src/pointzero/views/sprint/WhatIfPanel.jsx — "What if" in Decide (PRD
// CP-10): try other pillar scores and see the score and verdict PointZero's
// own code would give. Nothing is saved; Reset puts the sliders back.

import { useMemo, useState } from 'react'
import { FlaskConical, RotateCcw } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { VerdictBadge } from '../../design/components/Badge.jsx'
import { Section } from './parts.jsx'
import { simulate } from '../../core/whatif.js'
import { pillarRows } from '../../core/decision.js'

export default function WhatIfPanel({ item }) {
  const rows = pillarRows(item).filter((r) => r.mapped && r.score != null)
  const [tries, setTries] = useState({})
  const r = useMemo(() => simulate(item, tries), [item, tries])
  if (!rows.length || !r) return null
  const moved = r.changed.length > 0
  return (
    <Section id="decide-whatif" title="What if" icon={FlaskConical}
      description="Try other pillar scores to see what PointZero's own calculation would say. Nothing is saved, and evidence is not simulated: Build still needs backed evidence on 60% of the pillars.">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
        <ul className="flex flex-col gap-2">
          {rows.map((row) => {
            const value = tries[row.key] ?? row.score
            return (
              <li key={row.key} className="grid grid-cols-[140px_1fr_48px] items-center gap-3">
                <label htmlFor={`whatif-${row.key}`} className="text-body text-ink">{row.name}</label>
                <input id={`whatif-${row.key}`} type="range" min="0" max="10" step="1" value={value}
                  data-pz-id="decide.whatif.pillar" data-pz-entity-id={row.key}
                  onChange={(e) => setTries((t) => ({ ...t, [row.key]: Number(e.target.value) }))}
                  className="accent-copilot" aria-valuetext={`${value} out of 10${value !== row.score ? `, now ${row.score}` : ''}`} />
                <span className="text-body tabular-nums text-ink">{value}/10{value !== row.score && <span className="block text-caption font-normal">now {row.score}</span>}</span>
              </li>
            )
          })}
        </ul>
        <div className="flex flex-col gap-2 rounded-md border border-dashed border-copilot bg-copilot-tint px-3 py-3" role="status" aria-live="polite">
          <p className="text-caption font-normal text-ink-soft">{moved ? 'What if (not saved)' : 'Move a slider to try a score'}</p>
          <p className="font-heading text-h2 tabular-nums text-heading" data-pz-role="score">{r.after.score ?? '—'}<span className="text-body font-normal"> / 100{moved ? `, now ${r.before.score ?? '—'}` : ''}</span></p>
          {r.after.verdict && <span className="flex flex-wrap items-center gap-2"><VerdictBadge verdict={r.after.verdict.verdict} />{moved && r.after.verdict.verdict !== r.before.verdict?.verdict && <span className="text-caption font-normal text-ink-soft">now {r.before.verdict?.verdict}</span>}</span>}
          {moved && <p className="text-caption font-normal text-ink-soft">{r.after.verdict?.rationale}</p>}
          {moved && <Button pzId="decide.whatif.reset" variant="tertiary" size="sm" icon={RotateCcw} onClick={() => setTries({})} className="self-start">Reset</Button>}
        </div>
      </div>
    </Section>
  )
}
