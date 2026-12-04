// src/pointzero/PointZeroApp.jsx
//
// The app shell: a header, the routes, and a toast host.
//
//   /                          the composer: start a sprint (home)
//   /ideas                     every sprint, with filters, and Scout's suggestions
//   /sprints/:id               one sprint: Define, Analyse, Decide, Build (?phase=)
//   /sprints/:id/print/:type   printable sprint, user-test and PRD views
//   /settings                  the model and web research
//   /help                      the Help center, from the manifest
//   /review                    everything waiting for your review, by sprint
//   /compare?ids=a,b           sprints side by side
//   anything else              NotFound (the server also answers it with 404)

import { WhatsNewBanner } from './views/help/WhatsNew.jsx'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Routes, Route, NavLink, Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { toTop, focusQuietly, announce } from './ui/arrival.js'
import { loadItems } from './core/storage.js'
import { pendingCount } from './core/review.js'
import { waitingFor, onProposals } from './core/claudeReview.js'
import { subscribeDoIt } from './views/copilot/doitStore.js'
import ToastContainer from './ui/ToastContainer.jsx'
import ReviewRepository from './views/review/ReviewRepository.jsx'
import { openReview, useReviewHub } from './views/review/reviewHubStore.js'
import { initModelSelection } from './lib/llm/modelSelector.js'
import { syncModelSetting } from './core/modelSetting.js'
import { refreshHealth } from './lib/llm/health.js'
import HealthBanner from './views/settings/HealthBanner.jsx'
import GlobalSearch from './ui/GlobalSearch.jsx'
import CopilotPanel from './views/copilot/CopilotPanel.jsx'
import GuideLayer from './views/copilot/GuideLayer.jsx'
import ControlLayer from './views/copilot/ControlLayer.jsx'
import { togglePanel, toggleHelp } from './core/copilot/host.js'
import { CircleHelp, Settings as SettingsIcon } from 'lucide-react'
import NotFound from './NotFound.jsx'
import { initStudy, copilotHidden, helpHidden } from './core/study.js'
import { useSession } from './core/session.js'
import SignInView from './views/auth/SignInView.jsx'
import UserMenu from './views/auth/UserMenu.jsx'

// Study mode for usability sessions (?study=copilot-off | unassisted | off), read once at start.
initStudy()
import { LogoLockup, LogoMark } from './design/components/Logo.jsx'
import Splash from './design/components/Splash.jsx'
import AppFooter from './ui/AppFooter.jsx'
import { Skeleton } from './design/components/Misc.jsx'

// Each page is its own chunk, loaded when first visited; hovering or focusing
// a navigation link starts the download early, so the page is usually ready
// by the time you click.
const PAGES = {
  home: () => import('./views/home/HomeView.jsx'),
  ideas: () => import('./views/ideas/IdeasView.jsx'),
  settings: () => import('./views/settings/SettingsView.jsx'),
  help: () => import('./views/help/HelpView.jsx'),
  review: () => import('./views/review/ReviewIndex.jsx'),
}
const preload = (page) => () => { PAGES[page]().catch(() => {}) }
const HomeView    = lazy(PAGES.home)
const IdeasView   = lazy(PAGES.ideas)
const SprintWorkspace = lazy(() => import('./views/sprint/SprintWorkspace.jsx'))
const SprintPrint = lazy(() => import('./views/SprintPrint.jsx'))
const SettingsView = lazy(PAGES.settings)
const HelpView = lazy(PAGES.help)
const ReviewIndex = lazy(PAGES.review)
const CompareView = lazy(() => import('./views/compare/CompareView.jsx'))

/** How many items wait for review across sprints (the header badge, UA-9). Re-read on every page change and when a run ends. */
function useReviewCount() {
  const { pathname, search } = useLocation()
  const [n, setN] = useState(0)
  const [ended, setEnded] = useState(0)
  useEffect(() => subscribeDoIt((d) => { if (d.showSummary) setEnded((x) => x + 1) }), [])
  // Claude's proposals count too, and change while you watch (core/claudeReview.js).
  useEffect(() => onProposals(() => setEnded((x) => x + 1)), [])
  useEffect(() => {
    let live = true
    loadItems().then((items) => { if (live) setN(items.reduce((a, it) => a + pendingCount(it) + waitingFor(it.id).length, 0)) }).catch(() => {})
    return () => { live = false }
  }, [pathname, search, ended])
  return n
}

