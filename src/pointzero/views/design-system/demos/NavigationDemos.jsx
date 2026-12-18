// src/pointzero/views/design-system/demos/NavigationDemos.jsx — examples for the Navigation group.
// Fake labels only. The app bar, left rail and footer are drawn as static
// replicas from library parts (the real ones need the app's state); menus,
// tabs, pagination, the phase stepper and the skip link are live.

import { useRef, useState } from 'react'
import {
  Search, CircleHelp, Settings as SettingsIcon, ShieldCheck, Cpu, Globe, Archive, Building2, Plug,
  Pencil, Copy, Trash2, FileDown, Share2, LogOut, Camera, Sparkles, Crosshair, MoreHorizontal, User,
  CheckCircle2, CircleDot, Lock, ArrowRight, ChevronRight, ChevronDown, Folder, FileText,
  LayoutGrid, Users, FlaskConical, Bold, Italic, AlignLeft, Image as ImageIcon, Table2,
} from 'lucide-react'
import Button from '../../../design/components/Button.jsx'
import { LogoLockup, LogoMark } from '../../../design/components/Logo.jsx'
import { MenuButton, MenuList, ContextMenu, ExpandableMenu } from '../../../design/components/Menu.jsx'
import { Tabs } from '../../../design/components/Tabs.jsx'
import { Pagination } from '../../../design/components/Pagination.jsx'
import { SkipLink } from '../../../design/components/SkipLink.jsx'
import { Stage, Cell } from '../Entry.jsx'

const NOTE = 'mt-3 text-caption font-normal text-ink-soft'

/* ── Navigation bar, Header ─────────────────────────────────────────────── */

export function HeaderPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="overflow-hidden rounded-md shadow-card">
        <div className="flex h-16 items-center gap-4 bg-bar px-4 pg-md:gap-6 pg-md:px-6">
          <LogoLockup height={28} tone="light" className="hidden shrink-0 pg-sm:block" />
          <LogoMark size={28} tone="light" className="shrink-0 pg-sm:hidden" />
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap pg-md:justify-center pg-md:gap-6">
            <span className="inline-flex h-16 items-center border-b-4 border-signal px-4 text-body font-semibold text-page">New project</span>
            <span className="inline-flex h-16 items-center border-b-4 border-transparent px-4 text-body text-page">Projects</span>
          </div>
          <span className="hidden h-10 w-52 shrink-0 items-center gap-2 rounded-xs bg-bar-control px-3 text-body text-page pg-lg:inline-flex">
            <Search size={16} strokeWidth={1.5} />Search projects
          </span>
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xs bg-bar-control text-page"><CircleHelp size={18} strokeWidth={1.5} /></span>
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xs bg-bar-control text-page pg-sm:inline-flex"><SettingsIcon size={18} strokeWidth={1.5} /></span>
          <span className="pz-copilot-button inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xs px-4 text-body font-medium text-page shadow-button">
            Ask<LogoMark size={20} tone="light" className="-ml-0.5" />
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-pill bg-primary text-caption font-semibold text-page">AM</span>
        </div>
      </div>
      <p className={NOTE}>A replica of the dark app bar: home logo, the two places (the open one underlined), search, Help, Settings, Ask .0 and your account. On a project page it folds to a 16 px strip that opens on hover or focus.</p>
    </Stage>
  )
}

/* ── Navigation menu, Sidebar ───────────────────────────────────────────── */

const RAIL = [
  { label: 'Leaves this computer', icon: ShieldCheck },
  { label: 'AI models', icon: Cpu, on: true },
  { label: 'Web research', icon: Globe },
  { label: 'MCP connector', icon: Plug },
  { label: 'Your company', icon: Building2 },
  { label: 'Backups', icon: Archive },
]

