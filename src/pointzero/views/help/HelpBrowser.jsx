// src/pointzero/views/help/HelpBrowser.jsx — Help, as a list you drill into
// (user, 2026-12-02: no expanding cards; Help lives in a tab of the Copilot
// window, and Show me walks you there with the cursor so you learn the way).
//
// One component for the Copilot window's Help tab and the /help page. All of
// it comes from the app guide (the manifest), the same source Copilot answers
// from. Start: search, then the controls on the page you are on, then topics.
// A topic opens as its own list with Back; nothing expands in place.

import { useEffect, useMemo, useState } from 'react'
import { PointIcon } from '../../design/components/Logo.jsx'
import { useLocation, useNavigate } from 'react-router-dom'
import { Crosshair, ChevronRight, ChevronLeft, Route, Sparkle, LayoutGrid, BookOpen, Scale, Keyboard, GraduationCap, Activity, Search } from 'lucide-react'
import Button from '../../design/components/Button.jsx'
import { TextField } from '../../design/components/Field.jsx'
import { manifest } from '../../manifest/index.js'
import { searchManifest } from '../../core/copilot/context.js'
import { NEVER } from '../../core/copilot/actions.js'
import { COMMANDS } from '../../core/copilot/engine.js'
import { keyLabel } from '../../core/copilot/shortcuts.js'
import { askCopilot, subscribeCopilotHost } from '../../core/copilot/host.js'
import { showMe, startTour } from '../copilot/guideStore.js'
import { saveItem } from '../../core/storage.js'
import { practiceSprint } from '../../core/practice.js'
import { WhatsNewList } from './WhatsNew.jsx'
import GuideHealth from './GuideHealth.jsx'

const PHASE_ORDER = ['Home', 'Define', 'Analyse', 'Decide', 'Build', 'Review', 'Settings']
const NEVER_LABEL = {
  compositeScore: 'Set or change the score', verdict: 'Set or change the verdict', verdictRationale: 'Rewrite the verdict\'s reason',
  stage5: 'Edit pillar scores', confirmEvidence: 'Confirm a source for you', disposition: 'Record your decision',
  enableResearch: 'Turn web research on', delete: 'Delete anything',
}

/** One thing in a list: its name, what it is for, and Show me when it is a control on screen. */
function Row({ id, title, children, showable = false }) {
  return (
    <li className="flex items-start gap-3 border-b border-line py-2.5 last:border-0" data-pz-entity="help" data-pz-entity-id={id}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-body font-medium text-title">{title}</span>
        {children && <span className="text-caption font-normal text-ink-soft">{children}</span>}
      </span>
      {showable && (
        <button type="button" data-pz-id="help.show-me" data-pz-entity-id={id} onClick={() => showMe(id)}
          className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-sm border border-copilot bg-page px-2 text-caption text-ink-soft transition-colors duration-150 hover:bg-copilot-tint">
          <Crosshair size={12} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />Show me
        </button>
      )}
    </li>
  )
}

/** A topic to open: a full-width row with a chevron. */
function TopicRow({ id, icon: Icon, title, note, onOpen }) {
  return (
    <li>
      <button type="button" data-pz-id="help.topic" data-pz-entity-id={id} onClick={onOpen}
        className="group flex w-full items-center gap-3 border-b border-line py-2.5 text-left transition-colors duration-150 hover:bg-subtle">
        <Icon size={16} strokeWidth={1.5} className="flex-shrink-0 text-primary" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-body font-medium text-title">{title}</span>
          {note && <span className="text-caption font-normal text-ink-soft">{note}</span>}
        </span>
        <ChevronRight size={16} strokeWidth={1.5} className="flex-shrink-0 text-ink transition-transform duration-200 ease-out-soft group-hover:translate-x-0.5" aria-hidden="true" />
      </button>
    </li>
  )
}

