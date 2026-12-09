// src/pointzero/views/client/HypothesisCard.jsx — one hypothesis in the
// register (§3.5): its label, statement, what backs it, the confidence and
// priority PointZero computed (with the reason), the risk you set, how to
// check it, and what you learned. A model draft waits for Accept or Reject.

import { useRef, useState } from 'react'
import { Check, CircleX, Flag, Gauge, MessageSquareReply, Pencil, Search, Trash2, Waypoints, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip, PendingReview } from '../../design/components/Badge.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { Card, Segmented } from '../../design/components/Misc.jsx'
import { STATUS, STATUS_ORDER, RISKS, typeLabel, confidenceOf, priorityOf, basisText, isPending } from '../../core/hypotheses.js'
import HypothesisBadge from './HypothesisBadge.jsx'
import HypothesisForm from './HypothesisForm.jsx'
import CopyButton from '../../ui/CopyButton.jsx'
import SourceDocs from './SourceDocs.jsx'
import ConflictCard, { ConflictPill } from './ConflictCard.jsx'
import { hypothesisConflict } from '../../core/conflicts.js'

const STATUS_OPTIONS = STATUS_ORDER.map((s) => ({ value: s, label: STATUS[s].label }))
const EFFECT_WORD = { confirms: 'confirms it', contradicts: 'contradicts it', changes: 'changes it', none: 'no effect on it' }

// Each fact is a small tile with an icon, two to a row, so a card scans at a
// glance (user, 2026-12-06: "easier to scan and read ... a grid layout").
function Fact({ label, icon: Icon, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xs bg-tray p-3">
      <dt className="flex items-center gap-1.5 text-caption font-semibold text-heading">
        {Icon && <Icon size={14} strokeWidth={1.75} className="shrink-0 text-title" aria-hidden="true" />}{label}
      </dt>
      <dd className="text-caption font-normal text-ink">{children}</dd>
    </div>
  )
}

/**
 * `h` is the hypothesis; `editing` whether its form is open. Handlers:
 * onEdit(open), onSave(fields), onStatus(status), onOutcome(text), onRisk(risk),
 * onAccept(text?), onReject(), onDelete().
 */
