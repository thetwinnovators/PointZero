// src/pointzero/views/design-system/demos/ContentMoreDemos.jsx — live examples
// for the rest of the Content and data group (Table and 2D matrix are in
// ContentDemos.jsx). Fake data only (made-up clinics and people).

import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, FileText, Sparkles, CheckCircle2, UserPlus, Tag as TagIcon, Users, Pencil, Plus, Upload } from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { Card, EmptyState, Segmented } from '../../../design/components/Misc.jsx'
import { VerdictBadge, StatusChip, PendingReview, Chip } from '../../../design/components/Badge.jsx'
import { Accordion } from '../../../design/components/Accordion.jsx'
import { KeyValueList, DataList } from '../../../design/components/KeyValueList.jsx'
import { StatTile } from '../../../design/components/StatTile.jsx'
import { Tag, FilterChip, PickChip, ChoiceChips } from '../../../design/components/Tag.jsx'
import { Divider } from '../../../design/components/Divider.jsx'
import { Timeline } from '../../../design/components/Timeline.jsx'
import { Chart } from '../../../design/components/Chart.jsx'
import { Avatar } from '../../team/TeamBar.jsx'
import TrayPanel, { TrayCard } from '../../../design/components/TrayPanel.jsx'
import { KeyCaps } from '../../../design/components/KeyCaps.jsx'
import { StepNumber } from '../../../design/components/StepNumber.jsx'
import { Stage, Cell } from '../Entry.jsx'

const FAQ = [
  { id: 'acc-score', title: 'How is the Desirability score made?', meta: '3 inputs', defaultOpen: true, content: 'From the hypotheses about what clients want, weighted by how much evidence supports each one.' },
  { id: 'acc-sources', title: 'Which sources count as evidence?', meta: '5 types', content: 'Interviews, surveys, client documents, public reports and observed behaviour. Your own notes count once reviewed.' },
  { id: 'acc-locked', title: 'Feasibility notes', meta: 'Locked', disabled: true, content: 'Unlocks once Define is done.' },
]

export function AccordionDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Several open at once (the default), with a disabled section">
        <Accordion pzId="ds.demo" label="Scoring questions" items={FAQ} className="max-w-2xl" />
      </Stage>
      <Stage label="One open at a time">
        <Accordion
          pzId="ds.demo"
          single
          label="Phases"
          className="max-w-2xl"
          items={[
            { id: 'acc-define', title: 'Define', content: 'Who the client is, what they sell and the problem in their words.' },
            { id: 'acc-research', title: 'Research', content: 'What the sources say, fact by fact, with where each fact came from.' },
            { id: 'acc-decide', title: 'Decide', content: 'Build, Validate, Park or Drop, with the number behind it.' },
          ]}
        />
      </Stage>
    </div>
  )
}

function CardBody({ title = 'Clinics lose bookings after hours', children = 'Calls after 6 pm go to voicemail.' }) {
  return (
    <>
      <p className="text-h5 text-heading">{title}</p>
      <p className="mt-1 text-body text-ink">{children}</p>
    </>
  )
}

const TRAY_ROWS = [
  { name: 'Desirability', score: 7, note: 'On the Build line' },
  { name: 'Feasibility', score: 6, note: '1 below the Build line' },
  { name: 'Viability', score: 7, note: 'On the Build line' },
]

