# FlowAI — "Explain This Feature" Right-Click

**Addendum to:** `FlowAgent-FlowAI-Context-Awareness.md`
**Date:** 2026-05-29
**Status:** Proposed
**Ship estimate:** +3 hours on top of the 9-hour Context Awareness build

---

## 0. What this adds (in one line)

Right-click anywhere in FlowAgent → context menu with **"Explain this feature"** → QuickChat opens with a grounded explanation of the exact element you clicked, sourced from the same `FEATURES` manifest and `PAGE_REGISTRY` the system prompt already uses.

No new infrastructure. Everything is glue on top of what's already in `src/`:
- `src/components/ui/ContextMenu.jsx` — glass right-click menu, already shipping
- `src/hooks/useContextMenu.js` — already supports Shift+Right-Click escape hatch
- `src/diagnostics/pageRegistry.js` — 47 page records with `id`/`label`/`description`/`sourceFile`
- `src/lib/chatPanelState.js` → `openChatWithMessage(text, conceptTarget, systemOverride)` — already dispatches `fm-chat-inject` event
- `src/lib/flowAI/flowAgentKnowledgeBase.js` — FEATURES manifest from the Context Awareness spec
- `src/lib/flowAI/RouteContextProvider.jsx` — `routeContext` already in scope when chat opens

---

## 1. How a real user experiences it

**Scenario A — User on Flow Trade hovers a ticker card:**

1. Right-click on the AAPL card
2. Glass context menu appears at cursor:
   - 🟣 **Explain this card** ← the new item, always pinned to top
   - 🟣 **Explain this feature** ← also new, scoped to the parent surface ("Flow Trade")
   - ── divider ──
   - (existing items: Pin to top / Hide / Open detail / Copy link…)
3. User clicks **Explain this card**
4. QuickChat panel slides in from the right
5. FlowAI's first message: a 2–3 paragraph grounded explanation that names the card, what it shows, where the data comes from, what right-clicking it normally does, and three concrete things the user can do next
6. Composer is focused, ready for follow-up questions

**Scenario B — User confused about a whole page:**

1. Right-click on empty canvas of the Memory view
2. Menu shows **Explain this feature** at top → click
3. FlowAI explains the Memory page itself: purpose, how items get there, retention behavior, how it feeds Chat retrieval, what the user can do here

**Scenario C — Shift+Right-Click anywhere:**
Native browser menu, untouched. Same escape hatch that already exists.

---

## 2. The two menu items, precisely defined

| Item | When it shows | What FlowAI receives | Example prompt |
|---|---|---|---|
| **Explain this card** | Right-click target is inside an element with `data-fm-entity` | `{ kind: 'entity', entityType, entityId, entityLabel, viewId, summary? }` | "Explain the 'AAPL' card on Flow Trade." |
| **Explain this feature** | Always available, even on empty canvas | `{ kind: 'feature', viewId, featureId?, regionId? }` | "Explain the Memory page." |

If both apply (right-click on a card), **both** items appear — card first, feature second. The user picks the resolution they want.

---

## 3. How the target is identified — `data-fm-*` attribute contract

No prop-drilling, no React context for this. The menu reads attributes off the closest ancestor of `event.target`. This means **any** card, panel, or container becomes explainable with a single attribute, with zero changes to the component tree.

### Attribute schema

```jsx
// Card-level — for cards, list rows, ticker tiles, document tiles, etc.
<article
  data-fm-entity="trade-ticker"        // entityType (kebab-case)
  data-fm-entity-id="AAPL"             // stable id
  data-fm-entity-label="Apple Inc"     // human label for the prompt
  data-fm-summary="..."                // optional one-line summary if cheap to inline
>

// Feature-level — for whole pages, sections, side panels
<section
  data-fm-feature="flow-trade-watchlist"   // featureId from FEATURES manifest
  data-fm-region="watchlist-grid"          // optional sub-region
>

// View-level — set once on the PageShell wrapper per route
<main data-fm-view="flow-trade">
```

### Resolution algorithm

