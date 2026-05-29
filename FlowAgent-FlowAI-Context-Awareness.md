# FlowAgent — FlowAI Context Awareness (Route + Self-Knowledge)

**Owner:** JENO TV
**Repo:** github.com/thetwinnovators/FM-AI (master)
**Status:** Spec — ready for implementation
**Last updated:** 2026-05-29

**Goal:** Make FlowAI fully aware of (a) which page the user is currently on and what's visible/selected on that page, and (b) every feature, capability, surface, and concept that exists inside FlowAgent itself — so it can guide the user as the resident expert on the product.

---

## 0. TL;DR

Today, FlowAI knows about: identity memory, retrieved docs, connected integrations, recent messages, the user's documents index. **It does not know:**

- What page the user is currently viewing
- What item the user has selected, open, hovered, or scrolled to
- That a feature called Flow Trade, Flow Create, VentureFlow, FlowTask, Flow Academy, Globe, Sitemap, Workflows, Memory, etc. exists
- How to navigate the app, how features connect, what's beta vs production, what's local vs cloud
- The product's design language, anti-patterns, or constraints

When you ask "how do I add a workflow?", today's FlowAI guesses from general LLM knowledge. After this spec, it answers from the product's actual feature manifest.

Two new modules deliver this:

1. **`<RouteContext>`** — a tiny React provider that publishes the current route, view name, focused item, and view-specific state to a shared object. Updated on every navigation and on every focus/selection event.

2. **`flowAgentKnowledgeBase`** — a structured, versioned knowledge object describing every feature in FlowAgent (purpose, location, capabilities, related features, current status, limitations). Embedded in the system prompt at every chat turn.

The existing `buildSystemMessage()` in `src/lib/chat/retrieve.js:621` gains two new parameters: `routeContext` and `productKnowledge`. Both Chat and QuickChatLauncher pass them automatically.

**Result:** FlowAI says *"You're on the Workflows page. The 'inbox triage' workflow you have selected is defined but not runnable yet — `isRunnable: false` at workflowData.js:583. To run it, you'd need to..."* instead of *"To create a workflow, you typically click..."*.

**Ship time:** ~9 hours. Phase 1 (route context) ~3 hrs. Phase 2 (knowledge base) ~5 hrs. Phase 3 (UI affordances showing FlowAI is context-aware) ~1 hr.

---

## 1. What FlowAI Knows Today (Audit)

From reading `src/lib/chat/retrieve.js:621-720` (`buildSystemMessage`) and `src/components/flow/QuickChatLauncher.jsx:335`:

**Currently passed into the system prompt:**

| Source | What it contributes |
|---|---|
| `buildIdentityBlock(allMemory)` | The user's saved personal facts and preferences |
| `buildTaskState(recentMessages, userQuery)` | Conversational carry-over — what they were working on |
| `formatDocumentsIndexBlock(allDocuments, folders)` | Document titles + folder structure |
| `retrieved` | Top-K retrieved doc excerpts for the current query |
| `localMCPStorage.listIntegrations()` | Connected integrations block — Telegram, Daemon, etc. |
| `META_SYSTEM_MESSAGE`, `PERSONALITY` | Persona definition + behavior rules |

**Conspicuously absent:**

- Current route / pathname
- Current view name (FlowAgent, Topics, Memory, etc.)
- Currently selected node / topic / document / workflow
- Filters or scroll state of the current view
- A manifest of features available in the product
- Cross-feature relationships ("Flow Create generates content; Content Drafts stores them")
- Feature lifecycle status (beta, in-progress, planned, not-yet-built)
- Anti-patterns and constraints the product enforces

This spec fills both gaps with two clean additions to `buildSystemMessage`.

---

## 2. The Route Context Module

### Goal

Have one source of truth for "where is the user, and what are they looking at right now" that any feature can subscribe to and any chat turn can read.

### Shape

```ts
type RouteContext = {
  // Where they are
  pathname: string                    // '/topics/three-js'
  viewName: string                    // 'Topic Detail'
  viewKey: string                     // 'topic-detail'
  routeParams: Record<string, string> // { topicId: 'three-js' }
  searchParams: Record<string, string>// { tab: 'articles' }

  // What they're looking at
  focus: {
    type: string | null               // 'topic' | 'document' | 'workflow' | 'node' | null
    id: string | null                 // 'three-js'
    label: string | null              // 'Three.js Performance'
    snippet: string | null            // a small preview (max 200 chars)
  }

  // View-specific extras (free-form, view publishes whatever's relevant)
  viewState: Record<string, any>      // { activeTab: 'articles', filterCount: 12 }

  // Timestamps
  arrivedAt: number                   // when user landed on this view
  lastInteractionAt: number           // most recent focus/scroll/click
}
```

### Implementation

```jsx
// src/context/RouteContextProvider.jsx (new)
import { createContext, useContext, useEffect, useMemo, useState, useRef } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import { VIEW_REGISTRY } from '../lib/flowAI/viewRegistry.js'

const RouteContextCtx = createContext(null)

// External getter for non-React consumers (the chat prompt builder)
let _currentContext = null
export function getCurrentRouteContext() {
  return _currentContext
}

export function RouteContextProvider({ children }) {
  const location = useLocation()
  const params = useParams()
  const [focus, setFocus] = useState({ type: null, id: null, label: null, snippet: null })
  const [viewState, setViewState] = useState({})
  const arrivedAtRef = useRef(Date.now())

  // Reset focus + viewState + arrivedAt when pathname changes
  useEffect(() => {
    setFocus({ type: null, id: null, label: null, snippet: null })
    setViewState({})
    arrivedAtRef.current = Date.now()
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
      arrivedAt: arrivedAtRef.current,
      lastInteractionAt: Date.now(),
      // setters so the current view can publish updates
      _setFocus: setFocus,
      _setViewState: setViewState,
    }
    _currentContext = value
    return value
  }, [location.pathname, location.search, params, focus, viewState])

  return <RouteContextCtx.Provider value={ctx}>{children}</RouteContextCtx.Provider>
}

export function useRouteContext() {
  return useContext(RouteContextCtx)
}

export function usePublishFocus(focus, deps = []) {
  const ctx = useContext(RouteContextCtx)
  useEffect(() => {
    if (ctx?._setFocus) ctx._setFocus(focus)
  }, deps)
}

export function usePublishViewState(viewState, deps = []) {
  const ctx = useContext(RouteContextCtx)
  useEffect(() => {
    if (ctx?._setViewState) ctx._setViewState(viewState)
  }, deps)
}

function matchViewRegistry(pathname) {
  for (const entry of VIEW_REGISTRY) {
    if (entry.match.test(pathname)) return entry
  }
  return { name: 'FlowAgent', key: 'unknown' }
}
```

