// src/pointzero/views/design-system/demos/PointZeroDemos2.jsx — live examples
// for the PointZero components, part 2 (Pillar scorecard to Anonymize
// indicator). Fake data only; replicas read no project and change nothing.

import { useState } from 'react'
import {
  CheckCircle2, CircleDashed, HelpCircle, Search, ListChecks, AlertTriangle, ArrowRight, FlaskConical, Zap, Check,
  Pencil, X, Undo2, RotateCcw, ShieldCheck, Send, Bot, User, Cpu, Flag, RefreshCw, AlertOctagon, Download, FileDown,
  ChevronDown, Copy, EyeOff, Square, BadgeCheck, Globe, Archive,
} from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Chip, VerdictBadge, PendingReview } from '../../../design/components/Badge.jsx'
import { AiPill } from '../../../design/components/Origin.jsx'
import { Checkbox, SelectField, TextField } from '../../../design/components/Field.jsx'
import { Table } from '../../../design/components/Table.jsx'
import { TextLink } from '../../../design/components/TextLink.jsx'
import { Card, Meter, Segmented } from '../../../design/components/Misc.jsx'
import { ReplicaNote } from './PointZeroDemos.jsx'
import { Stage, Cell } from '../Entry.jsx'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus'

/** A small state badge: an icon and a word on a tint, never colour alone. */
function StateBadge({ tone, icon: Icon, children }) {
  const tones = { ok: 'bg-success-tint', warn: 'bg-warning-tint', bad: 'bg-error-tint', neutral: 'bg-subtle', agent: 'bg-agent-tint' }
  const ink = { ok: 'text-success', warn: 'text-warning', bad: 'text-error', neutral: 'text-ink-soft', agent: 'text-agent' }
  return (
    <span className={`inline-flex min-h-6 w-fit max-w-full items-center gap-1 rounded-pill px-2 py-0.5 text-caption font-semibold text-heading ${tones[tone]}`}>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" className={ink[tone]} />{children}
    </span>
  )
}

function StatTile({ label, value, children }) {
  return (
    <Card className="flex flex-col gap-2 p-4">
      <p className="text-overline text-ink-soft">{label}</p>
      {value != null && <p className="font-data text-h2 font-normal tabular-nums text-heading">{value}</p>}
      {children}
    </Card>
  )
}

// ── Pillar scorecard ──────────────────────────────────────────────────────────

const PILLARS = [
  { id: 'desirability', name: 'Desirability', weight: 25, score: 8, backed: true, sources: 4 },
  { id: 'feasibility', name: 'Feasibility', weight: 25, score: 7, backed: true, sources: 2 },
  { id: 'viability', name: 'Viability', weight: 20, score: 6, backed: false, sources: 1 },
  { id: 'defensibility', name: 'Defensibility', weight: 15, score: 5, backed: false, sources: 0 },
  { id: 'responsibility', name: 'Responsibility', weight: 15, score: 7, backed: true, sources: 3 },
]
const PILLAR_COLUMNS = [
  { key: 'name', label: 'Pillar', sortable: true, render: (r) => <span className="flex flex-col"><span className="font-semibold text-heading">{r.name}</span><span className="text-caption font-normal text-ink-soft">Weight {r.weight}</span></span> },
  { key: 'score', label: 'Score', numeric: true, sortable: true, render: (r) => `${r.score}/10` },
  { key: 'backed', label: 'Outside evidence', sortable: true, sortValue: (r) => (r.backed ? 1 : 0), render: (r) => (r.backed ? <StateBadge tone="ok" icon={CheckCircle2}>Backed</StateBadge> : <StateBadge tone="neutral" icon={CircleDashed}>Not backed</StateBadge>) },
  { key: 'sources', label: 'Sources', numeric: true, sortable: true },
]

export function PillarScorecardDemo() {
  const backed = PILLARS.filter((p) => p.backed).length
  return (
    <Stage>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-3">
          <StatTile label="Score" value="68"><VerdictBadge verdict="VALIDATE" title="Computed by PointZero from the five pillars." /></StatTile>
          <StatTile label="Pillars scored" value="5 of 5"><span className="text-caption font-normal text-ink-soft">Comparable with your other projects.</span></StatTile>
          <StatTile label="Evidence coverage">
            <Meter done={backed} total={PILLARS.length} what="Pillar" label="Evidence coverage" valueText={`${backed} of ${PILLARS.length} backed; Build needs 3`} />
          </StatTile>
        </div>
        <Table pzId="ds.demo" caption="Pillar scores in this example project" columns={PILLAR_COLUMNS} rows={PILLARS} />
      </div>
      <ReplicaNote file="views/sprint/PillarsPanel.jsx, views/components/Scorecard.jsx and the score card in views/sprint/DecidePhase.jsx; the table, meter and badge are the real library parts" />
    </Stage>
  )
}

// ── Why not Build? panel ──────────────────────────────────────────────────────

