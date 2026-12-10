// src/pointzero/views/client/QuestionCard.jsx — one question to ask
// (questions-to-ask/PLAN.md and mockup): the question first, its type,
// audience and computed priority, the status, why we are asking, what it
// supports, the details, and what you can do with it. A .0 draft waits
// for Accept or Discard, like a drafted hypothesis.

import { useState } from 'react'
import { Check, CheckCheck, Flag, MessageSquareReply, Pencil, RotateCcw, Send, Trash2, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { SelectField } from '../../design/components/Field.jsx'
import { Chip, PendingReview } from '../../design/components/Badge.jsx'
import { PointIcon } from '../../design/components/Logo.jsx'
import { Card } from '../../design/components/Misc.jsx'
import {
  Q_STATUS, qTypeLabel, audienceLabel, methodLabel, sourceLabel, evidenceLabel, isDraft, linksOf, priorityOf, evidenceOf,
} from '../../core/questions.js'
import QuestionForm from './QuestionForm.jsx'

function Sub({ title, children }) {
  return (
    <div className="flex flex-col gap-1">
      <h5 className="text-caption font-semibold text-heading">{title}</h5>
      {children}
    </div>
  )
}

const fmtDate = (d) => {
  const t = Date.parse(d)
  return Number.isNaN(t) ? String(d ?? '') : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * `q` is the question. Handlers: onSave(fields), onStatus(status), onAnswer(),
 * onAccept(), onDiscard(), onDelete(), onFollowUps(), onShowHypothesis(id).
 * `refs` are the hypothesis labels (H-03).
 */
export default function QuestionCard({ item, q, refs, editing, onEdit, onSave, onStatus, onAnswer, onAccept, onDiscard, onDelete, onFollowUps, onShowHypothesis, followingUp = false }) {
  const [confirm, setConfirm] = useState(false)
  const draft = isDraft(q)
  const pri = priorityOf(item, q, refs)
  const links = linksOf(item, q, refs)
  const answered = q.status === 'answered'

  return (
    // A draft keeps its .0 tint over the card's white, hence the important fill.
    <Card as="article" radius="card" interactive data-pz-id="validate.question" data-pz-entity-id={q.id} aria-label={`${draft ? 'Draft question' : 'Question'}: ${q.text}`}
      className={`flex flex-col gap-3 border p-4 motion-reduce:transform-none ${draft ? 'border-copilot-line bg-copilot-tint!' : 'border-line'}`}>
      {editing ? (
        <QuestionForm item={item} initial={q} saveLabel={draft ? 'Accept with changes' : 'Save changes'} onSave={onSave} onCancel={() => onEdit(false)} />
      ) : (<>
        <p className="text-lead text-heading">{q.text}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Each chip names what it is for a screen reader: "Audience: Workflow". */}
          <Chip><span className="sr-only">Type: </span>{qTypeLabel(q.type)}</Chip>
          <Chip><span className="sr-only">Audience: </span>{audienceLabel(q.audience)}</Chip>
          <Chip icon={Flag}><span className="sr-only">Priority: </span>{pri.level === 'Not ranked' ? 'Not ranked' : `${pri.level} priority`}</Chip>
          {draft && <PendingReview label=".0 draft" title=".0 drafted this from a gap in the project. Accept, edit or discard it." />}
          {q.reusedFrom && <Chip>From the research plan</Chip>}
          {!draft && (
            <div className="ml-auto">
              <SelectField pzId="validate.question.status" size="sm" data-pz-entity-id={q.id} value={q.status} aria-label={`Status of this question: ${Q_STATUS.find((s) => s.value === q.status)?.label}`}
                onChange={(e) => (e.target.value === 'answered' ? onAnswer() : onStatus(e.target.value))}
                options={Q_STATUS.map((s) => ({ value: s.value, label: s.label }))} />
            </div>
          )}
        </div>

        {answered && (
          <blockquote className="flex flex-col gap-1 rounded-xs bg-tray px-3 py-2">
            <p className="text-body text-ink">&ldquo;{q.answer}&rdquo;</p>
            <p className="text-caption text-ink-soft">{[q.answeredBy, q.answeredAt && fmtDate(q.answeredAt), sourceLabel(q.source)].filter(Boolean).join(', ')}</p>
          </blockquote>
        )}

        {q.why && !answered && <Sub title="Why we are asking"><p className="text-body text-ink">{q.why}</p></Sub>}

        <Sub title="What it supports">
          {links.length ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {links.map((l) => (
                <li key={`${l.kind}:${l.id ?? l.key}`}>
                  {l.kind === 'hypothesis' && onShowHypothesis ? (
                    <Button pzId="validate.question.link" variant="inline" data-pz-entity-id={l.id} onClick={() => onShowHypothesis(l.id)}
                      aria-label={`Supports hypothesis ${l.label}. Show it in the register.`}>
                      {l.label}
                    </Button>
                  ) : <span className="text-body text-ink">{l.label}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-body text-ink-soft">Nothing it was linked to is still in the project.</p>
              <Button pzId="validate.question.relink" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Link it again</Button>
            </div>
          )}
        </Sub>

        <details className="group">
          <summary data-pz-id="validate.question.details" className="cursor-pointer text-caption font-semibold text-title">Details</summary>
          <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-caption">
            <dt className="text-ink-soft">Ask</dt><dd className="text-ink">{q.askWho || 'Not set'}</dd>
            <dt className="text-ink-soft">Evidence now</dt><dd className="text-ink">{evidenceLabel(evidenceOf(item, q, refs))}</dd>
            <dt className="text-ink-soft">How to get it</dt><dd className="text-ink">{methodLabel(q.method)}</dd>
            {q.answerEffect && <><dt className="text-ink-soft">A good answer</dt><dd className="text-ink">{q.answerEffect}</dd></>}
            <dt className="text-ink-soft">Priority from</dt><dd className="text-ink">{pri.from} (computed by PointZero)</dd>
            {answered && q.why && <><dt className="text-ink-soft">Why we asked</dt><dd className="text-ink">{q.why}</dd></>}
          </dl>
        </details>
      </>)}

      {!editing && draft && (
        <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <Button pzId="validate.question.accept" data-pz-entity-id={q.id} variant="secondary" size="sm" icon={Check} onClick={onAccept}>Accept</Button>
          <Button pzId="validate.question.edit" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit, then accept</Button>
          <Button pzId="validate.question.discard" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={X} onClick={onDiscard}>Discard</Button>
        </div>
      )}

      {!editing && !draft && (
        <div className="mt-auto flex flex-wrap items-center gap-1 border-t border-line pt-3">
          {q.status === 'open' && <Button pzId="validate.question.asked" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={Send} onClick={() => onStatus('asked')}>Mark as asked</Button>}
          {q.status !== 'not-needed' && <Button pzId="validate.question.answer" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={MessageSquareReply} onClick={onAnswer}>{answered ? 'Edit answer' : 'Record answer'}</Button>}
          {answered && onFollowUps && <Button pzId="validate.question.follow-ups" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={PointIcon} loading={followingUp} disabled={followingUp} onClick={onFollowUps}>Suggest follow-ups</Button>}
          <Button pzId="validate.question.edit" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={Pencil} onClick={() => onEdit(true)}>Edit</Button>
          {(q.status === 'open' || q.status === 'asked') && <Button pzId="validate.question.not-needed" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={CheckCheck} onClick={() => onStatus('not-needed')}>Not needed</Button>}
          {q.status === 'not-needed' && <Button pzId="validate.question.reopen" data-pz-entity-id={q.id} variant="tertiary" size="sm" icon={RotateCcw} onClick={() => onStatus('open')}>Reopen</Button>}
          <span className="ml-auto">
            {confirm ? (
              <span className="flex items-center gap-1" role="group" aria-label="Delete this question?">
                <span className="text-caption text-ink-soft">Delete it?</span>
                <Button pzId="validate.question.delete-confirm" data-pz-entity-id={q.id} variant="destructive" size="sm" onClick={onDelete}>Delete</Button>
                <Button pzId="validate.question.delete-cancel" data-pz-entity-id={q.id} variant="tertiary" size="sm" onClick={() => setConfirm(false)}>Keep</Button>
              </span>
            ) : <Button pzId="validate.question.delete" data-pz-entity-id={q.id} variant="tertiary" size="icon" icon={Trash2} aria-label="Delete this question" title="Delete" onClick={() => setConfirm(true)} />}
          </span>
        </div>
      )}
    </Card>
  )
}