```js
// src/lib/flowAI/explainTarget.js
export function resolveExplainTarget(targetEl) {
  const entityEl  = targetEl.closest('[data-fm-entity]')
  const featureEl = targetEl.closest('[data-fm-feature]')
  const viewEl    = targetEl.closest('[data-fm-view]')

  const viewId = viewEl?.dataset.fmView ?? null

  const entity = entityEl ? {
    type:    entityEl.dataset.fmEntity,
    id:      entityEl.dataset.fmEntityId   ?? null,
    label:   entityEl.dataset.fmEntityLabel ?? null,
    summary: entityEl.dataset.fmSummary     ?? null,
  } : null

  const feature = featureEl ? {
    id:       featureEl.dataset.fmFeature,
    regionId: featureEl.dataset.fmRegion ?? null,
  } : null

  // Fallback: if no explicit feature attr, infer from viewId
  const featureFallback = (!feature && viewId)
    ? { id: viewId, regionId: null }
    : feature

  return { viewId, entity, feature: featureFallback }
}
```

This is intentionally **not** a registry of every selectable thing. Authors mark cards as they create them. A view that hasn't been annotated still gets a feature-level explanation via the view-id fallback.

---

## 4. Wiring the global right-click handler

One mount point. The handler is installed by `RouteContextProvider` (from the Context Awareness spec) since it already wraps the app and owns `routeContext`.

```jsx
// src/lib/flowAI/RouteContextProvider.jsx — addition
import { useContextMenu } from '../../hooks/useContextMenu.js'
import { ContextMenu }   from '../../components/ui/ContextMenu.jsx'
import { resolveExplainTarget } from './explainTarget.js'
import { buildExplainPrompt }   from './buildExplainPrompt.js'
import { openChatWithMessage }  from '../chatPanelState.js'
import { HelpCircle, Layers }   from 'lucide-react'

// inside the provider component:
const menu = useContextMenu()

const handleContextMenu = useCallback((e) => {
  // Never override existing per-component menus.
  // Topics, Workflows, Memory etc. already call menu.open() and stopPropagation.
  // Their handlers run first; if they did not stopPropagation, we fire.
  if (e.defaultPrevented) return

  const target = resolveExplainTarget(e.target)
  // Skip purely chrome elements with no annotations at all
  if (!target.viewId && !target.entity && !target.feature) return

  const items = []

  if (target.entity) {
    items.push({
      label: `Explain this ${target.entity.type.replace(/-/g, ' ')}`,
      icon: HelpCircle,
      onClick: () => {
        const prompt = buildExplainPrompt({ kind: 'entity', target, routeContext })
        openChatWithMessage(prompt)
      },
    })
  }

  items.push({
    label: 'Explain this feature',
    icon: Layers,
    onClick: () => {
      const prompt = buildExplainPrompt({ kind: 'feature', target, routeContext })
      openChatWithMessage(prompt)
    },
  })

  menu.open(e, items)
}, [routeContext, menu])

return (
  <RouteContext.Provider value={routeContext}>
    <div onContextMenu={handleContextMenu} className="contents">
      {children}
    </div>
    <ContextMenu {...menu} onClose={menu.close} />
  </RouteContext.Provider>
)
```

### Coexistence with existing context menus

Five views already use `useContextMenu`:
- `src/views/Topics.jsx:443` — topic cards
- `src/views/Sitemap.jsx`
- `src/views/Chat.jsx`
- `src/views/VentureFlow.jsx`
- `src/views/workflows/WorkflowsTab.jsx`
- `src/components/memory/SavedItemsGrid.jsx`, `AddedUrlsGrid.jsx`

These all call `e.preventDefault(); e.stopPropagation()` inside `useContextMenu.open()` (see hook source). So **their menus take precedence on their own cards** — the global handler never fires there.

We extend those existing menus instead: each gets two new items appended.