### Wire into `App.jsx`

```jsx
// Inside BrowserRouter, above the Routes
<RouteContextProvider>
  <LeftRail />
  <TopBar />
  <PageTransition>
    <Routes>...</Routes>
  </PageTransition>
</RouteContextProvider>
```

### View registry — the canonical name list

```js
// src/lib/flowAI/viewRegistry.js (new)
export const VIEW_REGISTRY = [
  { match: /^\/$/,                        key: 'home',            name: 'Flow Graph (Home)',          purpose: 'The landing view — 3D knowledge graph of your topics, articles, memory, signals, and saves.' },
  { match: /^\/topics$/,                  key: 'topics-list',     name: 'My Topics',                  purpose: 'List of all curated topics with their item counts.' },
  { match: /^\/topics\/[^/]+$/,           key: 'topic-detail',    name: 'Topic Detail',               purpose: 'Drill-down into a single topic: articles, videos, social posts, notes.' },
  { match: /^\/memory$/,                  key: 'memory',          name: 'Knowledge Base (Memory)',    purpose: 'Long-term memory store — personal facts, preferences, identity, project notes.' },
  { match: /^\/signals$/,                 key: 'signals',         name: 'Latest Signals',             purpose: 'Live feed of new items ingested from connected sources.' },
  { match: /^\/flowtask$/,                key: 'flowtask',        name: 'Flow Task',                  purpose: 'Calendar + task system. Each cell is a day; tasks land on dates.' },
  { match: /^\/workflows$/,               key: 'workflows',       name: 'Workflows',                  purpose: 'Library of automated multi-step flows. Some are auto-run, some manual.' },
  { match: /^\/content-drafts$/,          key: 'content-drafts',  name: 'Content Drafts',             purpose: 'Output bin for AI-generated articles, posts, images, videos.' },
  { match: /^\/venture-flow$/,            key: 'venture-flow',    name: 'Venture Flow',               purpose: 'Innovation sprint workspace — multi-stage validation of new business ideas.' },
  { match: /^\/venture-flow\/[^/]+$/,     key: 'venture-flow-detail', name: 'Venture Flow Detail',    purpose: 'Single venture deep-dive across stages.' },
  { match: /^\/documents$/,               key: 'documents',       name: 'My Documents',               purpose: 'All saved + generated documents with folder organization.' },
  { match: /^\/documents\/[^/]+$/,        key: 'document-detail', name: 'Document Reader',            purpose: 'Read or edit a single document; AI-assist available inline.' },
  { match: /^\/chat$/,                    key: 'chat',            name: 'Chat (Full)',                purpose: 'Full FlowAI conversation with agent loop, tool calls, persistent threads.' },
  { match: /^\/education$/,               key: 'flow-academy',    name: 'Flow Academy',               purpose: 'Course library — your enrolled courses + Flow Share imports.' },
  { match: /^\/code-academy$/,            key: 'flow-code',       name: 'Flow Code',                  purpose: 'Code-focused learning + assist surface.' },
  { match: /^\/discover$/,                key: 'discover',        name: 'Discover',                   purpose: 'Explore new sources, creators, and topics to follow.' },
  { match: /^\/search$/,                  key: 'search',          name: 'Search',                     purpose: 'Cross-app semantic search.' },
  { match: /^\/sitemap$/,                 key: 'sitemap',         name: 'Sitemap (System Health)',    purpose: 'Health & topology view — every page, every connection.' },
  { match: /^\/operator$/,                key: 'operator',        name: 'Operator Workspace',         purpose: 'Internal control panel for daemon, MCP, voice settings.' },
  { match: /^\/operator\/settings$/,      key: 'operator-settings', name: 'Operator Settings',        purpose: 'Daemon, voice, wake-word, and integration configuration.' },
  { match: /^\/integrations(\/.*)?$/,     key: 'integrations',    name: 'Integrations (MCP)',         purpose: 'Connected services — Telegram, Daemon, ElevenLabs, etc.' },
  { match: /^\/yesterday$/,               key: 'yesterday',       name: 'Yesterday Brief',            purpose: 'Daily catch-up of what changed in your knowledge graph overnight.' },
  { match: /^\/alerts$/,                  key: 'alerts',          name: 'Alerts',                     purpose: 'Notifications inbox — shared, system, workflow.' },
  { match: /^\/briefs$/,                  key: 'briefs',          name: 'Briefs',                     purpose: 'Daily AI-generated digests.' },
  // future Flow Money / Flow Share / Flow Map landing add here
]
```

This single file is the **canonical inventory of where you are**. Every new route added to the app gets a registry entry. Tests assert that every route in `App.jsx` has a matching registry entry — see §6.

### View-side: publish focus from each view

Each view file calls `usePublishFocus` when the user selects, opens, or hovers an item:

**Topic detail example:**
```jsx
// src/views/Topic.jsx
import { usePublishFocus, usePublishViewState } from '../context/RouteContextProvider'

export default function TopicView() {
  const { topicId } = useParams()
  const topic = useStore(s => s.topics.find(t => t.id === topicId))
  const [activeTab, setActiveTab] = useState('articles')

  usePublishFocus({
    type: 'topic',
    id: topic?.id,
    label: topic?.title,
    snippet: topic?.summary?.slice(0, 200) ?? null,
  }, [topic?.id])

  usePublishViewState({
    activeTab,
    itemCount: topic?.items?.length ?? 0,
    lastActivityAt: topic?.lastActivityAt,
  }, [activeTab, topic?.items?.length])

  // ... rest of view
}
```

**Workflows example:**
```jsx
// src/views/Workflows.jsx — when a workflow is selected
usePublishFocus({
  type: 'workflow',
  id: selectedWorkflow?.id,
  label: selectedWorkflow?.label,
  snippet: selectedWorkflow?.description?.slice(0, 200) ?? null,
}, [selectedWorkflow?.id])

usePublishViewState({
  activeTab,                              // 'definitions' | 'runs' | 'scheduled'
  totalWorkflows: workflows.length,
  runningCount: runs.filter(r => r.status === 'running').length,
}, [activeTab, workflows.length, runs])
```

Per-view publishing takes 5-10 lines per file. Roughly 18 views × 5 min = 90 min total.

---

## 3. The FlowAgent Knowledge Base Module

### Goal

