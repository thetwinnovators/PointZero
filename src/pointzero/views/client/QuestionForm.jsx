// src/pointzero/views/client/QuestionForm.jsx — add your own question, or
// edit one (inline, like the hypothesis form). The same fields Agent .0 fills,
// so whatever it can draft you can write yourself. A question must end in a
// question mark and support at least one thing in the project.

import { useMemo, useState } from 'react'
import { AlertCircle, Plus, X } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea, TextField, SelectField } from '../../design/components/Field.jsx'
import { AUDIENCES, Q_TYPES, METHODS, linkOptions, validateQuestion, MAX_EFFECT_CHARS } from '../../core/questions.js'

const keyOf = (l) => `${l.kind}:${l.id ?? l.key}`

/** `onAddHypothesis()` leaves the form to add a hypothesis, when there is nothing to link to. */
export default function QuestionForm({ item, initial = {}, saveLabel = 'Add the question', onSave, onCancel, onAddHypothesis = null }) {
  const [f, setF] = useState({
    text: initial.text ?? '', type: initial.type ?? 'clarification', audience: initial.audience ?? 'business', method: initial.method ?? 'meeting',
    askWho: initial.askWho ?? '', why: initial.why ?? '', answerEffect: initial.answerEffect ?? '', supportsIds: initial.supportsIds ?? [],
  })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const options = useMemo(() => linkOptions(item), [item])
  const chosen = new Set(f.supportsIds.map(keyOf))
  const label = (l) => options.find((o) => o.value === keyOf(l))?.label ?? 'A link to something no longer in the project'
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    const v = validateQuestion(item, f)
    setErrors(v.errors)
    if (!v.ok) return
    setBusy(true)
    try { await onSave(f) } finally { setBusy(false) }
  }

  return (
    <form data-pz-id="validate.question.form" onSubmit={save} className="flex flex-col gap-4" noValidate>
      <TextArea pzId="validate.question.text" label="The question" required value={f.text} onChange={set('text')} error={errors.text} rows={2}
        hint="One question a person can read aloud, ending in a question mark." placeholder="Example: How many members cancel in their first 60 days?" />
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField pzId="validate.question.type" label="Type" value={f.type} onChange={set('type')} options={Q_TYPES} hint={Q_TYPES.find((t) => t.value === f.type)?.text} />
        <SelectField pzId="validate.question.audience" label="Audience" value={f.audience} onChange={set('audience')} options={AUDIENCES} />
        <SelectField pzId="validate.question.method" label="How to get it" value={f.method} onChange={set('method')} options={METHODS} />
      </div>
      <TextField pzId="validate.question.ask-who" label="Who to ask" value={f.askWho} onChange={set('askWho')} maxLength={60} placeholder={AUDIENCES.find((a) => a.value === f.audience)?.role} />
      <TextArea pzId="validate.question.why" label="Why we are asking" value={f.why} onChange={set('why')} rows={2}
        hint="The gap in this project it closes, in a sentence." placeholder="Example: H-03 says early cancellations drive churn, but the brief gives no figure." />

      <fieldset className="flex flex-col gap-2" aria-describedby={errors.supports ? 'q-supports-err' : undefined}>
        <legend className="text-caption font-semibold text-heading">What it supports <span className="font-normal text-ink-soft">(at least one)</span></legend>
        {f.supportsIds.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {f.supportsIds.map((l) => (
              <li key={keyOf(l)} className="flex items-center gap-1 rounded-pill bg-subtle py-1 pl-3 pr-1 text-caption text-ink">
                {label(l)}
                <Button pzId="validate.question.link.remove" variant="tertiary" size="icon" icon={X} aria-label={`Remove: ${label(l)}`}
                  onClick={() => setF((cur) => ({ ...cur, supportsIds: cur.supportsIds.filter((x) => keyOf(x) !== keyOf(l)) }))} />
              </li>
            ))}
          </ul>
        )}
        <SelectField pzId="validate.question.link.add" label="Add a link" value=""
          options={[{ value: '', label: options.length ? 'Choose a hypothesis, fact, intent or entry…' : 'Nothing in the project to link yet' }, ...options.filter((o) => !chosen.has(o.value))]}
          onChange={(e) => { const o = options.find((x) => x.value === e.target.value); if (o) setF((cur) => ({ ...cur, supportsIds: [...cur.supportsIds, o.link] })) }} />
        {!options.length && onAddHypothesis && (
          <span><Button pzId="validate.question.add-hypothesis" variant="tertiary" size="sm" icon={Plus} onClick={onAddHypothesis}>Add a hypothesis</Button></span>
        )}
        {errors.supports && (
          <p id="q-supports-err" role="status" className="flex items-start gap-1.5 text-caption text-ink-soft">
            <AlertCircle size={14} strokeWidth={1.5} className="mt-px shrink-0 text-drop-accent" aria-hidden="true" />{errors.supports}
          </p>
        )}
      </fieldset>

      <TextField pzId="validate.question.answer-effect" label="What a good answer changes" value={f.answerEffect} onChange={set('answerEffect')} maxLength={MAX_EFFECT_CHARS}
        placeholder="Example: If under 20%, H-03 moves to Invalidated." />
      <div className="flex flex-wrap justify-end gap-2">
        <Button pzId="validate.question.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
        <Button pzId="validate.question.save" variant="primary" type="submit" icon={Plus} loading={busy} disabled={busy}>{saveLabel}</Button>
      </div>
    </form>
  )
}
