// src/pointzero/views/client/OpenAssumptions.jsx — everything in a client
// project still to check, in one list (user, 2026-12-06: "a button that opens a
// modal with a list of all of the remaining assumptions and hypotheses").
//
// Two groups: the hypotheses in the register that are not yet Validated or
// Invalidated, highest priority first; then the entries in each phase (cards,
// steps, personas, journey notes…) whose label is still open and that no
// register hypothesis tests yet. Drafts waiting for review are left out: they
// count for nothing until you accept them. Each row goes to where it lives.
//
// Conflicts come first, then sources from other projects that need review
// (user, 2026-12-08; mockup approved: conflicts-and-reused-sources.html).
import { useEffect, useState } from 'react'
import { ArrowRight, CheckCheck, CircleHelp, Lightbulb, Plus, Search, SearchX, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { SectionNav } from '../../design/components/SectionNav.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import HypothesisBadge from './HypothesisBadge.jsx'
import StatusChip from './StatusChip.jsx'
import { priorityOf, typeLabel, setStatus, STATUS, register, isPending, disputedIds, readiness } from '../../core/hypotheses.js'
import { labelOf, entryTitle, updateEntry, accepted, SECTIONS } from '../../core/discovery.js'
import { Card, EmptyState } from '../../design/components/Misc.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { requestDraft } from './requestedDraft.js'
import { openAssumptions } from '../../core/openAssumptions.js'
import GroupResearch from './GroupResearch.jsx'
import { openConflicts, conflictTitle } from '../../core/conflicts.js'
import { offeredSources } from '../../core/reusedSources.js'
import { loadItems } from '../../core/storage.js'
import { ConflictPill } from './ConflictCard.jsx'
// Search (user, 2026-12-09): a row matches when every typed word is in its text, kind, status or phase.
import { matcher } from '../../core/searchMatch.js'
import { unreviewedAssumptions } from '../../core/assumptions.js'

/** Where a conflict is resolved: the fact in Define, the hypothesis or the source in Hypotheses & validation plan. */
const WHERE = { fact: ['frame', null], hypothesis: ['validate', 'register'], source: ['validate', 'sources'] }

function FlagRow({ id, pill, children, meta, onGo }) {
  return (
    <Card as="li" radius="xs" className="flex items-start gap-3 p-3">
      <span className="shrink-0 pt-0.5">{pill}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body text-ink">{children}</p>
        {meta && <p className="text-caption font-normal text-ink-soft">{meta}</p>}
      </div>
      <Button pzId="client.assumptions.go" data-pz-entity-id={id} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onGo}>Go to it</Button>
    </Card>
  )
}

/**
 * The badge is the status picker, as on the cards (user, 2026-12-08: "allow
 * users to change the status here"). A row set to Validated or Invalidated
 * leaves the list, since it is no longer open.
 */
function StatusPicker({ status, id, onStatus }) {
  if (!onStatus) return <HypothesisBadge status={status} />
  return (
    <StatusChip pzId="client.assumptions.status" menuPzId="client.assumptions.status-menu" itemPzId="client.assumptions.status-option" entityId={id} status={status} onStatus={onStatus} title="Change its status. Validated and Invalidated take it off this list." />
  )
}

function Row({ status, children, meta, onGo, onStatus, id }) {
  return (
    <Card as="li" radius="xs" className="flex items-start gap-3 p-3">
      <span className="shrink-0 pt-0.5"><StatusPicker status={status} id={id} onStatus={onStatus} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-body text-ink">{children}</p>
        {meta && <div className="flex flex-wrap items-center gap-1.5">{meta}</div>}
      </div>
      <Button pzId="client.assumptions.go" data-pz-entity-id={id} variant="tertiary" size="sm" iconRight={ArrowRight} onClick={onGo}>Go to it</Button>
    </Card>
  )
}

