// src/pointzero/views/design-system/ExampleScreens.jsx — three screens built only from library parts.
//
// Decide, Review and Your path, with fake data, to show the parts working
// together at real density. Nothing here reads or changes a project.

import { useState } from 'react'
import { Check, FileText, Sparkles, User } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextLink } from '../../design/components/TextLink.jsx'
import { SearchField } from '../../design/components/SearchField.jsx'
import { Table } from '../../design/components/Table.jsx'
import { Card, Segmented, UnitMeter, UnitMark, EmptyState } from '../../design/components/Misc.jsx'
import { VerdictBadge, Chip } from '../../design/components/Badge.jsx'
import { Checkbox } from '../../design/components/Field.jsx'

function Screen({ id, title, parts, children }) {
  return (
    <figure id={`x-${id}`} className="scroll-mt-24">
      <div className="overflow-hidden rounded-md border border-line bg-canvas">
        <div className="flex h-10 items-center gap-2 bg-bar px-4" aria-hidden="true">
          <span className="h-2 w-2 rounded-pill bg-signal" />
          <span className="text-caption font-semibold text-page">Clinic booking (example project)</span>
        </div>
        <div className="flex flex-col gap-6 p-5 md:p-8">{children}</div>
      </div>
      <figcaption className="mt-3 text-caption font-normal text-ink-soft"><strong className="font-semibold text-heading">{title}.</strong> Built from {parts}.</figcaption>
    </figure>
  )
}

const PILLARS = [
  { id: 'p1', pillar: 'Desirability', score: 78, sources: 6, basis: 'Client-reported' },
  { id: 'p2', pillar: 'Viability', score: 52, sources: 3, basis: 'Assumed' },
  { id: 'p3', pillar: 'Feasibility', score: 71, sources: 4, basis: 'Validated' },
  { id: 'p4', pillar: 'Usability', score: 64, sources: 2, basis: 'Validated' },
]

function DecideScreen() {
  return (
    <Screen id="decide" title="Decide" parts="Card, Verdict badge, Step progress, Key-value list, Table, Link and Button">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-overline text-ink-soft">Decide</p>
          <h3 className="text-h2 text-heading">Should we build the after-hours booking line?</h3>
        </div>
        <Button pzId="ds.demo" data-pz-entity-id="x-decide-record" variant="primary" icon={Check}>Record your decision</Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Card className="flex flex-col gap-4 rounded-md p-5">
          <div className="flex items-center justify-between gap-3">
            <VerdictBadge verdict="VALIDATE" />
            <span className="text-h2 tabular-nums text-heading">66<span className="text-body text-ink-soft"> of 100</span></span>
          </div>
          <p className="text-body text-ink">Patients want it and it can be built, but nobody has checked that clinics will pay monthly.</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-caption">
            <dt className="font-semibold text-heading">What you know</dt>
            <dd className="flex items-center gap-2 text-ink">
              <UnitMeter size="md" label="What you know" valueText="8 of 12 facts known" pct={67} units={Array.from({ length: 12 }, (_, i) => ({ key: i, state: i < 5 ? 'known-client' : i < 8 ? 'known-public' : i < 10 ? 'assumed' : 'unknown', title: `Fact ${i + 1}` }))} />
              8 of 12
            </dd>
            <dt className="font-semibold text-heading">Why not Build?</dt>
            <dd className="text-ink">Viability rests on an assumption.</dd>
          </dl>
          <TextLink pzId="ds.demo" data-pz-entity-id="x-decide-why" href="/design-system#x-decide" look="standalone">Go to the evidence</TextLink>
        </Card>
        <Table
          pzId="ds.demo"
          caption="Pillar scores"
          density="compact"
          columns={[
            { key: 'pillar', label: 'Pillar' },
            { key: 'basis', label: 'Basis' },
            { key: 'sources', label: 'Sources', numeric: true },
            { key: 'score', label: 'Score', numeric: true },
          ]}
          rows={PILLARS}
        />
      </div>
    </Screen>
  )
}

const QUEUE = [
  { id: 'r1', item: 'Monthly price owners expect', origin: 'ai', changed: '2 min ago' },
  { id: 'r2', item: 'Calls missed after 6 pm', origin: 'file', changed: '1 hour ago' },
  { id: 'r3', item: 'Front desk rebooks by phone', origin: 'ai', changed: 'Yesterday' },
  { id: 'r4', item: 'Clinics have 2 to 10 staff', origin: 'you', changed: 'Yesterday' },
]
const ORIGIN = { ai: ['Drafted by Agent .0', Sparkles, 'copilot'], file: ['From a file', FileText, 'neutral'], you: ['Added by you', User, 'primary'] }