A structured, hand-maintained inventory of every feature in FlowAgent. Embedded in the system prompt so the model can answer "how do I X?" or "what does Y do?" from authoritative content, not LLM hallucination.

### Shape

```ts
type FeatureRecord = {
  key: string                    // 'flow-task'
  name: string                   // 'Flow Task'
  category: 'core' | 'creation' | 'intelligence' | 'integration' | 'admin'
  status: 'production' | 'beta' | 'planned' | 'experimental'
  purpose: string                // 1-sentence what-it-is
  location: {
    route: string                // '/flowtask'
    leftRailLabel: string        // 'FlowTask'
    keyboardShortcut?: string
  }
  capabilities: string[]         // 5-10 bullet points
  inputs: string[]               // what the user provides
  outputs: string[]              // what the user gets back
  related: string[]              // keys of related features
  limitations: string[]          // what it cannot do
  cost: 'free' | 'requires-connection' | 'requires-paid'
  requires?: string[]            // dependencies, e.g. ['daemon', 'telegram']
  beta_notes?: string            // only if status = beta/experimental
  surfaces?: string[]            // other places this appears (TopBar shortcut, command palette, etc.)
}
```

### Manifest

```js
// src/lib/flowAI/flowAgentKnowledgeBase.js (new)

export const PRODUCT_OVERVIEW = `
FlowAgent is a local-first AI workspace combining a knowledge graph (Flow Graph),
content saving + retrieval, automated workflows (Workflows + Flow Task), AI-assisted
creation (Flow Create + Content Drafts), market data exploration (Flow Trade + Globe),
multi-stage venture validation (Venture Flow), and a long-term memory store. Everything
runs locally where possible (Ollama for LLM, IndexedDB for storage). Brand voice: dark
purple + teal accents, glassmorphic, focused, no marketing chrome. Owner: JENO TV.
`

export const FEATURES = [
  {
    key: 'flow-graph',
    name: 'Flow Graph',
    category: 'core',
    status: 'production',
    purpose: 'The 3D animated knowledge graph that visualizes your topics, articles, videos, social posts, memory entries, and signals as connected nodes.',
    location: { route: '/', leftRailLabel: 'Flow Graph', keyboardShortcut: null },
    capabilities: [
      'Renders ~50-200 nodes in a 3D spring-physics space',
      'Click any node to inspect its details in a side panel',
      'Voice playback of node summaries via NodeVoicePanel',
      'Filter by node type (topic/article/video/social/memory/signal)',
      'Sidebar grouping by tier',
      'Pipeline strip showing ingestion status below the graph',
    ],
    inputs: ['Curated topics', 'Saved articles', 'Saved videos', 'Memory entries', 'Live signals from ingestion'],
    outputs: ['Visual overview', 'Node selection → detail panel', 'Voice narration of selected nodes'],
    related: ['memory', 'topics', 'signals', 'flow-task', 'globe'],
    limitations: [
      'Cannot drag nodes manually (graph is autonomous)',
      'No persistent layout — physics decide positions',
      'Best at <200 nodes; beyond that, palette filtering becomes essential',
    ],
    cost: 'free',
  },
  {
    key: 'memory',
    name: 'Knowledge Base (Memory)',
    category: 'core',
    status: 'production',
    purpose: 'Long-term memory store for personal facts, preferences, identity, rules, project context, and saved insights. Always loaded into every FlowAI chat turn.',
    location: { route: '/memory', leftRailLabel: 'Knowledge Base' },
    capabilities: [
      'Add memory entries via chat ("remember that ...") or directly in /memory',
      'Identity block injected at top of every system prompt — model respects "call me Sir"',
      'Personal Stack: long-form context blob',
      'Tag and search entries',
      'Folder organization',
    ],
    inputs: ['Manual entries', 'Conversational triggers ("remember that...")', 'Imported notes'],
    outputs: ['Persistent context in every chat turn', 'Searchable knowledge base'],
    related: ['chat', 'flow-graph', 'flow-task'],
    limitations: [
      'Local only — not synced across devices (unless Flow Share configured)',
      'No encryption at rest in IndexedDB',
    ],
    cost: 'free',
  },
  {
    key: 'flow-task',
    name: 'Flow Task',
    category: 'core',
    status: 'production',
    purpose: 'Calendar-driven task system. Tasks land on specific days; recurring tasks repeat; chat-created tasks land in tomorrow by default.',
    location: { route: '/flowtask', leftRailLabel: 'FlowTask' },
    capabilities: [
      'Month grid calendar view',
      'Create tasks via chat or inline UI',
      'Recurrence (daily/weekly/monthly)',
      'Drag between days (not yet — see limitations)',
      'Weekend dim styling, today highlight',
    ],
    inputs: ['Manual task creation', 'Chat ("remind me to X tomorrow")', 'Workflow outputs'],
    outputs: ['Scheduled task list', 'Daily reminders'],
    related: ['workflows', 'chat', 'briefs'],
    limitations: [
      'No drag-between-days yet',
      'No timezone awareness (uses local browser time)',
    ],
    cost: 'free',
  },
  {
    key: 'workflows',
    name: 'Workflows',
    category: 'creation',
    status: 'production',
    purpose: 'Multi-step automation library. Each workflow is a sequence of steps (LLM calls, tool calls, side effects). Some run on schedule, some on demand.',
    location: { route: '/workflows', leftRailLabel: 'Workflows' },
    capabilities: [
      'View all defined workflows in src/lib/workflows/workflowData.js',
      'Run any workflow with `isRunnable: true`',
      'See past run logs (Executions tab)',
      'Schedule recurring workflows (Scheduled tab)',
      'Inspect step-by-step output',
    ],
    inputs: ['Workflow definitions', 'User-provided inputs at run time'],
    outputs: ['Step-by-step trace', 'Final artifact (note, draft, scheduled item)'],
    related: ['flow-task', 'chat', 'content-drafts'],
    limitations: [
      'Some workflows defined but isRunnable: false (e.g. wf_inbox_triage at workflowData.js:583)',
      'No visual workflow editor yet — definitions are code',
    ],
    cost: 'free',
  },
  {
    key: 'content-drafts',
    name: 'Content Drafts',
    category: 'creation',
    status: 'production',
    purpose: 'Output bin for AI-generated artifacts — written posts, images, videos, audio. Edit, re-roll, export, or share.',
    location: { route: '/content-drafts', leftRailLabel: 'Content Drafts' },
    capabilities: [
      'Stores all Flow Create outputs',
      'Filter by type (text / image / video / audio)',
      'Edit text drafts inline',
      'Re-roll generation with adjusted prompts',
      'Export to clipboard, file, or push to Buffer (if connected)',
    ],
    inputs: ['Flow Create runs', 'Manual paste-in'],
    outputs: ['Reviewable drafts', 'Exports'],
    related: ['flow-create', 'workflows'],
    limitations: [
      'Empty state needs contextual copy (current bug, in progress)',
    ],
    cost: 'free',
  },
  {
    key: 'flow-create',
    name: 'Flow Create',
    category: 'creation',
    status: 'production',
    purpose: 'Generation panel for images, videos, and audio. Calls Higgsfield (image→video, text→video), Fal.ai, ElevenLabs.',
    location: { route: null, leftRailLabel: null /* opens via QuickChat or composer button */ },
    capabilities: [
      'Image generation via Fal',
      'Image → Video via Higgsfield',
      'Text → Video via Higgsfield',
      'Voice synthesis via ElevenLabs',
      'Outputs land in Content Drafts',
    ],
    inputs: ['Prompts', 'Reference images', 'Voice scripts'],
    outputs: ['Generated media in Content Drafts'],
    related: ['content-drafts', 'workflows'],
    limitations: [
      'Requires connected Higgsfield / Fal / ElevenLabs keys',
      'Generation is async — jobs resume on app reload via mediaGeneration.js',
    ],
    cost: 'requires-connection',
    requires: ['higgsfield', 'fal', 'elevenlabs'],
  },
  {
    key: 'venture-flow',
    name: 'Venture Flow',
    category: 'intelligence',
    status: 'production',
    purpose: 'Multi-stage business idea validation. Walks an idea through Problem → Solution → Market → Business Model → Roadmap with AI-assisted research at each stage.',
    location: { route: '/venture-flow', leftRailLabel: 'Venture Flow' },
    capabilities: [
      'New venture wizard',
      'Stage-by-stage AI research and synthesis',
      'Sprint chat bridge per venture',
      'Printable summary',
      'Persistent ventures in store',
    ],
    inputs: ['Venture idea seed', 'User decisions at each stage'],
    outputs: ['Per-stage research dossier', 'Final venture brief'],
    related: ['workflows', 'documents'],
    limitations: [
      'Stage failure recovery is a known fix area (FlowAgent-VentureFlow-Stage-Failure-Fix.md)',
    ],
    cost: 'free',
  },
  {
    key: 'flow-trade',
    name: 'Flow Trade',
    category: 'intelligence',
    status: 'production',
    purpose: 'Markets surface. Tickers, watchlists, prices, ticker chat, Globe-based view of market geography. Education-only — no order placement except via personal Alpaca key.',
    location: { route: '/flow-trade', leftRailLabel: 'Flow Trade' /* if surfaced */ },
    capabilities: [
      'Ticker price + chart',
      'Watchlist',
      'Per-ticker chat (FlowTradeChat)',
      'Virtualized card list',
      'Progress bar on data fetch',
    ],
    inputs: ['Tickers', 'Watchlist additions'],
    outputs: ['Price data', 'Ticker analysis from chat'],
    related: ['globe', 'flow-money'],
    limitations: [
      'Read-only without Alpaca key; trading requires personal key (Tier 3 connection)',
    ],
    cost: 'free',
  },
  {
    key: 'globe',
    name: 'Globe View',
    category: 'intelligence',
    status: 'production',
    purpose: '3D globe showing geographic distribution of news, signals, or market data. Sister view to Flow Graph but spatial rather than relational.',
    location: { route: '/globe', leftRailLabel: 'Globe' },
    capabilities: [
      'Rotating 3D globe',
      'Markers for events / signals / tickers',
      'Click marker → inspect',
      'GlobeChat per-marker chat',
    ],
    inputs: ['Signals with geolocation', 'Tickers with country tags'],
    outputs: ['Spatial overview', 'Marker inspection'],
    related: ['flow-trade', 'signals'],
    limitations: [
      'Some markers may lack geolocation and don\'t appear',
    ],
    cost: 'free',
  },
  {
    key: 'flow-academy',
    name: 'Flow Academy',
    category: 'intelligence',
    status: 'production',
    purpose: 'Course library. Build, save, export, or share entire courses with progress tracking.',
    location: { route: '/education', leftRailLabel: 'Flow Academy' },
    capabilities: [
      'Build courses from sources or scratch',
      'Track progress per lesson',
      'Export to HTML (renderFlowAcademyExportHTML.js)',
      'Share with Bro via Flow Share (buildCoursePackage strips progress)',
    ],
    inputs: ['Source materials', 'Course outlines'],
    outputs: ['Structured courses', 'HTML exports', 'Shared packages'],
    related: ['documents', 'flow-share'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'flow-code',
    name: 'Flow Code',
    category: 'intelligence',
    status: 'production',
    purpose: 'Code-focused learning + AI assist for software development tasks.',
    location: { route: '/code-academy', leftRailLabel: 'Flow Code' },
    capabilities: ['Code-focused chat', 'Lesson-style structure'],
    inputs: ['Code questions', 'Snippets'],
    outputs: ['Code explanations', 'Review notes'],
    related: ['flow-academy', 'chat'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'documents',
    name: 'Documents',
    category: 'core',
    status: 'production',
    purpose: 'All saved + generated documents. Folder organization, reader view, AI-assist inline.',
    location: { route: '/documents', leftRailLabel: 'My Documents' },
    capabilities: [
      'Folder organization',
      'Reader view with serif font (Roboto Serif)',
      'Inline AI-assist',
      'Export',
    ],
    inputs: ['Manual saves', 'Workflow outputs', 'Imports'],
    outputs: ['Reader view', 'Exports'],
    related: ['chat', 'flow-academy'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'topics',
    name: 'Topics',
    category: 'core',
    status: 'production',
    purpose: 'Curated content groupings. Each topic bundles articles, videos, social posts, and notes around a subject.',
    location: { route: '/topics', leftRailLabel: 'My Topics' },
    capabilities: [
      'Create topics',
      'Add items from any source',
      'Topic detail page with tabs (Articles, Videos, Social, Notes)',
      'Generate topic overview via AI',
      'Export topic as document',
    ],
    inputs: ['Saved items tagged to topic', 'Manual additions'],
    outputs: ['Topic detail view', 'Topic overview document'],
    related: ['flow-graph', 'memory', 'signals'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'signals',
    name: 'Signals',
    category: 'core',
    status: 'production',
    purpose: 'Live feed of newly ingested items. Like an inbox for fresh content.',
    location: { route: '/signals', leftRailLabel: 'Latest Signals' },
    capabilities: [
      'Reverse-chronological feed',
      'Filter by source, type',
      'Promote signal to topic / save / discard',
    ],
    inputs: ['Ingestion worker output'],
    outputs: ['Curated saves', 'Topic assignments'],
    related: ['flow-graph', 'topics'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'chat',
    name: 'FlowAI Chat (Full)',
    category: 'core',
    status: 'production',
    purpose: 'The primary FlowAI conversation surface. Includes the agent loop (multi-step tool calls), persistent threads, and full retrieval pipeline.',
    location: { route: '/chat', leftRailLabel: null /* via TopBar search or composer */ },
    capabilities: [
      'Full retrieval pipeline (identity + docs + memory + integrations)',
      'Agent loop with tool calls (MCP + Daemon)',
      'Persistent conversation threads',
      'Image / video generation via Flow Create',
      'Workflow invocation',
      'Voice input + output',
    ],
    inputs: ['User messages', 'Voice input', 'Pasted content'],
    outputs: ['Streaming text', 'Tool results', 'Generated media', 'Workflow runs'],
    related: ['quickchat', 'memory', 'workflows', 'flow-create'],
    limitations: [
      'Local LLM speed depends on user hardware (Ollama)',
      'Agent loop only runs in full Chat, not QuickChat',
    ],
    cost: 'free',
  },
  {
    key: 'quickchat',
    name: 'Quick Chat',
    category: 'core',
    status: 'production',
    purpose: 'Floating chat launcher available from anywhere. Same retrieval pipeline but no agent loop — for quick Q&A.',
    location: { route: null, leftRailLabel: null /* floating button */ },
    capabilities: [
      'One-shot retrieval-augmented answers',
      'No multi-step agent loop',
      'Stays open as a side panel',
    ],
    inputs: ['Quick questions'],
    outputs: ['Streaming answers'],
    related: ['chat'],
    limitations: ['No tool calls; for image/video gen, redirects to /chat'],
    cost: 'free',
  },
  {
    key: 'integrations',
    name: 'Integrations (MCP)',
    category: 'integration',
    status: 'production',
    purpose: 'Connected services. MCP (Model Context Protocol) servers plus direct API integrations — Telegram, Daemon, ElevenLabs, Fal, Higgsfield, Buffer, VirusTotal, GitHub, Alpaca.',
    location: { route: '/integrations', leftRailLabel: 'Integrations' /* if surfaced */ },
    capabilities: [
      'Connect / disconnect services',
      'Per-integration usage view',
      'Tool catalog browser',
      'Execution log',
      'Use cases gallery',
    ],
    inputs: ['API keys', 'Daemon URLs', 'OAuth tokens'],
    outputs: ['Tool availability in chat', 'Logged executions'],
    related: ['chat', 'workflows', 'flow-create', 'flow-share'],
    limitations: [
      'Some services are personal-tier (Telegram, Alpaca, Gmail, GitHub) — never shared',
      'Daemon required for many tools',
    ],
    cost: 'free',
  },
  {
    key: 'briefs',
    name: 'Briefs',
    category: 'intelligence',
    status: 'production',
    purpose: 'Daily AI-generated digests — news roundup, what changed in your knowledge graph, scheduled task previews.',
    location: { route: '/briefs', leftRailLabel: null /* via TopBar */ },
    capabilities: [
      'Morning news brief',
      'Yesterday brief (changes overnight)',
      'Scheduled digest customization',
    ],
    inputs: ['News fetch (fetchAiNews.js)', 'Signal diff'],
    outputs: ['Digest documents'],
    related: ['yesterday', 'signals', 'chat'],
    limitations: [
      'Duplicate-digest fix landed (FlowAgent-News-Digest-Duplicate-Fix.md)',
    ],
    cost: 'free',
  },
  {
    key: 'yesterday',
    name: 'Yesterday Brief',
    category: 'intelligence',
    status: 'production',
    purpose: 'Catch-up view of what changed in the user\'s knowledge graph and signals since yesterday.',
    location: { route: '/yesterday', leftRailLabel: null /* via TopBar */ },
    capabilities: ['Diff of new signals, new topics, new saves', 'Suggested actions'],
    inputs: ['Signal stream', 'Topic activity'],
    outputs: ['Yesterday summary'],
    related: ['briefs', 'signals'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'alerts',
    name: 'Alerts',
    category: 'core',
    status: 'production',
    purpose: 'Notifications inbox. System events, workflow completions, shared items from Flow Share.',
    location: { route: '/alerts', leftRailLabel: 'Alerts' /* via bell icon */ },
    capabilities: [
      'Filter by category (news, workflow, shared, system)',
      'Mark read / unread',
      'Per-source mute',
    ],
    inputs: ['Workflow events', 'Flow Share inbox', 'System errors'],
    outputs: ['Read state', 'Actions on items'],
    related: ['flow-share', 'workflows'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'operator',
    name: 'Operator Workspace',
    category: 'admin',
    status: 'production',
    purpose: 'Internal control panel — daemon status, MCP debug, voice settings, wake-word config.',
    location: { route: '/operator', leftRailLabel: null /* admin link */ },
    capabilities: [
      'Daemon status + restart',
      'MCP server logs',
      'Voice transcription tests',
      'Wake-word toggle',
    ],
    inputs: [],
    outputs: ['System health'],
    related: ['integrations'],
    limitations: ['Power-user surface; not for daily use'],
    cost: 'free',
  },
  {
    key: 'sitemap',
    name: 'Sitemap',
    category: 'admin',
    status: 'production',
    purpose: 'Visual sitemap of the entire app + health status per page.',
    location: { route: '/sitemap', leftRailLabel: null },
    capabilities: ['Visual page graph', 'Health panel', 'Click to navigate'],
    inputs: [],
    outputs: ['Topology view'],
    related: ['operator'],
    limitations: [],
    cost: 'free',
  },
  // Planned features that the user has asked FlowAI about — surface as "planned"
  {
    key: 'flow-money',
    name: 'Flow Money',
    category: 'intelligence',
    status: 'planned',
    purpose: 'Umbrella for Cash, Invest, Plan, Tax, Property — educational personal finance workspace. 401(k) suite, retirement planning, tax checklists. No advice ever. See FlowAgent-Flow-Money-Full-Feature-Spec.md.',
    location: { route: '/money', leftRailLabel: 'Flow Money (planned)' },
    capabilities: ['Education-only', 'Calculators', 'Refer-out to CPA/EA/advisor'],
    inputs: ['User-supplied numbers', 'Manual cashflow imports'],
    outputs: ['Worked-example math', 'Sensitivity tables'],
    related: ['flow-trade'],
    limitations: [
      'Not yet built',
      'Never gives advice — only education',
      'No Plaid, no Stripe, no payment features',
      'Completely separate from Sayvings',
    ],
    cost: 'free',
  },
  {
    key: 'flow-share',
    name: 'Flow Share',
    category: 'integration',
    status: 'planned',
    purpose: 'Two-user data-sharing layer. Selectively share connections (Higgsfield/ElevenLabs/Fal/Buffer/VT), knowledge (articles/videos/courses/topics), and context (notes/replies). HMAC-authenticated Cloudflare D1+Workers backend. See FlowAgent-Flow-Share-Spec.md.',
    location: { route: '/shared-topics', leftRailLabel: 'Shared Topics (planned)' },
    capabilities: ['Share cards with notes', 'Consent flow', 'Threaded notes', 'Pooled connections'],
    inputs: ['Right-click → Share', 'Share dialog'],
    outputs: ['Pending inbox', 'Shared items', 'Reply threads'],
    related: ['integrations', 'flow-academy', 'alerts'],
    limitations: ['Two-user only', 'No payment features'],
    cost: 'free',
  },
]

// Cross-feature relationship lookup
export const FEATURE_BY_KEY = Object.fromEntries(FEATURES.map(f => [f.key, f]))

// Design constraints + anti-patterns the model should respect
export const PRODUCT_CONSTRAINTS = `
DESIGN LANGUAGE:
- Dark canvas + glassmorphic cards. Teal #14b8a6 primary accent. Purple #a855f7 secondary.
- Soft gradients (top-left teal, bottom-right purple). Dot grid backdrop.
- Plus Jakarta Sans for UI, Atkinson Hyperlegible for chat, Roboto Serif for reader.
- Page transitions: fade out 140ms → fade in 180ms. Never jarring page switches.

