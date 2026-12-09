// src/pointzero/views/client/EntryCard.jsx — one entry in phases 2 and 3: a
// Canvas card, an operations step, a stakeholder or an intent. It shows its
// label (where it came from, or the label of the hypothesis it was turned
// into), what it says, and its details. A model draft waits for Accept or
// Reject; an accepted entry can be edited, deleted or sent to the register.

import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ListPlus, Pencil, Trash2, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip, PendingReview } from '../../design/components/Badge.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { isPending, STATUS, STATUS_ORDER } from '../../core/hypotheses.js'
import { labelOf, entryFacts, linkedHypotheses, blockLabel, INTENT_KINDS, hypothesisWording, hypothesisTypeOf, findEntry, entryTitle, laneLabel, HEURISTICS, noHypothesis } from '../../core/discovery.js'
import { methodFor } from '../../core/researchPlan.js'
import { METHODS } from '../../core/researchMethods.js'
import HypothesisBadge from './HypothesisBadge.jsx'
import EmpathyMap from './EmpathyMap.jsx'
import HypothesisForm from './HypothesisForm.jsx'
import EntryForm from './EntryForm.jsx'
import CopyButton from '../../ui/CopyButton.jsx'
import SourceDocs from './SourceDocs.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'

/**
 * Handlers: onStatus(status) (the badge becomes a picker), onSave(fields), onAccept(), onReject(), onDelete(), onToRegister(fields)
 * (resolves to the new hypothesis), onShowHypothesis(id), onMove(by) for ordered sections. `compact` hides the details (Canvas blocks).
 * onAddIntent(kind) closes the edit form to add an intent it can link to (intents and personas).
 */
// A journey-map cell is a sticky note, one paper colour per lane (user, 2026-12-06),
// so a lane reads as a row of one colour. Lanes you add share lilac.
// Very light papers (user, 2026-12-06) so text and chips stay easy to read.
const LANE_NOTE = { actions: 'bg-note-yellow-light', thoughts: 'bg-note-sky-light', emotions: 'bg-note-magenta-light', touchpoints: 'bg-note-aqua-light', pain: 'bg-note-coral-light', opportunities: 'bg-note-teal-light' }
const laneNote = (lane) => LANE_NOTE[lane] ?? 'bg-note-lilac-light'

