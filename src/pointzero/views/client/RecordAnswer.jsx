// src/pointzero/views/client/RecordAnswer.jsx — "Record answer" (the existing
// Dialog): the answer, who gave it, when and where it came from, then for
// each linked hypothesis what the answer does to it. PointZero says what will
// happen before you save; the register moves only through its own rules.

import { useState } from 'react'
import { PenLine, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { Dialog } from '../../design/components/Dialog.jsx'
import { TextArea, TextField, SelectField } from '../../design/components/Field.jsx'
import { Segmented } from '../../design/components/Misc.jsx'
import { register, isPending } from '../../core/hypotheses.js'
import { ANSWER_SOURCES, EFFECTS, effectPreview } from '../../core/questions.js'

const today = () => new Date().toISOString().slice(0, 10)

/** `onEditQuestion()` closes this and opens the question's edit form, to link it to a hypothesis. */
export default function RecordAnswer({ item, q, refs, onClose, onSave, onEditQuestion = null }) {
  const hyps = (q.supportsIds ?? []).filter((l) => l.kind === 'hypothesis').map((l) => register(item).find((h) => h.id === l.id)).filter((h) => h && !isPending(h))
  const prior = Object.fromEntries((q.outcome ?? []).map((o) => [o.id, o.effect]))
  const [f, setF] = useState({ answer: q.answer ?? '', answeredBy: q.answeredBy ?? q.askWho ?? '', answeredAt: q.answeredAt ?? today(), source: q.source ?? 'from-client' })
  const [effects, setEffects] = useState(Object.fromEntries(hyps.map((h) => [h.id, prior[h.id] ?? 'none'])))
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }))

  async function save() {
    if (!f.answer.trim()) { setError('Write the answer, in a sentence or two.'); return }
    setBusy(true)
    try { await onSave({ ...f, effects: hyps.map((h) => ({ id: h.id, effect: effects[h.id] })) }) } finally { setBusy(false) }
  }

  return (
    <Dialog open pzId="validate.question.answer-dialog" onClose={onClose} width="max-w-[720px]"
      title={q.status === 'answered' ? 'Edit the answer' : 'Record the answer'} description={q.text}
      close={<Button pzId="validate.question.answer-dialog.close" variant="tertiary" size="icon" icon={X} aria-label="Close" onClick={onClose} />}
      footer={<>
        <Button pzId="validate.question.answer-dialog.cancel" variant="tertiary" onClick={onClose}>Cancel</Button>
        <Button pzId="validate.question.answer-dialog.save" variant="primary" loading={busy} disabled={busy} onClick={save}>Save answer</Button>
      </>}>
      <TextArea pzId="validate.question.answer-text" label="Answer" required rows={3} value={f.answer} onChange={set('answer')} error={error}
        placeholder="What they said, in their words where you can." />
      <div className="grid gap-4 pg-sm:grid-cols-[1fr_auto_auto]">
        <TextField pzId="validate.question.answered-by" label="Who answered" value={f.answeredBy} onChange={set('answeredBy')} maxLength={80} />
        <TextField pzId="validate.question.answered-at" label="Date" type="date" value={f.answeredAt} onChange={set('answeredAt')} />
        <SelectField pzId="validate.question.answer-source" label="Source" value={f.source} onChange={set('source')} options={ANSWER_SOURCES} />
      </div>
      {hyps.map((h) => (
        <div key={h.id} className="flex flex-col gap-2 rounded-xs bg-tray p-4">
          <p className="text-body font-semibold text-heading">What does it do to {refs.get(h.id)}: {h.statement}?</p>
          <Segmented pzId="validate.question.effect" label={`What the answer does to ${refs.get(h.id)}`} value={effects[h.id]} options={EFFECTS}
            onChange={(v) => setEffects((cur) => ({ ...cur, [h.id]: v }))} />
          <p className="text-caption text-ink-soft" aria-live="polite">{effectPreview(item, h.id, effects[h.id], f.source)}</p>
        </div>
      ))}
      {!hyps.length && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-caption text-ink-soft">This question supports no hypothesis, so the answer is recorded and nothing in the register moves.</p>
          {onEditQuestion && <Button pzId="validate.question.answer-dialog.edit" variant="tertiary" size="sm" icon={PenLine} onClick={onEditQuestion}>Edit the question</Button>}
        </div>
      )}
    </Dialog>
  )
}
