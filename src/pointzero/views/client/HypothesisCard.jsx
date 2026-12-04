// src/pointzero/views/client/HypothesisCard.jsx — one hypothesis in the
// register (§3.5): its label, statement, what backs it, the confidence and
// priority PointZero computed (with the reason), the risk you set, how to
// check it, and what you learned. A model draft waits for Accept or Reject.

import { useState } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip, PendingReview } from '../../design/components/Badge.jsx'
import { OriginChip } from '../../design/components/Origin.jsx'
import { SelectField, TextField } from '../../design/components/Field.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { STATUS, STATUS_ORDER, RISKS, typeLabel, confidenceOf, priorityOf, basisText, isPending } from '../../core/hypotheses.js'
import HypothesisBadge from './HypothesisBadge.jsx'
import HypothesisForm from './HypothesisForm.jsx'

const STATUS_OPTIONS = STATUS_ORDER.map((s) => ({ value: s, label: STATUS[s].label }))

function Fact({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption font-normal text-ink-soft">{label}</dt>
      <dd className="text-body text-ink">{children}</dd>
    </div>
  )
}

/**
 * `h` is the hypothesis; `editing` whether its form is open. Handlers:
 * onEdit(open), onSave(fields), onStatus(status), onOutcome(text), onRisk(risk),
 * onAccept(text?), onReject(), onDelete().
 */
export default function HypothesisCard({ h, lit = false, editing, onEdit, onSave, onStatus, onOutcome, onRisk, onAccept, onReject, onDelete }) {
  const [confirm, setConfirm] = useState(false)
  const [outcome, setOutcome] = useState(h.outcome ?? '')
  const pending = isPending(h)
  const conf = confidenceOf(h)
  const pri = priorityOf(h)
  const origin = h.origin === 'model' ? { by: h.editedByYou ? 'ai-edited' : 'ai', model: h.model } : null

  return (
    <article
      data-pz-id="validate.hypothesis"
      data-pz-entity-id={h.id}
      aria-label={`${pending ? 'Draft hypothesis' : STATUS[h.status]?.label}: ${h.statement}`}
      data-pz-lit={lit || undefined}
      className={`@container flex flex-col gap-3 rounded-md border p-4 shadow-card motion-safe:transition-shadow ${pending ? 'border-copilot-line bg-copilot-tint' : lit ? 'border-primary bg-primary-tint ring-2 ring-primary' : 'border-line bg-page'}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <HypothesisBadge status={h.status} />
        <Chip>{typeLabel(h.type)}</Chip>
        {pending && <PendingReview title="A model draft: it adds no confidence until you accept it." />}
        {origin && <OriginChip origin={origin} />}
        {!pending && <span className="ml-auto text-caption font-normal text-ink-soft">Priority <span className="font-data text-ink">{pri.level}</span></span>}
      </div>

      {editing ? (
        <HypothesisForm initial={h} saveLabel={pending ? 'Accept with changes' : 'Save changes'} onSave={onSave} onCancel={() => onEdit(false)} />
      ) : (
        <>
          <p className="text-body font-medium text-ink">{h.statement}</p>
          <dl className="grid gap-3 @2xl:grid-cols-2">
            <Fact label="Confidence (computed by PointZero)"><span className="font-data">{conf.level}</span>: {conf.reason}</Fact>
            <Fact label="Based on">{basisText(h)}</Fact>
            {h.method && <Fact label="How to check it">{h.method}</Fact>}
            {h.changeIf && <Fact label="What would show it is wrong">{h.changeIf}</Fact>}
            {!pending && pri.note && <Fact label="Priority">{pri.note}</Fact>}
          </dl>
        </>
      )}

      {!editing && pending && (
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button pzId="validate.hypothesis.accept" data-pz-entity-id={h.id} variant="secondary" size="sm" icon={Check} onClick={() => onAccept()}>Accept</Button>
          <Button pzId="validate.hypothesis.edit" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit, then accept</Button>
          <Button pzId="validate.hypothesis.reject" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={X} onClick={onReject}>Reject</Button>
        </div>
      )}

      {!editing && !pending && (
        <div className="mt-auto flex flex-col gap-3 border-t border-line pt-3">
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-caption text-ink-soft" id={`risk-${h.id}`}>Risk if it is wrong</span>
              <Segmented pzId="validate.hypothesis.risk" label={`Risk if "${h.statement.slice(0, 40)}" is wrong`} value={h.risk ?? ''} options={RISKS} onChange={onRisk} />
            </div>
            <div className="w-full sm:w-56">
              <SelectField pzId="validate.hypothesis.status" label="Evidence status" value={h.status} options={STATUS_OPTIONS} onChange={(e) => onStatus(e.target.value)}
                hint="Only you can mark it Validated or Invalidated." />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <Button pzId="validate.hypothesis.edit" data-pz-entity-id={h.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit</Button>
              {confirm ? (
                <span className="flex items-center gap-1" role="group" aria-label="Delete this hypothesis?">
                  <span className="text-caption text-ink-soft">Delete it?</span>
                  <Button pzId="validate.hypothesis.delete-confirm" data-pz-entity-id={h.id} variant="destructive" size="sm" onClick={onDelete}>Delete</Button>
                  <Button pzId="validate.hypothesis.delete-cancel" data-pz-entity-id={h.id} variant="tertiary" size="sm" onClick={() => setConfirm(false)}>Keep</Button>
                </span>
              ) : (
                <Button pzId="validate.hypothesis.delete" data-pz-entity-id={h.id} variant="tertiary" size="icon" icon={Trash2} aria-label="Delete this hypothesis" title="Delete" onClick={() => setConfirm(true)} />
              )}
            </div>
          </div>
          {STATUS[h.status]?.resolved && (
            <TextField pzId="validate.hypothesis.outcome" data-pz-entity-id={h.id} label="What you learned" value={outcome} placeholder="Example: The operations director said most calls are about refills."
              onChange={(e) => setOutcome(e.target.value)} onBlur={() => outcome !== (h.outcome ?? '') && onOutcome(outcome)} />
          )}
        </div>
      )}
    </article>
  )
}
