// src/pointzero/PointZeroApp.jsx
//
// The app shell: a header, the routes, and a toast host.
//
//   /                          the composer: start a sprint (home)
//   /ideas                     every sprint, with filters, and Scout's suggestions
//   /sprints/:id               one sprint (old design inside <LegacySurface> until Phase 4b)
//   /sprints/:id/print/:type   printable sprint, user-test and PRD views
//   anything else              NotFound (the server also answers it with 404)

import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, NavLink, Link } from 'react-router-dom'
import ToastContainer from './ui/ToastContainer.jsx'
import { initModelSelection } from './lib/llm/modelSelector.js'
import { warmupOllama } from './lib/llm/ollama.js'
import NotFound from './NotFound.jsx'
import { Skeleton } from './design/components/Misc.jsx'

const HomeView    = lazy(() => import('./views/home/HomeView.jsx'))
const IdeasView   = lazy(() => import('./views/ideas/IdeasView.jsx'))
const SprintView  = lazy(() => import('./views/SprintView.jsx'))
const SprintPrint = lazy(() => import('./views/SprintPrint.jsx'))

const navClass = ({ isActive }) =>
  `inline-flex h-14 items-center border-b-2 px-1 text-body transition-colors ${isActive ? 'border-primary font-medium text-ink' : 'border-transparent text-ink hover:border-line'}`

function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-page">
      <div className="mx-auto flex h-14 max-w-[1280px] items-center gap-8 px-6">
        <Link to="/" data-pz-id="shell.home" className="flex items-center gap-2 text-h3 text-ink" aria-label="PointZero home">
          <span aria-hidden="true" className="inline-block h-3 w-3 rounded-xs bg-primary" />
          PointZero
        </Link>
        <nav aria-label="Primary" className="flex items-center gap-6">
          <NavLink to="/" end data-pz-id="shell.nav.new" className={navClass}>New sprint</NavLink>
          <NavLink to="/ideas" data-pz-id="shell.nav.ideas" className={navClass}>Ideas</NavLink>
        </nav>
      </div>
    </header>
  )
}

/**
 * TEMPORARY (until Phase 4b): the sprint workspace still has its old design,
 * built for a dark page. It renders inside this panel, which supplies the old
 * variables and classes (design/legacy.css), so the rest of the app can be
 * light without breaking it.
 */
function LegacySurface({ children }) {
  return <div className="pz-legacy min-h-[calc(100vh-56px)] px-6 py-6">{children}</div>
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
  // Pick the best installed Ollama model, then load it so the first call is fast.
  useEffect(() => { initModelSelection().finally(() => warmupOllama()) }, [])

  return (
    <div className="flex min-h-screen flex-col bg-page text-ink">
      <a href="#main" data-pz-id="shell.skip" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-sm focus:bg-page focus:px-3 focus:py-2 focus:text-primary">
        Skip to content
      </a>
      <Header />
      <main id="main" className="min-w-0 flex-1">
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<HomeView />} />
            <Route path="/ideas" element={<IdeasView />} />
            <Route path="/sprints/:id" element={<LegacySurface><SprintView /></LegacySurface>} />
            <Route path="/sprints/:id/print/sprint" element={<SprintPrint type="sprint" />} />
            <Route path="/sprints/:id/print/user-test" element={<SprintPrint type="user-test" />} />
            <Route path="/sprints/:id/print/prd" element={<SprintPrint type="prd" />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <ToastContainer />
    </div>
  )
}