export default function HypothesisCard({ item = null, h, refLabel = null, answers = [], lit = false, editing, onEdit, onSave, onStatus, onOutcome, onRisk, onAccept, onReject, onDelete, saveItem = null }) {
  const [confirm, setConfirm] = useState(false)
  // A client document says otherwise: Disputed, its status kept, until you review it (core/conflictCheck.js).
  const dispute = item ? hypothesisConflict(item, h.id) : null
  const card = useRef(null)
  const [outcome, setOutcome] = useState(h.outcome ?? '')
  const pending = isPending(h)
  // While disputed it counts as Low confidence and is open again (user, 2026-12-09).
  const conf = confidenceOf(h, undefined, !!dispute)
  const pri = priorityOf(h, undefined, !!dispute)
  const origin = h.origin === 'model' ? { by: h.editedByYou ? 'ai-edited' : 'ai', model: h.model } : null

  return (
    <Card
      as="article"
      radius="card"
      ref={card}
      data-pz-id="validate.hypothesis"
      data-pz-entity-id={h.id}
      aria-label={`${pending ? 'Draft hypothesis' : STATUS[h.status]?.label}: ${h.statement}`}
      data-pz-lit={lit || undefined}
      className={`@container flex flex-col gap-3 border p-4 motion-safe:transition-shadow ${pending ? 'border-copilot-line bg-copilot-tint!' : lit ? 'border-primary bg-primary-tint! ring-2 ring-primary' : 'border-line'}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {/* The badge is the status picker, as on the journey notes (user, 2026-12-06); only you mark it Validated or Invalidated. */}
        {!pending && onStatus ? (
          <span className="relative inline-flex rounded-pill focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary" title="Change its evidence status. Only you can mark it Validated or Invalidated.">
            <HypothesisBadge status={h.status} chevron />
            <select data-pz-id="validate.hypothesis.status" data-pz-entity-id={h.id} aria-label={`Evidence status: ${STATUS[h.status]?.label ?? 'Hypothesis'}`}
              value={h.status} onChange={(e) => onStatus(e.target.value)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
              {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </span>
        ) : <HypothesisBadge status={h.status} />}
        {/* Its short label, used by Questions to ask (approved 2026-12-08). */}
        {refLabel && <span className="font-data text-caption font-semibold text-heading" data-pz-id="validate.hypothesis.ref">{refLabel}</span>}
        {dispute && <ConflictPill>Disputed</ConflictPill>}
        <Chip>{typeLabel(h.type)}</Chip>
        {pending && <PendingReview title="A model draft: it adds no confidence until you accept it." />}
        {origin && <OriginChip origin={origin} />}
        {!pending && <span className="ml-auto text-caption font-normal text-ink-soft">Priority <span className="font-data text-ink">{pri.level}</span></span>}
      </div>

      {editing ? (
        <HypothesisForm initial={h} saveLabel={pending ? 'Accept with changes' : 'Save changes'} onSave={onSave} onCancel={() => onEdit(false)} />
      ) : (
        <>
          {/* The statement leads, larger and in the dark heading colour (user, 2026-12-06). */}
          <p className="text-lead text-heading">{h.statement}</p>
          <dl className="grid gap-2 @md:grid-cols-2">
            <Fact label="Confidence (computed by PointZero)" icon={Gauge}><span className="font-data font-semibold">{conf.level}</span>: {conf.reason}</Fact>
            <Fact label="Based on" icon={Waypoints}>{basisText(h)}</Fact>
            {h.method && <Fact label="How to check it" icon={Search}>{h.method}</Fact>}
            {h.changeIf && <Fact label="What would show it is wrong" icon={CircleX}>{h.changeIf}</Fact>}
            {!pending && pri.note && <Fact label="Priority" icon={Flag}>{pri.note}</Fact>}
          </dl>
          {dispute && saveItem && <ConflictCard item={item} conflict={dispute} save={saveItem} />}
          {/* Answers recorded in Questions to ask: the evidence behind any move. */}
          {answers.length > 0 && (
            <div className="flex flex-col gap-1.5" data-pz-id="validate.hypothesis.answers">
              <h4 className="flex items-center gap-1.5 text-caption font-semibold text-heading"><MessageSquareReply size={14} strokeWidth={1.75} className="text-title" aria-hidden="true" />Answers from the client meeting</h4>
              <ul className="flex flex-col gap-1.5">
                {answers.map((a) => (
                  <li key={a.id} className="rounded-xs bg-tray p-3 text-caption text-ink">
                    <span className="font-semibold text-heading">{a.text}</span> &ldquo;{a.answer}&rdquo;
                    <span className="block text-ink-soft">{[a.answeredBy, a.answeredAt, a.effect && EFFECT_WORD[a.effect]].filter(Boolean).join(', ')}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {!editing && pending && (
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button pzId="validate.hypothesis.accept" data-pz-entity-id={h.id} variant="secondary" size="sm" icon={Check} onClick={() => onAccept()}>Accept</Button>
          <Button pzId="validate.hypothesis.edit" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit, then accept</Button>
          <Button pzId="validate.hypothesis.reject" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={X} onClick={onReject}>Reject</Button>
          <span className="ml-auto"><SourceDocs item={item} files={h.basis?.files} pzId="validate.hypothesis.source" /></span>
        </div>
      )}

      {!editing && !pending && (
        <div className="mt-auto flex flex-col gap-3 border-t border-line pt-3">
          {/* The client document it came from, when it came from one (user, 2026-12-08). */}
          <SourceDocs item={item} files={h.basis?.files} pzId="validate.hypothesis.source" />
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-caption text-ink-soft" id={`risk-${h.id}`}>Risk if it is wrong</span>
              <Segmented pzId="validate.hypothesis.risk" label={`Risk if "${h.statement.slice(0, 40)}" is wrong`} value={h.risk ?? ''} options={RISKS} onChange={onRisk} />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <Button pzId="validate.hypothesis.edit" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit</Button>
              {confirm ? (
                <span className="flex items-center gap-1" role="group" aria-label="Delete this hypothesis?">
                  <span className="text-caption text-ink-soft">Delete it?</span>
                  <Button pzId="validate.hypothesis.delete-confirm" data-pz-entity-id={h.id} variant="destructive" size="sm" onClick={onDelete}>Delete</Button>
                  <Button pzId="validate.hypothesis.delete-cancel" data-pz-entity-id={h.id} variant="tertiary" size="sm" onClick={() => setConfirm(false)}>Keep</Button>
                </span>
              ) : (<>
                {/* Quick copy of the card as it reads (user, 2026-12-06). */}
                <CopyButton pzId="validate.hypothesis.copy" label="Copy this hypothesis" target={card} />
                <Button pzId="validate.hypothesis.delete" data-pz-entity-id={h.id} variant="tertiary" size="icon" icon={Trash2} aria-label="Delete this hypothesis" title="Delete" onClick={() => setConfirm(true)} />
              </>)}
            </div>
          </div>
          {STATUS[h.status]?.resolved && (
            <TextField pzId="validate.hypothesis.outcome" data-pz-entity-id={h.id} label="What you learned" value={outcome} placeholder="Example: The operations director said most calls are about refills."
              onChange={(e) => setOutcome(e.target.value)} onBlur={() => outcome !== (h.outcome ?? '') && onOutcome(outcome)} />
          )}
        </div>
      )}
    </Card>
  )
}
