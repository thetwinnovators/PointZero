// src/pointzero/views/client/ConflictCard.jsx — one flagged conflict, as in
// the approved mockup (docs/pointzero/mockups/conflicts-and-reused-sources.html):
// the two sides word for word, side by side, what it changes while it is
// open, then the choices. Nothing is chosen for you (core/conflicts.js).

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, Info } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Chip } from '../../design/components/Badge.jsx'
import { TextArea, SelectField } from '../../design/components/Field.jsx'
import { resolveConflict, askAboutConflict, apart, NEEDS_NOTE } from '../../core/conflicts.js'
import { register, STATUS, STATUS_ORDER } from '../../core/hypotheses.js'
import { fileNotes } from '../../core/fileKnowledge.js'
import { intakeField } from '../../core/clientDiscovery.js'
import { showToast, dismissToast } from '../../ui/toastStore.js'

export function ConflictPill({ children = 'Conflict' }) {
  return <Chip tone="drop" icon={AlertTriangle} className="shrink-0 font-semibold">{children}</Chip>
}

function Side({ item, side, onOpenFile }) {
  const fileId = side.fileId ?? (side.file ? fileNotes(item.id).find((n) => n.name === side.file)?.id : null)
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-xs border border-line bg-tray p-4">
      <span className="text-caption font-normal text-ink-soft">{side.label}</span>
      <span className="text-lead font-semibold text-heading">{side.value}</span>
      {side.quote && side.quote !== side.value && <blockquote className="m-0 italic text-ink">“{side.quote}”</blockquote>}
      {fileId && (
        <Button pzId="conflict.open-file" variant="inline" data-pz-entity-id={fileId} onClick={() => onOpenFile(fileId)}
          className="self-start">Open the file</Button>
      )}
    </div>
  )
}