/** Help and Settings on the dark bar: quiet until hovered; Settings underlined while open. */
const barButton = ({ isActive }) =>
  `inline-flex h-9 items-center rounded-md border text-body text-page transition-[border-color,color] duration-200 ease-out-soft ${isActive ? 'border-focus' : 'border-transparent hover:border-ink-muted'}`

const navClass = ({ isActive }) =>
  `inline-flex h-14 items-center border-b-4 px-1 text-body text-page transition-[border-color,color] duration-200 ease-out-soft ${isActive ? 'border-focus font-semibold' : 'border-transparent hover:border-ink-muted'}`

function Header() {
  const review = useReviewCount()
  const reviewHub = useReviewHub()
  return (
    <header className="sticky top-0 z-30 bg-ink">
      <div className="flex h-14 w-full items-center gap-4 px-4 md:gap-8 md:px-10">
        <Link to="/" data-pz-id="shell.home" className="flex flex-shrink-0 items-center" aria-label="PointZero home">
          <LogoLockup height={32} tone="light" className="hidden sm:block" />
          <LogoMark size={28} tone="light" className="sm:hidden" />
        </Link>
        {/* On a narrow screen the links scroll sideways instead of wrapping. */}
        <nav aria-label="Primary" className="flex min-w-0 items-center gap-5 overflow-x-auto whitespace-nowrap [scrollbar-width:none] md:gap-6">
          <NavLink to="/" end data-pz-id="shell.nav.new" className={navClass} onMouseEnter={preload('home')} onFocus={preload('home')}>New project</NavLink>
          <NavLink to="/ideas" data-pz-id="shell.nav.ideas" className={navClass} onMouseEnter={preload('ideas')} onFocus={preload('ideas')}>Projects</NavLink>
          {/* Review opens the one Review modal, every project (user, 2026-12-04). */}
          <button type="button" data-pz-id="shell.nav.review" className={navClass({ isActive: reviewHub.open && !reviewHub.projectId })} onClick={() => openReview()} aria-label={review ? `Review, ${review} waiting` : 'Review'}>
            Review{review > 0 && <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-pill border border-copilot bg-copilot-tint px-1.5 text-caption tabular-nums text-ink-soft">{review}</span>}
          </button>
        </nav>
        {/* Search your projects and Help (user, 2026-12-03); from a tablet up. */}
        <div className="hidden min-w-0 flex-1 justify-center md:flex">
          <GlobalSearch />
        </div>
        {/* Help and Settings sit beside Copilot (user, 2026-12-02): Help opens
            the Agent .0 window on its Help tab; Settings is an icon. */}
        <div className="ml-auto flex flex-shrink-0 items-center gap-1">
          <button type="button" data-pz-id="shell.help" onClick={toggleHelp} title="Help: search, and Show me on any control"
            className={`${barButton({ isActive: false })} gap-1.5 px-2.5`}>
            <CircleHelp size={18} strokeWidth={1.5} aria-hidden="true" /><span className="hidden sm:inline">Help</span>
          </button>
          <NavLink to="/settings" data-pz-id="shell.settings" aria-label="Settings" title="Settings" className={(a) => `${barButton(a)} w-9 justify-center`} onMouseEnter={preload('settings')} onFocus={preload('settings')}>
            <SettingsIcon size={18} strokeWidth={1.5} aria-hidden="true" />
          </NavLink>
        </div>
        <button
          type="button"
          data-pz-id="shell.copilot"
          onClick={togglePanel}
          aria-keyshortcuts="Control+K Meta+K"
          title="Ask Agent .0 (Ctrl+K or Cmd+K)"
          className="pz-copilot-button group inline-flex h-9 flex-shrink-0 items-center gap-1.5 rounded-md px-3 text-body font-medium text-page shadow-button hover:shadow-raised active:translate-y-px"
        >
          {/* "Agent" and then the .0 mark, read together as Agent 0 (user, 2026-12-04). */}
          {/* "Ask Agent .0" (user, 2026-12-04). */}
          <span aria-hidden="true">Ask Agent</span>
          <LogoMark size={20} tone="light" className="-ml-0.5 transition-transform duration-300 ease-out-soft group-hover:scale-110" />
          <span className="sr-only">Ask Agent .0</span>
          <kbd className="hidden text-caption font-normal sm:inline">Ctrl K</kbd>
        </button>
        {/* You, at the end of the bar: your account and Sign out (user, 2026-12-04). */}
        <UserMenu />
      </div>
    </header>
  )
}

/** The start page; a sample (?sample=…, for Show me) starts it afresh. */
function HomeRoute() {
  const [params] = useSearchParams()
  return <HomeView key={params.get('sample') ?? 'new'} />
}

/** Each page settles in when you arrive on it (base.css .pz-page); a phase change inside a sprint does not replay it.
 *  Arriving on a new page starts at its top, with focus on its heading (usability test, 2026-12-03);
 *  Back keeps the browser's own scroll position. */
function PageMotion({ children }) {
  const { pathname } = useLocation()
  const how = useNavigationType()
  const howRef = useRef(how)
  useEffect(() => { howRef.current = how })
  const seen = useRef(pathname)
  // Only a new path is an arrival: a page that then rewrites its own query
  // (a project adds ?phase=) must not cancel the wait for its heading.
  useEffect(() => {
    if (seen.current === pathname) return undefined
    seen.current = pathname
    if (howRef.current === 'POP') return undefined
    toTop()
    // The page may still be loading (lazy views, the project from the server): wait for its heading.
    let tries = 0
    const wait = setInterval(() => {
      const h = document.querySelector('#main h1')
      if (!h && ++tries < 60) return
      clearInterval(wait)
      if (h) { focusQuietly(h); announce(h.textContent) }
    }, 50)
    return () => clearInterval(wait)
  }, [pathname])
  return <div key={pathname} className="pz-page">{children}</div>
}

function Loading() {
  return (
    <div className="flex w-full flex-col gap-3 px-10 py-10" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-4 pt-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-48 rounded-md" />)}
      </div>
    </div>
  )
}

export default function PointZeroApp() {
  // Pick the best installed Ollama model, then check that it answers (FR-16).
  // The check loads the model, so the first real call is fast too.
  // Then one model for browser and server (F-2): research, covers and Scout use it too.
  useEffect(() => { initModelSelection().then(syncModelSetting, () => {}).finally(() => refreshHealth()) }, [])
  const session = useSession()

  // The demo single sign-on comes first (user, 2026-12-04); signing out returns here.
  if (!session) return (<><SignInView /><ToastContainer /></>)

  return (
    <div className="flex min-h-screen items-start bg-canvas text-ink">
      {/* Copilot is a panel beside the page (PRD §9.2): opening it narrows
          the page instead of covering it, and it runs the full height of the
          screen, beside the navigation too (user, 2026-12-03). Below 1024 px
          it becomes a drawer over the page (PRD §7.8). */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
      <a href="#main" data-pz-id="shell.skip" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-page focus:px-3 focus:py-2 focus:text-primary">
        Skip to content
      </a>
      <Header />
      <HealthBanner />
      {!helpHidden() && <WhatsNewBanner />}
      <main id="main" className="flex min-h-[calc(100dvh-3rem)] min-w-0 flex-1 flex-col">
        <div className="flex-1">
        <PageMotion>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<HomeRoute />} />
            <Route path="/ideas" element={<IdeasView />} />
            <Route path="/sprints/:id" element={<SprintWorkspace />} />
            <Route path="/sprints/:id/print/sprint" element={<SprintPrint type="sprint" />} />
            <Route path="/sprints/:id/print/user-test" element={<SprintPrint type="user-test" />} />
            <Route path="/sprints/:id/print/prd" element={<SprintPrint type="prd" />} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="/help" element={<HelpView />} />
            <Route path="/review" element={<ReviewIndex />} />
            <Route path="/compare" element={<CompareView />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
        </PageMotion>
        </div>
        <AppFooter />
      </main>
      </div>
      {!copilotHidden() && <CopilotPanel />}
      {!helpHidden() && <GuideLayer />}
      <ControlLayer />
      <ReviewRepository />
      <ToastContainer />
      {/* The load sequence, over the first screen while it loads (user, 2026-12-02). */}
      <Splash />
    </div>
  )
}