function ReviewScreen() {
  const [q, setQ] = useState('')
  const [show, setShow] = useState('all')
  const [selected, setSelected] = useState([])
  const rows = QUEUE.filter((r) => (show === 'all' || r.origin === show) && r.item.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Screen id="review" title="Review" parts="Search bar, Segmented button, Table with selection and row actions, Chip, Empty state and Button">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-overline text-ink-soft">Review</p>
          <h3 className="text-h2 text-heading">Check what changed before it counts</h3>
        </div>
        <Button pzId="ds.demo" data-pz-entity-id="x-review-apply" variant="primary" disabled={!selected.length}>{selected.length ? `Apply ${selected.length} selected` : 'Apply selected'}</Button>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <SearchField pzId="ds.demo" data-pz-entity-id="x-review-search" label="Search the queue" value={q} onChange={setQ} placeholder="Search by fact" count={rows.length} countLabel="items" className="w-full max-w-xs" />
        <Segmented pzId="ds.demo" label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'ai', label: 'Agent .0 drafts' }, { value: 'file', label: 'From files' }]} />
      </div>
      <Table
        pzId="ds.demo"
        caption="Items waiting for review"
        hideCaption
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        columns={[
          { key: 'item', label: 'Fact' },
          { key: 'origin', label: 'Where it came from', render: (r) => { const [l, I, t] = ORIGIN[r.origin]; return <Chip icon={I} tone={t}>{l}</Chip> } },
          { key: 'changed', label: 'Changed' },
        ]}
        rows={rows}
        rowActions={(r) => (
          <>
            <Button pzId="ds.demo" data-pz-entity-id={`x-review-apply-${r.id}`} variant="secondary" size="sm">Apply</Button>
            <Button pzId="ds.demo" data-pz-entity-id={`x-review-discard-${r.id}`} variant="tertiary" size="sm">Discard</Button>
          </>
        )}
        empty={<EmptyState title="Nothing matches" action={<Button pzId="ds.demo" data-pz-entity-id="x-review-clear" variant="secondary" onClick={() => { setQ(''); setShow('all') }}>Show everything</Button>}>Clear the search or the filter to see the whole queue.</EmptyState>}
      />
    </Screen>
  )
}

const STEPS = [
  { id: 's1', label: 'Client interview', hint: 'Talk to the clinic owner', out: 'Interview notes' },
  { id: 's2', label: 'Pain and solution map', hint: 'Rank what hurts most', out: 'Priority map' },
  { id: 's3', label: 'Competitor scan', hint: 'What clinics use today', out: 'Comparison table' },
  { id: 's4', label: 'Pricing test', hint: 'Ask three owners to commit', out: 'Price range' },
  { id: 's5', label: 'Proposal', hint: 'The decision and the plan', out: 'Proposal document' },
]

function PathScreen() {
  const [on, setOn] = useState(['s1', 's2', 's5'])
  const toggle = (id) => setOn((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]))
  return (
    <Screen id="path" title="Your path" parts="Checkbox group, Chip, Step progress with its legend, Card, Link and Button">
      <div className="flex flex-col gap-1">
        <p className="text-overline text-ink-soft">Your path</p>
        <h3 className="text-h2 text-heading">Pick the steps this project needs</h3>
        <p className="max-w-[60ch] text-body text-ink">You can change the path at any time. Steps you leave out keep their work.</p>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <fieldset className="flex min-w-0 flex-col gap-4">
          <legend className="mb-3 text-label text-heading">Steps</legend>
          {STEPS.map((s) => (
            <div key={s.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4 last:border-b-0">
              <Checkbox pzId="ds.demo" data-pz-entity-id={`x-path-${s.id}`} label={s.label} description={s.hint} checked={on.includes(s.id)} onChange={() => toggle(s.id)} />
              <Chip tone={on.includes(s.id) ? 'primary' : 'neutral'}>{s.out}</Chip>
            </div>
          ))}
        </fieldset>
        <Card className="flex flex-col gap-4 self-start rounded-md p-5">
          <p className="text-label text-heading">{on.length} of {STEPS.length} steps picked</p>
          <UnitMeter size="lg" label="Steps picked" valueText={`${on.length} of ${STEPS.length} steps picked`} pct={Math.round((on.length / STEPS.length) * 100)} units={STEPS.map((s) => ({ key: s.id, state: on.includes(s.id) ? 'done' : 'open', title: s.label }))} />
          <ul className="flex flex-col gap-1.5 text-caption text-ink">
            <li className="flex items-center gap-2"><UnitMark state="done" />Picked</li>
            <li className="flex items-center gap-2"><UnitMark state="open" />Left out</li>
          </ul>
          {on.length === 0
            ? <EmptyState title="No steps picked" action={<Button pzId="ds.demo" data-pz-entity-id="x-path-reset" variant="secondary" onClick={() => setOn(['s1', 's5'])}>Use the suggested path</Button>}>Pick at least one step, or start from the suggested path.</EmptyState>
            : (
              <div className="flex flex-wrap gap-3">
                <Button pzId="ds.demo" data-pz-entity-id="x-path-save" variant="primary" size="inner">Save path</Button>
                <Button pzId="ds.demo" data-pz-entity-id="x-path-cancel" variant="secondary" size="inner" onClick={() => setOn(['s1', 's2', 's5'])}>Cancel</Button>
              </div>
            )}
          <TextLink pzId="ds.demo" data-pz-entity-id="x-path-help" href="/help">How paths work</TextLink>
        </Card>
      </div>
    </Screen>
  )
}

export function ExampleScreens() {
  return (
    <section id="examples" aria-labelledby="examples-h" className="scroll-mt-24 border-t border-line pt-8">
      <h2 id="examples-h" className="text-h2 text-heading">Example screens</h2>
      <p className="mt-2 mb-8 max-w-[68ch] text-body text-ink">Three PointZero screens built only from library parts, with fake data. Use them as the reference for spacing, hierarchy and how many actions a screen shows.</p>
      <div className="flex flex-col gap-12">
        <DecideScreen />
        <ReviewScreen />
        <PathScreen />
      </div>
    </section>
  )
}
