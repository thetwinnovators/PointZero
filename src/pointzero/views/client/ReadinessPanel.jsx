// src/pointzero/views/client/ReadinessPanel.jsx — readiness to validate
// (§3.5): how many hypotheses, how many are high priority, which areas have
// none, and how many of each status. Computed by code (readiness); not a
// go/no-go verdict. A small button above the register shows the headline
// numbers and opens the details in a dialog (user, 2026-12-02).

import { useState } from 'react'
import { Gauge, Plus, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { STATUS_ORDER, STATUS, readiness } from '../../core/hypotheses.js'
import HypothesisBadge from './HypothesisBadge.jsx'

function Figure({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-data text-h2 font-normal tabular-nums text-heading">{value}</span>
      <span className="text-caption font-normal text-ink-soft">{label}</span>
    </div>
  )
}

/**
 * The details: figures, areas with none, drafts not counted, and counts by status.
 * `onAdd(type)` starts a hypothesis about an area with none (user, 2026-12-08: no dead ends).
 */
export function ReadinessDetails({ item, onAdd }) {
  const r = readiness(item)
  return (
    <section aria-label="Readiness to validate" data-pz-id="validate.readiness" className="flex flex-col gap-5">
      <p className="sr-only">{r.text}.</p>
      <div className="grid grid-cols-3 gap-4" aria-hidden="true">
        <Figure label="hypotheses" value={r.total} />
        <Figure label="high priority" value={r.high} />
        <Figure label="areas with none" value={r.gaps.length} />
      </div>
      {r.gaps.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-body text-ink">No hypothesis yet about:</p>
          <ul className="flex flex-col gap-1">
            {r.gaps.map((g) => (
              <li key={g.value} className="flex flex-wrap items-center justify-between gap-2 text-body text-ink">
                {g.label}
                <Button pzId="validate.readiness.add" data-pz-entity-id={g.value} variant="tertiary" size="sm" icon={Plus}
                  aria-label={`Add a hypothesis about ${g.label}`} onClick={() => onAdd(g.value)}>Add a hypothesis</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.pending > 0 && (
        <p className="rounded-md border border-copilot bg-copilot-tint px-4 py-3 text-body text-ink">
          {r.pending} {r.pending === 1 ? 'draft waits' : 'drafts wait'} for review and {r.pending === 1 ? 'is' : 'are'} not counted.
        </p>
      )}
      {/* Disputed by a client document: open again, Low confidence, not counted under their status (user, 2026-12-09). */}
      {r.disputed > 0 && (
        <p className="rounded-md bg-drop-tint px-4 py-3 text-body text-ink" data-pz-id="validate.readiness.disputed">
          {r.disputed} {r.disputed === 1 ? 'is' : 'are'} disputed by a client document: counted as open with Low confidence, and not under {r.disputed === 1 ? 'its' : 'their'} status below, until you settle the conflict.
        </p>
      )}
      <ul aria-label="Hypotheses by evidence status" className="flex flex-col gap-2 border-t border-line pt-4">
        {STATUS_ORDER.map((s) => (
          <li key={s} className="flex items-center justify-between gap-2">
            <HypothesisBadge status={s} />
            <span className="font-data text-body font-normal tabular-nums text-ink" aria-label={`${r.byStatus[s]} ${STATUS[s].label}`}>{r.byStatus[s]}</span>
          </li>
        ))}
      </ul>
      <p className="text-caption font-normal text-ink-soft">Confidence, priority and readiness are computed by PointZero from what backs each hypothesis and the risk you set. The model never sets them.</p>
    </section>
  )
}

/** The button with the headline numbers, and the dialog it opens. */
export default function ReadinessButton({ item, onAdd }) {
  const [open, setOpen] = useState(false)
  const r = readiness(item)
  return (
    <>
      <Button pzId="validate.readiness.open" variant="secondary" size="inner" className="text-caption!" icon={Gauge} onClick={() => setOpen(true)} aria-haspopup="dialog"
        title="Readiness to validate: the details">
        Readiness: {r.total} {r.total === 1 ? 'hypothesis' : 'hypotheses'}, {r.high} high priority
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} pzId="validate.readiness.dialog" width="max-w-[480px]"
        close={<Button pzId="validate.readiness.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={() => setOpen(false)} />}
        title="Readiness to validate" description="How to read this: accepted hypotheses only; high priority means a high risk if wrong and little to back it.">
        <ReadinessDetails item={item} onAdd={(type) => { setOpen(false); onAdd(type) }} />
      </Dialog>
    </>
  )
}