```jsx
// src/views/Topics.jsx — buildTopicItems(t) addition
{ divider: true },
{
  label: 'Explain this topic card',
  icon: HelpCircle,
  onClick: () => openChatWithMessage(
    buildExplainPrompt({
      kind: 'entity',
      target: { viewId: 'topics', entity: { type: 'topic', id: t.id, label: t.title } },
      routeContext,
    })
  ),
},
{
  label: 'Explain Topics',
  icon: Layers,
  onClick: () => openChatWithMessage(
    buildExplainPrompt({ kind: 'feature', target: { viewId: 'topics', feature: { id: 'topics' } }, routeContext })
  ),
},
```

Five-line patch per existing menu. The wiring is **opt-in for already-customized cards, automatic everywhere else**.

---

## 5. Building the prompt — `buildExplainPrompt`

```js
// src/lib/flowAI/buildExplainPrompt.js
import { FEATURES }         from './flowAgentKnowledgeBase.js'
import { PAGE_REGISTRY }    from '../../diagnostics/pageRegistry.js'
import { VIEW_REGISTRY }    from './viewRegistry.js'

export function buildExplainPrompt({ kind, target, routeContext }) {
  const view    = VIEW_REGISTRY[target.viewId]
  const page    = PAGE_REGISTRY.find(p => p.id === target.viewId)
  const feature = target.feature ? FEATURES[target.feature.id] : null

  if (kind === 'entity') {
    const e = target.entity
    return [
      `Explain the "${e.label ?? e.id ?? e.type}" ${e.type.replace(/-/g, ' ')}`,
      view ? `on the ${view.label} page.` : '.',
      e.summary ? `Context: ${e.summary}` : '',
      `Cover: what it represents, where its data comes from, what actions are available, and 3 useful follow-ups.`,
      `Be specific to FlowAgent — do not give generic answers.`,
    ].filter(Boolean).join(' ')
  }

  // kind === 'feature'
  const name = feature?.name ?? view?.label ?? page?.label ?? target.viewId
  return [
    `Explain the "${name}" feature in FlowAgent.`,
    `Cover: purpose, when to use it, how it connects to other FlowAgent features, and 3 concrete things I can try right now.`,
    target.feature?.regionId ? `Focus specifically on the "${target.feature.regionId}" region.` : '',
    `Be specific to FlowAgent — do not give generic answers.`,
  ].filter(Boolean).join(' ')
}
```

The prompt is intentionally a **plain user message**, not a system override. This way:
- It flows through the same `buildSystemMessage` pipeline at `src/lib/chat/retrieve.js:621`
- It picks up the `routeContext` + `productKnowledge` injection from the Context Awareness spec automatically
- The conversation continues naturally — user can ask follow-ups, refer to "this card", etc.
- It shows up in chat history as a real turn, so the user has a record of what they asked about

---

## 6. Where annotations get added — the surface inventory

This is the work — adding `data-fm-*` attributes to the existing components. Most are 1-line additions next to existing className props.

### Pass 1 — Views (set `data-fm-view` on PageShell, ~24 views × 1 line)

`src/components/layout/PageShell.jsx` — add a `viewId` prop:

```jsx
export default function PageShell({ viewId, children, ... }) {
  return <main data-fm-view={viewId} ...>{children}</main>
}
```

Each view passes its registry id: `<PageShell viewId="flow-trade">`. The Context Awareness spec already requires this for `usePublishFocus`, so **no incremental work here.**

### Pass 2 — Cards & list rows (~40 components, ~1 hour)