/** `save(fn)` applies fn to the latest project and saves it; without it the badges only show. */
export default function OpenAssumptions({ item, goTo, save = null }) {
  const [shown, setShown] = useState(false)
  const { hypotheses, groups, total: open } = openAssumptions(item)
  const conflicts = openConflicts(item)
  // Sources from other projects are looked up only while the list is open.
  const [others, setOthers] = useState(null)
  useEffect(() => {
    if (!shown) return undefined
    let live = true
    loadItems().then((list) => { if (live) setOthers(list) }).catch(() => { if (live) setOthers([]) })
    return () => { live = false }
  }, [shown])
  const review = others ? offeredSources(item, others) : []
  // What .0 assumed and nobody has reviewed: an idea project's Assumptions (user,
  // 2026-12-09: the Info registry in idea projects too).
  const assumed = unreviewedAssumptions(item)
  // Areas with no hypothesis yet (user, 2026-12-10: the Readiness button folded in here).
  const gaps = readiness(item).gaps
  const total = open + conflicts.length + review.length + assumed.length + gaps.length
  const [query, setQuery] = useState('')
  const hit = matcher(query)
  const fConflicts = conflicts.filter((c) => hit(conflictTitle(item, c), c.kind === 'hypothesis' ? 'Disputed' : 'Conflict'))
  const fReview = review.filter((r) => hit(r.title ?? r.statement, r.projectTitle, 'Needs review'))
  const fAssumed = assumed.filter((x) => hit(x.text, 'Assumed by .0'))
  const fGaps = gaps.filter((g) => hit(g.label, 'Not covered yet'))
  const fHyp = hypotheses.filter((h) => hit(h.statement, typeLabel(h.type), 'Hypothesis', STATUS[h.status]?.label))
  const fGroups = groups
    .map((g) => ({ ...g, sections: g.sections.map(({ sec, list }) => ({ sec, list: list.filter((e) => hit(entryTitle(item, e), sec.title, g.phase.label, STATUS[labelOf(item, e).status]?.label)) })).filter((s) => s.list.length) }))
    .filter((g) => g.sections.length)
  const matched = fConflicts.length + fReview.length + fAssumed.length + fGaps.length + fHyp.length + fGroups.reduce((n, g) => n + g.sections.reduce((m, s) => m + s.list.length, 0), 0)
  const searching = query.trim() !== ''
  const close = () => { setShown(false); setQuery('') }
  const go = (phase, part = null, extra = null) => { close(); goTo(phase, part, extra) }
  // A new project has nothing to check yet: say so, not "every one has been checked" (user, 2026-12-08: no dead ends).
  const nothingYet = total === 0 && !register(item).some((h) => !isPending(h)) && !Object.keys(SECTIONS).some((k) => accepted(item, k).length)
  const hasProblem = !!String(item.clientProfile?.problemYours ?? '').trim()
  const emptyFirst = nothingYet && !conflicts.length && !review.length && !assumed.length
  const allChecked = !emptyFirst && total === 0 && others
  // A fixed list of the sections beside the list, to jump between them (user, 2026-12-09).
  const navItems = emptyFirst || allChecked ? [] : [
    fConflicts.length > 0 && { id: 'open-conflicts', label: 'Conflicts', count: fConflicts.length },
    fReview.length > 0 && { id: 'open-review', label: 'Needs review', count: fReview.length },
    fAssumed.length > 0 && { id: 'open-assumed', label: 'Assumed by .0', count: fAssumed.length },
    fGaps.length > 0 && { id: 'open-gaps', label: 'Not covered yet', count: fGaps.length },
    fHyp.length > 0 && { id: 'open-hyp', label: 'Hypotheses', count: fHyp.length },
    ...fGroups.map((g) => ({ id: `open-${g.phase.key}-s`, headingId: `open-${g.phase.key}`, label: g.phase.label, count: g.sections.reduce((n, s) => n + s.list.length, 0),
      // Its parts, shown under it while it is the one you are in (user, 2026-12-09).
      children: g.sections.length > 1 ? g.sections.map(({ sec, list }) => ({ id: `open-${g.phase.key}-${sec.key}`, label: sec.title, count: list.length })) : [] })),
  ].filter(Boolean)
  // The search stays in the title bar while the list scrolls (user, 2026-12-09).
  const search = emptyFirst || allChecked ? null : (
    <div className="flex flex-col gap-2">
      <TextField pzId="client.assumptions.search" aria-label="Search the Info registry" type="search" icon={Search}
        value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search, for example: price or persona" />
      {searching && <p className="text-caption font-normal text-ink-soft" role="status">{matched} of {total} {total === 1 ? 'item matches' : 'items match'}</p>}
    </div>
  )
  return (
    <>
      <Button pzId="client.assumptions.open" variant="secondary" size="sm" icon={CircleHelp} aria-haspopup="dialog" onClick={() => setShown(true)}
        title="Everything in this project that is still a hypothesis or assumption, and every conflict">
        Info registry ({open + conflicts.length + assumed.length}){conflicts.length > 0 && `, ${conflicts.length} ${conflicts.length === 1 ? 'conflict' : 'conflicts'}`}
      </Button>
      <Dialog open={shown} onClose={close} pzId="client.assumptions.dialog" width="max-w-[960px]" surface="bg-canvas" height="h-[80vh]"
        title={`Info registry (${total})`}
        description={`${conflicts.length ? 'Conflicts first: each is left out of the analysis, the scorecard and the proposal until resolved. Then e' : 'E'}very hypothesis and assumption in this project that nobody has confirmed or ruled out yet. Drafts waiting for review are not listed.`}
        toolbar={search}
        side={navItems.length > 1 ? <SectionNav pzId="client.assumptions.nav" linkPzId="client.assumptions.nav.link" label="Info registry sections" items={navItems} /> : null}
        close={<Button pzId="client.assumptions.close" variant="tertiary" size="icon" icon={X} aria-label="Close" title="Close" onClick={close} />}
        footer={<div className="flex justify-end"><Button pzId="client.assumptions.done" variant="secondary" onClick={close}>Close</Button></div>}>
        {emptyFirst ? (
          <EmptyState icon={Lightbulb} title="Nothing to check yet"
            action={hasProblem
              ? <Button pzId="client.assumptions.draft" variant="agent" icon={PointIcon} onClick={() => { requestDraft('draft'); go('validate') }}>Draft hypotheses</Button>
              : <Button pzId="client.assumptions.to-register" variant="secondary" iconRight={ArrowRight} onClick={() => go('validate')}>Go to the register</Button>}>
            This project has no hypotheses or entries yet. They are listed here until someone confirms or rules them out.
          </EmptyState>
        ) : allChecked ? (
          <EmptyState icon={CheckCheck} title="Everything is checked"
            action={<Button pzId="client.assumptions.all-checked" variant="secondary" iconRight={ArrowRight} onClick={() => go('validate')}>Open the register</Button>}>
            Every hypothesis and assumption has been confirmed or ruled out. The register keeps each one with what backs it.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-6">
            {searching && matched === 0 && (
              <EmptyState icon={SearchX} title="Nothing matches"
                action={<Button pzId="client.assumptions.clear-search" variant="secondary" icon={X} onClick={() => setQuery('')}>Clear search</Button>}>
                No item in the Info registry has every word of “{query.trim()}”.
              </EmptyState>
            )}
            {fConflicts.length > 0 && (
              <section id="open-conflicts" aria-labelledby="open-conflicts-h" data-pz-id="client.assumptions.conflicts" className="flex flex-col gap-2">
                <h3 id="open-conflicts-h" className="text-h3 text-heading">Conflicts ({fConflicts.length})</h3>
                <p className="text-caption font-normal text-ink-soft">Two sources disagree. Nothing is chosen for you: open each one to see both sides and decide.</p>
                <ul className="flex flex-col gap-2">
                  {fConflicts.map((c) => (
                    <FlagRow key={c.id} id={c.id} pill={<ConflictPill>{c.kind === 'hypothesis' ? 'Disputed' : 'Conflict'}</ConflictPill>}
                      meta={c.asked ? `Asked in Questions to ask on ${String(c.asked.at).slice(0, 10)}` : (c.found === 'agent' ? 'Found by .0, quotes checked word for word' : 'Found by PointZero')}
                      onGo={() => go(...WHERE[c.kind])}>
                      {conflictTitle(item, c)}
                    </FlagRow>
                  ))}
                </ul>
              </section>
            )}
            {fReview.length > 0 && (
              <section id="open-review" aria-labelledby="open-review-h" data-pz-id="client.assumptions.review" className="flex flex-col gap-2">
                <h3 id="open-review-h" className="text-h3 text-heading">Needs review ({fReview.length})</h3>
                <p className="text-caption font-normal text-ink-soft">Sources you checked in other projects that match this one. They count for nothing until you accept one in Research sources.</p>
                <ul className="flex flex-col gap-2">
                  {fReview.map((r) => (
                    <FlagRow key={r.key} id={r.key} pill={<Chip>Needs review</Chip>}
                      meta={`From ${r.projectTitle}`} onGo={() => go('validate', 'sources')}>
                      {r.title ?? r.statement}
                    </FlagRow>
                  ))}
                </ul>
              </section>
            )}
            {fAssumed.length > 0 && (
              <section id="open-assumed" aria-labelledby="open-assumed-h" data-pz-id="client.assumptions.assumed" className="flex flex-col gap-2">
                <h3 id="open-assumed-h" className="text-h3 text-heading">Assumed by .0 ({fAssumed.length})</h3>
                <p className="text-caption font-normal text-ink-soft">What .0 assumed to fill a gap. While any is unreviewed, the verdict shows as Provisional. Confirm or correct each in Review.</p>
                <ul className="flex flex-col gap-2">
                  {fAssumed.map((x) => (
                    <FlagRow key={x.id} id={x.id} pill={<Chip>Assumed by .0</Chip>}
                      onGo={() => go('decide', null, { view: 'review' })}>
                      {x.text}
                    </FlagRow>
                  ))}
                </ul>
              </section>
            )}
            {fGaps.length > 0 && (
              // What the Readiness button used to hide in a dialog (user, 2026-12-10: "it's not
              // clear what it means ... combine it with the info registry").
              <section id="open-gaps" aria-labelledby="open-gaps-h" data-pz-id="client.assumptions.gaps" className="flex flex-col gap-2">
                <h3 id="open-gaps-h" className="text-h3 text-heading">Not covered yet ({fGaps.length})</h3>
                <p className="text-caption font-normal text-ink-soft">No hypothesis is about these areas yet, so nothing in them will be checked. Add one where it matters.</p>
                <ul className="flex flex-col gap-2">
                  {fGaps.map((g) => (
                    <Card as="li" key={g.value} radius="xs" className="flex items-center gap-3 p-3">
                      <span className="shrink-0"><Chip>Not covered</Chip></span>
                      <p className="min-w-0 flex-1 text-body text-ink">{g.label}</p>
                      <Button pzId="client.assumptions.gap-add" data-pz-entity-id={g.value} variant="tertiary" size="sm" icon={Plus}
                        aria-label={`Add a hypothesis about ${g.label}`} onClick={() => go('validate', 'register', { add: g.value })}>Add a hypothesis</Button>
                    </Card>
                  ))}
                </ul>
              </section>
            )}
            {fHyp.length > 0 && (
              <section id="open-hyp" aria-labelledby="open-hyp-h" className="flex flex-col gap-2">
                <GroupResearch item={item} headingId="open-hyp-h" title={`Hypotheses in the register (${fHyp.length})`} onShow={() => go('validate')}
                  items={fHyp.map((h) => ({ text: h.statement, kind: 'Hypothesis' }))} />
                <p className="text-caption font-normal text-ink-soft">The most urgent to check come first.</p>
                <ul className="flex flex-col gap-2">
                  {fHyp.map((h) => (
                    <Row key={h.id} id={h.id} status={h.status} onGo={() => go('validate')}
                      onStatus={save ? (status) => save((it) => setStatus(it, h.id, status, { by: 'you' })) : null}
                      meta={<><Chip>{typeLabel(h.type)}</Chip><span className="text-caption font-normal text-ink-soft">Priority {priorityOf(h, undefined, disputedIds(item).has(h.id)).level}</span></>}>
                      {h.statement}
                    </Row>
                  ))}
                </ul>
              </section>
            )}
            {fGroups.map((g) => (
              <section key={g.phase.key} id={`open-${g.phase.key}-s`} aria-labelledby={`open-${g.phase.key}`} className="flex flex-col gap-3">
                <GroupResearch item={item} headingId={`open-${g.phase.key}`} title={g.phase.label} onShow={() => go(g.phase.key)}
                  items={g.sections.flatMap(({ sec, list }) => list.map((e) => ({ text: entryTitle(item, e), kind: sec.title })))} />
                {g.sections.map(({ sec, list }) => (
                  <div key={sec.key} id={`open-${g.phase.key}-${sec.key}`} className="flex flex-col gap-2">
                    <h4 id={`open-${g.phase.key}-${sec.key}-h`} className="text-body font-semibold text-heading">{sec.title} ({list.length})</h4>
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
