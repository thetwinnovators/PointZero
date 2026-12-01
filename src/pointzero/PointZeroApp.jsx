// src/pointzero/PointZeroApp.jsx
//
// The PointZero app shell: the venture routes and nothing else.
//
// Phase 2 (isolation) keeps the venture views exactly as they are in FlowAgent
// and gives them a minimal frame: a header with the product name, the Ideas
// link, and a toast host. The light-mode design system, the four-phase stepper
// and the composer home page arrive in Phase 4; until then "/" goes to the
// Ideas list.
//
// Any path that is not a PointZero route renders NotFound (the server also
// answers those with a 404 status). FlowAgent's routes are not declared here,
// so they cannot be reached.

import { lazy, Suspense, useEffect } from 'react'
import { Routes, Route, Navigate, NavLink, Link } from 'react-router-dom'
import ToastContainer from '../notifications/ToastContainer.jsx'
import { initModelSelection } from '../lib/flowAI/modelSelector.js'
import { warmupOllama } from '../lib/llm/ollama.js'
import NotFound from './NotFound.jsx'

const VentureFlow       = lazy(() => import('../views/VentureFlow.jsx'))
const VentureFlowDetail = lazy(() => import('../views/VentureFlowDetail.jsx'))
const VentureFlowPrint  = lazy(() => import('../views/VentureFlowPrint.jsx'))

function Header() {
  return (
    <header className="flex items-center gap-6 px-6 py-3 border-b border-white/[0.06]">
      <Link to="/venture-flow" className="text-[15px] font-bold tracking-tight text-white/90">PointZero</Link>
      <nav aria-label="Primary">
        <NavLink
          to="/venture-flow"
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
  // Pick the best installed Ollama model and warm it, as FlowAgent's shell does.
  useEffect(() => { initModelSelection().finally(() => warmupOllama()) }, [])

  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <main className="flex-1 min-w-0 px-6 py-6">
        <Suspense fallback={<div className="text-[13px] text-white/40">Loading…</div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/venture-flow" replace />} />
            <Route path="/venture-flow" element={<VentureFlow />} />
            <Route path="/venture-flow/:id" element={<VentureFlowDetail />} />
            <Route path="/venture-flow/:id/print/sprint" element={<VentureFlowPrint type="sprint" />} />
            <Route path="/venture-flow/:id/print/user-test" element={<VentureFlowPrint type="user-test" />} />
            <Route path="/venture-flow/:id/print/prd" element={<VentureFlowPrint type="prd" />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <ToastContainer />
    </div>
  )
}
