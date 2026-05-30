// src/context/RouteContextProvider.jsx
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { VIEW_REGISTRY } from '../lib/flowAI/viewRegistry.js'
import { useContextMenu }        from '../hooks/useContextMenu.js'
import { ContextMenu }           from '../components/ui/ContextMenu.jsx'
import { resolveExplainTarget }  from '../lib/flowAI/explainTarget.js'
import { buildExplainPrompt }    from '../lib/flowAI/buildExplainPrompt.js'
import { openChatWithMessage }   from '../lib/chatPanelState.js'
import { recordExplainEvent }    from '../lib/flowAI/explainTelemetry.js'
import {
  BookOpen, Brain, Copy, HelpCircle,
  Layers, MessageSquare, Network, Quote, Search, Zap,
} from 'lucide-react'

// Quick navigation destinations — shown when right-clicking page background (no selection, no entity)
// Shift+Right-Click still opens the native browser menu (via useContextMenu escape hatch).
const QUICK_NAV = [
  { label: 'Flow Graph',     path: '/',        icon: Network      },
  { label: 'My Topics',      path: '/topics',  icon: BookOpen     },
  { label: 'Search',         path: '/search',  icon: Search       },
  { label: 'Knowledge Base', path: '/memory',  icon: Brain        },
  { label: 'Signals',        path: '/signals', icon: Zap          },
  { label: 'AI Chat',        path: '/chat',    icon: MessageSquare },
]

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
  const navigate = useNavigate()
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

  const { open: openMenu, close: closeMenu, ...menuState } = useContextMenu()

  const handleContextMenu = useCallback((e) => {
    if (e.defaultPrevented) return

    const selectedText = window.getSelection()?.toString().trim() ?? ''
    const target = resolveExplainTarget(e.target)
    const items = []

    // ── 1. Copy options — shown whenever text is selected ──────────────────
    if (selectedText) {
      items.push({
        label: 'Copy',
        icon: Copy,
        onClick: () => navigator.clipboard.writeText(selectedText),
      })
      items.push({
        label: 'Copy as Quote',
        icon: Quote,
        onClick: () => {
          const md = selectedText.split('\n').map(l => `> ${l}`).join('\n')
          navigator.clipboard.writeText(md)
        },
      })
    }

    // ── 2. Entity / feature explain options ──────────────────────────────────
    if (target.viewId || target.entity || target.feature) {
      if (items.length > 0) items.push({ divider: true })

      if (target.entity) {
        items.push({
          label: `Explain this ${target.entity.type.replace(/-/g, ' ')}`,
          icon: HelpCircle,
          onClick: () => {
            recordExplainEvent({ viewId: target.viewId, entityType: target.entity.type, featureId: target.feature?.id ?? null, kind: 'entity' })
            const prompt = buildExplainPrompt({ kind: 'entity', target, routeContext: ctx })
            openChatWithMessage(prompt)
          },
        })
      }

      items.push({
        label: 'Explain this feature',
        icon: Layers,
        onClick: () => {
          recordExplainEvent({ viewId: target.viewId, entityType: null, featureId: target.feature?.id ?? null, kind: 'feature' })
          const prompt = buildExplainPrompt({ kind: 'feature', target, routeContext: ctx })
          openChatWithMessage(prompt)
        },
      })
    }

    // ── 3. Quick navigation — page content background (no entity, no selection) ──
    // Requires data-fm-view in scope — prevents menu on sidebar/header which lack it.
    if (!target.entity && !selectedText && target.viewId) {
      const curPath = ctx.pathname
      // Treat / and /flow as the same view so we don't offer a no-op nav item
      const isFlowGraph = curPath === '/' || curPath === '/flow'
      const navItems = QUICK_NAV.filter(n => !(n.path === '/' ? isFlowGraph : n.path === curPath))
      if (navItems.length > 0) {
        if (items.length > 0) items.push({ divider: true })
        navItems.slice(0, 5).forEach(n =>
          items.push({ label: n.label, icon: n.icon, onClick: () => navigate(n.path) })
        )
      }
    }

    if (items.length === 0) return
    openMenu(e, items)
  }, [ctx, openMenu, navigate])

  return (
    <RouteContextCtx.Provider value={ctx}>
      <div onContextMenu={handleContextMenu} className="contents">
        {children}
      </div>
      <ContextMenu {...menuState} open={menuState.isOpen} onClose={closeMenu} />
    </RouteContextCtx.Provider>
  )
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