export function SidebarPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="grid gap-6 rounded-md bg-page p-5 shadow-card pg-sm:grid-cols-[15rem_minmax(0,1fr)]">
        <div>
          <p className="px-3 pb-2 text-caption text-ink-soft">On this page</p>
          <div className="flex flex-col gap-1">
            {RAIL.map(({ label, icon: Icon, on }) => (
              <span key={label} className={`flex items-center gap-2 rounded-sm px-3 py-2 text-body ${on ? 'bg-title font-semibold text-page' : 'text-ink'}`}>
                <Icon size={16} strokeWidth={1.5} className={on ? 'text-page' : 'text-ink-soft'} />{label}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3 pt-1">
          <span className="text-h4 text-heading">AI models</span>
          <span className="h-3 w-4/5 rounded-xs bg-subtle" />
          <span className="h-3 w-3/5 rounded-xs bg-subtle" />
          <span className="mt-2 h-24 rounded-card border border-line" />
        </div>
      </div>
      <p className={NOTE}>A replica of the Settings rail: the open section is a dark tint with a white icon, never a left rule. Hidden below 1024 px, where the sections follow one another.</p>
    </Stage>
  )
}

/* ── Menu, Submenu, Dropdown menu ───────────────────────────────────────── */

const SOURCES = [
  { value: 'client', label: 'From client', hint: 'In their files, or they told you' },
  { value: 'public', label: 'Public source', hint: 'A website or report you can cite' },
  { value: 'assumed', label: 'Assumed', hint: 'Your own belief, to check' },
]

export function MenuDemo() {
  const [last, setLast] = useState('Nothing yet')
  const [source, setSource] = useState('client')
  const actions = [
    { id: 'edit', label: 'Edit', icon: Pencil, onSelect: () => setLast('Edit') },
    { id: 'copy', label: 'Make a copy', icon: Copy, onSelect: () => setLast('Make a copy') },
    {
      id: 'export', label: 'Export', icon: FileDown, items: [
        { id: 'export-pdf', label: 'PDF', onSelect: () => setLast('Export: PDF') },
        { id: 'export-pptx', label: 'Slides (PPTX)', onSelect: () => setLast('Export: Slides') },
        { id: 'export-md', label: 'Markdown', disabled: 'Draft the PRD first', onSelect: () => {} },
      ],
    },
    { id: 'share', label: 'Share with the team', icon: Share2, disabled: 'Add a team member in Settings first' },
    { separator: true },
    { id: 'delete', label: 'Delete', icon: Trash2, onSelect: () => setLast('Delete') },
  ]
  const sources = SOURCES.map((s) => ({ id: s.value, label: s.label, hint: s.hint, kind: 'radio', checked: s.value === source, onSelect: () => setSource(s.value) }))
  const account = [
    { group: 'Avery Moss', items: [
      { id: 'photo', label: 'Add a photo', icon: Camera, onSelect: () => setLast('Add a photo') },
      { id: 'settings', label: 'Settings', icon: SettingsIcon, onSelect: () => setLast('Settings') },
    ] },
    { group: 'Session', items: [{ id: 'signout', label: 'Sign out', icon: LogOut, onSelect: () => setLast('Sign out') }] },
  ]
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: open each one, by pointer or keyboard">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
          <Cell caption="Actions, a submenu and disabled items"><MenuButton pzId="ds.demo" label="Project actions" items={actions} icon={MoreHorizontal} /></Cell>
          <Cell caption="One choice (radio items), as the source picker"><MenuButton pzId="ds.demo" label={`Source: ${SOURCES.find((s) => s.value === source).label}`} menuLabel="Where this came from" items={sources} size="sm" /></Cell>
          <Cell caption="Icon only, with groups"><MenuButton pzId="ds.demo" label="Account menu" items={account} icon={User} iconOnly align="start" /></Cell>
          <Cell caption="Disabled trigger"><MenuButton pzId="ds.demo" label="Run" items={[]} disabled /></Cell>
        </div>
        <p className="mt-5 text-caption font-normal text-ink-soft" aria-live="polite">Last choice: {last}.</p>
      </Stage>
      <Stage label="States of the items">
        <div inert aria-hidden="true" className="flex flex-wrap items-start gap-8">
          <MenuList pzId="ds.demo" label="Item states" focus={null} items={[
            { id: 's-default', label: 'Default', icon: Pencil },
            { id: 's-hover', label: 'Hover', icon: Copy, forceState: 'hover' },
            { id: 's-focus', label: 'Focus visible', icon: FileDown, forceState: 'focus' },
            { id: 's-sub', label: 'Has a submenu', icon: Share2, items: [] },
            { id: 's-off', label: 'Disabled', icon: Trash2, disabled: 'Says why, under the label' },
            { separator: true },
            { id: 's-checked', label: 'Checked', kind: 'radio', checked: true },
            { id: 's-unchecked', label: 'Not checked', kind: 'radio', checked: false },
          ]} />
        </div>
      </Stage>
    </div>
  )
}