/** The section container the project pages share (user, 2026-12-09: "add this container to the design system"). */
export function TrayPanelDemo() {
  const copy = (name) => <Button pzId="ds.demo" data-pz-entity-id={`tray-copy-${name}`} variant="tertiary" size="icon" icon={Copy} aria-label={`Copy ${name}`} title={`Copy ${name}`} />
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Wide: a section of a project page, its tray holding one white card">
        <TrayPanel id="ds-tray-wide" as="h4" title="Pillars and evidence" actions={copy('Pillars and evidence')}>
          <TrayCard>
            <p className="max-w-[80ch] text-body text-ink">Each pillar once: its score and evidence. Open a pillar to review its sources. Only evidence that is not the model's own counts.</p>
            <ul className="flex flex-col divide-y divide-line rounded-xs bg-primary-tint/40">
              {TRAY_ROWS.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="text-body font-semibold text-heading">{r.name}</span>
                  <span className="flex flex-col items-end"><span className="font-data text-h4 text-heading">{r.score}<span className="text-caption text-ink-soft">/10</span></span><span className="text-caption font-normal text-ink-soft">{r.note}</span></span>
                </li>
              ))}
            </ul>
          </TrayCard>
        </TrayPanel>
      </Stage>
      <Stage label="Narrow: the same container in a side column, with less padding inside">
        <aside className="max-w-sm">
          <TrayPanel id="ds-tray-side" as="h4" title="What you know" count={11} actions={copy('What you know')}>
            <TrayCard>
              <p className="text-body text-ink">11 of 12 facts known. Ask the client about the one still open.</p>
            </TrayCard>
            <TrayCard>
              <p className="text-caption font-normal text-ink-soft">A second card on the same tray: each card holds one thing.</p>
            </TrayCard>
          </TrayPanel>
        </aside>
      </Stage>
    </div>
  )
}

/** Shortcuts drawn as keys: pressed together, and one after another. */
export function KeyCapsDemo() {
  const rows = [['Open or close Agent .0', 'Mod+K'], ['Explain this', 'Mod+Shift+E'], ['Go to Decide', 'G C'], ['Keyboard shortcuts', '?']]
  return (
    <Stage label="Windows names; Mac shows Cmd and Option">
      <ul className="flex max-w-md flex-col">
        {rows.map(([label, keys]) => (
          <li key={keys} className="flex items-center justify-between gap-4 border-b border-line py-3 last:border-0">
            <span className="text-body text-heading">{label}</span>
            <KeyCaps keys={keys} mac={false} />
          </li>
        ))}
      </ul>
    </Stage>
  )
}

export function CardDemo() {
  const [opened, setOpened] = useState(0)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Cards: one thing each">
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <Cell caption="radius &quot;xl&quot; (default): 18 px, panels"><Card className="w-full p-5"><CardBody /></Card></Cell>
          <Cell caption="radius &quot;md&quot;: 10 px, containers"><Card radius="md" className="w-full p-5"><CardBody /></Card></Cell>
          <Cell caption="radius &quot;card&quot;: 8 px, cards inside a project"><Card radius="card" className="w-full p-5"><CardBody /></Card></Cell>
          <Cell caption={`Interactive: opens something (opened ${opened} times)`}>
            <Card as="button" type="button" interactive data-pz-id="ds.demo" data-pz-entity-id="card-open" onClick={() => setOpened((n) => n + 1)}
              radius="card" className="w-full p-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
              <CardBody title="Open the hypothesis">Select the card to open it.</CardBody>
            </Card>
          </Cell>
          <Cell caption="Hover: lifts 2 px"><Card radius="card" className="w-full -translate-y-0.5 p-5 shadow-raised!"><CardBody /></Card></Cell>
          <Cell caption="Focus visible"><Card radius="card" className="w-full p-5 outline-2 outline-offset-2 outline-focus"><CardBody /></Card></Cell>
          <Cell caption="Selected: edge, tint and a tick">
            <Card radius="card" className="relative w-full border border-primary bg-primary-tint! p-5">
              <span className="absolute right-4 top-4 inline-flex items-center gap-1 text-caption font-semibold text-primary"><Check size={16} strokeWidth={1.5} aria-hidden="true" />Selected</span>
              <CardBody />
            </Card>
          </Cell>
        </div>
      </Stage>
      <Stage label="Container: groups a section of a page">
        <section aria-labelledby="ds-container-h" className="rounded-md border border-line bg-page p-6">
          <h4 id="ds-container-h" className="text-h4 text-heading">Hypotheses</h4>
          <p className="mt-1 text-body text-ink-soft">10 px corners, a hairline edge and no shadow, so the cards inside it stand out.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Card radius="card" className="p-5"><CardBody /></Card>
            <Card radius="card" className="p-5"><CardBody title="Patients prefer text reminders">Two of three surveys say so.</CardBody></Card>
          </div>
        </section>
      </Stage>
    </div>
  )
}

