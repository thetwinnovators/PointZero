// src/pointzero/views/client/HypothesisForm.jsx — write or edit a hypothesis
// (§3.5): the statement, its type, where it came from, the risk if it is
// wrong, how to check it and what would show it is wrong. The status follows
// where it came from; confidence and priority are computed, never typed.

import { useState } from 'react'
import { useFocusOnOpen } from '../../ui/arrival.js'
import { Check } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea, TextField, SelectField } from '../../design/components/Field.jsx'
import { TYPES, BASIS_KINDS, RISKS } from '../../core/hypotheses.js'

const MIN = 20
const RISK_OPTIONS = [{ value: '', label: 'Not set yet (counted as Medium)' }, ...RISKS]

/**
 * `initial` is a hypothesis when editing, or starting values ({ type }) when adding; `onSave(fields)` gets the form's values.
 * `formId`: the form is in a modal whose footer holds its buttons (HypothesisFormFooter, user, 2026-12-10).
 */
export default function HypothesisForm({ initial = null, onSave, onCancel, saveLabel = 'Add to the register', formId = null }) {
  const [f, setF] = useState(() => ({
    statement: initial?.statement ?? '',
    type: initial?.type ?? 'business',
    kind: ['model', 'attachment'].includes(initial?.basis?.kind) ? 'you' : initial?.basis?.kind ?? 'you',
    note: initial?.basis?.note ?? '',
    sourceName: initial?.basis?.source?.name ?? '',
    sourceDate: initial?.basis?.source?.date ?? '',
    risk: initial?.risk ?? '',
    method: initial?.method ?? '',
    changeIf: initial?.changeIf ?? '',
  }))
  const [tried, setTried] = useState(false)
  // Focus lands in the form when it opens (usability test, 2026-12-03).
  const opened = useFocusOnOpen()
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }))
  const keepsBasis = initial && ['model', 'attachment'].includes(initial.basis?.kind)
  const short = f.statement.trim().length < MIN
  const noSource = f.kind === 'public' && !f.sourceName.trim()

  function submit(e) {
    e.preventDefault()
    setTried(true)
    if (short || noSource) return
    onSave({
      statement: f.statement.trim(),
      type: f.type,
      basis: keepsBasis ? { ...initial.basis, note: f.note.trim() } : { kind: f.kind, note: f.note.trim(), source: f.kind === 'public' ? { name: f.sourceName.trim(), date: f.sourceDate || null } : null, fields: [], files: [] },
      risk: f.risk || null,
      method: f.method.trim(),
      changeIf: f.changeIf.trim(),
    })
  }

  return (
    <form ref={opened} id={formId ?? undefined} onSubmit={submit} noValidate className="flex flex-col gap-4" aria-label={initial?.id ? 'Edit hypothesis' : 'Add a hypothesis'}>
      <TextArea
        pzId="validate.form.statement"
        label="Statement"
        required
        rows={3}
        value={f.statement}
        onChange={set('statement')}
        placeholder="We believe that {who} struggles with {problem} because {reason}."
        hint="One testable belief. Say who, what and why, so the client can say yes or no."
        error={tried && short ? `Write at least ${MIN} characters, so it can be checked.` : undefined}
        className="resize-y"
      />
      <div className="grid gap-4 pg-sm:grid-cols-2">
        <SelectField pzId="validate.form.type" label="Type" value={f.type} onChange={set('type')} options={TYPES} />
        <SelectField pzId="validate.form.risk" label="Risk if it is wrong" value={f.risk} onChange={set('risk')} options={RISK_OPTIONS}
          hint="How much it would matter if this turned out false. With confidence, it sets the priority." />
      </div>
      {keepsBasis ? (
        <p className="text-caption font-normal text-ink-soft">Where it came from: drafted by the model from Define. Add a note below if you know more.</p>
      ) : (
        <SelectField pzId="validate.form.basis" label="Where it came from" value={f.kind} onChange={set('kind')} options={BASIS_KINDS}
          hint={f.kind === 'client' ? 'Starts as Client-reported.' : f.kind === 'public' ? 'Starts as Sourced; its date sets how fresh it is.' : 'Starts as a Hypothesis: nothing backs it yet.'} />
      )}
      {f.kind === 'public' && !keepsBasis && (
        <div className="grid gap-4 pg-sm:grid-cols-[minmax(0,1fr)_200px]">
          <TextField pzId="validate.form.source" label="Source" required value={f.sourceName} onChange={set('sourceName')} placeholder="Example: Company annual report 2025"
            error={tried && noSource ? 'Name the source, so it can be checked.' : undefined} />
          <TextField pzId="validate.form.date" label="Published" type="date" value={f.sourceDate} onChange={set('sourceDate')} hint="Leave empty if it has no date." />
        </div>
      )}
      <TextField pzId="validate.form.note" label="Note on where it came from" value={f.note} onChange={set('note')} placeholder="Example: Said by the operations director on the first call" />
      <TextField pzId="validate.form.method" label="How to check it" value={f.method} onChange={set('method')} placeholder="Example: Ask how many calls a day are about repeat prescriptions." />
      <TextField pzId="validate.form.change-if" label="What would show it is wrong" value={f.changeIf} onChange={set('changeIf')} placeholder="Example: Most calls are about stock, not prescriptions." />
      {!formId && (
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="validate.form.save" type="submit" variant="secondary" icon={Check}>{saveLabel}</Button>
          <Button pzId="validate.form.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
        </div>
      )}
    </form>
  )
}

/** The buttons of a HypothesisForm in a modal, for the modal's footer: Cancel, then the main action (user, 2026-12-10). */
export function HypothesisFormFooter({ formId, saveLabel = 'Add to the register', onCancel }) {
  return (
    <>
      <Button pzId="validate.form.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
      <Button pzId="validate.form.save" type="submit" form={formId} variant="primary" icon={Check}>{saveLabel}</Button>
    </>
  )
}