/* ── Contextual menu ────────────────────────────────────────────────────── */

export function ContextMenuDemo() {
  const target = useRef(null)
  const [at, setAt] = useState(null)
  const [last, setLast] = useState('Nothing yet')
  const items = [
    { group: '.0', items: [
      { id: 'explain', label: 'Explain this', icon: Sparkles, shortcut: 'E', onSelect: () => setLast('Explain this') },
      { id: 'show', label: 'Show me where it is used', icon: Crosshair, onSelect: () => setLast('Show me') },
    ] },
    { group: 'This card', items: [
      { id: 'edit', label: 'Edit', icon: Pencil, onSelect: () => setLast('Edit') },
      { id: 'copy', label: 'Copy the text', icon: Copy, onSelect: () => setLast('Copy the text') },
      { id: 'delete', label: 'Delete', icon: Trash2, disabled: 'Locked while the analysis runs' },
    ] },
  ]
  const openAtElement = () => {
    const r = target.current?.getBoundingClientRect()
    if (r) setAt({ x: r.left + 16, y: r.top + 16 })
  }
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: right-click the card, or focus it and press Shift+F10 or the Menu key">
        <div
          ref={target}
          tabIndex={0}
          role="group"
          aria-label="Example card: Clinics lose bookings after hours. Has a menu: Shift+F10"
          data-pz-id="ds.demo"
          data-pz-entity-id="context-target"
          onContextMenu={(e) => { e.preventDefault(); setAt({ x: e.clientX, y: e.clientY }) }}
          onKeyDown={(e) => { if ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu') { e.preventDefault(); openAtElement() } }}
          className="flex max-w-md cursor-context-menu flex-col gap-1 rounded-card border border-line bg-page p-4 shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span className="text-overline text-ink-soft">Hypothesis</span>
          <span className="text-body font-semibold text-heading">Clinics lose bookings after hours</span>
          <span className="text-caption font-normal text-ink-soft">4 sources, 72% confidence</span>
        </div>
        <ContextMenu pzId="ds.demo" open={Boolean(at)} x={at?.x} y={at?.y} label="Card menu" items={items} returnTo={target} onClose={() => setAt(null)} />
        <p className="mt-4 text-caption font-normal text-ink-soft" aria-live="polite">Last choice: {last}.</p>
      </Stage>
      <Stage label="Open, as drawn">
        <div inert aria-hidden="true">
          <MenuList pzId="ds.demo" look="dark" label="Card menu, picture" focus={null} items={[
            { group: '.0', items: [
              { id: 'p-explain', label: 'Explain this', icon: Sparkles, shortcut: 'E' },
              { id: 'p-show', label: 'Show me where it is used', icon: Crosshair, forceState: 'hover' },
            ] },
            { group: 'This card', items: [
              { id: 'p-edit', label: 'Edit', icon: Pencil, forceState: 'focus' },
              { id: 'p-delete', label: 'Delete', icon: Trash2, disabled: 'Locked while the analysis runs' },
            ] },
          ]} />
        </div>
        <p className={NOTE}>Second item hovered, third focused, the last disabled with its reason.</p>
      </Stage>
    </div>
  )
}

/* ── Expandable menu ────────────────────────────────────────────────────── */

const HELP_SECTIONS = [
  { id: 'start', label: 'Getting started', icon: LayoutGrid, items: [{ id: 'first', label: 'Your first project' }, { id: 'paths', label: 'Choosing a path' }] },
  { id: 'research', label: 'Research', icon: FlaskConical, items: [{ id: 'interviews', label: 'Running interviews' }, { id: 'sources', label: 'Confirming a source' }, { id: 'registry', label: 'The Information registry' }] },
  { id: 'team', label: 'Working as a team', icon: Users, items: [{ id: 'invite', label: 'Adding a team member' }, { id: 'review', label: 'Reviewing drafts' }] },
]

export function ExpandableMenuDemo() {
  const [current, setCurrent] = useState('sources')
  const page = HELP_SECTIONS.flatMap((s) => s.items).find((i) => i.id === current)
  return (
    <Stage>
      <div className="grid gap-6 pg-sm:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="rounded-md bg-page p-2 shadow-card">
          <ExpandableMenu pzId="ds.demo" label="Help topics, example" sections={HELP_SECTIONS} current={current} onSelect={setCurrent} defaultOpen={['research']} />
        </div>
        <p className="text-body text-ink" aria-live="polite">Open page: <span className="font-semibold">{page?.label}</span>. Open and close the sections; the open page stays marked.</p>
      </div>
    </Stage>
  )
}

/* ── Menu bar, Megamenu, Pie menu, Ribbon (pictures) ────────────────────── */

const PIE = ['Edit', 'Copy', 'Share', 'Delete', 'Pin', 'Move']

export function MenuBarPictures() {
  return (
    <Stage>
      <div aria-hidden="true" className="grid gap-8 pg-md:grid-cols-2">
        <Cell caption="Menu bar: a row of menus, as in desktop apps">
          <div className="relative h-44 w-full max-w-sm rounded-md bg-page shadow-card">
            <div className="flex gap-1 border-b border-line px-2 py-1 text-caption text-ink">
              {['File', 'Edit', 'View', 'Help'].map((m) => <span key={m} className={`px-2 py-1 ${m === 'Edit' ? 'bg-subtle font-semibold' : ''}`}>{m}</span>)}
            </div>
            <div className="absolute left-12 top-9 flex w-40 flex-col rounded-md border border-line bg-page p-1 text-caption text-ink shadow-raised">
              {['Undo', 'Redo', 'Cut', 'Copy', 'Paste'].map((m) => <span key={m} className="px-2 py-1">{m}</span>)}
            </div>
          </div>
        </Cell>
        <Cell caption="Megamenu: one item opens a wide panel of grouped links">
          <div className="h-44 w-full max-w-sm overflow-hidden rounded-md bg-page shadow-card">
            <div className="flex gap-4 border-b border-line px-3 py-2 text-caption text-ink">
              <span className="font-semibold text-primary">Products</span><span>Pricing</span><span>About</span>
            </div>
            <div className="grid grid-cols-3 gap-3 p-3 text-caption text-ink">
              {[['Plan', 'Brief', 'Path', 'Scope'], ['Learn', 'Interviews', 'Surveys', 'Desk'], ['Decide', 'Score', 'Verdict', 'Report']].map(([h, ...l]) => (
                <div key={h} className="flex flex-col gap-1"><span className="font-semibold text-heading">{h}</span>{l.map((x) => <span key={x}>{x}</span>)}</div>
              ))}
            </div>
          </div>
        </Cell>
        <Cell caption="Pie menu: choices in a ring around the pointer">
          <div className="relative h-44 w-44 rounded-pill border border-line bg-page shadow-card">
            <span className="absolute left-1/2 top-1/2 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-subtle" />
            {PIE.map((p, i) => {
              const a = (i / PIE.length) * 2 * Math.PI - Math.PI / 2
              return <span key={p} className="absolute -translate-x-1/2 -translate-y-1/2 text-caption text-ink" style={{ left: `${50 + 36 * Math.cos(a)}%`, top: `${50 + 36 * Math.sin(a)}%` }}>{p}</span>
            })}
          </div>
        </Cell>
        <Cell caption="Ribbon: tabs of grouped tools, as in office apps">
          <div className="w-full max-w-sm rounded-md bg-page shadow-card">
            <div className="flex gap-3 border-b border-line px-3 pt-2 text-caption text-ink">
              <span className="border-b-2 border-primary pb-1 font-semibold">Home</span><span className="pb-1">Insert</span><span className="pb-1">Layout</span>
            </div>
            <div className="flex divide-x divide-line p-2">
              {[['Text', [Bold, Italic, AlignLeft]], ['Insert', [ImageIcon, Table2]]].map(([g, icons]) => (
                <div key={g} className="flex flex-col items-center gap-1 px-3">
                  <span className="flex gap-1 text-ink">{icons.map((I, k) => <span key={k} className="inline-flex h-8 w-8 items-center justify-center bg-subtle"><I size={16} strokeWidth={1.5} /></span>)}</span>
                  <span className="text-caption text-ink-soft">{g}</span>
                </div>
              ))}
            </div>
          </div>
        </Cell>
      </div>
    </Stage>
  )
}

/* ── Tab bar with sub-tabs ──────────────────────────────────────────────── */

const SECTIONS = [
  { id: 'business', label: 'Business', sub: [{ id: 'overview', label: 'Overview' }, { id: 'competitors', label: 'Competitors', count: 4 }, { id: 'pricing', label: 'Pricing' }] },
  { id: 'users', label: 'Users', sub: [{ id: 'personas', label: 'Personas', count: 3 }, { id: 'journeys', label: 'Journeys' }] },
  { id: 'research', label: 'Research', count: 6 },
  { id: 'exports', label: 'Exports', disabled: true, note: 'Locked until a verdict is recorded' },
]
const TEXT = {
  overview: 'What the clinic sells, to whom, and how it earns.',
  competitors: 'Four booking tools the clinics already pay for.',
  pricing: 'What a clinic with 5 staff pays each month today.',
  personas: 'The owner, the front desk and the returning patient.',
  journeys: 'From a missed call to a booked session.',
  research: 'Six sources: three interviews, two reports and one survey.',
}

export function TabsDemo() {
  const [tab, setTab] = useState('business')
  const [subs, setSubs] = useState({ business: 'overview', users: 'personas' })
  const [said, setSaid] = useState('')
  const subId = subs[tab] ?? null
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: arrow keys move and select">
        <Tabs pzId="ds.demo" label="Project sections, example" tabs={SECTIONS} value={tab} onChange={(t) => { setTab(t); setSaid('') }}
          subValue={subId} onSubChange={(s) => setSubs((o) => ({ ...o, [tab]: s }))}
          onBlocked={() => setSaid('Exports is locked until a verdict is recorded. Record it in Decide.')}>
          <p className="text-body text-ink">{TEXT[subId ?? tab]}</p>
        </Tabs>
        <p className="mt-3 text-caption font-normal text-ink-soft" aria-live="polite">{said}</p>
      </Stage>
      <Stage label="States">
        <div inert aria-hidden="true">
          <Tabs pzId="ds.demo" label="Tab states" value="selected" onChange={() => {}} onSubChange={() => {}} panelClassName="hidden" tabs={[
            { id: 'selected', label: 'Selected', sub: [{ id: 'sub-selected', label: 'Selected' }, { id: 'sub-hover', label: 'Hover', forceState: 'hover' }, { id: 'sub-focus', label: 'Focus visible', forceState: 'focus' }, { id: 'sub-off', label: 'Disabled', disabled: true }] },
            { id: 'hover', label: 'Hover', forceState: 'hover' },
            { id: 'focus', label: 'Focus visible', forceState: 'focus' },
            { id: 'count', label: 'With a count', count: 12 },
            { id: 'off', label: 'Disabled', disabled: true },
          ]} />
        </div>
        <p className={NOTE}>Top row: the tabs. Second row: the selected tab's sub-tabs (one level only).</p>
      </Stage>
    </div>
  )
}