/** Illustration for a page-only pattern: drawn, not interactive. */
export function CarouselPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line-field bg-page text-heading"><ChevronLeft size={20} strokeWidth={1.5} /></span>
          <div className="flex min-w-0 flex-1 gap-3 overflow-hidden">
            {['Week 1', 'Week 2', 'Week 3'].map((w, i) => (
              <div key={w} className={`h-28 shrink-0 basis-[42%] rounded-card bg-page p-4 shadow-card ${i === 2 ? 'opacity-60' : ''}`}>
                <p className="text-label text-heading">{w}</p>
                <p className="mt-1 text-caption font-normal text-ink-soft">Bookings summary</p>
              </div>
            ))}
          </div>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-line-field bg-page text-heading"><ChevronRight size={20} strokeWidth={1.5} /></span>
        </div>
        <div className="flex justify-center gap-2">
          {[0, 1, 2, 3].map((d) => <span key={d} className={`h-2 w-2 rounded-pill ${d === 0 ? 'bg-heading' : 'border border-ink-muted'}`} />)}
        </div>
      </div>
      <p className="mt-3 max-w-[60ch] text-caption font-normal text-ink-soft">Slides one card at a time, so most of the content is hidden. PointZero shows cards in a grid or a list instead.</p>
    </Stage>
  )
}

export function DataListDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Key-value list, label beside value">
        <KeyValueList
          className="max-w-2xl"
          items={[
            { label: 'Client', value: 'Harbourline Physio' },
            { label: 'Staff', value: '6 physiotherapists, 2 at the front desk' },
            { label: 'Opening hours', value: 'Monday to Saturday, 7 am to 6 pm' },
            { label: 'Monthly price', value: null },
          ]}
        />
      </Stage>
      <Stage label="Stacked, for a narrow column">
        <KeyValueList layout="stacked" className="max-w-xs" items={[{ label: 'Created', value: '9 December 2026' }, { label: 'Owner', value: 'Kel A.' }]} />
      </Stage>
      <Stage label="Data list: records with a few facts and an action">
        <DataList
          label="Gaps to close"
          className="max-w-3xl"
          items={[
            { id: 'gap-price', title: 'No monthly price', aside: <StatusChip status="failed" />, facts: [{ label: 'Blocks', value: 'Viability score' }, { label: 'Found', value: '8 Dec' }], action: <Button pzId="ds.demo" data-pz-entity-id="gap-price-fix" variant="secondary" size="sm" icon={Pencil}>Add the price</Button> },
            { id: 'gap-survey', title: 'One survey only', aside: <StatusChip status="partial" />, facts: [{ label: 'Affects', value: '3 hypotheses' }, { label: 'Found', value: '7 Dec' }], action: <Button pzId="ds.demo" data-pz-entity-id="gap-survey-fix" variant="secondary" size="sm" icon={Plus}>Add a source</Button> },
          ]}
        />
      </Stage>
    </div>
  )
}

export function StatTileDemo() {
  return (
    <Stage label="Value, then the change in words with an arrow">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatTile label="Hypotheses supported" value="4" change={{ direction: 'up', text: '2 more than last week', good: true }} />
        <StatTile label="No-show rate" value="12%" change={{ direction: 'down', text: '3 points lower than last month', good: true }} />
        <StatTile label="Open questions" value="9" change={{ direction: 'up', text: '4 more than last week', good: false }} />
        <StatTile label="Sources" value="1,284" change={{ direction: 'flat', text: 'Same as last week' }} note="Counted across all projects." />
        <StatTile label="Interviews done" loading />
        <StatTile label="Monthly revenue" action={<Button pzId="ds.demo" data-pz-entity-id="stat-add-price" variant="secondary" size="sm" icon={Pencil}>Add a price</Button>} />
      </div>
    </Stage>
  )
}

const FILTERS = [
  { id: 'supported', label: 'Supported', count: 4 },
  { id: 'testing', label: 'Testing', count: 2 },
  { id: 'assumed', label: 'Assumed', count: 3 },
]
const START_PICKS = [{ id: 'pick-owners', label: 'Clinic owners' }, { id: 'pick-desk', label: 'Front desk staff' }, { id: 'pick-patients', label: 'Patients' }]

