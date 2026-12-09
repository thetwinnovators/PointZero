// src/pointzero/views/design-system/demos/PointZeroDemos.jsx — live examples for
// the PointZero components, part 1 (Output chip to Hypothesis card).
//
// Fake data only. A component that is props-only is imported and rendered as
// it is. One that reads the project, the router, the model or Agent .0 is
// shown as a "Replica": a copy built from library parts with fake data, so the
// page reads no project and changes nothing. The caption names the real file.

import { useState } from 'react'
import {
  Circle, Loader2, CheckCircle2, ClipboardCheck, AlertTriangle, CircleDashed, ShieldCheck, Users, FileText,
  Check, Lightbulb, Briefcase, Package, CircleDot, Lock, ArrowRight, Hourglass, User, FileSearch, Ban, Undo2, X,
  Pencil, Trash2, Gauge, Waypoints, Search, Plus, MessageSquareQuote,
} from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Chip, VerdictBadge, PendingReview } from '../../../design/components/Badge.jsx'
import { AiPill, OriginChip } from '../../../design/components/Origin.jsx'
import { Checkbox } from '../../../design/components/Field.jsx'
import { SearchField } from '../../../design/components/SearchField.jsx'
import { TextLink } from '../../../design/components/TextLink.jsx'
import { UnitMeter, UnitMark, Segmented } from '../../../design/components/Misc.jsx'
import { ChoiceGroup } from '../../home/StartQuestions.jsx'
import BasisBadge from '../../client/BasisBadge.jsx'
import HypothesisBadge from '../../client/HypothesisBadge.jsx'
import { FreshnessBadge } from '../../sprint/parts.jsx'
import { Stage, Cell } from '../Entry.jsx'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

/** The caption under a replica: what it is and where the real one lives. */
export function ReplicaNote({ file }) {
  return <p className="mt-3 text-caption font-normal text-ink-soft">Replica. A copy built from library parts; the real one is in {file}.</p>
}

// ── Output chip ───────────────────────────────────────────────────────────────

const OUTPUT_MARK = {
  'not-started': { label: 'Not started', icon: Circle, pill: 'bg-subtle', icon_: 'text-ink-soft' },
  'in-progress': { label: 'In progress', icon: Loader2, pill: 'bg-primary-tint', icon_: 'text-primary motion-safe:animate-spin' },
  done: { label: 'Done', icon: CheckCircle2, pill: 'bg-build-tint', icon_: 'text-build' },
  'needs-review': { label: 'Needs review', icon: ClipboardCheck, pill: 'bg-park-tint', icon_: 'text-park-accent' },
  stale: { label: 'Stale', icon: AlertTriangle, pill: 'bg-drop-tint', icon_: 'text-drop-accent' },
  skipped: { label: 'Skipped for now', icon: CircleDashed, pill: 'bg-subtle', icon_: 'text-ink-soft' },
}