/* ── Breadcrumbs (picture) ──────────────────────────────────────────────── */

export function BreadcrumbsPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex flex-wrap items-center gap-1.5 text-body">
        <span className="font-semibold text-primary underline underline-offset-4">Projects</span>
        <ChevronRight size={16} strokeWidth={1.5} className="text-ink-soft" />
        <span className="font-semibold text-primary underline underline-offset-4">Bayside Physio</span>
        <ChevronRight size={16} strokeWidth={1.5} className="text-ink-soft" />
        <span className="text-ink">Decide</span>
      </div>
      <p className={NOTE}>Each level is a link except the last, the page you are on. PointZero is two levels deep, so the project header has a single Projects link instead.</p>
    </Stage>
  )
}

/* ── Pagination ─────────────────────────────────────────────────────────── */

const ROWS = Array.from({ length: 87 }, (_, i) => `Source ${i + 1}: ${['Interview notes', 'Market report', 'Survey answers', 'Clinic website'][i % 4]}`)

export function PaginationDemo() {
  const [page, setPage] = useState(3)
  const [size, setSize] = useState(10)
  const [long, setLong] = useState(10)
  const pages = Math.ceil(ROWS.length / size)
  const shown = ROWS.slice((page - 1) * size, page * size)
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live, with a page size">
        <ul className="mb-4 flex flex-col divide-y divide-line rounded-md border border-line bg-page">
          {shown.slice(0, 4).map((r) => <li key={r} className="px-4 py-2 text-body text-ink">{r}</li>)}
          {shown.length > 4 && <li className="px-4 py-2 text-caption font-normal text-ink-soft">and {shown.length - 4} more on this page</li>}
        </ul>
        <Pagination pzId="ds.demo" label="Sources pages" page={Math.min(page, pages)} pageCount={pages} onPage={setPage} total={ROWS.length} pageSize={size} pageSizes={[10, 25, 50]}
          onPageSize={(n) => { setSize(n); setPage(1) }} itemLabel="sources" />
      </Stage>
      <Stage label="Long, with gaps; first and last page">
        <div className="flex flex-col gap-6">
          <Cell caption="Long: both ends, and the current page with one either side"><Pagination pzId="ds.demo" label="Long example pages" page={long} pageCount={24} onPage={setLong} /></Cell>
          <div inert aria-hidden="true" className="flex flex-col gap-6">
            <Cell caption="First page: Previous is disabled"><Pagination pzId="ds.demo" label="First page example" page={1} pageCount={5} onPage={() => {}} /></Cell>
            <Cell caption="Last page: Next is disabled"><Pagination pzId="ds.demo" label="Last page example" page={5} pageCount={5} onPage={() => {}} /></Cell>
          </div>
        </div>
      </Stage>
    </div>
  )
}