export function BadgeTagChipDemo() {
  const [on, setOn] = useState(['supported'])
  const [picks, setPicks] = useState(START_PICKS)
  const [choice, setChoice] = useState('all')
  const toggle = (id, pressed) => setOn((xs) => (pressed ? [...xs, id] : xs.filter((x) => x !== id)))
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Badge: a state, with an icon and a tint">
        <div className="flex flex-wrap items-center gap-3">
          <VerdictBadge verdict="BUILD" /><VerdictBadge verdict="VALIDATE" /><VerdictBadge verdict="PARK" /><VerdictBadge verdict="DROP" />
          <StatusChip status="running" /><StatusChip status="complete" /><StatusChip status="failed" /><PendingReview />
        </div>
      </Stage>
      <Stage label="Chip tones: a state in words, on a tint">
        <div className="flex flex-wrap items-center gap-3">
          {['neutral', 'primary', 'agent', 'provisional', 'success', 'warning', 'error', 'info', 'build', 'validate', 'park', 'drop'].map((t) => <Chip key={t} tone={t}>{t[0].toUpperCase() + t.slice(1)}</Chip>)}
        </div>
      </Stage>
      <Stage label="Tag: a label, an outline and no fill">
        <div className="flex flex-wrap items-center gap-3">
          <Tag icon={TagIcon}>Bookings</Tag>
          <Tag>Physiotherapy</Tag>
          <Tag tone="primary" icon={Users}>Clinic owners</Tag>
          <Tag tone="agent" icon={Sparkles}>Drafted by Agent .0</Tag>
        </div>
      </Stage>
      <Stage label="Filter chips: on and off, with counts">
        <div role="group" aria-label="Show hypotheses that are" className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => <FilterChip key={f.id} pzId="ds.demo" entityId={`filter-${f.id}`} pressed={on.includes(f.id)} onPressedChange={(p) => toggle(f.id, p)} count={f.count}>{f.label}</FilterChip>)}
          <FilterChip pzId="ds.demo" entityId="filter-dropped" pressed={false} onPressedChange={() => {}} count={0} disabled>Dropped</FilterChip>
        </div>
        <p className="mt-3 text-caption font-normal text-ink-soft" aria-live="polite">{on.length ? `Showing: ${FILTERS.filter((f) => on.includes(f.id)).map((f) => f.label).join(', ')}.` : 'No filter on: showing all.'}</p>
      </Stage>
      <Stage label="Choice chips: one choice from a row, the chosen chip filled">
        <ChoiceChips pzId="ds.demo" label="Show projects for" value={choice} onChange={setChoice}
          options={[{ value: 'all', label: 'All', count: 7 }, { value: 'solve', label: 'Solve a problem', count: 0 }, { value: 'validate', label: 'Validate an idea', count: 2 }, { value: 'own', label: 'Your own goal', count: 5 }]} />
        <ChoiceChips pzId="ds.demo" label="Show (small)" size="sm" value={choice} onChange={setChoice} className="mt-4"
          options={[{ value: 'all', label: 'All', entityId: 'choice-sm-all' }, { value: 'solve', label: 'Open', entityId: 'choice-sm-open' }, { value: 'validate', label: 'Fixed', entityId: 'choice-sm-fixed' }]} />
      </Stage>
      <Stage label="Pick chips: chosen items, each with Remove">
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          {picks.map((p) => <PickChip key={p.id} pzId="ds.demo" entityId={p.id} label={p.label} onRemove={() => setPicks((xs) => xs.filter((x) => x.id !== p.id))} />)}
          {!picks.length && <Button pzId="ds.demo" data-pz-entity-id="picks-reset" variant="secondary" size="sm" onClick={() => setPicks(START_PICKS)}>Put the audiences back</Button>}
        </div>
      </Stage>
    </div>
  )
}

const PEOPLE = [
  { id: 'p1', name: 'Kel Adeyemi', colour: 1, role: 'owner' },
  { id: 'p2', name: 'Ama Osei', colour: 2 },
  { id: 'p3', name: 'Rui Tanaka', colour: 3 },
  { id: 'p4', name: 'Sol Brennan', colour: 4 },
  { id: 'p5', name: 'Ines Morel', colour: 5 },
  { id: 'p6', name: 'Theo Park', colour: 6 },
]