HARD CONSTRAINTS:
- No payment features (no Stripe, no Plaid, no monetization rails).
- Flow Money is education-only. Never advisory. Refer-out to CPA/EA/advisor.
- Personal-tier connections (Telegram, Alpaca, Gmail, GitHub) are never shared.
- Local-first wherever possible. Ollama for LLM. IndexedDB for storage.
- Sayvings is a SEPARATE product, not part of FlowAgent. Do not link them.

ANTI-PATTERNS:
- Never auto-VT-scan every URL — only user-supplied + Telegram inbound.
- Never recommend a 401(k) contribution % — show the math, let user decide.
- Never claim "Roth is better than Traditional" — both are right depending on bracket.
- Never silently drift edges (Flow Map edges are derived from data).
- Never repaint the canvas backdrop on route change.
- Never share money-access or personal-data keys (Anti-pattern #60).
`

// Build the prompt block — capped length so we don't blow context window
export function buildProductKnowledgeBlock(routeContext, opts = {}) {
  const maxLen = opts.maxLen || 3500
  const here = FEATURES.find(f => f.location.route === routeContext?.pathname)
                || (routeContext?.viewKey
                    ? FEATURES.find(f => f.key === routeContext.viewKey)
                    : null)

  // Always include: product overview, constraints, current-page deep info,
  // and abbreviated list of every other feature (name + purpose + route).
  const currentPageBlock = here
    ? `CURRENT PAGE — DEEP CONTEXT:
Feature: ${here.name} (key: ${here.key}, status: ${here.status})
Purpose: ${here.purpose}
Capabilities:
${here.capabilities.map(c => `  - ${c}`).join('\n')}
Inputs: ${here.inputs.join(' · ')}
Outputs: ${here.outputs.join(' · ')}
Related features: ${here.related.join(', ')}
Limitations:
${here.limitations.map(l => `  - ${l}`).join('\n')}
${here.requires ? `Requires: ${here.requires.join(', ')}` : ''}
`
    : `CURRENT PAGE: Unknown route (${routeContext?.pathname || 'unset'}). User may be on a transient or admin surface.`

  const otherFeaturesBlock = FEATURES
    .filter(f => f.key !== here?.key)
    .map(f => `  - ${f.name} (${f.location.route || 'no route'}, ${f.status}): ${f.purpose}`)
    .join('\n')

  let block =
    `FLOWAGENT PRODUCT KNOWLEDGE (you are the resident expert on this product):

${PRODUCT_OVERVIEW.trim()}

${currentPageBlock}

OTHER FEATURES IN FLOWAGENT:
${otherFeaturesBlock}

${PRODUCT_CONSTRAINTS.trim()}
`

  // Cap length — drop other-features block first if needed
  if (block.length > maxLen) {
    block =
      `FLOWAGENT PRODUCT KNOWLEDGE (you are the resident expert on this product):

${PRODUCT_OVERVIEW.trim()}

${currentPageBlock}

${PRODUCT_CONSTRAINTS.trim()}
`
  }

  return block
}
```

The manifest is the **single source of truth** for "what FlowAgent does." When a feature ships or changes, update one record here. Maintained in source, version-controlled.

---

## 4. Wiring Into `buildSystemMessage`

### Updated signature

```js
// src/lib/chat/retrieve.js — line 621
export function buildSystemMessage(
  retrieved,
  userQuery = '',
  allMemory = [],
  _topics = [],
  _notes = [],
  intent = 'retrieval_request',
  folders = {},
  overrideContextText = null,
  allDocuments = [],
  recentMessages = [],
  // NEW
  routeContext = null,
  productKnowledge = null,
) {
  // ... existing logic ...
}
```

### Where the new blocks slot in

Two new blocks injected, in this order (after identity, before retrieved docs):

```js
const routeBlock = routeContext ? buildRouteContextBlock(routeContext) : ''
const productBlock = productKnowledge || (routeContext ? buildProductKnowledgeBlock(routeContext) : '')

// Compose final system message:
const final = [
  PERSONALITY,
  identityBlock,            // existing
  routeBlock,               // NEW — where user is
  productBlock,             // NEW — what FlowAgent is
  taskStateBlock,           // existing
  integrationsBlock,        // existing
  docIndexBlock,            // existing
  retrievedContextBlock,    // existing
  factualOverride,          // existing
].filter(Boolean).join('\n\n')
```

### `buildRouteContextBlock`

```js
function buildRouteContextBlock(rc) {
  const focusLine = rc.focus.type
    ? `Selected item: ${rc.focus.type} "${rc.focus.label}"${rc.focus.snippet ? ` — ${rc.focus.snippet}` : ''}`
    : 'No item currently selected.'

  const stateLines = Object.keys(rc.viewState).length
    ? `View state: ${JSON.stringify(rc.viewState)}`
    : ''

  const dwellSec = Math.round((Date.now() - rc.arrivedAt) / 1000)
  const dwellLine = dwellSec > 5 ? `User has been on this page for ${dwellSec}s.` : ''

  return `USER'S CURRENT LOCATION IN FLOWAGENT:
Page: ${rc.viewName} (${rc.pathname})
${focusLine}
${stateLines}
${dwellLine}
When the user references "this", "this page", "this topic", "this workflow", they mean the item above. Be concrete and reference the actual selected item by name.`
}
```

### Update Chat.jsx and QuickChatLauncher.jsx callers

`src/views/Chat.jsx:1517`:
```js
import { getCurrentRouteContext } from '../context/RouteContextProvider'
import { buildProductKnowledgeBlock } from '../lib/flowAI/flowAgentKnowledgeBase'

// ...
const rc = getCurrentRouteContext()
const productKnowledge = buildProductKnowledgeBlock(rc)
const systemMessage = buildSystemMessage(
  retrieved, userQuery, allMemory, allTopics, allNotes, intent, {}, null, allDocs, recentMessages,
  rc,                  // NEW
  productKnowledge,    // NEW
)
```

`src/components/flow/QuickChatLauncher.jsx:335`:
```js
const rc = getCurrentRouteContext()
const productKnowledge = buildProductKnowledgeBlock(rc)
const baseSystemMessage = buildSystemMessage(
  retrieved, text, allMemory, allTopics, allNotes, intent, {}, null, allDocs, [],
  rc,
  productKnowledge,
)
```

Two single-line changes per caller. Backward compatible (params are nullable).

---

## 5. UI Affordances — Surface the Awareness

If FlowAI knows where you are, it should *show* that it knows. Three small UI moves:

### A. QuickChat header chip

When QuickChat opens, the header shows a small chip:

```
Quick Chat                        ◯ Topic Detail · Three.js
                                  ─────────────────────────
```

The chip is read-only, click clears it (sets `routeContext.focus = null` for that turn — useful when the user wants to ask a general question without page bias).

```jsx
// In QuickChatLauncher header
{routeContext?.viewName && (
  <button
    className="route-context-chip"
    onClick={() => clearFocusOverride()}
    title="Click to ask without page context"
  >
    <span className="dot" />
    {routeContext.viewName}
    {routeContext.focus.label && <> · {routeContext.focus.label}</>}
  </button>
)}
```

### B. Suggested prompts respond to the page

`StarterPromptGrid.jsx` already exists. Update it to read `routeContext` and surface page-specific starters:

```js
// src/components/chat/StarterPromptGrid.jsx
const PROMPTS_BY_VIEW = {
  'topic-detail': (rc) => [
    `Summarize what I have saved on "${rc.focus.label}"`,
    `What's new in "${rc.focus.label}" this week?`,
    `Find gaps in my "${rc.focus.label}" coverage`,
  ],
  'workflows': () => [
    `Which workflows can I run right now?`,
    `Show me workflows that need a connection`,
    `Build a workflow that summarizes today's signals`,
  ],
  'memory': () => [
    `What do you know about me?`,
    `What rules should you always follow?`,
    `Forget [...]`,
  ],
  'flow-task': () => [
    `What's on my calendar tomorrow?`,
    `Add a task for next Tuesday`,
    `Move incomplete tasks from yesterday to today`,
  ],
  'content-drafts': () => [
    `Show me drafts I haven't reviewed`,
    `Re-roll the last draft with a tighter tone`,
    `Export the top draft to Buffer`,
  ],
  // ... per-view prompts for the rest of the registry
}

