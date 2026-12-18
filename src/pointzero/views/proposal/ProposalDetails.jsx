// src/pointzero/views/proposal/ProposalDetails.jsx — the small forms under a
// slide for its structured parts (user, 2026-12-07): phases, deliverables,
// pricing options, payment, team, measures, proof, risks and steps, each with
// add, remove and reorder. Everything you type is yours: it clears the
// matching "Please confirm" item.

import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField, TextArea } from '../../design/components/Field.jsx'
import { newId, CURRENCY } from '../../core/proposal.js'


/** A list of rows with the same fields. `fields` are [key, label, type]. */
function ListEditor({ title, rows = [], fields, blank, onChange, disabled, addLabel = 'Add' }) {
  const set = (i, k, v) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const moveRow = (i, by) => {
    const j = i + by
    if (j < 0 || j >= rows.length) return
    const next = [...rows]; [next[i], next[j]] = [next[j], next[i]]; onChange(next)
  }
  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-2 text-body font-semibold text-heading">{title}</legend>
      {/* The add tile first in its list (user, 2026-12-10). */}
      <Button pzId="proposal.details.add" variant="add" icon={Plus} className="h-10 self-start px-4"
        onClick={() => onChange([...rows, { ...blank, id: newId('row') }])}>{addLabel}</Button>
      {rows.map((r, i) => (
        <div key={r.id ?? i} className="flex flex-wrap items-end gap-3 rounded-md border border-line bg-page p-3">
          {fields.map(([k, label, type]) => (
            <div key={k} className={type === 'number' ? 'w-28' : 'min-w-[180px] flex-1'}>
              <TextField pzId="proposal.details.field" label={label} type={type === 'number' ? 'number' : type === 'date' ? 'date' : 'text'}
                value={r[k] ?? ''} min={type === 'number' ? 0 : undefined}
                onChange={(e) => set(i, k, type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)} />
            </div>
          ))}
          <div className="flex gap-1">
            <Button pzId="proposal.details.up" variant="tertiary" size="icon" icon={ArrowUp} aria-label={`Move ${r[fields[0][0]] || 'row'} up`} title="Move up" disabled={i === 0} onClick={() => moveRow(i, -1)} />
            <Button pzId="proposal.details.down" variant="tertiary" size="icon" icon={ArrowDown} aria-label={`Move ${r[fields[0][0]] || 'row'} down`} title="Move down" disabled={i === rows.length - 1} onClick={() => moveRow(i, 1)} />
            <Button pzId="proposal.details.remove" variant="tertiary" size="icon" icon={Trash2} aria-label={`Remove ${r[fields[0][0]] || 'row'}`} title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))} />
          </div>
        </div>
      ))}
    </fieldset>
  )
}

/** Deliverables, one per line, under each phase. */
function Deliverables({ phases, onChange, disabled }) {
  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="mb-2 text-body font-semibold text-heading">Deliverables by phase</legend>
      {phases.map((ph, i) => (
        <TextArea key={ph.id} pzId="proposal.details.field" label={`${ph.name}, one per line`} rows={3} dictate={false}
          value={(ph.deliverables ?? []).map((d) => d.text).join('\n')}
          onChange={(e) => onChange(phases.map((x, j) => (j === i ? { ...x, deliverables: e.target.value.split('\n').map((text, k) => ({ id: x.deliverables?.[k]?.id ?? newId('dl'), text })).filter((d, k, all) => d.text.trim() || k === all.length - 1) } : x)))} />
      ))}
    </fieldset>
  )
}

/**
 * The forms for one slide. `set(field, value)` changes the proposal;
 * `setRates({ currency, dayRate })` also saves your rates for next time.
 */