export function AvatarDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Each teammate's colour, with their name beside it">
        <ul className="flex flex-wrap gap-x-8 gap-y-4">
          {PEOPLE.map((p) => (
            <li key={p.id} className="flex items-center gap-2.5 text-body text-ink">
              <Avatar member={p} />
              <span>{p.name}{p.role === 'owner' && <span className="text-ink-soft"> (owner)</span>}</span>
            </li>
          ))}
        </ul>
      </Stage>
      <Stage label="Sizes and the filled look (the person you follow)">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
          <Cell caption="36 px"><Avatar member={PEOPLE[1]} /></Cell>
          <Cell caption="32 px"><Avatar member={PEOPLE[1]} size="sm" /></Cell>
          <Cell caption="Filled: followed"><Avatar member={PEOPLE[1]} filled /></Cell>
          <Cell caption="A group, with how many more">
            <span className="flex items-center -space-x-2">
              {PEOPLE.slice(1, 5).map((p) => <Avatar key={p.id} member={p} size="sm" />)}
              <span aria-hidden="true" className="pl-3 text-caption text-ink-soft">+2</span>
              <span className="sr-only">Ama Osei, Rui Tanaka, Sol Brennan, Ines Morel and 2 more</span>
            </span>
          </Cell>
        </div>
      </Stage>
    </div>
  )
}

export function DividerDemo() {
  return (
    <Stage>
      <div className="flex max-w-2xl flex-col">
        <Cell caption="Between two groups">
          <p className="text-body text-ink">Scores update as you add evidence.</p>
        </Cell>
        <Divider />
        <p className="text-body text-ink">Decisions are recorded with the number behind them.</p>
        <Divider spacing="lg" />
        <Cell caption="Inset, in a list with icons">
          <div className="flex w-full flex-col">
            <p className="flex items-center gap-4 py-2 text-body text-ink"><FileText size={20} strokeWidth={1.5} aria-hidden="true" className="w-7 text-ink-soft" />Clinic survey, March</p>
            <Divider spacing="none" inset />
            <p className="flex items-center gap-4 py-2 text-body text-ink"><FileText size={20} strokeWidth={1.5} aria-hidden="true" className="w-7 text-ink-soft" />Front desk interview</p>
          </div>
        </Cell>
        <Divider spacing="lg" />
        <Cell caption="Vertical, between groups of buttons in a toolbar">
          <div role="group" aria-label="Example toolbar" className="flex items-center gap-2">
            <Button pzId="ds.demo" data-pz-entity-id="divider-edit" variant="tertiary" size="sm" icon={Pencil}>Edit</Button>
            <Button pzId="ds.demo" data-pz-entity-id="divider-add" variant="tertiary" size="sm" icon={Plus}>Add</Button>
            <Divider vertical />
            <Button pzId="ds.demo" data-pz-entity-id="divider-upload" variant="tertiary" size="sm" icon={Upload}>Upload</Button>
          </div>
        </Cell>
      </div>
    </Stage>
  )
}