/* ── Phase stepper ──────────────────────────────────────────────────────── */

const PHASES = [
  { id: 'define', label: 'Problem definition', icon: CheckCircle2, note: 'Done' },
  { id: 'analyse', label: 'Analyse', icon: CheckCircle2, note: 'Done' },
  { id: 'decide', label: 'Decide', icon: CircleDot, note: 'In progress: 2 answers left' },
  { id: 'build', label: 'Build', icon: Lock, disabled: true, note: 'Locked: waits for a verdict in Decide' },
]
const PHASE_TEXT = {
  define: 'The problem, who has it and what is known about it.',
  analyse: 'The four pillars, scored from the evidence.',
  decide: 'Answer the last two questions, then record your verdict.',
}

export function PhaseStepperDemo() {
  const [phase, setPhase] = useState('decide')
  const [said, setSaid] = useState('')
  const i = PHASES.findIndex((p) => p.id === phase)
  const next = PHASES[i + 1]
  return (
    <Stage label="Live replica: the phases as tabs, the next step at the end of the phase">
      <Tabs pzId="ds.demo" label="Project phases, example" tabs={PHASES} value={phase} stretch onChange={(p) => { setPhase(p); setSaid('') }}
        onBlocked={() => { setPhase('decide'); setSaid('Build is locked: it waits for a verdict in Decide. Opened Decide, the open step before it.') }}>
        <div className="flex flex-col items-start gap-4">
          <p className="text-body text-ink">{PHASE_TEXT[phase]}</p>
          {next && !next.disabled && <Button pzId="ds.demo" data-pz-entity-id="phase-next" variant="primary" size="inner" iconRight={ArrowRight} onClick={() => setPhase(next.id)}>Go to {next.label}</Button>}
          {next?.disabled && <Button pzId="ds.demo" data-pz-entity-id="phase-verdict" variant="dark" size="inner" onClick={() => setSaid('Verdict recorded in this example. In the app, Build opens next.')}>Record your verdict</Button>}
        </div>
      </Tabs>
      <p className="mt-3 text-caption font-normal text-ink-soft" aria-live="polite">{said}</p>
    </Stage>
  )
}