| Component | data-fm-entity | data-fm-entity-id | data-fm-entity-label |
|---|---|---|---|
| `views/Topics.jsx` topic card | `topic` | `t.id` | `t.title` |
| `views/Documents.jsx` doc tile | `document` | `d.id` | `d.title` |
| `views/Memory.jsx` saved item | `memory-item` | `m.id` | `m.title` |
| `views/FlowTrade.jsx` ticker card | `trade-ticker` | `t.symbol` | `t.name` |
| `views/Signals.jsx` signal row | `signal` | `s.id` | `s.title` |
| `views/Workflows.jsx` workflow node | `workflow-node` | `n.id` | `n.label` |
| `views/VentureFlow.jsx` venture | `venture` | `v.id` | `v.name` |
| `views/ContentDrafts.jsx` draft | `content-draft` | `d.id` | `d.title` |
| `views/FlowCreate.jsx` generation | `flow-create-output` | `out.id` | `out.kind` |
| `views/Alerts.jsx` alert | `alert` | `a.id` | `a.title` |
| `views/Briefs.jsx` brief | `brief` | `b.id` | `b.title` |
| `views/Chat.jsx` session row | `chat-session` | `s.id` | `s.title` |
| `views/Education.jsx` lesson | `lesson` | `l.id` | `l.title` |
| `views/CodeAcademy.jsx` exercise | `code-exercise` | `e.id` | `e.title` |
| LeftRail nav buttons | `nav-link` | `route.id` | `route.label` |
| TopBar profile / status pills | `top-bar-control` | control id | label |

### Pass 3 — Feature regions (~15 sections, ~30 min)

| Surface | data-fm-feature | Notes |
|---|---|---|
| FlowTrade top toolbar | `flow-trade-toolbar` | regionId="ticker-search" |
| FlowTrade watchlist grid | `flow-trade-watchlist` | |
| Memory left filters | `memory-filters` | |
| Workflows palette | `workflows-palette` | |
| Workflows canvas | `workflows-canvas` | |
| Venture Flow stage tabs | `venture-flow-stages` | |
| Topics knowledge-base panel | `topics-knowledge-base` | |
| Documents drag-drop zone | `documents-upload` | |
| FlowCreate prompt panel | `flow-create-composer` | |
| QuickChat side panel itself | `quick-chat` | meta — explains the chat too |

### Pass 4 — Already-customized menus (5 views, ~30 min)

Append the two new items to the `buildXxxItems(...)` factories in Topics, Sitemap, VentureFlow, WorkflowsTab, SavedItemsGrid, AddedUrlsGrid. The Chat.jsx menu is for messages and doesn't need this (clicking a message is already a chat affordance).

---

## 7. The FEATURES manifest — what "Explain Flow Trade" actually returns

Already speced in Context Awareness §3, but worth showing one full record so this addendum is self-contained:

```js
// src/lib/flowAI/flowAgentKnowledgeBase.js — excerpt
'flow-trade': {
  id:          'flow-trade',
  name:        'Flow Trade',
  status:      'shipped',
  summary:     'Watchlist + ticker analytics view. Read-only market data, news, and AI-generated context for tickers you follow. Not a brokerage — see Alpaca integration for read-only positions.',
  howToUse: [
    'Add a ticker by symbol in the top search; it persists to your watchlist.',
    'Click a card to open the ticker drawer with charts, news, and AI summary.',
    'Right-click a card to pin, hide, or get an AI explanation.',
    'The progress bar at the top reflects data hydration for the visible cards.',
  ],
  keyConcepts: [
    'Watchlist is local-first (IndexedDB).',
    'Quotes come from the finance connector — no Plaid, no Stripe.',
    'AI context is generated on-demand, cached per ticker per day.',
  ],
  relatedRoutes:  ['/trade', '/signals', '/alerts'],
  relatedFeatures: ['signals', 'alerts', 'flow-money'],
},
```

When the user hits **Explain this feature** on Flow Trade, the system message (via Context Awareness §4) already contains this record. FlowAI's answer is grounded, not invented.

---

## 8. Edge cases — handled, not hand-waved

| Case | Behavior |
|---|---|
| Right-click on the body with no annotations anywhere up the tree | Menu does not appear (native browser menu shows). Better than a useless menu. |
| Right-click on QuickChat itself | `data-fm-feature="quick-chat"` on the panel root — chat explains itself. |
| Right-click on the Flow Graph 3D canvas | `data-fm-feature="flow-graph"` only — **no entity attrs** on individual nodes, because the graph already has its own click semantics and is untouchable per anti-pattern #99. Graph stays graph. |
| Right-click while QuickChat is already open mid-conversation | `openChatWithMessage` injects as the next user turn. Existing conversation context is preserved. |
| Right-click on a modal | Modal contents can carry `data-fm-*` attrs. Modal chrome (close button, drag handle) does not. |
| Voice mode is on / TTS playing | Same as any new user turn: it queues normally. |
| Offline / Ollama-only | Works identically. The prompt is plain text, the manifest is bundled JS. |
| Right-click on text inside a code block | Native menu (Shift behavior baked into existing hook). Devs need to copy code. |
| Repeated right-clicks on the same card | Each one queues a new turn. Reasonable — user might want it explained differently. We do **not** dedupe. |

