// src/pointzero/views/client/EntryForm.jsx — add or edit one entry in phases
// 2 and 3 (Client Discovery update §3.2, §3.3): a Canvas card, an operations
// step, a stakeholder, or a business, user or UI intent. The fields come from
// core/discovery.js; where it came from sets its label. For an intent, you
// also say which intents it serves and which hypotheses test it.

import { useState } from 'react'
import { useFocusOnOpen } from '../../ui/arrival.js'
import { Check, Plus } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextArea, TextField, SelectField, Checkbox } from '../../design/components/Field.jsx'
import { BASIS_KINDS, isPending, register } from '../../core/hypotheses.js'
import { appliesTo, fieldsOf, INTENT_KINDS, INTENT_KIND_KEYS, intentsOf, entryTitle, SECTIONS } from '../../core/discovery.js'

const KIND_OPTIONS = INTENT_KIND_KEYS.map((k) => ({ value: k, label: INTENT_KINDS[k].label }))
const BASIS_HINT = { client: 'Labelled Client-reported.', public: 'Labelled Sourced; name the source.', you: 'Labelled Hypothesis: nothing backs it yet.', attachment: 'Labelled Hypothesis until you check it.' }

/**
 * `section` is canvas, operations, stakeholders or intents; `initial` an entry
 * when editing, or defaults ({ block } or { kind }) when adding.
 * `onSave(fields)` gets the form's values, plus `fixed` (a journey cell's
 * kind and stage, a stage's persona), which the form does not show.
 * `onAddIntent(kind)` leaves this form to add an intent of that kind, when
 * there is none to link to (user, 2026-12-08: no dead ends).
 * `formId`: the form is in a modal whose footer holds its buttons
 * (EntryFormFooter, user, 2026-12-10), so the form shows none of its own.
 */