/* ── Tree view (picture) ────────────────────────────────────────────────── */

const TREE = [
  { d: 0, label: 'Bayside Physio', open: true, folder: true },
  { d: 1, label: 'Interviews', open: true, folder: true },
  { d: 2, label: 'Owner, 12 March' },
  { d: 2, label: 'Front desk, 14 March', on: true },
  { d: 1, label: 'Reports', folder: true },
  { d: 1, label: 'Survey answers' },
]

export function TreeViewPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="flex max-w-xs flex-col gap-0.5 rounded-md bg-page p-2 shadow-card">
        {TREE.map((n) => {
          const Icon = n.folder ? Folder : FileText
          const Twist = n.open ? ChevronDown : ChevronRight
          return (
            <span key={n.label} className={`flex items-center gap-1.5 rounded-sm py-1.5 pr-2 text-caption ${n.on ? 'bg-primary-tint font-semibold text-heading' : 'text-ink'}`} style={{ paddingLeft: `${0.5 + n.d * 1.25}rem` }}>
              {n.folder ? <Twist size={16} strokeWidth={1.5} className="text-ink-soft" /> : <span className="w-4" />}
              <Icon size={16} strokeWidth={1.5} className="text-ink-soft" />{n.label}
            </span>
          )
        })}
      </div>
      <p className={NOTE}>Nested items that open and close. PointZero groups sources in flat lists with headings instead.</p>
    </Stage>
  )
}