export function TimelineDemo() {
  return (
    <Stage label="Project activity, newest first">
      <Timeline
        label="Project activity"
        className="max-w-2xl"
        items={[
          { id: 't1', at: '2026-12-09T10:42', when: 'Today, 10:42', icon: Sparkles, tone: 'agent', text: 'Agent .0 drafted 3 hypotheses', badge: <PendingReview />, detail: 'From what Define says about after-hours calls.' },
          { id: 't2', at: '2026-12-09T09:15', when: 'Today, 09:15', icon: FileText, tone: 'primary', text: 'Kel Adeyemi added Clinic survey, March' },
          { id: 't3', at: '2026-12-08T16:30', when: 'Yesterday, 16:30', icon: CheckCircle2, tone: 'success', text: 'Clinics lose bookings after hours is now supported', badge: <VerdictBadge verdict="BUILD" /> },
          { id: 't4', at: '2026-12-08T11:05', when: 'Yesterday, 11:05', icon: UserPlus, text: 'Ama Osei joined the project as an editor' },
        ]}
      />
    </Stage>
  )
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug']
const pct = (v) => (Number.isFinite(v) ? `${v}%` : 'No value')

export function ChartDemo() {
  const [state, setState] = useState('loading')
  return (
    <div className="flex flex-col gap-4">
      <Stage label="One series: no legend, the title names it">
        <Chart pzId="ds.demo" title="Bookings per day" description="Harbourline Physio, first week of December" yLabel="Bookings"
          categories={['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']} series={[{ id: 'bookings', name: 'Bookings', values: [18, 22, 25, 21, 30, 12] }]} />
      </Stage>
      <Stage label="Two series: legend, and the highest value of each labelled">
        <Chart pzId="ds.demo" title="Bookings by channel" description="Harbourline Physio, January to June" yLabel="Bookings"
          categories={MONTHS.slice(0, 6)} series={[{ id: 'online', name: 'Online', values: [40, 46, 52, 61, 70, 78] }, { id: 'phone', name: 'Phone', values: [62, 58, 55, 50, 47, 44] }]} />
      </Stage>
      <Stage label="Lines: 2 px, a marker shape per series, names at the line ends">
        <Chart pzId="ds.demo" type="line" title="No-show rate by clinic" description="Share of bookings missed, January to August" yLabel="No-shows" format={pct}
          categories={MONTHS}
          series={[
            { id: 'harbourline', name: 'Harbourline', values: [12, 11, 10, 9, 9, 8, 7, 7] },
            { id: 'northgate', name: 'Northgate', values: [8, 9, 9, 10, 10, 11, 11, 12] },
            { id: 'riverside', name: 'Riverside', values: [15, 14, 14, 13, null, 12, 11, 10] },
          ]} />
      </Stage>
      <Stage label="Six series: the fifth and sixth fold into Other">
        <Chart pzId="ds.demo" title="New patients by referral source" description="All three clinics, by quarter" yLabel="Patients"
          categories={['Q1', 'Q2', 'Q3', 'Q4']}
          series={[
            { id: 'gp', name: 'Doctor referral', values: [42, 48, 51, 55] },
            { id: 'web', name: 'Website', values: [30, 36, 41, 47] },
            { id: 'friend', name: 'Friend', values: [22, 21, 25, 24] },
            { id: 'insurer', name: 'Insurer', values: [15, 17, 16, 19] },
            { id: 'walkin', name: 'Walk-in', values: [6, 5, 7, 6] },
            { id: 'event', name: 'Event', values: [3, 8, 2, 4] },
          ]} />
      </Stage>
      <Stage label="Loading, and empty with the way to fill it">
        <div className="mb-4">
          <Segmented pzId="ds.demo" label="Chart example: state" value={state} onChange={setState} options={[{ value: 'loading', label: 'Loading' }, { value: 'empty', label: 'Empty' }]} />
        </div>
        {state === 'loading'
          ? <Chart pzId="ds.demo" title="Bookings per day" categories={[]} series={[]} loading height={180} />
          : <Chart pzId="ds.demo" title="Bookings per day" categories={['Mon', 'Tue']} series={[{ id: 'b', name: 'Bookings', values: [null, null] }]}
              empty={<EmptyState title="No bookings data yet" action={<Button pzId="ds.demo" data-pz-entity-id="chart-empty-add" variant="secondary" size="inner" icon={Upload}>Add a booking export</Button>}>Add a CSV export from the booking system and the chart fills in.</EmptyState>} />}
      </Stage>
    </div>
  )
}

export function StepNumberDemo() {
  const steps = ['Save the project brief', 'Agree the first scope', 'Plan the build']
  return (
    <Stage label="Sizes md, lg and xl; the point is teal">
      <div className="flex flex-col gap-6">
        <div className="flex items-baseline gap-6"><StepNumber n={1} size="md" /><StepNumber n={2} size="lg" /><StepNumber n={3} size="xl" /></div>
        <ol className="flex max-w-md flex-col gap-3">
          {steps.map((t, i) => (
            <li key={t} className="flex items-center gap-4 rounded-md border border-line bg-page px-4 py-3">
              <StepNumber n={i + 1} size="xl" className="w-14" />
              <span className="text-body font-semibold text-primary">{t}</span>
            </li>
          ))}
        </ol>
      </div>
    </Stage>
  )
}