export function WhyNotBuildDemo() {
  const [verdict, setVerdict] = useState('VALIDATE')
  return (
    <Stage>
      <div className="mb-4"><Segmented pzId="ds.demo" label="Why not Build example: verdict" value={verdict} onChange={setVerdict} options={[{ value: 'VALIDATE', label: 'Validate' }, { value: 'BUILD', label: 'Build' }]} /></div>
      {verdict === 'BUILD' ? (
        <p role="status" className="text-body text-ink">The verdict is Build, so the panel is not shown.</p>
      ) : (
        <Card className="flex max-w-md flex-col gap-3 p-4">
          <h4 className="flex items-center gap-1.5 text-body font-semibold text-heading"><HelpCircle size={16} strokeWidth={1.5} aria-hidden="true" className="text-primary" />Why not Build?</h4>
          <ul className="list-disc space-y-1 pl-5 text-caption font-normal text-ink">
            <li>The score is 68; Build needs 70.</li>
            <li>Only 3 of 5 pillars are backed by outside evidence.</li>
            <li>Defensibility scores 5, under the line of 6.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button pzId="ds.demo" data-pz-entity-id="why-gather" variant="secondary" size="sm" icon={Search}>Gather evidence</Button>
            <Button pzId="ds.demo" data-pz-entity-id="why-analysis" variant="secondary" size="sm" icon={ListChecks}>Open Analysis</Button>
          </div>
          <TextLink pzId="ds.demo" data-pz-entity-id="why-help" href="/help">How the score works</TextLink>
        </Card>
      )}
      <ReplicaNote file="views/sprint/DecidePhase.jsx" />
    </Stage>
  )
}

// ── Gap and exception list ────────────────────────────────────────────────────

const GAPS = [
  { id: 'g1', text: 'No screen lets a patient cancel', kind: 'Business', about: 'Fewer no-shows, through easy cancelling' },
  { id: 'g2', text: 'Nothing checks the reminder works', kind: 'User', about: 'Patients get a reminder the day before' },
  { id: 'g3', text: 'No owner for the waitlist', kind: 'Screen or step', about: 'Waitlist: offer a freed slot' },
]

function GapStat({ label, value, warn = false }) {
  return <div className="flex items-baseline gap-2"><dt className="order-2 text-caption font-normal text-ink-soft">{label}</dt><dd className={`order-1 font-data text-h3 ${warn ? 'text-park-accent' : 'text-heading'}`}>{value}</dd></div>
}

export function GapListDemo() {
  const [view, setView] = useState('gaps')
  const [shown, setShown] = useState(null)
  const gaps = view === 'gaps' ? GAPS : []
  return (
    <Stage>
      <div className="mb-4"><Segmented pzId="ds.demo" label="Gaps example: state" value={view} onChange={(v) => { setView(v); setShown(null) }} options={[{ value: 'gaps', label: 'With gaps' }, { value: 'none', label: 'No gaps' }]} /></div>
      <section aria-label="Gaps and conflicts, example" className="flex flex-col rounded-md bg-page shadow-card">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 px-6 pb-4 pt-5">
          <div className="flex flex-col gap-1">
            <h4 className="text-h3 text-heading">Gaps and conflicts</h4>
            <p className="text-caption font-normal text-ink-soft">PointZero finds gaps in the links between accepted intents; conflicts are the ones you marked.</p>
            {!gaps.length && <p className="flex items-center gap-1.5 text-body text-ink"><CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" className="text-build" />No gaps: every intent is linked.</p>}
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-1"><GapStat label="intents" value={9} /><GapStat label={gaps.length === 1 ? 'gap' : 'gaps'} value={gaps.length} warn={gaps.length > 0} /><GapStat label="conflict" value={1} /></dl>
        </div>
        {gaps.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-line px-6 py-5">
            <h5 className="text-body font-semibold text-heading">Gaps to review</h5>
            <ul className="grid gap-2 lg:grid-cols-2">
              {gaps.map((g) => (
                <li key={g.id}>
                  <button type="button" data-pz-id="ds.demo" data-pz-entity-id={`gap-${g.id}`} onClick={() => setShown(g.text)}
                    className={`group flex w-full items-start gap-3 rounded-sm border border-line bg-page px-4 py-3 text-left transition-colors duration-150 ease-out-soft hover:border-primary hover:bg-primary-tint motion-reduce:transition-none ${FOCUS}`}>
                    <AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" className="mt-0.5 shrink-0 text-park-accent" />
                    <span className="flex min-w-0 flex-1 flex-col gap-1"><span className="text-body font-semibold text-heading">{g.text}</span><span className="text-caption font-normal text-ink"><span className="text-ink-soft">{g.kind}: </span>{g.about}</span></span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-caption font-semibold text-primary group-hover:underline">Show on map <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" /></span>
                  </button>
                </li>
              ))}
            </ul>
            {shown && <p role="status" className="text-caption font-normal text-ink">In the app this opens “{shown}” on the intent map.</p>}
          </div>
        )}
        <div className="flex items-start gap-3 border-t border-line px-6 py-4">
          <Zap size={16} strokeWidth={1.5} aria-hidden="true" className="mt-1 shrink-0 text-park-accent" />
          <p className="text-caption font-normal text-ink">Conflict you marked: “Fill every slot” pulls against “Leave room for urgent cases”.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-b-md border-t border-line bg-tray px-6 py-4">
          <FlaskConical size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-primary" />
          <p className="text-body text-ink"><span className="font-semibold text-heading">2 intents have nothing testing them.</span> Add a check to each one.</p>
          <Button pzId="ds.demo" data-pz-entity-id="gap-untested" variant="tertiary" size="sm" iconRight={ArrowRight}>Open the first untested intent</Button>
        </div>
      </section>
      <ReplicaNote file="views/client/GapsPanel.jsx" />
    </Stage>
  )
}

