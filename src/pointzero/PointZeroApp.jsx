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
import { lazy, Suspense, useEffect, useState } from 'react'
import { Routes, Route, NavLink, Link, useLocation } from 'react-router-dom'
import { loadItems } from './core/storage.js'
import { pendingCount } from './core/review.js'
import { subscribeDoIt } from './views/copilot/doitStore.js'
import ToastContainer from './ui/ToastContainer.jsx'
import { initModelSelection } from './lib/llm/modelSelector.js'
import { refreshHealth } from './lib/llm/health.js'
import HealthBanner from './views/settings/HealthBanner.jsx'
import CopilotPanel from './views/copilot/CopilotPanel.jsx'
import GuideLayer from './views/copilot/GuideLayer.jsx'
import ControlLayer from './views/copilot/ControlLayer.jsx'
import { togglePanel } from './core/copilot/host.js'
import { Sparkles } from 'lucide-react'
import NotFound from './NotFound.jsx'
import { LogoLockup } from './design/components/Logo.jsx'
import { Skeleton } from './design/components/Misc.jsx'

const HomeView    = lazy(() => import('./views/home/HomeView.jsx'))
const IdeasView   = lazy(() => import('./views/ideas/IdeasView.jsx'))
const SprintWorkspace = lazy(() => import('./views/sprint/SprintWorkspace.jsx'))
const SprintPrint = lazy(() => import('./views/SprintPrint.jsx'))
const SettingsView = lazy(() => import('./views/settings/SettingsView.jsx'))
const HelpView = lazy(() => import('./views/help/HelpView.jsx'))
const ReviewIndex = lazy(() => import('./views/review/ReviewIndex.jsx'))
const CompareView = lazy(() => import('./views/compare/CompareView.jsx'))

/** How many items wait for review across sprints (the header badge, UA-9). Re-read on every page change and when a run ends. */
function useReviewCount() {
  const { pathname, search } = useLocation()
  const [n, setN] = useState(0)
  const [ended, setEnded] = useState(0)
  useEffect(() => subscribeDoIt((d) => { if (d.showSummary) setEnded((x) => x + 1) }), [])
  useEffect(() => {
    let live = true
    loadItems().then((items) => { if (live) setN(items.reduce((a, it) => a + pendingCount(it), 0)) }).catch(() => {})
    return () => { live = false }
  }, [pathname, search, ended])
  return n
}

const navClass = ({ isActive }) =>
  `inline-flex h-14 items-center border-b-2 px-1 text-body transition-colors ${isActive ? 'border-primary font-medium text-ink' : 'border-transparent text-ink hover:border-line'}`

function Header() {
  const review = useReviewCount()
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-page">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-8 px-6">
        <Link to="/" data-pz-id="shell.home" className="flex items-center" aria-label="PointZero home">
          <LogoLockup height={32} />
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-6">
          <NavLink to="/" end data-pz-id="shell.nav.new" className={navClass}>New sprint</NavLink>
          <NavLink to="/ideas" data-pz-id="shell.nav.ideas" className={navClass}>Ideas</NavLink>
          <NavLink to="/settings" data-pz-id="shell.nav.settings" className={navClass}>Settings</NavLink>
          <NavLink to="/help" data-pz-id="shell.nav.help" className={navClass}>Help</NavLink>
          <NavLink to="/review" data-pz-id="shell.nav.review" className={navClass} aria-label={review ? `Review, ${review} waiting` : 'Review'}>
            Review{review > 0 && <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-copilot bg-copilot-tint px-1 text-caption tabular-nums text-ink">{review}</span>}
          </NavLink>
        </nav>
        <button
          type="button"
          data-pz-id="shell.copilot"
          onClick={togglePanel}
          aria-keyshortcuts="Control+K Meta+K"
          title="Copilot (Ctrl+K or Cmd+K)"
          className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md border border-copilot bg-copilot-tint px-3 text-body text-ink hover:bg-page"
        >
          <Sparkles size={16} strokeWidth={1.5} className="text-copilot" aria-hidden="true" />Copilot
          <kbd className="text-caption font-normal">Ctrl K</kbd>
        </button>
      </div>
    </header>
  )
}

function Loading() {
  return (
    <div className="mx-auto max-w-[1280px] space-y-3 px-6 py-10" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-4 w-96" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}

export default function PointZeroApp() {
  // Pick the best installed Ollama model, then check that it answers (FR-16).
  // The check loads the model, so the first real call is fast too.
  useEffect(() => { initModelSelection().finally(() => refreshHealth()) }, [])

  return (
    <div className="flex min-h-screen flex-col bg-page text-ink">
      <a href="#main" data-pz-id="shell.skip" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-page focus:px-3 focus:py-2 focus:text-primary">
        Skip to content
      </a>
      <Header />
      <HealthBanner />
      <WhatsNewBanner />
      {/* Copilot is a panel beside the page (PRD §9.2): opening it narrows
          the page instead of covering it. Below 1024 px it becomes a drawer
          over the page (PRD §7.8). */}
      <div className="flex min-w-0 flex-1 items-start">
      <main id="main" className="min-w-0 flex-1">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<HomeView />} />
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
      </main>
      <CopilotPanel />
      </div>
      <GuideLayer />
      <ControlLayer />
      <ToastContainer />
    </div>
  )
}