/** An output's status: an icon and a word on a tint, never colour alone. */
function OutputChip({ status }) {
  const m = OUTPUT_MARK[status] ?? OUTPUT_MARK['not-started']
  const Icon = m.icon
  return (
    <span className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill px-2.5 text-caption font-semibold text-heading ${m.pill}`}>
      <Icon size={16} strokeWidth={1.5} className={m.icon_} aria-hidden="true" />{m.label}
    </span>
  )
}

export function OutputChipDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Every status">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          {Object.keys(OUTPUT_MARK).map((k) => <Cell key={k} caption={OUTPUT_MARK[k].label}><OutputChip status={k} /></Cell>)}
        </div>
      </Stage>
      <Stage label="On an output card, with the way forward">
        <ul className="grid gap-3 md:grid-cols-2">
          <li className="flex flex-col gap-3 rounded-md bg-page px-5 py-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <span className="flex items-start gap-2.5"><Users size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 text-primary" /><span className="text-body font-semibold text-heading">Personas</span></span>
              <OutputChip status="done" />
            </div>
            <Button pzId="ds.demo" data-pz-entity-id="output-show" size="sm" variant="tertiary" className="self-start">Show me: Research, Personas</Button>
          </li>
          <li className="flex flex-col gap-3 rounded-md bg-page px-5 py-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <span className="flex items-start gap-2.5"><FileText size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 text-primary" /><span className="text-body font-semibold text-heading">Problem framing</span></span>
              <OutputChip status="stale" />
            </div>
            <p className="text-caption font-normal text-ink-soft">The interview answers changed after it was made.</p>
            <div className="flex flex-wrap gap-2">
              <Button pzId="ds.demo" data-pz-entity-id="output-regenerate" size="sm" variant="agent" icon={ShieldCheck}>Regenerate</Button>
              <Button pzId="ds.demo" data-pz-entity-id="output-keep" size="sm" variant="tertiary">Keep it as it is</Button>
            </div>
          </li>
        </ul>
        <ReplicaNote file="views/path/OutputsPanel.jsx (StatusMark)" />
      </Stage>
    </div>
  )
}

// ── Pick chip ─────────────────────────────────────────────────────────────────

const PICK_BASE = `inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-caption font-semibold transition-colors duration-150 ease-out-soft motion-reduce:transition-none disabled:cursor-not-allowed disabled:border-line disabled:bg-page disabled:text-ink-muted ${FOCUS}`
const PICK_OFF = 'border-line-field bg-page text-ink hover:border-primary hover:text-primary'
const PICK_ON = 'border-primary bg-primary-tint text-heading'

function PickChip({ pzId = 'ds.demo', on, entity, onClick, disabled = false, className = '', children }) {
  return (
    <button type="button" aria-pressed={on} data-pz-id={pzId} data-pz-entity-id={entity} disabled={disabled} onClick={onClick}
      className={`${PICK_BASE} ${on ? PICK_ON : PICK_OFF} ${className}`}>
      {on && <Check size={16} strokeWidth={1.5} aria-hidden="true" className="text-primary" />}
      {children}
    </button>
  )
}

const INTENTS = [
  { key: 'meeting', label: 'Prepare for a client meeting', outcome: 'Questions to ask, ranked by what they unblock' },
  { key: 'build', label: 'Decide whether to build', outcome: 'A score, a verdict and what would change it' },
  { key: 'users', label: 'Understand the users', outcome: 'Personas and an empathy map' },
  { key: 'pricing', label: 'Test a pricing idea', outcome: 'Hypotheses with a way to check each one' },
]

export function PickChipDemo() {
  const [picked, setPicked] = useState(['build'])
  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))
  const chosen = INTENTS.filter((i) => picked.includes(i.key))
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: pick one or more">
        <p id="pick-demo-h" className="mb-3 text-body font-semibold text-heading">What do you want to do?</p>
        <div role="group" aria-labelledby="pick-demo-h" className="flex flex-wrap gap-2">
          {INTENTS.map((i) => <PickChip key={i.key} pzId="ds.demo" entity={`pick-${i.key}`} on={picked.includes(i.key)} onClick={() => toggle(i.key)}>{i.label}</PickChip>)}
        </div>
        <div className="mt-4 text-caption font-normal text-ink" aria-live="polite">
          {chosen.length ? (
            <><p className="font-semibold text-heading">You will walk away with:</p><ul className="list-disc pl-5">{chosen.map((i) => <li key={i.key}>{i.outcome}</li>)}</ul></>
          ) : <p>Nothing picked yet. Pick at least one to see your path.</p>}
        </div>
      </Stage>
      <Stage label="States">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Default"><PickChip entity="pick-state-default" on={false}>Understand the users</PickChip></Cell>
          <Cell caption="Hover"><PickChip entity="pick-state-hover" on={false} className="border-primary! text-primary!">Understand the users</PickChip></Cell>
          <Cell caption="Focus visible"><PickChip entity="pick-state-focus" on={false} className="outline-2 outline-offset-2 outline-focus">Understand the users</PickChip></Cell>
          <Cell caption="Selected: check and tint"><PickChip entity="pick-state-on" on>Understand the users</PickChip></Cell>
          <Cell caption="Disabled"><PickChip entity="pick-state-disabled" on={false} disabled>Understand the users</PickChip></Cell>
        </div>
        <ReplicaNote file="views/home/HomeView.jsx (the start picks) and views/copilot/ProjectAudit.jsx (the filters)" />
      </Stage>
    </div>
  )
}

// ── Start picker ──────────────────────────────────────────────────────────────

const START_OPTIONS = [
  { value: 'idea', label: 'Evaluating an idea', text: 'Your own idea, before you build it.' },
  { value: 'client', label: 'Working for a client', text: 'A client brief to frame and research.' },
  { value: 'product', label: 'Improving a product', text: 'Something that exists and needs a next step.' },
]
const START_ICONS = { idea: Lightbulb, client: Briefcase, product: Package }

export function StartPickerDemo() {
  const [answer, setAnswer] = useState({ value: 'idea', by: 'you' })
  const label = START_OPTIONS.find((o) => o.value === answer.value)?.label
  const note = answer.by === 'skipped' ? 'Skipped. You can answer it later.'
    : answer.by === 'agent' ? `Assumed by Agent .0: ${label}. Pick an answer to replace it.` : null
  return (
    <Stage label="Live: the real radio cards, with Skip and Let Agent .0 decide">
      <div className="flex max-w-3xl flex-col gap-3 rounded-md bg-page px-5 py-4">
        <p className="text-h3 text-primary">What is your situation?</p>
        <p id="start-demo-why" className="-mt-1 text-caption font-normal text-ink-soft">Why we ask: it sets which outputs PointZero recommends.</p>
        <ChoiceGroup pzId="ds.demo" legend="What is your situation?" describedBy="start-demo-why" bare icons={START_ICONS}
          options={START_OPTIONS} value={answer.by === 'skipped' ? null : answer.value}
          onChange={(v) => setAnswer({ value: v, by: 'you' })} aiPicked={answer.by === 'agent'} />
        <div className="flex flex-wrap items-center gap-2">
          <Button pzId="ds.demo" data-pz-entity-id="start-skip" size="sm" variant="tertiary" onClick={() => setAnswer({ value: null, by: 'skipped' })}>Skip</Button>
          <Button pzId="ds.demo" data-pz-entity-id="start-decide" size="sm" variant="tertiary" onClick={() => setAnswer({ value: 'client', by: 'agent' })}>Let Agent .0 decide</Button>
          {note && <span role="status" className="text-caption font-normal text-ink-soft">{note}</span>}
        </div>
      </div>
      <p className="mt-3 text-caption font-normal text-ink-soft">The radio cards are the real ChoiceGroup from views/home/StartQuestions.jsx. Arrow keys move between answers; the chosen card shows a border, a dot and the word Selected.</p>
    </Stage>
  )
}

// ── Your path editor ──────────────────────────────────────────────────────────

const CATALOG = [
  { key: 'framing', name: 'Problem framing', group: 'Define', minutes: 10, icon: FileText },
  { key: 'personas', name: 'Personas', group: 'Research', minutes: 15, icon: Users },
  { key: 'interview', name: 'User interview guide', group: 'Research', minutes: 10, icon: MessageSquareQuote },
  { key: 'hypotheses', name: 'Hypotheses', group: 'Decide', minutes: 15, icon: Lightbulb },
  { key: 'verdict', name: 'Score and verdict', group: 'Decide', minutes: 5, icon: Gauge },
  { key: 'competitors', name: 'Competitor scan', group: 'Research', minutes: 20, icon: Search },
]
const PATH_TABS = [{ id: 'path', label: 'Your path' }, { id: 'choose', label: 'Choose outputs' }]

export function PathEditorDemo() {
  const [tab, setTab] = useState('path')
  const [chosen, setChosen] = useState(['framing', 'personas', 'verdict'])
  const [q, setQ] = useState('')
  const found = CATALOG.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()))
  const steps = CATALOG.filter((o) => chosen.includes(o.key))
  const toggle = (k) => setChosen((c) => (c.includes(k) ? c.filter((x) => x !== k) : [...c, k]))
  const keys = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const next = PATH_TABS[(PATH_TABS.findIndex((t) => t.id === tab) + 1) % PATH_TABS.length].id
    setTab(next)
    document.getElementById(`path-demo-tab-${next}`)?.focus()
  }
  return (
    <Stage>
      <div className="flex flex-col gap-4 rounded-md bg-page p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-h3 text-heading">Edit path</h4>
          <span className="text-caption font-normal text-ink-soft">{steps.length} outputs, about {steps.reduce((n, s) => n + s.minutes, 0)} min</span>
        </div>
        <div role="tablist" aria-label="Edit path" className="flex gap-1 border-b border-line">
          {PATH_TABS.map((t) => (
            <button key={t.id} id={`path-demo-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls={`path-demo-panel-${t.id}`} tabIndex={tab === t.id ? 0 : -1}
              data-pz-id="ds.demo" data-pz-entity-id={`path-tab-${t.id}`} onClick={() => setTab(t.id)} onKeyDown={keys}
              className={`-mb-px inline-flex h-10 items-center border-b-4 px-4 text-body font-semibold text-heading ${tab === t.id ? 'border-primary' : 'border-transparent hover:border-line-field'} ${FOCUS}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div id="path-demo-panel-path" role="tabpanel" aria-labelledby="path-demo-tab-path" hidden={tab !== 'path'}>
          {steps.length ? (
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {steps.map((s, i) => (
                <li key={s.key} className="flex flex-col gap-2 rounded-md border border-line bg-page px-4 py-3">
                  <span className="flex items-start gap-2"><s.icon size={20} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 text-primary" />
                    <span className="flex flex-col"><span className="text-body font-semibold text-heading"><span className="sr-only">Step {i + 1}: </span>{s.name}</span><span className="text-caption font-normal text-ink-soft">about {s.minutes} min</span></span>
                  </span>
                  <OutputChip status="not-started" />
                </li>
              ))}
            </ol>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-body text-ink">Your path is empty.</p>
              <Button pzId="ds.demo" data-pz-entity-id="path-empty-choose" size="sm" variant="secondary" icon={Plus} onClick={() => setTab('choose')}>Choose outputs</Button>
            </div>
          )}
        </div>
        <div id="path-demo-panel-choose" role="tabpanel" aria-labelledby="path-demo-tab-choose" hidden={tab !== 'choose'} className="flex-col gap-4 [&:not([hidden])]:flex">
          <SearchField pzId="ds.demo" data-pz-entity-id="path-search" label="Search outputs" value={q} onChange={setQ} placeholder="Example: personas, verdict" count={q ? found.length : null} countLabel="outputs" className="max-w-md" />
          <fieldset className="flex min-w-0 flex-col gap-2">
            <legend className="mb-1 text-label text-ink">Outputs in your path</legend>
            {found.map((o) => <Checkbox key={o.key} pzId="ds.demo" data-pz-entity-id={`path-pick-${o.key}`} label={o.name} description={`${o.group}, about ${o.minutes} min`} checked={chosen.includes(o.key)} onChange={() => toggle(o.key)} />)}
          </fieldset>
          <Button pzId="ds.demo" data-pz-entity-id="path-done" variant="primary" className="self-start" onClick={() => setTab('path')}>Done: back to your path</Button>
        </div>
      </div>
      <ReplicaNote file="views/path/PathScreen.jsx, opened from Edit path in views/path/OutputsPanel.jsx" />
    </Stage>
  )
}

// ── Phase stepper with Next best action ───────────────────────────────────────

const PHASES = [
  { id: 'define', label: 'Define', state: 'done', note: 'Done' },
  { id: 'research', label: 'Research', state: 'attention', note: 'Two interview answers are missing' },
  { id: 'ideate', label: 'Ideate', state: 'open', note: 'To do' },
  { id: 'decide', label: 'Decide', state: 'locked', note: 'Waits for the interview answers' },
]
const STEP_ICON = { done: CheckCircle2, attention: AlertTriangle, open: Circle, locked: Lock }
const STEP_WORD = { done: 'Done', attention: 'Needs attention', open: 'To do', locked: 'Locked' }
const NBA = {
  define: { reason: 'Define is done. Next, the user interview.', label: 'Continue to Research', to: 'research' },
  research: { reason: 'Two answers are missing from the interview.', label: 'Add the interview answers', to: 'research' },
  ideate: { reason: 'Ideas come from the pains in Research.', label: 'Draft ideas', to: 'ideate' },
}

export function PhaseStepperDemo() {
  const [current, setCurrent] = useState('research')
  const [said, setSaid] = useState(null)
  const nba = NBA[current]
  const pick = (p) => {
    if (p.state === 'locked' && p.id !== current) { setSaid(`${p.label} is locked: ${p.note.toLowerCase()}. Opened Research, the open step before it.`); setCurrent('research'); return }
    setSaid(null); setCurrent(p.id)
  }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: select a phase, then the next step">
        <nav aria-label="Project phases, example">
          <ol className="flex w-full flex-wrap gap-1 rounded-xs bg-primary-tint p-1">
            {PHASES.map((p) => {
              const on = current === p.id
              const Icon = on ? CircleDot : STEP_ICON[p.state]
              const shut = p.state === 'locked' && !on
              return (
                <li key={p.id} className="flex flex-1">
                  <button type="button" aria-current={on ? 'step' : undefined} data-pz-id="ds.demo" data-pz-entity-id={`phase-${p.id}`} title={p.note} onClick={() => pick(p)}
                    className={`inline-flex h-10 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xs px-4 text-caption font-semibold transition-colors duration-200 ease-out-soft motion-reduce:transition-none ${FOCUS} ${on ? 'bg-bar text-page' : shut ? 'text-ink-soft hover:bg-page' : 'text-ink hover:bg-page hover:text-heading'}`}>
                    <Icon size={16} strokeWidth={1.5} aria-hidden="true" className={on ? 'text-page' : p.state === 'done' ? 'text-build' : 'text-ink-soft'} />
                    {p.label}
                    <span className="sr-only">({STEP_WORD[p.state]}: {p.note})</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </nav>
        {said && <p role="status" className="mt-3 text-caption font-normal text-ink">{said}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-3 border-t border-line pt-4">
          <span id="nba-demo-reason" className="text-caption font-normal text-ink-soft">{nba.reason}</span>
          <Button pzId="ds.demo" data-pz-entity-id="nba" variant={nba.to === current ? 'dark' : 'primary'} iconRight={ArrowRight} aria-describedby="nba-demo-reason" onClick={() => { setSaid(null); setCurrent(nba.to) }}>{nba.label}</Button>
        </div>
        <ReplicaNote file="views/sprint/parts.jsx (PhaseTabs) with the bar in views/sprint/SprintWorkspace.jsx and views/client/ClientWorkspace.jsx" />
      </Stage>
      <Stage label="Next best action: states">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Primary: the step is on another page"><Button pzId="ds.demo" data-pz-entity-id="nba-primary" variant="primary" iconRight={ArrowRight}>Continue to Research</Button></Cell>
          <Cell caption="Dark: the step is on this page"><Button pzId="ds.demo" data-pz-entity-id="nba-dark" variant="dark" iconRight={ArrowRight}>Add the interview answers</Button></Cell>
          <Cell caption="Busy: a run is going"><Button pzId="ds.demo" data-pz-entity-id="nba-busy" variant="primary" loading>Running the analysis</Button></Cell>
        </div>
      </Stage>
    </div>
  )
}

// ── Known, assumed and unknown tracker ────────────────────────────────────────

const FACT_SETS = {
  early: ['known-client', 'known-client', 'known-public', 'assumed', 'assumed', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unavailable', 'unknown'],
  nearly: ['known-client', 'known-client', 'known-client', 'known-client', 'known-public', 'known-public', 'known-client', 'known-public', 'assumed', 'known-client', 'unavailable', 'known-client'],
  all: ['known-client', 'known-client', 'known-client', 'known-client', 'known-public', 'known-public', 'known-client', 'known-public', 'known-client', 'known-client', 'unavailable', 'known-client'],
}
const FACT_NAMES = ['Clinic count', 'Staff per clinic', 'Booking system', 'Booking volume', 'No-show rate', 'Budget', 'Decision maker', 'Timeline', 'Current pain', 'Success measure', 'Patient ages', 'Competitors used']
const LEGEND = { 'known-client': 'From client', 'known-public': 'Public source', assumed: 'Assumed', unknown: 'Unknown', unavailable: "Can't find out" }

export function KnownTrackerDemo() {
  const [set, setSet] = useState('early')
  const [went, setWent] = useState(null)
  const states = FACT_SETS[set]
  const units = states.map((s, i) => ({ key: FACT_NAMES[i], state: s, title: `${FACT_NAMES[i]}: ${LEGEND[s]}` }))
  const count = (s) => states.filter((x) => x === s).length
  const counted = states.filter((s) => s !== 'unavailable').length
  const known = count('known-client') + count('known-public')
  const pct = Math.round((known / counted) * 100)
  const worth = units.filter((u) => u.state === 'unknown' || u.state === 'assumed').slice(0, 3)
  return (
    <Stage>
      <div className="mb-4"><Segmented pzId="ds.demo" label="Tracker example: how far along" value={set} onChange={(v) => { setSet(v); setWent(null) }} options={[{ value: 'early', label: 'Early' }, { value: 'nearly', label: 'Nearly there' }, { value: 'all', label: 'All known' }]} /></div>
      <section aria-labelledby="tracker-demo-h" className="flex max-w-md flex-col gap-5 rounded-md bg-page p-5 shadow-card">
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h4 id="tracker-demo-h" className="text-h3 text-heading">What you know</h4>
            <span className="font-data text-h2 font-normal tabular-nums text-heading">{pct}%</span>
          </div>
          <UnitMeter units={units} size="lg" cols={6} pct={pct} label="How much of the intake is known" valueText={`${pct}% known`} />
          <p className="text-caption font-normal text-ink-soft">{known} of {states.length} facts known, one square each. Point at a square to see which.</p>
        </div>
        <ul aria-label="Facts by where they came from" className="grid grid-cols-2 gap-x-4 gap-y-2">
          {Object.keys(LEGEND).map((s) => (
            <li key={s} className="flex items-center gap-2"><UnitMark state={s} /><span className="flex-1 text-caption font-normal text-ink">{LEGEND[s]}</span><span className="font-data text-body tabular-nums text-heading">{count(s)}</span></li>
          ))}
        </ul>
        <div className="-mx-5 -mb-5 flex flex-col gap-2 rounded-b-md border-t border-line bg-tray px-5 pb-5 pt-4">
          <h5 className="text-body font-semibold text-heading">Most worth finding out</h5>
          {worth.length ? (
            <ol className="-mx-2 flex flex-col">
              {worth.map((w, i) => (
                <li key={w.key}>
                  <button type="button" data-pz-id="ds.demo" data-pz-entity-id={`tracker-find-${i}`} onClick={() => setWent(w.key)}
                    className={`group flex w-full items-start gap-3 rounded-sm px-2 py-2 text-left hover:bg-page ${FOCUS}`}>
                    <span aria-hidden="true" className="font-data text-caption tabular-nums text-ink-soft">{i + 1}</span>
                    <span className="flex flex-1 flex-col"><span className="text-body text-ink">What is the {w.key.toLowerCase()}?</span><span className="text-caption font-normal text-ink-soft">{w.key}, {LEGEND[w.state].toLowerCase()}</span></span>
                    <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" className="mt-1 text-primary" />
                  </button>
                </li>
              ))}
            </ol>
          ) : <p className="text-caption font-normal text-ink-soft">All findable facts are known; confirm them at the next client meeting.</p>}
          {went && <p role="status" className="text-caption font-normal text-ink">In the app this goes to the {went} field.</p>}
        </div>
      </section>
      <ReplicaNote file="views/client/KnownTracker.jsx; the squares are the real UnitMeter" />
    </Stage>
  )
}

// ── Basis and provenance label ────────────────────────────────────────────────

export function ProvenanceDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Who wrote it (the real OriginChip and AiPill)">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="AI"><OriginChip origin={{ by: 'ai', model: 'local model' }} /></Cell>
          <Cell caption="AI, edited by you"><OriginChip origin={{ by: 'ai-edited' }} /></Cell>
          <Cell caption="Not recorded (older projects)"><OriginChip origin={{ by: 'unknown' }} /></Cell>
          <Cell caption="From a file"><Chip icon={FileText}>From a file: intake-notes.pdf</Chip></Cell>
          <Cell caption="You: left unmarked on purpose"><span className="text-body text-ink">Clinics lose bookings after hours.</span></Cell>
          <Cell caption="AI pill with a prefix"><AiPill label="Pillar scores: AI" detail="Written by the AI. PointZero computes the score from them." /></Cell>
        </div>
      </Stage>
      <Stage label="Where a fact came from (the real BasisBadge)">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          {['known-client', 'known-public', 'assumed', 'unknown', 'unavailable'].map((s) => <Cell key={s} caption={LEGEND[s]}><BasisBadge state={s} /></Cell>)}
        </div>
      </Stage>
    </div>
  )
}

// ── Verdict badge ─────────────────────────────────────────────────────────────

export function VerdictBadgeDemo() {
  return (
    <Stage label="The real VerdictBadge">
      <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
        <Cell caption="Build"><VerdictBadge verdict="BUILD" title="Score 74, evidence on 4 of 5 pillars." /></Cell>
        <Cell caption="Validate"><VerdictBadge verdict="VALIDATE" title="Score 61: worth testing first." /></Cell>
        <Cell caption="Park"><VerdictBadge verdict="PARK" title="Score 50: not now." /></Cell>
        <Cell caption="Drop"><VerdictBadge verdict="DROP" title="Score 38." /></Cell>
        <Cell caption="Provisional: unreviewed input"><VerdictBadge verdict="VALIDATE" provisional="2 assumptions are not reviewed yet." /></Cell>
      </div>
    </Stage>
  )
}

// ── Provisional label ─────────────────────────────────────────────────────────

export function ProvisionalDemo() {
  const [reviewed, setReviewed] = useState(false)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Forms">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Label beside a verdict"><Chip icon={Hourglass} tone="provisional">Provisional</Chip></Cell>
          <Cell caption="Inside the verdict badge"><VerdictBadge verdict="BUILD" provisional="1 drafted answer is not reviewed yet." /></Cell>
        </div>
      </Stage>
      <Stage label="Live: the note that says what to review">
        <div className="flex max-w-xl flex-col gap-3 rounded-md bg-page p-4 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption font-normal text-ink-soft">Verdict</span>
            {!reviewed && <Chip icon={Hourglass} tone="provisional">Provisional</Chip>}
          </div>
          <VerdictBadge verdict="VALIDATE" />
          {reviewed ? (
            <div role="status" className="flex flex-wrap items-center gap-2">
              <Check size={16} strokeWidth={1.5} aria-hidden="true" className="text-build" />
              <span className="flex-1 text-body text-ink">All reviewed. The verdict is final.</span>
              <Button pzId="ds.demo" data-pz-entity-id="provisional-reset" variant="tertiary" size="sm" onClick={() => setReviewed(false)}>Show the example again</Button>
            </div>
          ) : (
            <div role="note" className="flex flex-wrap items-center gap-2 rounded-md bg-provisional-tint px-3 py-2">
              <Hourglass size={16} strokeWidth={1.5} aria-hidden="true" />
              <span className="flex-1 text-body text-ink">Provisional: 2 items need your review.<span className="block text-caption font-normal">Agent .0 assumed the clinic count and drafted one interview answer.</span></span>
              <Button pzId="ds.demo" data-pz-entity-id="provisional-review" variant="primary" size="inner" onClick={() => setReviewed(true)}>Review now</Button>
            </div>
          )}
        </div>
        <ReplicaNote file="views/sprint/DecidePhase.jsx; the chip and badge are the real Chip and VerdictBadge" />
      </Stage>
    </div>
  )
}

// ── Freshness badge ───────────────────────────────────────────────────────────

export function FreshnessDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="The real FreshnessBadge">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Fresh: published in the last 2 years"><FreshnessBadge freshness="fresh" /></Cell>
          <Cell caption="Aging: 2 to 5 years old"><FreshnessBadge freshness="aging" /></Cell>
          <Cell caption="Stale: over 5 years; does not count"><FreshnessBadge freshness="stale" /></Cell>
          <Cell caption="Undated: no usable date"><FreshnessBadge freshness="undated" /></Cell>
        </div>
      </Stage>
      <Stage label="In a source line">
        <span className="inline-flex flex-wrap items-center gap-2">
          <TextLink pzId="ds.demo" data-pz-entity-id="freshness-source" href="https://example.org/clinic-survey">example.org</TextLink>
          <span className="text-caption font-normal tabular-nums text-ink-soft">2025-03-14</span>
          <FreshnessBadge freshness="fresh" />
        </span>
      </Stage>
    </div>
  )
}

// ── Evidence card ─────────────────────────────────────────────────────────────

const EVIDENCE = [
  { id: 'e1', kind: 'web', claim: 'Six in ten clinics say missed calls cost them bookings.', domain: 'example.org', date: '2025-03-14', fresh: 'fresh' },
  { id: 'e2', kind: 'web', claim: 'Online booking use rose sharply among small practices.', domain: 'example.net', date: '2019-06-02', fresh: 'stale' },
  { id: 'e3', kind: 'mine', claim: '14 of 20 clinic owners we interviewed track no-shows by hand.', when: 'Interview, 2026-11-28' },
]

function EvidenceItem({ e, state, onAct }) {
  const mine = e.kind === 'mine'
  const counts = state === 'confirmed' && e.fresh !== 'stale'
  const status = state === 'rejected' ? { icon: Ban, text: mine ? 'Deleted' : 'Rejected' }
    : mine ? { icon: User, text: `Your discovery: ${e.when}` }
      : state === 'confirmed' ? { icon: Check, text: counts ? 'Confirmed, counts toward Build' : 'Confirmed, not counted: the source is stale' }
        : { icon: FileSearch, text: 'Draft from web research: not counted until you confirm it' }
  const Icon = status.icon
  const off = state === 'rejected'
  return (
    <li className={`flex flex-col gap-2 rounded-md border p-3 ${counts ? 'border-build-accent' : 'border-line'} ${off ? 'bg-subtle' : 'bg-page'}`}>
      <p className="flex items-center gap-1.5 text-caption font-normal text-ink-soft"><Icon size={16} strokeWidth={1.5} aria-hidden="true" />{status.text}</p>
      <p className={`text-body text-ink ${off ? 'line-through' : ''}`}>{e.claim}</p>
      {!mine && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <TextLink pzId="ds.demo" data-pz-entity-id={`evidence-source-${e.id}`} href={`https://${e.domain}/`}>{e.domain}</TextLink>
          <span className="text-caption font-normal tabular-nums text-ink-soft">{e.date}</span>
          <FreshnessBadge freshness={e.fresh} />
        </span>
      )}
      {!mine && (
        <details>
          <summary data-pz-id="ds.demo" data-pz-entity-id={`evidence-snippet-${e.id}`} className={`cursor-pointer text-caption text-primary ${FOCUS}`}>What the source says</summary>
          <blockquote className="mt-1 rounded-sm bg-subtle px-3 py-2 text-caption font-normal text-ink-soft">An example quotation from the page, as the model read it.</blockquote>
        </details>
      )}
      <div className="flex flex-wrap gap-1">
        {!off && !mine && state !== 'confirmed' && <Button pzId="ds.demo" data-pz-entity-id={`evidence-confirm-${e.id}`} variant="secondary" size="sm" icon={Check} onClick={() => onAct('confirmed')}>Confirm source</Button>}
        {!off && state === 'confirmed' && <Button pzId="ds.demo" data-pz-entity-id={`evidence-undo-${e.id}`} variant="tertiary" size="sm" icon={Undo2} onClick={() => onAct('draft')}>Undo confirm</Button>}
        {!off && <Button pzId="ds.demo" data-pz-entity-id={`evidence-reject-${e.id}`} variant="tertiary" size="sm" icon={mine ? Trash2 : X} onClick={() => onAct('rejected')}>{mine ? 'Delete' : 'Reject'}</Button>}
        {off && <Button pzId="ds.demo" data-pz-entity-id={`evidence-restore-${e.id}`} variant="tertiary" size="sm" icon={Undo2} onClick={() => onAct(mine ? 'mine' : 'draft')}>Restore</Button>}
      </div>
    </li>
  )
}