// ── Review queue row ──────────────────────────────────────────────────────────

const QUEUE = [
  { id: 'r1', title: 'Problem statement', group: 'Drafts', what: 'Agent .0 rewrote it from the brief.' },
  { id: 'r2', title: 'Clinic count: 12', group: 'Assumptions', what: 'Agent .0 assumed it from the website.' },
  { id: 'r3', title: 'Interview answer: who books', group: 'Drafts', what: 'Agent .0 drafted it from the call notes.' },
]

function ReviewRow({ r, on, onSelect, onDecide, className = '' }) {
  return (
    <li className={`grid gap-2 border-b border-line px-3 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center ${on ? 'bg-primary-tint' : 'hover:bg-subtle'} ${className}`}>
      <button type="button" data-pz-id="ds.demo" data-pz-entity-id={`review-select-${r.id}`} aria-current={on ? 'true' : undefined} onClick={onSelect} className={`flex min-w-0 flex-col items-start gap-1 text-left ${FOCUS}`}>
        <span className="flex flex-wrap items-center gap-2"><span className="text-body font-semibold text-heading">{r.title}</span><PendingReview /><AiPill /></span>
        <span className="text-caption font-normal text-ink-soft">{r.group}: {r.what}</span>
      </button>
      <span role="group" aria-label={`Decide: ${r.title}`} className="flex flex-wrap gap-1">
        <Button pzId="ds.demo" data-pz-entity-id={`review-approve-${r.id}`} variant="secondary" size="sm" icon={Check} onClick={() => onDecide('Approved')}>Approve</Button>
        <Button pzId="ds.demo" data-pz-entity-id={`review-edit-${r.id}`} variant="tertiary" size="sm" icon={Pencil}>Edit</Button>
        <Button pzId="ds.demo" data-pz-entity-id={`review-reject-${r.id}`} variant="tertiary" size="sm" icon={X} onClick={() => onDecide('Rejected')}>Reject</Button>
      </span>
    </li>
  )
}

export function ReviewRowDemo() {
  const [left, setLeft] = useState(QUEUE.map((q) => q.id))
  const [on, setOn] = useState('r1')
  const [said, setSaid] = useState(null)
  const [signed, setSigned] = useState(false)
  const rows = QUEUE.filter((q) => left.includes(q.id))
  const reset = () => { setLeft(QUEUE.map((q) => q.id)); setOn('r1'); setSaid(null); setSigned(false) }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: approve or reject each row">
        {rows.length ? (
          <ul aria-label="Items to review, example" className="overflow-hidden rounded-md border border-line bg-page">
            {rows.map((r) => <ReviewRow key={r.id} r={r} on={on === r.id} onSelect={() => setOn(r.id)} onDecide={(w) => { setLeft((x) => x.filter((id) => id !== r.id)); setSaid(`${w}: ${r.title}.`) }} />)}
          </ul>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-md bg-page p-4">
            {signed ? <p className="flex items-center gap-1.5 text-body text-ink"><BadgeCheck size={16} strokeWidth={1.5} aria-hidden="true" className="text-build" />Review signed off.</p>
              : <><p className="text-body text-ink">Nothing is waiting for you. Everything is reviewed.</p><Button pzId="ds.demo" data-pz-entity-id="review-signoff" variant="primary" size="inner" icon={BadgeCheck} onClick={() => setSigned(true)}>Sign off the review</Button></>}
            <Button pzId="ds.demo" data-pz-entity-id="review-reset" variant="tertiary" size="sm" icon={Undo2} onClick={reset}>Show the examples again</Button>
          </div>
        )}
        {said && <p role="status" className="mt-3 text-caption font-normal text-ink">{said}</p>}
        <ReplicaNote file="views/review/ReviewView.jsx and views/review/ReviewRepository.jsx; the pills are the real PendingReview and AiPill" />
      </Stage>
      <Stage label="Row states">
        <ul className="overflow-hidden rounded-md border border-line bg-page">
          <ReviewRow r={{ ...QUEUE[0], id: 'state-default' }} on={false} onSelect={() => {}} onDecide={() => {}} />
          <ReviewRow r={{ ...QUEUE[1], id: 'state-hover' }} on={false} onSelect={() => {}} onDecide={() => {}} className="bg-subtle" />
          <ReviewRow r={{ ...QUEUE[2], id: 'state-selected' }} on onSelect={() => {}} onDecide={() => {}} />
        </ul>
        <p className="mt-2 text-caption font-normal text-ink-soft">Default, hover and selected (the selected row is announced as current).</p>
      </Stage>
    </div>
  )
}