export default function ProposalDetails({ id, p, set, setRates, disabled }) {
  const L = (field, title, fields, blank, addLabel) => (
    <ListEditor key={field} title={title} rows={p[field]} fields={fields} blank={blank} addLabel={addLabel} disabled={disabled} onChange={(v) => set(field, v)} />
  )
  const parts = {
    cover: [
      <div key="client" className="grid gap-3 pg-md:grid-cols-2">
        <TextField pzId="proposal.details.field" label="Client name" value={p.client?.name ?? ''} disabled={disabled} onChange={(e) => set('client', { ...p.client, name: e.target.value })} />
        <TextField pzId="proposal.details.field" label="Client contact who signs (name and role)" value={p.client?.contact ?? ''} disabled={disabled} onChange={(e) => set('client', { ...p.client, contact: e.target.value })} />
        <TextField pzId="proposal.details.field" label="Proposal date" type="date" value={p.date ?? ''} disabled={disabled} onChange={(e) => set('date', e.target.value)} />
        <TextField pzId="proposal.details.field" label="Valid for (days)" type="number" min={1} value={p.validDays ?? 30} disabled={disabled} onChange={(e) => set('validDays', Number(e.target.value) || 30)} />
      </div>,
    ],
    heard: [L('quotes', "The client's own words (only what they said)", [['text', 'Quote'], ['source', 'Who said it']], { text: '', source: p.client?.name ?? '' }, 'Add a quote')],
    approach: [L('phases', 'Phases', [['name', 'Name'], ['purpose', 'Purpose'], ['outcome', 'Outcome'], ['weeks', 'Weeks', 'number']], { name: 'New phase', purpose: '', outcome: '', weeks: 2, deliverables: [] }, 'Add a phase')],
    solution: [
      <TextArea key="points" pzId="proposal.details.field" label="What is included, one per line" rows={4} dictate={false} disabled={disabled}
        value={(p.slides.solution.points ?? []).join('\n')} onChange={(e) => set('slides.solution', { points: e.target.value.split('\n') })} />,
    ],
    scope: [
      <Deliverables key="dl" phases={p.phases} disabled={disabled} onChange={(v) => set('deliverables', v)} />,
      L('outOfScope', 'Not included', [['text', 'Item']], { text: '' }, 'Add an item'),
    ],
    timeline: [
      <TextField key="start" pzId="proposal.details.field" label="Start date" type="date" value={p.start ?? ''} disabled={disabled} onChange={(e) => set('start', e.target.value)} />,
      L('phases', 'Phase lengths', [['name', 'Phase'], ['weeks', 'Weeks', 'number']], { name: 'New phase', purpose: '', outcome: '', weeks: 2, deliverables: [] }, 'Add a phase'),
      L('clientTasks', 'What we need from you', [['text', 'Item']], { text: '' }, 'Add an item'),
    ],
    measures: [L('measures', 'Measures', [['metric', 'Measure'], ['baseline', 'Today'], ['target', 'Target']], { metric: '', baseline: '', target: '' }, 'Add a measure')],
    team: [L('team', 'Team', [['name', 'Name'], ['role', 'Role'], ['experience', 'Relevant experience']], { name: '', role: '', experience: '' }, 'Add a person')],
    proof: [L('proof', 'Past projects (only real ones, with their real results)', [['project', 'Project'], ['result', 'Result']], { project: '', result: '' }, 'Add a project')],
    investment: [
      <div key="rates" className="grid gap-3 pg-md:grid-cols-2">
        {/* Dollars only (user, 2026-12-07), so there is no currency to pick. */}
        <TextField pzId="proposal.details.field" label="Day rate in $ (saved for your next proposals)" type="number" min={0} value={p.dayRate ?? ''} disabled={disabled}
          onChange={(e) => setRates({ currency: CURRENCY, dayRate: e.target.value === '' ? null : Number(e.target.value) })} />
      </div>,
      L('options', 'Options (leave Price empty to work it out from the days)', [['name', 'Name'], ['includes', 'What it includes'], ['days', 'Days', 'number'], ['price', 'Price', 'number']], { name: 'New option', includes: '', days: 10, price: null }, 'Add an option'),
      L('payment', 'Payment schedule', [['when', 'When'], ['percent', '%', 'number']], { when: '', percent: 0 }, 'Add a payment'),
    ],
    risks: [
      L('assumptions', 'Assumptions', [['text', 'Assumption']], { text: '' }, 'Add an assumption'),
      L('risks', 'Risks', [['risk', 'Risk'], ['response', 'What we do']], { risk: '', response: '' }, 'Add a risk'),
      L('dependencies', 'Dependencies', [['text', 'Dependency']], { text: '' }, 'Add a dependency'),
    ],
    next: [
      L('steps', 'Next steps', [['text', 'Step']], { text: '' }, 'Add a step'),
      <TextArea key="terms" pzId="proposal.details.field" label="Terms summary" rows={3} dictate={false} value={p.terms ?? ''} disabled={disabled} onChange={(e) => set('terms', e.target.value)} />,
    ],
  }
  const list = parts[id]
  if (!list) return null
  return <div className="flex flex-col gap-5">{list}</div>
}
