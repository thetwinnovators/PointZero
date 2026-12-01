// src/pointzero/PointZeroApp.jsx
//
// The app shell: a header, the routes, and a toast host.
//
//   /                          → /ideas (the composer becomes home in Phase 4)
//   /ideas                     the ideas list, comparison and new sprint
//   /sprints/:id               one sprint
//   /sprints/:id/print/:type   printable sprint, user-test and PRD views
//   anything else              NotFound (the server also answers it with 404)

import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, Navigate, NavLink, Link } from 'react-router-dom'
import ToastContainer from './ui/ToastContainer.jsx'
import { initModelSelection } from './lib/llm/modelSelector.js'
import { warmupOllama } from './lib/llm/ollama.js'
import NotFound from './NotFound.jsx'

const IdeasView   = lazy(() => import('./views/IdeasView.jsx'))
const SprintView  = lazy(() => import('./views/SprintView.jsx'))
const SprintPrint = lazy(() => import('./views/SprintPrint.jsx'))

function Header() {
  return (
    <header className="flex items-center gap-6 px-6 py-3 border-b border-white/[0.06]">
      <Link to="/ideas" className="text-[15px] font-bold tracking-tight text-white/90">PointZero</Link>
      <nav aria-label="Primary">
        <NavLink
          to="/ideas"
          end
          className={({ isActive }) => `text-[13px] ${isActive ? 'text-white/90' : 'text-white/50 hover:text-white/80'}`}
        >
          Ideas
        </NavLink>
      </nav>
    </header>
  )
}

export default function PointZeroApp() {
  // Pick the best installed Ollama model, then load it so the first call is fast.
  useEffect(() => { initModelSelection().finally(() => warmupOllama()) }, [])

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 min-w-0 px-6 py-6">
        <Suspense fallback={<div className="text-[13px] text-white/40">Loading…</div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/ideas" replace />} />
            <Route path="/ideas" element={<IdeasView />} />
            <Route path="/sprints/:id" element={<SprintView />} />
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
