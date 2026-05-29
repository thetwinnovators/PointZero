// src/context/RouteContextProvider.jsx
import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { VIEW_REGISTRY } from '../lib/flowAI/viewRegistry.js'

const RouteContextCtx = createContext(null)

// External getter for non-React consumers (chat prompt builder).
// Updated synchronously on every context recalculation.
let _currentContext = null
/**
 * Returns the current route context for non-React consumers (e.g. chat prompt builder).
 * Returns null until RouteContextProvider has completed its first render — callers must guard for null.
 */
export function getCurrentRouteContext() {
  return _currentContext
}

export function RouteContextProvider({ children }) {
  const location = useLocation()
  const params = useParams()
  const [focus, setFocus] = useState({ type: null, id: null, label: null, snippet: null })
  const [viewState, setViewState] = useState({})
  const [arrivedAt, setArrivedAt] = useState(() => Date.now())

  // Reset focus + viewState + arrivedAt timestamp when the pathname changes
  useEffect(() => {
    setFocus({ type: null, id: null, label: null, snippet: null })
    setViewState({})
    setArrivedAt(Date.now())
  }, [location.pathname])

  const ctx = useMemo(() => {
    const viewMeta = matchViewRegistry(location.pathname)
    const value = {
      pathname: location.pathname,
      viewName: viewMeta.name,
      viewKey: viewMeta.key,
      routeParams: params,
      searchParams: Object.fromEntries(new URLSearchParams(location.search)),
      focus,
      viewState,
      arrivedAt,
      lastInteractionAt: Date.now(),
      // Setters exposed so views can publish their current focus/state
      _setFocus: setFocus,
      _setViewState: setViewState,
    }
    _currentContext = value
    return value
  }, [location.pathname, location.search, params, focus, viewState, arrivedAt])

  return <RouteContextCtx.Provider value={ctx}>{children}</RouteContextCtx.Provider>
}

/** Hook — consume inside any component that is a child of RouteContextProvider */
export function useRouteContext() {
  return useContext(RouteContextCtx)
}

/**
 * Publish the currently-focused item from a view.
 * Call at the top of the view component; re-runs when deps change.
 * deps is caller-controlled (mirrors React's own useEffect pattern) — eslint exhaustive-deps suppressed intentionally.
 *
 * @param {{ type: string|null, id: string|null, label: string|null, snippet: string|null }} focus
 * @param {any[]} deps  - dependency array (same as useEffect)
 */
export function usePublishFocus(focus, deps = []) {
  const ctx = useContext(RouteContextCtx)
  useEffect(() => {
    if (ctx?._setFocus) ctx._setFocus(focus)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/**
 * Publish view-specific state (active tab, filter count, etc.) from a view.
 * deps is caller-controlled — eslint exhaustive-deps suppressed intentionally.
 *
 * Call at the top of the view component; re-runs when deps change.
 *
 * @param {Record<string, any>} viewState
 * @param {any[]} deps
 */
export function usePublishViewState(viewState, deps = []) {
  const ctx = useContext(RouteContextCtx)
  useEffect(() => {
    if (ctx?._setViewState) ctx._setViewState(viewState)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function matchViewRegistry(pathname) {
  for (const entry of VIEW_REGISTRY) {
    if (entry.match.test(pathname)) return entry
  }
  return { key: 'unknown', name: 'FlowAgent', purpose: 'Unknown view.' }
}