---

## 9. Telemetry — what we should log (anonymous, local)

To learn what's confusing without shipping analytics:
- Local IndexedDB table `explain_events`: `{ ts, viewId, entityType?, featureId?, kind }`
- A Sitemap diagnostic panel shows "Most-explained features this week" → tells you where docs/UX are weakest
- Never leaves device. No network. No `posthog`, no `mixpanel`.

15 lines. Worth it.

---

## 10. What this is NOT (anti-patterns)

Adding to the list:

- **#108** — No global hover-tooltips on every card. "Explain this" is right-click only. Tooltips are noisy; right-click is intentional.
- **#109** — No "AI explain" button on every card. That's visual clutter. Right-click is the affordance.
- **#110** — `data-fm-*` attributes are never reactive props that re-render. They are static strings on the DOM. Never wire them to React state.
- **#111** — No "Explain everything on this page" bulk option. One thing at a time. Bulk = noise.
- **#112** — No FlowAI auto-narration on page load. Context awareness is silent until asked.
- **#113** — Never put real PII or secrets in `data-fm-summary`. Treat that attribute as visible to anyone reading the DOM (it is).

---

## 11. Build plan — 3 hours on top of the 9-hour Context Awareness spec

| Phase | Work | Time |
|---|---|---|
| **R1** | `explainTarget.js`, `buildExplainPrompt.js`, global handler in `RouteContextProvider` | 45 min |
| **R2** | `data-fm-view` on PageShell (already required by Context Awareness — 0 net) | 0 min |
| **R3** | `data-fm-entity` on 40 cards/rows across 14 views | 60 min |
| **R4** | `data-fm-feature` on 15 region sections | 30 min |
| **R5** | Extend 5 existing context menus with the two new items | 30 min |
| **R6** | Local telemetry table + Sitemap diagnostic panel | 15 min |

**Total: 3 hours.** Pairs cleanly with the Context Awareness Phase 2 (per-view publishers) — both passes touch the same files, so do them in the same PR.

---

## 12. Acceptance criteria

1. Right-click on any view's empty canvas shows "Explain this feature" → FlowAI gives a grounded, FEATURES-manifest-backed answer.
2. Right-click on any card with `data-fm-entity` shows **two** items: card-specific + feature-level.
3. Shift+Right-Click anywhere → native browser menu, untouched.
4. Right-click on the Flow Graph 3D canvas → "Explain Flow Graph" only. No node-level menus. Graph behavior unchanged.
5. Existing per-view menus (Topics, Workflows, VentureFlow, Memory grids, Sitemap) still work and now include "Explain" items at the bottom.
6. No new monthly spend. No new dependencies. No new fonts. Glass style + teal hover identical to existing `ContextMenu`.
7. Lighthouse perf score on Flow Map page unchanged ±1 (attributes are static, handler is one listener).
8. Voice and Ollama-only modes work identically.

---

## 13. Open questions for you

1. **Card-level "Explain" wording** — should it adapt to entity type (`Explain this topic`, `Explain this ticker`) like the spec shows, or stay generic (`Explain this card`) for consistency with the second item? My recommendation: adaptive. Reads more naturally.
2. **Keyboard shortcut** — should `?` while hovering an element trigger the same Explain action? Useful for keyboard-driven users. Not in this scope, but worth flagging.
3. **Pin Explain at the top or bottom of existing menus?** Topics' current menu has Pin/Hide/Open. My recommendation: **bottom**, after a divider — Explain is meta, primary actions stay primary.