// ── Draft card ────────────────────────────────────────────────────────────────

const DRAFT_TEXT = 'Small physiotherapy clinics lose bookings after hours because nobody answers the phone.'

function DraftBox({ status, setStatus, text, setText }) {
  const editing = status === 'editing'
  return (
    <div className="flex flex-col gap-2 rounded-md border border-agent bg-page p-3">
      <p className="text-caption font-semibold text-agent-dark">Agent .0 draft: Rewrite the problem statement<span className="font-normal">, low risk, can be undone</span></p>
      <p className="text-caption font-normal text-ink-soft">Problem statement (replaces the current text)</p>
      {editing
        ? <TextField pzId="ds.demo" data-pz-entity-id="draft-edit-text" label="Edit the draft" value={text} onChange={(e) => setText(e.target.value)} />
        : <p className="rounded-sm bg-agent-tint p-2 text-body text-ink">{text}</p>}
      {(status === 'proposed' || editing) && (
        <div className="flex flex-wrap gap-2">
          <Button pzId="ds.demo" data-pz-entity-id="draft-apply" variant="primary" size="sm" icon={Check} onClick={() => setStatus('applied')}>Apply</Button>
          <Button pzId="ds.demo" data-pz-entity-id="draft-edit" variant="tertiary" size="sm" icon={Pencil} onClick={() => setStatus(editing ? 'proposed' : 'editing')}>{editing ? 'Done' : 'Edit'}</Button>
          <Button pzId="ds.demo" data-pz-entity-id="draft-discard" variant="tertiary" size="sm" icon={X} onClick={() => setStatus('discarded')}>Discard</Button>
        </div>
      )}
      {status === 'applied' && <><p role="status" className="text-caption font-normal text-ink-soft">Applied.</p><Button pzId="ds.demo" data-pz-entity-id="draft-undo" variant="tertiary" size="sm" icon={Undo2} className="self-start" onClick={() => setStatus('proposed')}>Undo</Button></>}
      {status === 'discarded' && <p role="status" className="text-caption font-normal text-ink-soft">Discarded.</p>}
      {status === 'failed' && (
        <>
          <p role="status" className="text-caption font-normal text-error">Not applied: the project changed while the draft was open. Try again to apply it to the new text.</p>
          <div className="flex flex-wrap gap-2">
            <Button pzId="ds.demo" data-pz-entity-id="draft-retry" variant="secondary" size="sm" icon={RotateCcw} onClick={() => setStatus('applied')}>Try again</Button>
            <Button pzId="ds.demo" data-pz-entity-id="draft-discard-failed" variant="tertiary" size="sm" icon={X} onClick={() => setStatus('discarded')}>Discard</Button>
          </div>
        </>
      )}
    </div>
  )
}

export function DraftCardDemo() {
  const [status, setStatus] = useState('proposed')
  const [text, setText] = useState(DRAFT_TEXT)
  return (
    <Stage label="Live: Apply, Edit, Discard and Undo">
      <div className="mb-4"><Segmented pzId="ds.demo" label="Draft card example: state" value={status === 'editing' ? 'proposed' : status} onChange={setStatus}
        options={[{ value: 'proposed', label: 'Proposed' }, { value: 'applied', label: 'Applied' }, { value: 'discarded', label: 'Discarded' }, { value: 'failed', label: 'Failed' }]} /></div>
      <div className="max-w-md"><DraftBox status={status} setStatus={setStatus} text={text} setText={setText} /></div>
      <ReplicaNote file="views/copilot/DraftCard.jsx" />
    </Stage>
  )
}

// ── Agent .0 panel ────────────────────────────────────────────────────────────

const PANEL_TABS = [{ id: 'ask', label: 'Ask Agent .0' }, { id: 'help', label: 'Help' }, { id: 'audit', label: 'Project audit' }]
const QUICK = ['Why is the verdict Validate?', 'What should I do next?', '/improve']

