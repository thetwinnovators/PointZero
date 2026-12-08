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
import { ArrowRight, CircleHelp, Lightbulb, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import HypothesisBadge from './HypothesisBadge.jsx'
import { priorityOf, typeLabel, setStatus, STATUS, STATUS_ORDER, register, isPending } from '../../core/hypotheses.js'
import { labelOf, entryTitle, updateEntry, accepted, SECTIONS } from '../../core/discovery.js'
import { EmptyState } from '../../design/components/Misc.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { requestDraft } from './requestedDraft.js'
import { openAssumptions } from '../../core/openAssumptions.js'
import GroupResearch from './GroupResearch.jsx'

/**
 * The badge is the status picker, as on the cards (user, 2026-12-08: "allow
 * users to change the status here"). A row set to Validated or Invalidated
 * leaves the list, since it is no longer open.
 */
function StatusPicker({ status, id, onStatus }) {
  if (!onStatus) return <HypothesisBadge status={status} />
  return (
    <span className="relative inline-flex rounded-pill focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary" title="Change its status. Validated and Invalidated take it off this list.">
      <HypothesisBadge status={status} chevron />
      <select data-pz-id="client.assumptions.status" data-pz-entity-id={id} aria-label={`Status: ${STATUS[status]?.label ?? 'Hypothesis'}`}
        value={status} onChange={(ev) => onStatus(ev.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {STATUS_ORDER.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
      </select>
    </span>
  )
}

function Row({ status, children, meta, onGo, onStatus, id }) {
  return (
    <li className="flex items-start gap-3 rounded-xs bg-page p-3 shadow-card">
      <span className="shrink-0 pt-0.5"><StatusPicker status={status} id={id} onStatus={onStatus} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body text-ink">{children}</p>
        {meta && <div className="flex flex-wrap items-center gap-1.5">{meta}</div>}
      </div>
      <Button pzId="client.assumptions.go" data-pz-entity-id={id} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onGo}>Go to it</Button>
    </li>
  )
}

/** `save(fn)` applies fn to the latest project and saves it; without it the badges only show. */
export default function OpenAssumptions({ item, goTo, save = null }) {
  const [shown, setShown] = useState(false)
  const { hypotheses, groups, total } = openAssumptions(item)
  const close = () => setShown(false)
  const go = (phase) => { close(); goTo(phase) }
  // A new project has nothing to check yet: say so, not "every one has been checked" (user, 2026-12-08: no dead ends).
  const nothingYet = total === 0 && !register(item).some((h) => !isPending(h)) && !Object.keys(SECTIONS).some((k) => accepted(item, k).length)
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  return (
    <>
      <Button pzId="client.assumptions.open" variant="secondary" size="sm" icon={CircleHelp} aria-haspopup="dialog" onClick={() => setShown(true)}
        title="Everything in this project that is still a hypothesis or assumption">
        Info registry ({total})
      </Button>
      <Dialog open={shown} onClose={close} pzId="client.assumptions.dialog" width="max-w-[960px]" surface="bg-canvas" height="h-[80vh]"
        title={`Info registry (${total})`}
        description="Every hypothesis and assumption in this project that nobody has confirmed or ruled out yet. Drafts waiting for review are not listed."
        close={<Button pzId="client.assumptions.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={<div className="flex justify-end"><Button pzId="client.assumptions.done" variant="secondary" onClick={close}>Close</Button></div>}>
        {nothingYet ? (
          <EmptyState icon={Lightbulb} title="Nothing to check yet"
            action={hasProblem
              ? <Button pzId="client.assumptions.draft" variant="agent" icon={PointIcon} onClick={() => { requestDraft('draft'); go('validate') }}>Draft hypotheses</Button>
              : <Button pzId="client.assumptions.to-register" variant="secondary" iconRight={ArrowRight} onClick={() => go('validate')}>Go to the register</Button>}>
            This project has no hypotheses or entries yet. They are listed here until someone confirms or rules them out.
          </EmptyState>
        ) : total === 0 ? (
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
                      onStatus={save ? (status) => save((it) => setStatus(it, h.id, status, { by: 'you' })) : null}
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
                        <Row key={e.id} id={e.id} status={labelOf(item, e).status} onGo={() => go(g.phase.key)}
                          onStatus={save ? (status) => save((it) => updateEntry(it, sec.key, e.id, { status })) : null}>{entryTitle(item, e)}</Row>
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