/** Creates a practice sprint and opens it (Copilot update §6.7). */
function PracticeStart() {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function start() {
    setBusy(true); setError(null)
    try { const p = practiceSprint(); await saveItem(p); navigate(`/sprints/${p.id}?phase=decide`) }
    catch (e) { setError(`${e?.message ?? e}. Check that the PointZero server is running.`); setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body text-ink">A finished project with sample data (community garden waiting lists), to try every phase and Agent .0 without touching your own work.</p>
      <Button pzId="help.practice.start" variant="secondary" size="sm" icon={GraduationCap} loading={busy} onClick={start} className="self-start">Start a practice project</Button>
      {error && <p className="text-caption font-normal text-ink-soft" role="alert">{error}</p>}
    </div>
  )
}

/** The page you are on, as the guide names it. */
function usePageId() {
  const { pathname, search } = useLocation()
  const [hostPhase, setHostPhase] = useState(null)
  useEffect(() => subscribeCopilotHost((h) => setHostPhase(h?.kind === 'sprint' ? h.phase ?? null : null)), [])
  if (pathname.startsWith('/sprints/')) return `page.sprint.${new URLSearchParams(search).get('phase') ?? hostPhase ?? 'define'}`
  return manifest.pages.find((p) => p.route === pathname)?.id ?? (pathname === '/' ? 'page.home' : null)
}

/** The controls that belong to a page, without the header, notifications and other parts every page shares. */
const controlsOn = (pageId) => manifest.components.filter((c) => (c.appearsOn ?? [])[0] === pageId && c.label && (c.appearsOn ?? []).length <= 2)

export default function HelpBrowser({ initialQuery = '' }) {
  const [q, setQ] = useState(initialQuery)
  const [stack, setStack] = useState([])          // the topics you opened, last on top
  const pageId = usePageId()
  const results = useMemo(() => (q.trim().length > 1 ? searchManifest(manifest, q, 12) : []), [q])
  const here = pageId ? controlsOn(pageId) : []
  const herePage = manifest.pages.find((p) => p.id === pageId)
  // Opens on the page you are on when it has help of its own, else on Topics.
  // Help opens on Topics (user, 2026-12-04); On this page is one click away.
  const [tab, setTab] = useState('topics')
  const open = (topic) => setStack((s) => [...s, topic])
  const back = () => setStack((s) => s.slice(0, -1))
  const top = stack.at(-1)
  const pages = useMemo(() => [...manifest.pages].sort((a, b) => PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase)), [])

  const TOPICS = [
    { id: 'tours', icon: Route, title: 'Tours', note: 'Step-by-step walk-throughs on the real controls' },
    { id: 'whats-new', icon: Sparkle, title: 'What\'s new', note: 'New in this release' },
    { id: 'pages', icon: LayoutGrid, title: 'Every page and control', note: `${manifest.pages.length} pages` },
    { id: 'glossary', icon: BookOpen, title: 'Glossary', note: 'Score, verdict, coverage and the other terms' },
    { id: 'rules', icon: Scale, title: 'Why PointZero behaves this way' },
    { id: 'copilot', icon: PointIcon, title: 'What Agent .0 can and cannot do', note: 'Actions, limits and commands' },
    { id: 'shortcuts', icon: Keyboard, title: 'Keyboard shortcuts', note: 'Press ? anywhere' },
    { id: 'practice', icon: GraduationCap, title: 'Practice project', note: 'Try everything on sample data' },
    { id: 'health', icon: Activity, title: 'Guide health', note: 'Where the help and the app disagree' },
  ]
  const titleOf = (t) => (t.id === 'page' ? manifest.pages.find((p) => p.id === t.page)?.title : TOPICS.find((x) => x.id === t.id)?.title)

  function body(t) {
    switch (t.id) {
      case 'tours': return <ul>{manifest.tours.map((x) => (
        <li key={x.id} className="flex items-center gap-3 border-b border-line py-2.5 last:border-0">
          <span className="flex flex-1 flex-col"><span className="text-body font-medium text-title">{x.title}</span><span className="text-caption font-normal text-ink-soft">{x.intro} ({x.steps.length} steps)</span></span>
          <Button pzId="help.tour.start" data-pz-entity-id={x.id} variant="secondary" size="sm" onClick={() => startTour(x.id)}>Start</Button>
        </li>))}</ul>
      case 'whats-new': return <WhatsNewList />
      case 'pages': return <ul>{pages.map((p) => <TopicRow key={p.id} id={p.id} icon={LayoutGrid} title={p.title} note={p.purpose} onOpen={() => open({ id: 'page', page: p.id })} />)}</ul>
      case 'page': {
        const p = manifest.pages.find((x) => x.id === t.page)
        return <><p className="text-body text-ink">{p?.purpose}</p><ul>{controlsOn(t.page).map((c) => <Row key={c.id} id={c.id} title={c.label} showable>{c.help}</Row>)}</ul></>
      }
      case 'glossary': return <ul>{manifest.concepts.map((c) => <Row key={c.id} id={c.id} title={c.term}>{c.definition}</Row>)}</ul>
      case 'rules': return <ul>{manifest.rules.map((r) => <Row key={r.id} id={r.id} title={r.title}>{r.explanation}</Row>)}</ul>
      case 'copilot': return (
        <div className="flex flex-col gap-3">
          <p className="text-body text-ink">Open Agent .0 from the header or with Ctrl+K (Cmd+K on a Mac). It drafts; you review and apply.</p>
          <h4 className="text-caption text-ink-soft">What it can do</h4>
          <ul>{manifest.actions.map((a) => <Row key={a.id} id={a.id} title={a.name}>{a.description}{a.reversible ? ' Can be undone.' : ''}</Row>)}</ul>
          <h4 className="text-caption text-ink-soft">What it never does</h4>
          <ul>{Object.entries(NEVER).map(([k, why]) => <Row key={k} id={`never.${k}`} title={NEVER_LABEL[k] ?? k}>{why}</Row>)}</ul>
          <h4 className="text-caption text-ink-soft">Commands</h4>
          <ul>{COMMANDS.map((c) => <Row key={c.cmd} id={c.cmd} title={c.cmd}>{c.hint}</Row>)}</ul>
        </div>
      )
      case 'shortcuts': return <ul>{manifest.shortcuts.map((k) => <Row key={k.id} id={k.id} title={`${keyLabel(k.keys)}: ${k.label}`}>{k.does}</Row>)}</ul>
      case 'practice': return <PracticeStart />
      case 'health': return <GuideHealth />
      default: return null
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* No visible label; a search glass in the box instead (user, 2026-12-03). */}
      <TextField pzId="help.search" aria-label="Search help" icon={Search} type="search" value={q} onChange={(e) => { setQ(e.target.value); setStack([]) }} placeholder="Search help, for example: verdict" />

      {q.trim().length > 1 ? (
        results.length ? (
          <section aria-label="Search results" className="pz-page">
            <ul>{results.map(({ entry: e }) => <Row key={e.id} id={e.id} showable={!!e.label} title={e.label ?? e.title ?? e.term}>{e.help ?? e.definition ?? e.explanation ?? e.purpose}</Row>)}</ul>
          </section>
        ) : (
          <p className="text-body text-ink">
            Nothing matches “{q}”.{' '}
            <button type="button" data-pz-id="help.ask-copilot" onClick={() => askCopilot(q)} className="text-primary underline underline-offset-2">Ask Agent .0</button>
          </p>
        )
      ) : top ? (
        <section key={stack.length} aria-label={titleOf(top)} className="pz-page flex flex-col gap-2">
          <button type="button" data-pz-id="help.back" onClick={back} className="inline-flex items-center gap-1 self-start text-caption text-primary hover:underline">
            <ChevronLeft size={14} strokeWidth={1.5} aria-hidden="true" />{stack.length > 1 ? titleOf(stack.at(-2)) : 'Help'}
          </button>
          <h3 className="text-h3 text-heading">{titleOf(top)}</h3>
          {body(top)}
        </section>
      ) : (
        // Two tabs (user, 2026-12-03): Topics, and the controls on this page.
        <div className="flex flex-col gap-3">
          <div role="tablist" aria-label="Help" className="flex border-b border-line">
            {[['topics', 'Topics'], ['here', 'On this page']].map(([k, label]) => (
              <button key={k} type="button" role="tab" id={`help-tab-${k}`} aria-selected={tab === k} aria-controls={`help-panel-${k}`}
                data-pz-id="help.tab" data-pz-entity-id={k} onClick={() => setTab(k)}
                className={`-mb-px inline-flex h-10 items-center border-b-2 px-3 text-body transition-[border-color,color] duration-200 ease-out-soft ${tab === k ? 'border-primary font-semibold text-ink' : 'border-transparent text-ink hover:border-ink-muted'}`}>
                {label}
              </button>
            ))}
          </div>
          {tab === 'here' ? (
            <section role="tabpanel" id="help-panel-here" aria-labelledby="help-tab-here" className="pz-page flex flex-col gap-1">
              {herePage && <p className="text-caption text-ink-soft">{herePage.title}</p>}
              {here.length
                ? <ul>{here.map((c) => <Row key={c.id} id={c.id} title={c.label} showable>{c.help}</Row>)}</ul>
                : (
                  <p className="text-body text-ink">
                    Nothing on this page has its own help yet.{' '}
                    <button type="button" data-pz-id="help.here.topics" onClick={() => setTab('topics')} className="text-primary underline underline-offset-2">Open Topics</button>
                    {' '}or search above.
                  </p>
                )}
            </section>
          ) : (
            <section role="tabpanel" id="help-panel-topics" aria-labelledby="help-tab-topics" className="pz-page flex flex-col gap-1">
              <ul>{TOPICS.map((t) => <TopicRow key={t.id} id={t.id} icon={t.icon} title={t.title} note={t.note} onOpen={() => open({ id: t.id })} />)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