export function AgentPanelDemo() {
  const [tab, setTab] = useState('ask')
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState([{ id: 0, role: 'you', text: 'Make the problem statement shorter.' }])
  const [status, setStatus] = useState('proposed')
  const [text, setText] = useState(DRAFT_TEXT)
  const send = (t) => {
    if (!t.trim()) return
    setMessages((m) => [...m, { id: m.length, role: 'you', text: t.trim() }, { id: m.length + 1, role: 'agent', text: 'This is an example: nothing was sent. In the app, Agent .0 answers here and drafts anything it would change.' }])
    setInput('')
  }
  return (
    <Stage>
      <section aria-label="Agent .0 panel, example" className="flex h-[36rem] max-w-[420px] flex-col overflow-hidden rounded-md border border-line bg-page shadow-raised">
        <header className="flex items-end gap-1 border-b border-line px-4 pt-3">
          <div role="tablist" aria-label="Agent .0 window, example" className="-mb-px flex">
            {PANEL_TABS.map((t) => (
              <button key={t.id} id={`agent-demo-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="agent-demo-panel" data-pz-id="ds.demo" data-pz-entity-id={`agent-tab-${t.id}`} onClick={() => setTab(t.id)}
                className={`inline-flex h-12 items-center gap-1.5 border-b-4 px-3 text-body font-semibold text-heading ${tab === t.id ? 'border-agent' : 'border-transparent hover:border-line-field'} ${FOCUS}`}>{t.label}</button>
            ))}
          </div>
        </header>
        <div id="agent-demo-panel" role="tabpanel" aria-labelledby={`agent-demo-tab-${tab}`} className="flex min-h-0 flex-1 flex-col">
          {tab !== 'ask' ? (
            <p className="px-4 py-3 text-body text-ink">{tab === 'help' ? 'Help topics for the page you are on.' : 'A timeline of this project: who did what, and when.'} See the Activity log entry for the audit.</p>
          ) : (
            <>
              <p className="border-b border-line px-4 py-1.5 text-caption font-normal text-ink-soft">Working on “Clinic booking”</p>
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-subtle px-4 py-3" aria-live="polite">
                {messages.map((m) => (m.role === 'you'
                  ? <p key={m.id} className="self-end rounded-md bg-page px-3 py-2 text-body text-ink shadow-card">{m.text}</p>
                  : <p key={m.id} className="text-body text-ink">{m.text}</p>))}
                <DraftBox status={status} setStatus={setStatus} text={text} setText={setText} />
              </div>
              <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
                <div className="flex flex-wrap gap-2">
                  {QUICK.map((q) => (
                    <button key={q} type="button" data-pz-id="ds.demo" data-pz-entity-id={`agent-quick-${q}`} onClick={() => send(q)}
                      className={`min-h-8 rounded-pill border border-agent bg-page px-3 py-1 text-left text-caption text-ink hover:bg-agent-tint ${FOCUS}`}>{q}</button>
                  ))}
                </div>
                <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(input) }}>
                  <label htmlFor="agent-demo-input" className="sr-only">Message Agent .0</label>
                  <textarea id="agent-demo-input" data-pz-id="ds.demo" data-pz-entity-id="agent-input" rows={2} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask, or type / for commands"
                    className={`min-h-12 flex-1 resize-none rounded-none border border-line-field bg-page px-3 py-2 text-body text-ink ${FOCUS}`} />
                  <Button pzId="ds.demo" data-pz-entity-id="agent-send" type="submit" variant="primary" size="icon" icon={Send} aria-label="Send" disabled={!input.trim()} />
                </form>
              </div>
            </>
          )}
        </div>
      </section>
      <ReplicaNote file="views/copilot/CopilotPanel.jsx" />
    </Stage>
  )
}

// ── Protection gate message ───────────────────────────────────────────────────

export function ProtectionGateDemo() {
  const [decided, setDecided] = useState(null)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: Agent .0 waits for you">
        {decided ? (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-md bg-page p-4">
            <span className="flex-1 text-body text-ink">{decided}</span>
            <Button pzId="ds.demo" data-pz-entity-id="gate-reset" variant="tertiary" size="sm" icon={Undo2} onClick={() => setDecided(null)}>Show the example again</Button>
          </div>
        ) : (
          <div role="group" aria-labelledby="gate-demo-h" className="flex max-w-xl flex-col gap-3 rounded-md border border-agent-line bg-agent-tint p-4">
            <h4 id="gate-demo-h" className="flex items-center gap-2 text-body font-semibold text-heading"><ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" className="text-agent" />Your turn: the problem statement</h4>
            <dl className="flex flex-col gap-1 text-caption font-normal text-ink">
              <div><dt className="inline font-semibold">Proposes: </dt><dd className="inline">use Agent .0's draft of the problem statement.</dd></div>
              <div><dt className="inline font-semibold">Why: </dt><dd className="inline">the analysis reads it first.</dd></div>
              <div><dt className="inline font-semibold">Instead: </dt><dd className="inline">edit it, or skip this step.</dd></div>
              <div><dt className="inline font-semibold">What happens: </dt><dd className="inline">it is marked as Agent .0's draft until you review it.</dd></div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button pzId="ds.demo" data-pz-entity-id="gate-approve" variant="primary" size="sm" onClick={() => setDecided('Approved. Agent .0 continues from this version.')}>Approve</Button>
              <Button pzId="ds.demo" data-pz-entity-id="gate-edit" variant="secondary" size="sm" icon={Pencil}>Edit</Button>
              <Button pzId="ds.demo" data-pz-entity-id="gate-skip" variant="tertiary" size="sm" onClick={() => setDecided('Skipped. Agent .0 moves to the next step.')}>Skip</Button>
              <Button pzId="ds.demo" data-pz-entity-id="gate-stop" variant="tertiary" size="sm" icon={Square} onClick={() => setDecided('Stopped. Nothing else runs.')}>Stop</Button>
            </div>
          </div>
        )}
        <ReplicaNote file="views/copilot/DoItPanel.jsx (Gate); the short forms are in views/copilot/DraftCard.jsx and views/path/OutputsPanel.jsx" />
      </Stage>
      <Stage label="Short forms, inside a card">
        <div className="flex flex-col gap-3">
          <Cell caption="Before an action that leaves this computer"><p className="flex items-center gap-1.5 text-caption font-normal text-ink"><AlertTriangle size={16} strokeWidth={1.5} aria-hidden="true" className="text-park-accent" />Sends search queries off this computer.</p></Cell>
          <Cell caption="Beside Regenerate: what is protected"><p className="flex items-center gap-1.5 text-caption font-normal text-ink"><ShieldCheck size={16} strokeWidth={1.5} aria-hidden="true" className="text-agent" />Your protected data is kept: anything you wrote, edited, validated or sourced stays as it is.</p></Cell>
        </div>
      </Stage>
    </div>
  )
}

// ── Health strip ──────────────────────────────────────────────────────────────

export function HealthStripDemo() {
  const [search, setSearch] = useState('down')
  const check = () => { setSearch('checking'); setTimeout(() => setSearch('ok'), 1200) }
  return (
    <Stage label="Live: select Check again">
      <div className="grid gap-3 md:grid-cols-3">
        <StatTile label="Model">
          <StateBadge tone="ok" icon={CheckCircle2}>Ready</StateBadge>
          <span className="text-caption font-normal text-ink-soft">“local-model” is installed and answers.</span>
        </StatTile>
        <StatTile label="Web search">
          {search === 'ok' ? <StateBadge tone="ok" icon={CheckCircle2}>Working</StateBadge> : <StateBadge tone="bad" icon={AlertOctagon}>Not working</StateBadge>}
          <span className="text-caption font-normal text-ink-soft" aria-live="polite">{search === 'ok' ? 'The search service answered.' : 'The search service did not answer. Start it, then check again.'}</span>
          {search !== 'ok' && <Button pzId="ds.demo" data-pz-entity-id="health-recheck" variant="secondary" size="sm" icon={RefreshCw} loading={search === 'checking'} className="self-start" onClick={check}>Check again</Button>}
        </StatTile>
        <StatTile label="Backups">
          <StateBadge tone="warn" icon={Archive}>Last one 9 days ago</StateBadge>
          <span className="text-caption font-normal text-ink-soft">Back up after big changes.</span>
          <Button pzId="ds.demo" data-pz-entity-id="health-backup" variant="tertiary" size="sm" iconRight={ArrowRight} className="self-start">Go to Backups</Button>
        </StatTile>
      </div>
      <ReplicaNote file="views/settings/HealthBanner.jsx, views/settings/SettingsView.jsx and views/client/ResearchSources.jsx, which each show one of these today" />
    </Stage>
  )
}

// ── Activity log ──────────────────────────────────────────────────────────────

const EVENTS = [
  { id: 'a1', day: '9 Dec, today', actor: 'agent', kind: 'draft', title: 'Drafted the problem statement', time: '14:05', where: 'Define' },
  { id: 'a2', day: '9 Dec, today', actor: 'you', kind: 'validation', title: 'Validated H-01', time: '11:20', where: 'Hypotheses' },
  { id: 'a3', day: '8 Dec, yesterday', actor: 'you', kind: 'decision', title: 'Recorded the decision: Validate first', time: '16:40', where: 'Decide' },
  { id: 'a4', day: '8 Dec, yesterday', actor: 'system', kind: 'run', title: 'Ran the analysis', time: '15:02', where: 'Analysis' },
]
const ACTOR = { agent: { icon: Bot, word: 'Agent .0' }, you: { icon: User, word: 'You' }, system: { icon: Cpu, word: 'PointZero' } }
const FILTERS = [{ id: 'all', label: 'All' }, { id: 'agent', label: 'Agent .0' }, { id: 'you', label: 'You' }, { id: 'decision', label: 'Decisions' }]

export function ActivityLogDemo() {
  const [filter, setFilter] = useState('all')
  const shown = EVENTS.filter((e) => filter === 'all' || e.actor === filter || e.kind === filter)
  const days = [...new Set(shown.map((e) => e.day))]
  return (
    <Stage label="Live: filter the log">
      <div role="group" aria-label="Show" className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} data-pz-id="ds.demo" data-pz-entity-id={`activity-filter-${f.id}`} onClick={() => setFilter(f.id)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-caption font-semibold ${FOCUS} ${filter === f.id ? 'border-primary bg-primary-tint text-heading' : 'border-line-field bg-page text-ink hover:border-primary'}`}>
            {filter === f.id && <Check size={16} strokeWidth={1.5} aria-hidden="true" className="text-primary" />}{f.label}
          </button>
        ))}
      </div>
      {days.length ? days.map((d) => (
        <section key={d} aria-label={d} className="mb-4 max-w-xl">
          <h4 className="mb-2 text-label text-ink-soft">{d}</h4>
          <ol className="relative flex flex-col gap-4 before:absolute before:bottom-2 before:left-3 before:top-2 before:w-px before:bg-line">
            {shown.filter((e) => e.day === d).map((e) => {
              const a = ACTOR[e.actor]
              const Icon = e.kind === 'decision' ? Flag : e.kind === 'validation' ? Check : a.icon
              return (
                <li key={e.id} className="relative flex gap-3">
                  <span aria-hidden="true" className={`z-[1] flex h-6 w-6 shrink-0 items-center justify-center rounded-pill border bg-page ${e.actor === 'agent' ? 'border-agent text-agent' : 'border-line text-primary'}`}><Icon size={16} strokeWidth={1.5} /></span>
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="flex flex-wrap items-center gap-1.5 text-caption font-semibold text-heading">{e.title}
                      {e.kind === 'decision' && <span className="rounded-pill bg-subtle px-2 font-normal text-ink-soft">Decision</span>}
                      {e.kind === 'validation' && <span className="rounded-pill bg-subtle px-2 font-normal text-ink-soft">Validated</span>}
                    </p>
                    <p className="text-caption font-normal text-ink-soft">{a.word}, <time>{e.time}</time>, {e.where}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        </section>
      )) : (
        <div className="flex flex-wrap items-center gap-3"><p className="text-body text-ink">Nothing of this kind yet.</p><Button pzId="ds.demo" data-pz-entity-id="activity-all" variant="tertiary" size="sm" onClick={() => setFilter('all')}>Show everything</Button></div>
      )}
      <ReplicaNote file="views/copilot/ProjectAudit.jsx; the Do it for me sessions are in views/review/ReviewView.jsx (Activity)" />
    </Stage>
  )
}

// ── Report builder ────────────────────────────────────────────────────────────

const SECTIONS = [
  { key: 'summary', title: 'Executive summary', done: true },
  { key: 'problem', title: 'Problem definition', done: true },
  { key: 'personas', title: 'Personas', done: true },
  { key: 'pillars', title: 'Pillars and evidence', done: true },
  { key: 'hypotheses', title: 'Hypotheses', done: false, where: 'Validate' },
  { key: 'build', title: 'Launch readiness', done: false, where: 'Build' },
]

export function ReportBuilderDemo() {
  const [open, setOpen] = useState(true)
  const [skip, setSkip] = useState([])
  const [said, setSaid] = useState(null)
  const done = SECTIONS.filter((s) => s.done)
  const inReport = done.filter((s) => !skip.includes(s.key)).length
  const line = `Report includes ${inReport} of ${SECTIONS.length} sections`
  const get = (kind) => setSaid(`Example only: no ${kind} is made or downloaded here.`)
  return (
    <Stage label="Live: the download and its panel">
      <div className="inline-flex">
        <Button pzId="ds.demo" data-pz-entity-id="report-download" variant="secondary" size="sm" icon={Download} onClick={() => get('PDF')}>Download PDF</Button>
        <Button pzId="ds.demo" data-pz-entity-id="report-menu" variant="secondary" size="icon" icon={ChevronDown} aria-expanded={open} aria-controls={open ? 'report-demo-panel' : undefined} aria-label={`Report: sections and Markdown. ${line}`} onClick={() => setOpen((o) => !o)} />
      </div>
      {open && (
        <div id="report-demo-panel" data-pz-id="ds.demo" data-pz-entity-id="report-panel" role="group" aria-labelledby="report-demo-h" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
          className="mt-2 flex max-w-md flex-col gap-3 rounded-md bg-page p-4 shadow-pop">
          <h4 id="report-demo-h" className="text-body font-semibold text-heading">{line}</h4>
          <div className="flex flex-col gap-2">
            {SECTIONS.map((s) => (s.done
              ? <Checkbox key={s.key} pzId="ds.demo" data-pz-entity-id={`report-section-${s.key}`} label={s.title} checked={!skip.includes(s.key)} onChange={() => setSkip((k) => (k.includes(s.key) ? k.filter((x) => x !== s.key) : [...k, s.key]))} />
              : (
                <div key={s.key} className="flex flex-wrap items-center gap-2">
                  <CircleDashed size={16} strokeWidth={1.5} aria-hidden="true" className="text-ink-soft" />
                  <span className="text-body text-ink-soft">{s.title}: not completed</span>
                  <Button pzId="ds.demo" data-pz-entity-id={`report-go-${s.key}`} variant="tertiary" size="sm" aria-label={`Go to ${s.where} to complete ${s.title}`}>Go to {s.where}</Button>
                </div>
              )))}
          </div>
          <p className="text-caption font-normal text-ink-soft">Every report also has the cover, the method and the sources.</p>
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button pzId="ds.demo" data-pz-entity-id="report-pdf" variant="primary" size="inner" icon={Download} onClick={() => get('PDF')}><span className="sr-only">Download </span>PDF</Button>
            <Button pzId="ds.demo" data-pz-entity-id="report-markdown" variant="secondary" size="inner" icon={FileDown} onClick={() => get('Markdown file')}><span className="sr-only">Download </span>Markdown</Button>
          </div>
        </div>
      )}
      {said && <p role="status" className="mt-3 text-caption font-normal text-ink">{said}</p>}
      <ReplicaNote file="views/sprint/ReportButton.jsx" />
    </Stage>
  )
}

// ── Model selector ────────────────────────────────────────────────────────────

const MODELS = [
  { name: 'qwen2.5:14b', size: '9.0 GB', recommended: true },
  { name: 'llama3.1:8b', size: '4.9 GB' },
  { name: 'deepseek-r1:7b', size: '4.7 GB', thinking: true },
]

export function ModelSelectorDemo() {
  const [state, setState] = useState('installed')
  const [model, setModel] = useState('qwen2.5:14b')
  const [vision, setVision] = useState('')
  return (
    <Stage>
      <div className="mb-4"><Segmented pzId="ds.demo" label="Model selector example: state" value={state} onChange={setState} options={[{ value: 'installed', label: 'Models installed' }, { value: 'none', label: 'None installed' }, { value: 'offline', label: 'Not reachable' }]} /></div>
      <div className="flex max-w-xl flex-col gap-4">
        {state === 'installed' && (
          <fieldset className="flex min-w-0 flex-col gap-1">
            <legend className="mb-1 text-label text-ink">Installed models</legend>
            {MODELS.map((m) => (
              <label key={m.name} className={`flex cursor-pointer flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-body text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus ${model === m.name ? 'border-primary bg-primary-tint' : 'border-line bg-page hover:border-primary'}`}>
                <input type="radio" name="model-demo" data-pz-id="ds.demo" data-pz-entity-id={`model-${m.name}`} checked={model === m.name} onChange={() => setModel(m.name)} className="accent-primary" />
                <span className="font-semibold">{m.name}</span>
                <span className="text-caption font-normal tabular-nums text-ink-soft">{m.size}</span>
                {m.recommended && <StateBadge tone="ok" icon={BadgeCheck}>Recommended</StateBadge>}
                {m.thinking && <StateBadge tone="warn" icon={AlertTriangle}>Thinking model: stages may come back empty</StateBadge>}
              </label>
            ))}
          </fieldset>
        )}
        {state === 'none' && (
          <div className="flex flex-col items-start gap-2">
            <p className="text-body text-ink">No models are installed. In a terminal: <code className="rounded-xs bg-subtle px-1">ollama pull qwen2.5:14b</code></p>
            <Button pzId="ds.demo" data-pz-entity-id="model-copy" variant="secondary" size="sm" icon={Copy}>Copy the command</Button>
          </div>
        )}
        {state === 'offline' && (
          <div className="flex flex-col items-start gap-2">
            <p className="flex items-center gap-1.5 text-body text-error"><AlertOctagon size={16} strokeWidth={1.5} aria-hidden="true" />Ollama could not be reached, so the models cannot be listed. Start Ollama, then check again.</p>
            <Button pzId="ds.demo" data-pz-entity-id="model-recheck" variant="secondary" size="sm" icon={RefreshCw}>Check again</Button>
          </div>
        )}
        <SelectField pzId="ds.demo" data-pz-entity-id="model-vision" label="Model for screenshots" value={vision} onChange={(e) => setVision(e.target.value)} disabled={state !== 'installed'}
          hint={state === 'installed' ? 'Off until you choose a model that reads images.' : 'Disabled until a model is installed.'}
          options={[{ value: '', label: 'Off' }, { value: 'llava:7b', label: 'llava:7b' }]} />
      </div>
      <ReplicaNote file="views/settings/SettingsView.jsx (ModelSettings)" />
    </Stage>
  )
}

// ── Anonymize indicator ───────────────────────────────────────────────────────

export function AnonymizeDemo() {
  const [on, setOn] = useState(true)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: turn Anonymize on and off">
        <div className="flex flex-col gap-4">
          <Checkbox pzId="ds.demo" data-pz-entity-id="anonymize-toggle" label="Anonymize client" description="Replace the client's name in prompts, the title, reports and file names. It stays on this computer either way." checked={on} onChange={(e) => setOn(e.target.checked)} />
          <div className="flex flex-wrap items-center gap-2 rounded-md bg-page px-4 py-3 shadow-card">
            <span className="text-h3 text-heading">{on ? 'Client A' : 'Brightwater Physio'}: online booking</span>
            {on && <span title={'The client\'s name is replaced by "Client A" in prompts, reports and file names.'}><Chip icon={EyeOff}>Anonymized</Chip></span>}
          </div>
          <p className="text-caption font-normal text-ink-soft" aria-live="polite">{on ? 'Shown in the project header while the name is replaced. Point at it for what is replaced.' : 'Off: nothing is shown, and the name is used as written.'}</p>
        </div>
      </Stage>
      <Stage label="Where it appears">
        <div className="flex flex-wrap items-start gap-x-5 gap-y-6">
          <Cell caption="Project header (the real Chip)"><Chip icon={EyeOff}>Anonymized</Chip></Cell>
          <Cell caption="Research search terms"><p className="flex items-center gap-1.5 text-caption font-normal text-ink"><Globe size={16} strokeWidth={1.5} aria-hidden="true" className="text-primary" />The client's name is never in them, and Anonymize is on.</p></Cell>
        </div>
        <ReplicaNote file="views/client/ClientWorkspace.jsx, with the setting in views/client/FramePhase.jsx" />
      </Stage>
    </div>
  )
}