/** `conflict` from core/conflicts.js; `save(item)` stores the project. */
export default function ConflictCard({ item, conflict: c, save }) {
  const [, setParams] = useSearchParams()
  const onShowQuestion = () => setParams(new URLSearchParams({ phase: 'validate', part: 'questions' }))
  const [choosing, setChoosing] = useState(null)   // 'both' | 'keep' | 'status'
  const [note, setNote] = useState('')
  const [status, setStatusChoice] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const h = c.kind === 'hypothesis' ? register(item).find((x) => x.id === c.key) : null
  const headingId = `conflict-${c.id}`

  async function resolve(choice, extra = {}) {
    const r = resolveConflict(item, c.id, choice, extra)
    if (r.error) { setError(r.error); return }
    setBusy(true)
    try {
      await save(r.item)
      showToast({ severity: 'success', title: 'Conflict resolved', body: 'Your choice is recorded, and the item counts again.', durationMs: 5000 })
    } finally { setBusy(false) }
  }

  async function ask() {
    const r = askAboutConflict(item, c.id)
    if (!r.question) { setError('The question could not be added.'); return }
    await save(r.item)
    showToast({ severity: 'success', title: 'Added to Questions to ask', body: 'With both quotes. Resolve this conflict when the client answers.', durationMs: 7000,
      actions: [{ label: 'Open Questions to ask', onClick: (tid) => { dismissToast(tid); onShowQuestion() } }] })
  }

  const openFile = (fileId) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('phase', 'frame'); n.set('part', 'files'); n.set('file', fileId); return n })
  const pct = c.kind === 'fact' ? apart(c.sides[0].value, c.sides[1].value) : null
  const what = c.kind === 'fact' ? (intakeField(c.key)?.label ?? c.about) : c.about
  const effect = c.kind === 'hypothesis'
    ? `Disputed: ${c.about} no longer counts as evidence in the scorecard, the analysis or the proposal until it is reviewed. Its status is not changed for you.`
    : 'Until you resolve this, the fact is left out of the analysis, the scorecard and the proposal, so neither value can quietly shape them.'
  const statuses = STATUS_ORDER.filter((s) => s !== h?.status)

  return (
    <div role="group" aria-labelledby={headingId} data-pz-id="conflict.card" data-pz-entity-id={c.id}
      className="flex flex-col gap-4 rounded-md border border-line-field bg-page p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h4 id={headingId} className="min-w-0 flex-1 text-body font-semibold text-heading">
          {c.kind === 'fact' ? `${what}: two values` : `${what} is disputed by a client document`}
        </h4>
        <span className="text-caption font-normal text-ink-soft">
          {c.found === 'agent'
            ? 'Found by .0 when it read the file. Both quotes were checked word for word.'
            : `Found by PointZero: the figures differ${pct ? ` by ${pct}%` : ''}.`}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 pg-md:grid-cols-2">
        {c.sides.map((side, i) => <Side key={i} item={item} side={side} onOpenFile={openFile} />)}
      </div>
      <p className="flex items-start gap-2 rounded-xs bg-drop-tint px-3 py-2 text-body text-ink">
        <Info size={16} strokeWidth={1.75} className="mt-1 shrink-0 text-drop-accent" aria-hidden="true" />
        <span>{effect}</span>
      </p>
      {c.asked && (
        <p className="text-body text-ink">
          Asked in Questions to ask on {String(c.asked.at).slice(0, 10)}.{' '}
          <Button pzId="conflict.show-question" variant="inline" data-pz-entity-id={c.id} onClick={onShowQuestion}>Show the question</Button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!c.asked && <Button pzId="conflict.ask" data-pz-entity-id={c.id} size="sm" variant="primary" disabled={busy} onClick={ask}>Ask the client</Button>}
        {c.kind === 'fact' && c.sides.map((side, i) => (
          <Button key={i} pzId="conflict.use-side" data-pz-entity-id={`${c.id}:${i}`} size="sm" variant="secondary" disabled={busy} onClick={() => resolve(`side-${i}`)}>
            Use {side.file ? `“${side.file}”` : side.label}
          </Button>
        ))}
        {c.kind === 'fact' && <Button pzId="conflict.both" data-pz-entity-id={c.id} size="sm" variant="secondary" disabled={busy} onClick={() => { setChoosing('both'); setError(null) }}>Both are right: different scope</Button>}
        {c.kind === 'hypothesis' && h && <Button pzId="conflict.keep" data-pz-entity-id={c.id} size="sm" variant="secondary" disabled={busy} onClick={() => { setChoosing('keep'); setError(null) }}>Keep it {STATUS[h.status]?.label.toLowerCase()}</Button>}
        {c.kind === 'hypothesis' && h && <Button pzId="conflict.status" data-pz-entity-id={c.id} size="sm" variant="secondary" disabled={busy} onClick={() => { setChoosing('status'); setError(null) }}>Change its status</Button>}
      </div>
      {choosing && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          {choosing === 'status' && (
            <SelectField pzId="conflict.status-choice" label="New status" value={status} onChange={(e) => setStatusChoice(e.target.value)}
              options={[{ value: '', label: 'Choose a status' }, ...statuses.map((s) => ({ value: s, label: STATUS[s].label }))]} />
          )}
          <TextArea pzId="conflict.note" rows={2} required={NEEDS_NOTE.has(choosing)}
            label={choosing === 'both' ? 'How do the two differ?' : choosing === 'keep' ? 'Why does it stay as it is?' : 'What you learned (optional)'}
            hint={choosing === 'both' ? 'For example, different dates, or what each one counts.' : choosing === 'status' ? 'Empty uses the document’s quote.' : 'Kept in the hypothesis’s history.'}
            value={note} onChange={(e) => { setNote(e.target.value); setError(null) }} />
          <div className="flex flex-wrap gap-2">
            <Button pzId="conflict.save" data-pz-entity-id={c.id} size="sm" variant="primary" disabled={busy || (choosing === 'status' && !status)}
              onClick={() => resolve(choosing === 'status' ? status : choosing, { note })}>Save</Button>
            <Button pzId="conflict.cancel" data-pz-entity-id={c.id} size="sm" variant="tertiary" onClick={() => { setChoosing(null); setNote(''); setError(null) }}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-body font-semibold text-drop-accent">{error}</p>}
    </div>
  )
}