export default function StarterPromptGrid() {
  const rc = useRouteContext()
  const builder = PROMPTS_BY_VIEW[rc?.viewKey] ?? (() => DEFAULT_PROMPTS)
  const prompts = builder(rc)
  return <Grid prompts={prompts} />
}
```

### C. "Tell me about this page" command

Always-available command in QuickChat and Chat:

> `/about` or typing "explain this page"

The handler injects a one-time override system message:
```
The user wants you to explain the current page. Use the CURRENT PAGE block in your context. Cover: what it does, what they can do here, related features, and any gotchas. Concise — under 200 words.
```

Implemented in Chat.jsx command handlers. Returns a structured 4-paragraph answer pulled directly from the active feature record.

---

## 6. Testing & Invariants

### Test: every route in App.jsx has a registry entry

```js
// src/lib/flowAI/__tests__/viewRegistry.test.js
import { VIEW_REGISTRY } from '../viewRegistry'
import APP_ROUTES from '../../../routes-manifest.json'  // generated from App.jsx

test('every app route has a view registry entry', () => {
  for (const route of APP_ROUTES) {
    const match = VIEW_REGISTRY.find(v => v.match.test(route))
    expect(match).toBeDefined()
  }
})
```

### Test: every feature record has required fields

```js
test('feature records are well-formed', () => {
  for (const f of FEATURES) {
    expect(f.key).toBeTruthy()
    expect(f.name).toBeTruthy()
    expect(f.purpose).toBeTruthy()
    expect(['production', 'beta', 'planned', 'experimental']).toContain(f.status)
    expect(f.capabilities.length).toBeGreaterThan(0)
  }
})
```

### Test: cross-references resolve

```js
test('every related-feature key resolves', () => {
  for (const f of FEATURES) {
    for (const r of f.related) {
      expect(FEATURE_BY_KEY[r]).toBeDefined()
    }
  }
})
```

### Manual QA checklist

| Scenario | Expected behavior |
|---|---|
| Navigate to /workflows, open QuickChat, ask "how do I run this?" | FlowAI references the Workflows page, isRunnable flag, and explains run vs schedule tabs |
| Navigate to /topics/three-js, ask "what should I add to this?" | FlowAI references "Three.js" by name, suggests related sources |
| Ask "what does Flow Money do?" from any page | FlowAI returns the planned-feature description, notes it's not yet built |
| Ask "what does Sayvings do?" | FlowAI says Sayvings is a separate product, not part of FlowAgent |
| On Memory page, ask "what do you know about me?" | Existing identity behavior preserved, plus page context noted |
| Spam navigation between views, then ask "what page am I on?" | FlowAI gets the latest |

---

## 7. Token Budget

Adding `routeBlock` (~250 chars) and `productBlock` (~3500 chars cap) to every chat turn means ~1000 extra tokens per turn at most.

The current system prompt budget is ~2-3k tokens (per code comments at retrieve.js line 1526). Adding 1k brings it to ~3-4k. Total context window for Ollama models is typically 8k-32k, so we have headroom.

If token budget becomes tight (small local model, long conversation):
- `buildProductKnowledgeBlock` already caps at 3500 chars and drops the "other features" block first
- Further degradation: drop the `routeBlock`'s viewState JSON
- Last resort: include only the active feature record, not the manifest

---

## 8. Implementation Order

### Phase 1 — Route Context (3 hrs)
1. Create `src/lib/flowAI/viewRegistry.js` with all current routes
2. Create `src/context/RouteContextProvider.jsx`
3. Wire `RouteContextProvider` into App.jsx
4. Wire `getCurrentRouteContext` into Chat.jsx + QuickChatLauncher.jsx
5. Update `buildSystemMessage` signature + add `buildRouteContextBlock`
6. Smoke test: open chat on /topics, see "Page: My Topics" in dev system prompt

### Phase 2 — Per-View Publishing (2 hrs)
1. Topic.jsx → publish focused topic
2. Workflows.jsx → publish selected workflow + tab
3. FlowTask.jsx → publish current month + selected day
4. ContentDrafts.jsx → publish filter + selected draft
5. Memory.jsx → publish active filter
6. Document.jsx → publish document being read
7. VentureFlow detail → publish venture + stage
8. Topic items / saves → publish hovered or focused item

### Phase 3 — Product Knowledge Base (3 hrs)
1. Create `src/lib/flowAI/flowAgentKnowledgeBase.js` with the FEATURES manifest
2. Implement `buildProductKnowledgeBlock`
3. Wire into `buildSystemMessage` + both callers
4. Token-cap testing — verify system prompt stays under budget
5. Test "what does X do?" for every feature key

### Phase 4 — UI Affordances + Tests (1 hr)
1. Route context chip in QuickChat header
2. Context-aware starter prompts in StarterPromptGrid
3. `/about` command in Chat
4. Registry coverage test
5. Feature record schema test
6. Cross-reference resolution test

**Total: 9 hours.**

---

## 9. Acceptance Criteria

1. ✅ `getCurrentRouteContext()` returns a valid object on every page including pathname, viewName, viewKey, focus, viewState
2. ✅ Every route in App.jsx resolves to a registry entry (no "unknown" except for true error states)
3. ✅ Selecting a topic/workflow/document/venture publishes focus to RouteContext within one frame
4. ✅ `buildSystemMessage` receives `routeContext` and `productKnowledge` from both Chat.jsx and QuickChatLauncher.jsx
5. ✅ System prompt includes a CURRENT PAGE block with the user's location and focus
6. ✅ System prompt includes a FlowAgent feature manifest (full or capped)
7. ✅ Token budget stays under 5000 for the system prompt in 99% of cases
8. ✅ Asking "what is this page?" returns an accurate, feature-grounded answer
9. ✅ Asking "how do I use X?" for any FlowAgent feature returns the feature record, not hallucinated guesses
10. ✅ Sayvings questions return "Sayvings is a separate product" exactly
11. ✅ Flow Money questions surface the planned status and constraints (no advice, no Plaid, no Stripe)
12. ✅ Per-view starter prompts in StarterPromptGrid update when navigating
13. ✅ All existing chat behaviors (identity, retrieval, agent loop) remain unchanged

---

## 10. Open Questions

1. **Does focus override on click apply only to QuickChat or to the full Chat too?** Suggest both. The chip can clear it for either.

2. **Should `routeContext` include scroll position?** Probably not in v1 — adds noise without obvious value. Re-evaluate if users ask "answer about what's on screen."

3. **Should the system prompt include cross-references to past sessions?** Tempting, but out of scope here. Memory already provides continuity. Add a separate "session history awareness" spec later if needed.

4. **What about VentureFlow stages — should each stage be a separate registry entry?** Suggest no, just publish stage as part of viewState. Stages are state, not separate views.

5. **How frequently does the manifest go stale?** Once per feature ship. The cost of updating one record is 30 seconds. The cost of not updating is FlowAI lying about your own product. Worth the discipline. Could add a CI lint that fails if a new file under `src/views/` doesn't have a corresponding FEATURES entry within N commits.

6. **Should `buildProductKnowledgeBlock` cache?** Computation is ~1ms — not worth a cache. But the `here` lookup could be memoized in the provider.

7. **What if the user is on a route the registry doesn't recognize (404, deep link to a removed view)?** Block becomes "Unknown route." Model still has the full manifest. Suggest: fine for v1.

---

## 11. Anti-Patterns (Hard "No"s)

| # | Anti-pattern | Why no |
|---|---|---|
| #100 | Letting FlowAI guess about FlowAgent features from training data | It will be wrong; the manifest is the source of truth |
| #101 | Auto-discovering features from filesystem | Code structure isn't the same as user-facing feature surface; the manifest is hand-curated for accuracy |
| #102 | Including the full manifest in EVERY turn even when user query is unrelated | The cap + relevance-prune handles this; don't fetishize completeness |
| #103 | Hardcoding feature names in chat reply templates | Use the manifest, single source of truth |
| #104 | Building a separate "FlowAgent help bot" | The whole point is FlowAI becomes the resident expert; no second bot |
| #105 | Making the manifest user-editable in-product | It's the model's reference, not user content; keep it source-controlled |
| #106 | Letting Sayvings appear in the FlowAgent manifest | Different product; hard separation per memory |
| #107 | Auto-injecting "I see you're on page X" into every reply | The model has the context; let it use it naturally without prefacing every reply |

---

## 12. Cross-References

- `FlowAgent-Canvas-Design-Language.md` — visual layer; this spec adds the intelligence layer
- `FlowAgent-Flow-Money-Full-Feature-Spec.md` — planned feature, referenced in manifest as `flow-money` (status: planned)
- `FlowAgent-Flow-Share-Spec.md` — planned feature, referenced as `flow-share`
- `FlowAgent-Flow-Map-Railway-Snap-UX.md` — palette spec; routeContext could power the palette's AI suggestions
- `src/lib/chat/retrieve.js:621` — where `buildSystemMessage` lives
- `src/views/Chat.jsx:1517` — first caller to update
- `src/components/flow/QuickChatLauncher.jsx:335` — second caller to update

---

**End of spec.**