export default function EntryForm({ item, section, initial = null, editing = false, onSave, onCancel, saveLabel, fixed = null, onAddIntent = null, formId = null }) {
  const [kind, setKind] = useState(initial?.kind && INTENT_KINDS[initial.kind] ? initial.kind : 'business')
  const kinds = SECTIONS[section]?.kinds
  const fieldKind = section === 'intents' ? kind : kinds ? (initial?.kind ?? fixed?.kind ?? Object.keys(kinds)[0]) : section
  const fields = fieldsOf(section, fieldKind)
  const [f, setF] = useState(() => Object.fromEntries(fieldsOf(section, section === 'intents' ? (initial?.kind && INTENT_KINDS[initial.kind] ? initial.kind : 'business') : fieldKind).map((x) => [x.key, initial?.[x.key] ?? ''])))
  const [intentIds, setIntentIds] = useState(() => new Set(initial?.intentIds ?? []))
  // Focus lands in the form when it opens (usability test, 2026-12-03).
  const opened = useFocusOnOpen()
  const [basis, setBasis] = useState(() => ({
    kind: ['you', 'client', 'public'].includes(initial?.basis?.kind) ? initial.basis.kind : 'you',
    note: initial?.basis?.note ?? '', sourceName: initial?.basis?.source?.name ?? '', sourceDate: initial?.basis?.source?.date ?? '',
  }))
  const [serves, setServes] = useState(() => new Set(initial?.serves ?? []))
  const [tests, setTests] = useState(() => new Set(initial?.hypothesisIds ?? []))
  const [tried, setTried] = useState(false)
  const fromModel = editing && initial?.origin === 'model'

  const problems = Object.fromEntries(fields.filter((x) => x.required && x.kind !== 'select' && String(f[x.key] ?? '').trim().length < (x.min ?? 1))
    .map((x) => [x.key, `Write at least ${x.min ?? 1} characters.`]))
  const noSource = basis.kind === 'public' && !basis.sourceName.trim()
  const canServe = section === 'intents' ? INTENT_KINDS[kind].serves.flatMap((k) => intentsOf(item, k)).filter((e) => e.id !== initial?.id) : []
  const hypotheses = register(item).filter((h) => !isPending(h))

  function submit(e) {
    e.preventDefault()
    setTried(true)
    if (Object.keys(problems).length || noSource) return
    onSave({
      ...Object.fromEntries(fields.map((x) => [x.key, x.kind === 'select' ? f[x.key] : String(f[x.key] ?? '').trim()])),
      ...(section === 'intents' ? { kind, serves: [...serves] } : {}),
      ...(section === 'personas' ? { intentIds: [...intentIds] } : {}),
      ...(fixed ?? {}),
      hypothesisIds: [...tests],
      basis: fromModel ? { ...initial.basis, note: basis.note.trim() } : { kind: basis.kind, note: basis.note.trim(), source: basis.kind === 'public' ? { name: basis.sourceName.trim(), date: basis.sourceDate || null } : null },
    })
  }

  const toggle = (set, setter, id) => setter(() => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <form ref={opened} id={formId ?? undefined} onSubmit={submit} noValidate className="flex flex-col gap-4" aria-label={editing ? 'Edit entry' : 'Add an entry'}>
      {section === 'intents' && !editing && (
        <SelectField pzId="discovery.form.kind" label="Kind of intent" value={kind} options={KIND_OPTIONS}
          onChange={(e) => { setKind(e.target.value); setServes(new Set()) }}
          hint="Business: what the organisation wants. User: what someone wants to do. UI: what a screen or step must let them do." />
      )}
      <div className="grid gap-4 pg-sm:grid-cols-2">
        {/* A value the caller fixed (a cell's stage, a lane you added) is not asked again. */}
        {fields.filter((x) => appliesTo(x, f) && !(fixed && x.key in fixed)).map((x) => {
          const k = `${kind}.${x.key}`
          const common = { 'data-pz-entity-id': x.key, label: x.label, required: x.required, value: f[x.key] ?? '', onChange: (e) => setF((v) => ({ ...v, [x.key]: e.target.value })), error: tried ? problems[x.key] : undefined }
          if (x.kind === 'select') {
            const opts = x.options.some((o) => o.value === '') || x.required ? x.options : [{ value: '', label: 'Not set' }, ...x.options]
            return <SelectField key={k} pzId="discovery.form.field" {...common} value={f[x.key] || (x.required ? x.options[0].value : '')} options={opts} />
          }
          if (x.kind === 'textarea') return <div key={k} className="pg-sm:col-span-2"><TextArea pzId="discovery.form.field" {...common} rows={2} placeholder={x.placeholder} className="resize-y" /></div>
          return <TextField key={k} pzId="discovery.form.field" {...common} placeholder={x.placeholder} />
        })}
      </div>

      {section === 'intents' && INTENT_KINDS[kind].serves.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-caption text-ink-soft">It serves</legend>
          {canServe.length ? canServe.map((t) => (
            <Checkbox key={t.id} pzId="discovery.form.serves" data-pz-entity-id={t.id} checked={serves.has(t.id)} onChange={() => toggle(serves, setServes, t.id)}
              label={entryTitle(item, t)} description={INTENT_KINDS[t.kind].label} />
          )) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-caption font-normal text-ink-soft">No {INTENT_KINDS[kind].serves.map((k) => INTENT_KINDS[k].label.toLowerCase()).join(' or ')} yet. Add one, then link this to it; until then the intent map shows a gap.</p>
              {/* Adding: this form becomes that kind, keeping what you wrote. Editing: the form closes and a new intent starts. */}
              {(!editing || onAddIntent) && (
                <Button pzId="discovery.form.add-served" data-pz-entity-id={INTENT_KINDS[kind].serves[0]} variant="tertiary" size="sm" icon={Plus}
                  onClick={() => { const k = INTENT_KINDS[kind].serves[0]; if (editing) onAddIntent(k); else { setKind(k); setServes(new Set()) } }}>
                  {editing ? `Add a ${INTENT_KINDS[INTENT_KINDS[kind].serves[0]].label.toLowerCase()}` : `Make this a ${INTENT_KINDS[INTENT_KINDS[kind].serves[0]].label.toLowerCase()}`}
                </Button>
              )}
            </div>
          )}
        </fieldset>
      )}

      {section === 'personas' && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-caption text-ink-soft">User intents this persona has</legend>
          {intentsOf(item, 'user').length ? intentsOf(item, 'user').map((t) => (
            <Checkbox key={t.id} pzId="discovery.form.intents" data-pz-entity-id={t.id} checked={intentIds.has(t.id)} onChange={() => toggle(intentIds, setIntentIds, t.id)}
              label={entryTitle(item, t)} description={t.segment || undefined} />
          )) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-caption font-normal text-ink-soft">No user intents yet. Add them in the intent map, then link them here.</p>
              {onAddIntent && <Button pzId="discovery.form.add-user-intent" variant="tertiary" size="sm" icon={Plus} onClick={() => onAddIntent('user')}>Add a user intent</Button>}
            </div>
          )}
        </fieldset>
      )}

      {hypotheses.length > 0 && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-caption text-ink-soft">{section === 'questions' ? 'Hypotheses it helps check' : 'Hypotheses in the register that test it'}</legend>
          {/* Its own container, so the long list reads apart from the fields around it (user, 2026-12-08). */}
          <div className="flex max-h-56 flex-col gap-3 overflow-y-auto rounded-sm border border-line bg-tray px-4 py-3">
            {hypotheses.map((h) => (
              <Checkbox key={h.id} pzId="discovery.form.tests" data-pz-entity-id={h.id} checked={tests.has(h.id)} onChange={() => toggle(tests, setTests, h.id)} label={h.statement} />
            ))}
          </div>
        </fieldset>
      )}

      {fromModel ? (
        <p className="text-caption font-normal text-ink-soft">Where it came from: drafted by the model from Define.</p>
      ) : (
        <SelectField pzId="discovery.form.basis" label="Where it came from" value={basis.kind} options={BASIS_KINDS.filter((b) => b.value !== 'attachment')}
          onChange={(e) => setBasis((b) => ({ ...b, kind: e.target.value }))} hint={BASIS_HINT[basis.kind]} />
      )}
      {basis.kind === 'public' && !fromModel && (
        <div className="grid gap-4 pg-sm:grid-cols-[minmax(0,1fr)_200px]">
          <TextField pzId="discovery.form.source" label="Source" required value={basis.sourceName} onChange={(e) => setBasis((b) => ({ ...b, sourceName: e.target.value }))}
            placeholder="Example: Company annual report 2025" error={tried && noSource ? 'Name the source, so it can be checked.' : undefined} />
          <TextField pzId="discovery.form.date" label="Published" type="date" value={basis.sourceDate} onChange={(e) => setBasis((b) => ({ ...b, sourceDate: e.target.value }))} hint="Leave empty if it has no date." />
        </div>
      )}
      <TextField pzId="discovery.form.note" label="Note on where it came from" value={basis.note} onChange={(e) => setBasis((b) => ({ ...b, note: e.target.value }))} placeholder="Example: Mentioned by the operations director" />

      {!formId && (
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="discovery.form.save" type="submit" variant="secondary" icon={Check}>{saveLabel ?? (editing ? 'Save changes' : 'Add')}</Button>
          <Button pzId="discovery.form.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
        </div>
      )}
    </form>
  )
}

/** The buttons of an EntryForm in a modal, for the modal's footer: Cancel, then the main action (user, 2026-12-10). */
export function EntryFormFooter({ formId, saveLabel, onCancel }) {
  return (
    <>
      <Button pzId="discovery.form.cancel" variant="tertiary" onClick={onCancel}>Cancel</Button>
      <Button pzId="discovery.form.save" type="submit" form={formId} variant="primary" icon={Check}>{saveLabel}</Button>
    </>
  )
}
