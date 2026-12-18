// src/pointzero/PointZeroApp.jsx
//
// The app shell: a header, the routes, and a toast host.
//
//   /                          the composer: start a sprint (home)
//   /ideas                     every sprint, with filters, and Scout's suggestions
//   /sprints/:id               one sprint: Problem definition, Analyse, Decide, Build (?phase=)
//   /sprints/:id/print/:type   printable sprint, user-test and PRD views
//   /settings                  the model and web research
//   /help                      the Help center, from the manifest
//   /review                    everything waiting for your review, by sprint
//   anything else              NotFound (the server also answers it with 404)

import { WhatsNewBanner } from './views/help/WhatsNew.jsx'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { Routes, Route, NavLink, Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { toTop, focusQuietly, announce } from './ui/arrival.js'
import ToastContainer from './ui/ToastContainer.jsx'
import ReviewRepository from './views/review/ReviewRepository.jsx'
import { initModelSelection } from './lib/llm/modelSelector.js'
import { syncModelSetting } from './core/modelSetting.js'
import { syncTrustSetting } from './core/copilot/trustSetting.js'
import { refreshHealth } from './lib/llm/health.js'
import HealthBanner from './views/settings/HealthBanner.jsx'
import GlobalSearch from './ui/GlobalSearch.jsx'
import CopilotPanel from './views/copilot/CopilotPanel.jsx'
import GuideLayer from './views/copilot/GuideLayer.jsx'
import CommentLayer from './views/comments/CommentLayer.jsx'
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
import BackToTop from './ui/BackToTop.jsx'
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
  designSystem: () => import('./views/design-system/DesignSystemView.jsx'),
  admin: () => import('./views/admin/AdminDraftView.jsx'),
}
const preload = (page) => () => { PAGES[page]().catch(() => {}) }
const HomeView    = lazy(PAGES.home)
const IdeasView   = lazy(PAGES.ideas)
const SprintWorkspace = lazy(() => import('./views/sprint/SprintWorkspace.jsx'))
const SprintPrint = lazy(() => import('./views/SprintPrint.jsx'))
const SettingsView = lazy(PAGES.settings)
const AdminDraftView = lazy(PAGES.admin)
const HelpView = lazy(PAGES.help)
const ReviewIndex = lazy(PAGES.review)
const DesignSystemView = lazy(PAGES.designSystem)

/** Help and Settings on the dark bar: quiet until hovered; Settings underlined while open. */
const barButton = ({ isActive }) =>
  `inline-flex h-10 items-center rounded-xs border bg-bar-control text-body text-page transition-[border-color,background-color] duration-200 ease-out-soft ${isActive ? 'border-signal' : 'border-transparent hover:border-page/40'}`

const navClass = ({ isActive }) =>
  `inline-flex h-16 items-center border-b-4 px-4 text-body text-page transition-[border-color,color] duration-200 ease-out-soft ${isActive ? 'border-signal font-semibold' : 'border-transparent hover:border-ink-muted'}`

function Header() {
  // On a project page the bar folds to a 16 px strip and opens over the page
  // on hover or keyboard focus (user, 2026-12-07): base.css .pz-bar-peek.
  const { pathname } = useLocation()
  const peek = /^\/sprints\/[^/]+\/?$/.test(pathname)
  return (
    <header className={`sticky top-0 z-30 ${peek ? 'pz-bar-peek h-4' : 'bg-bar'}`}>
      <div className={`flex h-16 w-full items-center gap-4 px-4 md:gap-8 md:px-10 ${peek ? 'pz-bar-peek-inner bg-bar' : ''}`}>
        <Link to="/" data-pz-id="shell.home" className="flex flex-shrink-0 items-center" aria-label="PointZero home">
          <LogoLockup height={32} tone="light" className="hidden sm:block" />
          <LogoMark size={28} tone="light" className="sm:hidden" />
        </Link>
        {/* On a narrow screen the links scroll sideways instead of wrapping. */}
        <nav aria-label="Primary" className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none] md:justify-center md:gap-6">
          <NavLink to="/" end data-pz-id="shell.nav.new" className={navClass} onMouseEnter={preload('home')} onFocus={preload('home')}>New project</NavLink>
          <NavLink to="/ideas" data-pz-id="shell.nav.ideas" className={navClass} onMouseEnter={preload('ideas')} onFocus={preload('ideas')}>Projects</NavLink>
          {/* Review lives in each project only (user, 2026-12-06), not in the top bar. */}
        </nav>
        {/* Search your projects and Help (user, 2026-12-03); from a tablet up. */}
        {/* Help and Settings sit beside Copilot (user, 2026-12-02): Help opens
            the .0 window on its Help tab; Settings is an icon. */}
        <div className="flex flex-shrink-0 items-center gap-2">
          <div className="hidden md:block"><GlobalSearch /></div>
          <button type="button" data-pz-id="shell.help" onClick={toggleHelp} aria-label="Help" title="Help: search, and Show me on any control"
            className={`${barButton({ isActive: false })} w-10 justify-center`}>
            <CircleHelp size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
          <NavLink to="/settings" data-pz-id="shell.settings" aria-label="Settings" title="Settings" className={(a) => `${barButton(a)} w-10 justify-center`} onMouseEnter={preload('settings')} onFocus={preload('settings')}>
            <SettingsIcon size={18} strokeWidth={1.5} aria-hidden="true" />
          </NavLink>
        </div>
        <button
          type="button"
          data-pz-id="shell.copilot"
          onClick={togglePanel}
          aria-keyshortcuts="Control+K Meta+K"
          title="Ask .0 (Ctrl+K or Cmd+K)"
          className="pz-copilot-button group inline-flex h-10 flex-shrink-0 items-center gap-1.5 rounded-xs px-4 text-body font-medium text-page shadow-button hover:shadow-raised active:translate-y-px"
        >
          {/* "Ask" and then the .0 mark, read together as Ask .0 (user, 2026-12-09: remove "Agent"). */}
          <span aria-hidden="true">Ask</span>
          <LogoMark size={20} tone="light" className="-ml-0.5 transition-transform duration-300 ease-out-soft group-hover:scale-110" />
          <span className="sr-only">Ask .0</span>        </button>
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
  useEffect(() => { syncTrustSetting() }, [])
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
      <main id="main" className="@container/page flex min-h-[calc(100dvh-3rem)] min-w-0 flex-1 flex-col">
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
            {/* The draft of the admin portal, for someone signed in as admin (user, 2026-12-09). */}
            <Route path="/admin" element={<AdminDraftView />} />
            <Route path="/help" element={<HelpView />} />
            <Route path="/review" element={<ReviewIndex />} />
            <Route path="/design-system" element={<DesignSystemView />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
        </PageMotion>
        </div>
        <AppFooter />
        {/* Back to top on every page but Home (user, 2026-12-11). */}
        <BackToTop />
      </main>
      </div>
      {!copilotHidden() && <CopilotPanel />}
      {!helpHidden() && <GuideLayer />}
      <CommentLayer />
      <ControlLayer />
      <ReviewRepository />
      <ToastContainer />
      {/* The load sequence, over the first screen while it loads (user, 2026-12-02). */}
      <Splash />
    </div>
  )
}
