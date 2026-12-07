// src/pointzero/views/client/OpenAssumptions.jsx — everything in a client
// project still to check, in one list (user, 2026-12-06: "a button that opens a
// modal with a list of all of the remaining assumptions and hypotheses").
//
// Two groups: the hypotheses in the register that are not yet Validated or
// Invalidated, highest priority first; then the entries in each phase (cards,
// steps, personas, journey notes…) whose label is still open and that no
// register hypothesis tests yet. Drafts waiting for review are left out: they
// count for nothing until you accept them. Each row goes to where it lives.
import { useState } from 'react'
import { ArrowRight, CircleHelp, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import HypothesisBadge from './HypothesisBadge.jsx'
import { priorityOf, typeLabel } from '../../core/hypotheses.js'
import { labelOf, entryTitle } from '../../core/discovery.js'
import { openAssumptions } from '../../core/openAssumptions.js'
import GroupResearch from './GroupResearch.jsx'

function Row({ status, children, meta, onGo, id }) {
  return (
    <li className="flex items-start gap-3 rounded-xs bg-page p-3 shadow-card">
      <span className="shrink-0 pt-0.5"><HypothesisBadge status={status} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body text-ink">{children}</p>
        {meta && <div className="flex flex-wrap items-center gap-1.5">{meta}</div>}
      </div>
      <Button pzId="client.assumptions.go" data-pz-entity-id={id} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onGo}>Go to it</Button>
    </li>
  )
}

export default function OpenAssumptions({ item, goTo }) {
  const [shown, setShown] = useState(false)
  const { hypotheses, groups, total } = openAssumptions(item)
  const close = () => setShown(false)
  const go = (phase) => { close(); goTo(phase) }
  return (
    <>
      <Button pzId="client.assumptions.open" variant="secondary" size="sm" icon={CircleHelp} aria-haspopup="dialog" onClick={() => setShown(true)}
        title="Everything in this project that is still a hypothesis or assumption">
        Still to check ({total})
      </Button>
      <Dialog open={shown} onClose={close} pzId="client.assumptions.dialog" width="max-w-[960px]" surface="bg-canvas" height="h-[80vh]"
        title={`Still to check (${total})`}
        description="Every hypothesis and assumption in this project that nobody has confirmed or ruled out yet. Drafts waiting for review are not listed."
        close={<Button pzId="client.assumptions.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={<div className="flex justify-end"><Button pzId="client.assumptions.done" variant="secondary" onClick={close}>Close</Button></div>}>
        {total === 0 ? (
          <p className="text-body text-ink">Nothing open: every hypothesis and assumption has been checked.</p>
        ) : (
          <div className="flex flex-col gap-6">
            {hypotheses.length > 0 && (
              <section aria-labelledby="open-hyp-h" className="flex flex-col gap-2">
                <GroupResearch item={item} headingId="open-hyp-h" title={`Hypotheses in the register (${hypotheses.length})`} onShow={() => go('validate')}
                  items={hypotheses.map((h) => ({ text: h.statement, kind: 'Hypothesis' }))} />
                <p className="text-caption font-normal text-ink-soft">The most urgent to check come first.</p>
                <ul className="flex flex-col gap-2">
                  {hypotheses.map((h) => (
                    <Row key={h.id} id={h.id} status={h.status} onGo={() => go('validate')}
                      meta={<><Chip>{typeLabel(h.type)}</Chip><span className="text-caption font-normal text-ink-soft">Priority {priorityOf(h).level}</span></>}>
                      {h.statement}
                    </Row>
                  ))}
                </ul>
              </section>
            )}
            {groups.map((g) => (
              <section key={g.phase.key} aria-labelledby={`open-${g.phase.key}`} className="flex flex-col gap-3">
                <GroupResearch item={item} headingId={`open-${g.phase.key}`} title={g.phase.label} onShow={() => go(g.phase.key)}
                  items={g.sections.flatMap(({ sec, list }) => list.map((e) => ({ text: entryTitle(item, e), kind: sec.title })))} />
                {g.sections.map(({ sec, list }) => (
                  <div key={sec.key} className="flex flex-col gap-2">
                    <h4 className="text-body font-semibold text-heading">{sec.title} ({list.length})</h4>
                    <ul className="flex flex-col gap-2">
                      {list.map((e) => (
                        <Row key={e.id} id={e.id} status={labelOf(item, e).status} onGo={() => go(g.phase.key)}>{entryTitle(item, e)}</Row>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
      </Dialog>
    </>
  )
}