export function EvidenceCardDemo() {
  const [states, setStates] = useState({ e1: 'draft', e2: 'confirmed', e3: 'mine' })
  return (
    <Stage label="Live: confirm, reject and restore">
      <ul className="grid gap-3 lg:grid-cols-3">
        {EVIDENCE.map((e) => <EvidenceItem key={e.id} e={e} state={states[e.id]} onAct={(s) => setStates((x) => ({ ...x, [e.id]: s }))} />)}
      </ul>
      <ReplicaNote file="views/sprint/EvidencePanel.jsx (EvidenceItem); the freshness badge is the real one" />
    </Stage>
  )
}

// ── Hypothesis card ───────────────────────────────────────────────────────────

function Fact({ label, icon: Icon, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xs bg-tray p-3">
      <dt className="flex items-center gap-1.5 text-caption font-semibold text-heading"><Icon size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-title" />{label}</dt>
      <dd className="text-caption font-normal text-ink">{children}</dd>
    </div>
  )
}

export function HypothesisCardDemo() {
  const [draft, setDraft] = useState('pending')
  const [confirm, setConfirm] = useState(false)
  return (
    <Stage label="Live: a draft to accept, and an accepted hypothesis">
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {draft === 'rejected' ? (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-page p-4">
            <span className="flex-1 text-body text-ink">Draft rejected. It adds nothing to the register.</span>
            <Button pzId="ds.demo" data-pz-entity-id="hyp-reset" variant="tertiary" size="sm" icon={Undo2} onClick={() => setDraft('pending')}>Show the draft again</Button>
          </div>
        ) : (
          <article aria-label={draft === 'pending' ? 'Draft hypothesis' : 'Hypothesis'} className={`flex flex-col gap-3 rounded-card border p-4 shadow-card ${draft === 'pending' ? 'border-agent-line bg-agent-tint' : 'border-line bg-page'}`}>
            <div className="flex flex-wrap items-center gap-1.5">
              <HypothesisBadge status="assumed" />
              <span className="font-data text-caption font-semibold text-heading">H-03</span>
              <Chip>Desirability</Chip>
              {draft === 'pending' ? <PendingReview title="A model draft: it adds no confidence until you accept it." /> : <OriginChip origin={{ by: 'ai' }} />}
            </div>
            <p className="text-lead text-heading">Clinic owners will pay for a missed-call text back.</p>
            <dl className="grid gap-2 sm:grid-cols-2">
              <Fact label="Confidence (computed by PointZero)" icon={Gauge}><span className="font-semibold">Low</span>: nothing backs it yet.</Fact>
              <Fact label="Based on" icon={Waypoints}>The owner interview and the intake notes.</Fact>
            </dl>
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              {draft === 'pending' ? (<>
                <Button pzId="ds.demo" data-pz-entity-id="hyp-accept" variant="secondary" size="sm" icon={Check} onClick={() => setDraft('accepted')}>Accept</Button>
                <Button pzId="ds.demo" data-pz-entity-id="hyp-edit-accept" variant="tertiary" size="sm" icon={Pencil}>Edit, then accept</Button>
                <Button pzId="ds.demo" data-pz-entity-id="hyp-reject" variant="tertiary" size="sm" icon={X} onClick={() => setDraft('rejected')}>Reject</Button>
              </>) : (
                <Button pzId="ds.demo" data-pz-entity-id="hyp-back" variant="tertiary" size="sm" icon={Undo2} onClick={() => setDraft('pending')}>Show it as a draft again</Button>
              )}
            </div>
          </article>
        )}
        <article aria-label="Hypothesis, client reported" className="flex flex-col gap-3 rounded-card border border-line bg-page p-4 shadow-card">
          <div className="flex flex-wrap items-center gap-1.5">
            <HypothesisBadge status="client-reported" />
            <span className="font-data text-caption font-semibold text-heading">H-01</span>
            <Chip>Viability</Chip>
            <span className="ml-auto text-caption font-normal text-ink-soft">Priority <span className="font-data text-ink">High</span></span>
          </div>
          <p className="text-lead text-heading">No-shows cost clinics more than a tenth of their revenue.</p>
          <dl className="grid gap-2 sm:grid-cols-2">
            <Fact label="Confidence (computed by PointZero)" icon={Gauge}><span className="font-semibold">Medium</span>: the client said so; no data yet.</Fact>
            <Fact label="How to check it" icon={Search}>Ask for three months of booking data.</Fact>
          </dl>
          <details className="rounded-xs bg-tray px-3 py-2">
            <summary data-pz-id="ds.demo" data-pz-entity-id="hyp-answers" className={`cursor-pointer text-caption font-semibold text-heading ${FOCUS}`}>Answers from the client meeting (1)</summary>
            <p className="mt-2 text-caption font-normal text-ink">&ldquo;About one in eight bookings is a no-show on Mondays.&rdquo; Clinic owner, confirms it.</p>
          </details>
          <div className="flex flex-wrap items-center justify-end gap-1 border-t border-line pt-3">
            <Button pzId="ds.demo" data-pz-entity-id="hyp-edit" variant="tertiary" size="sm" icon={Pencil}>Edit</Button>
            {confirm ? (
              <span role="group" aria-label="Delete this hypothesis?" className="flex items-center gap-1">
                <span className="text-caption font-normal text-ink-soft">Delete it?</span>
                <Button pzId="ds.demo" data-pz-entity-id="hyp-delete-confirm" variant="destructive" size="sm" onClick={() => setConfirm(false)}>Delete</Button>
                <Button pzId="ds.demo" data-pz-entity-id="hyp-delete-cancel" variant="tertiary" size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
              </span>
            ) : <Button pzId="ds.demo" data-pz-entity-id="hyp-delete" variant="tertiary" size="icon" icon={Trash2} aria-label="Delete this hypothesis" title="Delete" onClick={() => setConfirm(true)} />}
          </div>
        </article>
      </div>
      <ReplicaNote file="views/client/HypothesisCard.jsx; the status pill is the real HypothesisBadge" />
    </Stage>
  )
}