export default function EntryCard({ item, section, e, compact = false, onStatus, onSave, onAccept, onReject, onDelete, onToRegister, onShowHypothesis, onMove, first, lastOne, onAddIntent = null }) {
  const [mode, setMode] = useState(null)        // 'edit' | 'register' | 'delete'
  // Closing a form shrinks the card and moves the cards below it; keep this card
  // in view with focus on it, so the next click lands where you look (usability test, 2026-12-03).
  const card = useRef(null)
  const close = () => {
    setMode(null)
    setTimeout(() => {
      const el = card.current
      if (!el) return
      el.scrollIntoView?.({ block: 'nearest' })
      el.querySelector('[data-pz-id="discovery.entry.edit"], [data-pz-id="discovery.entry.accept"], [data-pz-id="discovery.entry.to-register"]')?.focus()
    }, 0)
  }
  // Just added to the register: "Added" for a moment, so a second press does not add it twice.
  const [added, setAdded] = useState(false)
  const adding = useRef(false)
  useEffect(() => { if (!added) return undefined; const t = setTimeout(() => setAdded(false), 2500); return () => clearTimeout(t) }, [added])
  async function toRegister(fields) {
    if (adding.current) return
    adding.current = true
    try {
      const h = await onToRegister(fields)
      setMode(null)
      if (h) setAdded(true)
    } finally { adding.current = false }
  }
  const pending = isPending(e)
  const label = labelOf(item, e)
  const origin = e.origin === 'model' ? { by: e.editedByYou ? 'ai-edited' : 'ai', model: e.model } : null
  const linked = linkedHypotheses(item, e).filter((h) => !isPending(h))
  const kindLabel = section === 'intents' ? INTENT_KINDS[e.kind]?.label : section === 'canvas' || section === 'valueProp' ? blockLabel(e.block)
    : section === 'heuristics' ? HEURISTICS.find((h) => h.value === e.heuristic)?.label
      : section === 'journeys' ? (e.kind === 'stage' ? 'Journey stage' : laneLabel(e.lane))
        : section === 'questions' ? METHODS[methodFor(item, e).method]?.label : null
  const persona = section === 'personas'
  const intents = persona ? (e.intentIds ?? []).map((id) => findEntry(item, 'intents', id)).filter(Boolean) : []
  const conflict = e.kind === 'conflict'
  const title = e.kind === 'ui' ? e.screen : conflict ? `Conflict: ${entryTitle(item, e)}` : null
  const facts = compact ? [] : entryFacts(section, e)
  const serves = (e.serves ?? []).map((id) => findEntry(item, 'intents', id)).filter(Boolean)
  const note = section === 'journeys' && e.kind === 'cell' && !pending

  const step = section === 'operations' && !note
  return (
    <article
      ref={card}
      data-pz-id="discovery.entry"
      data-pz-entity-id={e.id}
      aria-label={`${pending ? 'Draft' : 'Entry'}: ${entryTitle(item, e)}`}
      className={note
        // Square paper (user, 2026-12-06); it widens while you edit it, and grows taller rather than cut text.
        ? `flex flex-col gap-3 rounded-xs p-4 aspect-square w-[240px] max-w-full text-ink shadow-card outline outline-1 outline-transparent transition-[box-shadow,translate,outline-color] duration-200 ease-out-soft hover:-translate-y-0.5 hover:shadow-lift hover:outline-ink-muted motion-reduce:transform-none ${laneNote(e.lane)}`
        : `flex flex-col rounded-card border shadow-card ${step ? 'gap-2 px-4 py-3' : 'gap-3 p-4'} ${pending ? 'border-copilot-line bg-copilot-tint' : 'border-line bg-page'}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {/* A draft carries one chip; its label and origin are in the tooltip and for screen readers (usability test, 2026-12-03: three chips on every draft). */}
        {pending ? (
          <span title={`Drafted by ${e.model ?? 'the model'}. Once you accept it, it is labelled ${STATUS[label.status]?.label ?? 'Assumed'}. Until then it counts for nothing.`}>
            <PendingReview />
            <span className="sr-only">AI draft, labelled {STATUS[label.status]?.label ?? 'Assumed'} once accepted.</span>
          </span>
        ) : (
          <>
            {/* A visible "Status" label, so the chip reads as the card's state and
                not as a second action beside Add to the register (user, 2026-12-08). */}
            <span className="text-caption font-normal text-ink-soft" aria-hidden="true">Status</span>
            {onStatus && label.via !== 'register' ? (
              // The badge is the status picker (user, 2026-12-04): Hypothesis → Validated and back.
              <span className="relative inline-flex rounded-pill focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary" title="Change its status.">
                <HypothesisBadge status={label.status} chevron />
                <select data-pz-id="discovery.entry.status" data-pz-entity-id={e.id} aria-label={`Status: ${STATUS[label.status]?.label ?? 'Hypothesis'}`}
                  value={label.status} onChange={(ev) => onStatus(ev.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                  {STATUS_ORDER.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
                </select>
              </span>
            ) : (
              <span title={label.via ? 'The label of the hypothesis it was turned into, in the register. Change it there.' : 'Where it came from.'}><HypothesisBadge status={label.status} /></span>
            )}
            {origin && <OriginChip origin={origin} />}
          </>
        )}
        {kindLabel && !compact && <Chip>{kindLabel}</Chip>}
      </div>

      {/* Edit and Add to the register open in a dialog (user, 2026-12-08), so the
          card keeps its size and the form has room. */}
      <Dialog open={mode === 'edit'} pzId="discovery.entry.edit-dialog" onClose={close} width="max-w-[720px]"
        title={pending ? 'Edit, then accept' : 'Edit this entry'}
        description={kindLabel ? `${kindLabel}: ${entryTitle(item, e)}` : entryTitle(item, e)}
        close={<Button pzId="discovery.entry.edit-dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={close} />}>
        <EntryForm item={item} section={section} initial={e} editing saveLabel={pending ? 'Accept with changes' : 'Save changes'}
          onCancel={close} onSave={async (fields) => { await onSave(fields); close() }}
          onAddIntent={onAddIntent ? (kind) => { setMode(null); onAddIntent(kind) } : null} />
      </Dialog>
      <Dialog open={mode === 'register'} pzId="discovery.entry.register-dialog" onClose={close} width="max-w-[720px]"
        title="Add to the register"
        description="Write it as a hypothesis to check with the client. It stays linked to this entry."
        close={<Button pzId="discovery.entry.register-dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={close} />}>
        <blockquote className="rounded-sm bg-tray px-4 py-3 text-body text-ink">{entryTitle(item, e)}</blockquote>
        <HypothesisForm initial={{ statement: hypothesisWording(section, e), type: hypothesisTypeOf(section, e), basis: { kind: ['client', 'public'].includes(e.basis?.kind) ? e.basis.kind : 'you', source: e.basis?.source ?? null, note: e.basis?.note ?? '' } }}
          saveLabel="Add to the register" onCancel={close} onSave={toRegister} />
      </Dialog>

      {(
        <>
          {title && <p className="text-caption text-ink-soft">{title}</p>}
          <p className={`text-body text-ink ${compact ? '' : 'font-medium'}`}>{conflict ? e.note : e.kind === 'user' && !/^i want/i.test(e.text) ? `I want to ${e.text}` : e.text}</p>
          {compact && e.figure && <p className="font-data text-body text-ink">{e.figure}</p>}
          {/* Short picks (group, influence, heard from) side by side in one row;
              sentences below, each the card's full width. A two-column grid of
              both left holes beside the short ones (user, 2026-12-08). */}
          {facts.some((x) => x.short) && (
            <dl className="flex flex-wrap gap-x-6 gap-y-2">
              {facts.filter((x) => x.short).map((x) => (
                <div key={x.label} className="flex min-w-0 flex-col gap-0.5">
                  <dt className="text-caption font-normal text-ink-soft">{x.label}</dt>
                  <dd className="text-body text-ink">{x.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {facts.some((x) => !x.short) && (
            <dl className={step ? 'grid gap-x-8 gap-y-2 sm:grid-cols-2 xl:grid-cols-3' : 'flex flex-col gap-3'}>
              {facts.filter((x) => !x.short).map((x) => (
                <div key={x.label} className="flex min-w-0 flex-col gap-0.5">
                  <dt className="text-caption font-normal text-ink-soft">{x.label}</dt>
                  <dd className="text-body text-ink">{x.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {!compact && serves.length > 0 && <p className="text-caption font-normal text-ink-soft">Serves: {serves.map((t) => entryTitle(item, t)).join('; ')}</p>}
          {!compact && intents.length > 0 && <p className="text-caption font-normal text-ink-soft">User intents: {intents.map((t) => entryTitle(item, t)).join('; ')}</p>}
          {!compact && linked.length > 0 && <p className="text-caption font-normal text-ink-soft/80">{section === 'questions' ? 'Checks' : 'Tested by'}: {linked.map((h) => h.statement).join('; ')}</p>}
          {linked.length > 0 && onShowHypothesis && section !== 'questions' && (
            <p className="text-caption font-normal text-ink-soft">
              {compact ? `${linked.length === 1 ? 'A hypothesis' : `${linked.length} hypotheses`} in the register. ` : ''}
              <Button pzId="discovery.entry.show-hypothesis" variant="inline" data-pz-entity-id={e.id} onClick={() => onShowHypothesis(linked[linked.length - 1].id)}>Show in the register</Button>
            </p>
          )}
          {persona && !compact && <EmpathyMap e={e} />}
          {persona && label.status !== 'validated' && <p className="text-caption font-normal text-ink-soft">Hypothesis: not based on research.</p>}
        </>
      )}

      {(pending ? (
        <div className="flex flex-wrap items-center gap-1 border-t border-line pt-3">
          <Button pzId="discovery.entry.accept" data-pz-entity-id={e.id} variant="secondary" size="sm" icon={Check} onClick={onAccept}>Accept</Button>
          {!conflict && <Button pzId="discovery.entry.edit" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => setMode('edit')}>Edit, then accept</Button>}
          <Button pzId="discovery.entry.reject" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={X} onClick={onReject}>Reject</Button>
          <span className="ml-auto"><SourceDocs item={item} files={e.basis?.files} pzId="discovery.entry.source" /></span>
        </div>
      ) : (
        <div className={`flex flex-wrap items-center gap-1 border-t ${step ? 'pt-2' : 'pt-3'} ${note ? 'mt-auto border-ink/10' : 'border-line'}`}>
          {onMove && (
            <>
              <Button pzId="discovery.entry.move-up" data-pz-entity-id={e.id} variant="tertiary" size="icon" icon={ArrowUp} aria-label="Move this step earlier" title="Earlier" disabled={first} onClick={() => onMove(-1)} />
              <Button pzId="discovery.entry.move-down" data-pz-entity-id={e.id} variant="tertiary" size="icon" icon={ArrowDown} aria-label="Move this step later" title="Later" disabled={lastOne} onClick={() => onMove(1)} />
            </>
          )}
          {/* No register outside Understand a client (Problem definition's personas pass no onToRegister). */}
          {onToRegister && !noHypothesis(section, e) && (
            <Button pzId="discovery.entry.to-register" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={added ? Check : ListPlus}
              aria-disabled={added || undefined} onClick={() => { if (!added) setMode('register') }}
              title={added ? 'Added to the register.' : 'Write it as a hypothesis to check with the client; it stays linked.'}>
              {/* Was "Make a hypothesis", which read like the "Hypothesis" status beside it (user, 2026-12-08). */}
              {added ? 'Added' : linked.length > 0 ? 'Add another to the register' : 'Add to the register'}
            </Button>
          )}
          {!conflict && (compact
            ? <Button pzId="discovery.entry.edit" data-pz-entity-id={e.id} variant="tertiary" size="icon" icon={Pencil} aria-label="Edit this entry" title="Edit" onClick={() => setMode('edit')} />
            : <Button pzId="discovery.entry.edit" data-pz-entity-id={e.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => setMode('edit')}>Edit</Button>)}
          {/* The client document it came from, when it came from one (user, 2026-12-08). */}
          <SourceDocs item={item} files={e.basis?.files} pzId="discovery.entry.source" />
          <span className="ml-auto flex items-center gap-1">
            {mode === 'delete' ? (
              <span className="flex items-center gap-1" role="group" aria-label="Delete this entry?">
                <span className="text-caption text-ink-soft">Delete it?</span>
                <Button pzId="discovery.entry.delete-confirm" data-pz-entity-id={e.id} variant="destructive" size="sm" onClick={onDelete}>Delete</Button>
                <Button pzId="discovery.entry.delete-cancel" data-pz-entity-id={e.id} variant="tertiary" size="sm" onClick={() => setMode(null)}>Keep</Button>
              </span>
            ) : (<>
              {/* Quick copy of the card as it reads (user, 2026-12-06). */}
              <CopyButton pzId="discovery.entry.copy" label="Copy this card" target={card} />
              <Button pzId="discovery.entry.delete" data-pz-entity-id={e.id} variant="tertiary" size="icon" icon={Trash2} aria-label="Delete this entry" title="Delete" onClick={() => setMode('delete')} />
            </>)}
          </span>
        </div>
      ))}
    </article>
  )
}