/* ── Skip link ──────────────────────────────────────────────────────────── */

export function SkipLinkDemo() {
  return (
    <div className="flex flex-col gap-4">
      <Stage label="Live: press Tab into this example" className="relative">
        <SkipLink pzId="ds.demo" data-pz-entity-id="skip-link" target="ds-skip-target">Skip to the example content</SkipLink>
        <div className="flex flex-col gap-3 pt-8">
          <p className="text-caption font-normal text-ink-soft">The link is the first stop and shows only when it has focus. Enter moves focus to the box below.</p>
          <div id="ds-skip-target" tabIndex={-1} className="rounded-md border border-line bg-page p-4 text-body text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            Example content. Focus lands here, so the next Tab continues from this point.
          </div>
        </div>
      </Stage>
      <Stage label="Focused, as drawn">
        <span aria-hidden="true" className="inline-flex rounded-sm bg-page px-3 py-2 font-semibold text-primary shadow-pop outline-2 outline-offset-2 outline-focus">Skip to content</span>
      </Stage>
    </div>
  )
}

/* ── Footer ─────────────────────────────────────────────────────────────── */

export function FooterPicture() {
  return (
    <Stage>
      <div aria-hidden="true" className="overflow-hidden rounded-md border border-line bg-subtle text-ink">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6 py-2.5 text-caption font-normal">
          <span className="inline-flex items-center gap-4">
            <LogoLockup height={24} brightDot />
            <span className="h-4 w-px bg-ink-muted" />
            <span className="text-body font-semibold text-ink">Start from zero. Leave with a plan.</span>
          </span>
          <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>Projects and settings stay on this computer.</span>
            <span>App guide <span className="pz-code">5.0.0</span></span>
          </span>
        </div>
      </div>
      <p className={NOTE}>A replica of the footer on every page: stuck to the bottom of the window, inside the page column so it never covers the .0 panel. No links; it says where your work lives.</p>
    </Stage>
  )
}
