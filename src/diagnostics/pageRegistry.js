// src/diagnostics/pageRegistry.js
// Single source of truth for every routed page in FlowAgent.
// Derived from App.jsx routes + LeftRail NAV_GROUPS.
//
// navStatus values:
//   'landing'  – the root/home page
//   'nav'      – directly in the sidebar nav
//   'child'    – accessible by navigating within a parent page
//   'tab'      – a tab/sub-view inside a parent page
//   'orphaned' – in the router but not reachable via any visible nav
//   'redirect' – a redirect alias, not a real page

// ── Section display groups (mirrors LeftRail groups + orphaned) ───────────────
export const SECTION_REGISTRY = [
  { id: 'core',          label: 'Core',         color: '#818cf8' }, // indigo
  { id: 'intelligence',  label: 'Intelligence',  color: '#a78bfa' }, // violet
  { id: 'knowledge',     label: 'Knowledge',     color: '#38bdf8' }, // sky
  { id: 'learn',         label: 'Learn',         color: '#2dd4bf' }, // teal
  { id: 'create',        label: 'Create & AI',   color: '#22d3ee' }, // cyan
  { id: 'markets',       label: 'Markets',       color: '#34d399' }, // emerald
  { id: 'system',        label: 'System',        color: '#94a3b8' }, // slate
  { id: 'unlinked',      label: 'Unlinked',      color: '#fbbf24' }, // amber
]

// ── Page registry ─────────────────────────────────────────────────────────────
export const PAGE_REGISTRY = [

  // ── Root / Landing ──────────────────────────────────────────────────────────
  {
    id:           'flow-map',
    label:        'Flow Graph',
    path:         '/',
    section:      'core',
    navStatus:    'landing',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/'],
    sourceFile:   'src/views/FlowAgent.jsx',
    description:  '3D knowledge graph. The app landing page.',
  },
  {
    id:           'flow-map-alias',
    label:        'Flow Graph (alias)',
    path:         '/flow',
    section:      'core',
    navStatus:    'redirect',
    isInNav:      false,
    parentId:     'flow-map',
    navPath:      null,
    sourceFile:   'src/views/FlowAgent.jsx',
    description:  'Redirect alias for /. Points to Flow Graph.',
  },
  {
    id:           'memory',
    label:        'Knowledge Base',
    path:         '/memory',
    section:      'core',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/memory'],
    sourceFile:   'src/views/Memory.jsx',
    description:  'Saved knowledge, notes, and research context.',
  },

  // ── Intelligence ────────────────────────────────────────────────────────────
  {
    id:           'signals',
    label:        'Latest Signals',
    path:         '/signals',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/signals'],
    sourceFile:   'src/views/Signals.jsx',
    description:  'Live signals feed from connected sources.',
  },
  {
    id:           'alerts',
    label:        'Alerts',
    path:         '/alerts',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/alerts'],
    sourceFile:   'src/views/Alerts.jsx',
    description:  'Scheduled briefs and alert triggers.',
  },
  {
    id:           'flowtask',
    label:        'FlowTask',
    path:         '/flowtask',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/flowtask'],
    sourceFile:   'src/views/FlowTask.jsx',
    description:  'AI-ranked task queue.',
  },
  {
    id:           'workflows',
    label:        'Workflows',
    path:         '/workflows',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/workflows'],
    sourceFile:   'src/views/Workflows.jsx',
    description:  'Reusable multi-step automation workflows. Three tabs: Workflows, Scheduled, Executions. Tool catalog and use-cases live under /connections.',
  },
  {
    id:           'venture-flow',
    label:        'Venture Flow',
    path:         '/venture-flow',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/venture-flow'],
    sourceFile:   'src/views/VentureFlow.jsx',
    description:  'Startup idea tracker and opportunity pipeline.',
  },
  {
    id:           'token-flow',
    label:        'Token Flow',
    path:         '/token-flow',
    section:      'intelligence',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/token-flow'],
    sourceFile:   'src/views/TokenFlow.jsx',
    description:  'Counts what a prompt costs before it is sent, and what four compression modes save. '
      + 'Entirely local — no network, no storage; the token count is an estimate from character length.',
  },
  {
    id:           'venture-flow-detail',
    label:        'Venture Detail',
    path:         '/venture-flow/:id',
    section:      'intelligence',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'venture-flow',
    navPath:      ['/', '/venture-flow', '/venture-flow/:id'],
    sourceFile:   'src/views/VentureFlowDetail.jsx',
    description:  'Individual venture opportunity detail view.',
  },

  // ── Knowledge ────────────────────────────────────────────────────────────────
  {
    id:           'topics',
    label:        'My Topics',
    path:         '/topics',
    section:      'knowledge',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/topics'],
    sourceFile:   'src/views/Topics.jsx',
    description:  'Topic subscriptions and saved research threads.',
  },
  {
    id:           'topic-detail',
    label:        'Topic Detail',
    path:         '/topic/:slug',
    section:      'knowledge',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'topics',
    navPath:      ['/', '/topics', '/topic/:slug'],
    sourceFile:   'src/views/Topic.jsx',
    description:  'Individual topic page with signals and content.',
  },
  {
    id:           'documents',
    label:        'My Documents',
    path:         '/documents',
    section:      'knowledge',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/documents'],
    sourceFile:   'src/views/Documents.jsx',
    description:  'Uploaded and saved documents.',
  },
  {
    id:           'document-detail',
    label:        'Document Detail',
    path:         '/documents/:id',
    section:      'knowledge',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'documents',
    navPath:      ['/', '/documents', '/documents/:id'],
    sourceFile:   'src/views/Document.jsx',
    description:  'Individual document reader/annotator.',
  },

  // ── Learn ────────────────────────────────────────────────────────────────────
  {
    id:           'education',
    label:        'Flow Academy',
    path:         '/education',
    section:      'learn',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/education'],
    sourceFile:   'src/views/Education.jsx',
    description:  'Structured learning resources and courses.',
  },
  {
    id:           'code-academy',
    label:        'Flow Code',
    path:         '/code-academy',
    section:      'learn',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/code-academy'],
    sourceFile:   'src/views/CodeAcademy.jsx',
    description:  'Interactive coding curriculum.',
  },

  // ── Create & AI ──────────────────────────────────────────────────────────────
  {
    id:           'create',
    label:        'Flow Create',
    path:         '/create',
    section:      'create',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/create'],
    sourceFile:   'src/views/FlowCreate.jsx',
    description:  'AI image, video and content generation.',
  },
  {
    id:           'chat',
    label:        'Ask Flow.AI',
    path:         '/chat',
    section:      'create',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/chat'],
    sourceFile:   'src/views/Chat.jsx',
    description:  'Agentic AI chat with MCP tool access.',
  },
  {
    id:           'chat-session',
    label:        'Chat Session',
    path:         '/chat/:id',
    section:      'create',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'chat',
    navPath:      ['/', '/chat', '/chat/:id'],
    sourceFile:   'src/views/Chat.jsx',
    description:  'Individual saved chat session.',
  },

  // ── Markets ──────────────────────────────────────────────────────────────────
  {
    id:           'flow-trade',
    label:        'Flow Trade',
    path:         '/flow-trade',
    section:      'markets',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/flow-trade'],
    sourceFile:   'src/views/FlowTrade.jsx',
    description:  'Paper-trading workspace with AI assistant.',
  },
  {
    id:           'globe',
    label:        'Flow Globe',
    path:         '/globe',
    section:      'markets',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/globe'],
    sourceFile:   'src/views/GlobeView.jsx',
    description:  'Global market data on a 3D globe.',
  },

  // ── System ───────────────────────────────────────────────────────────────────
  {
    id:           'connections',
    label:        'Connections',
    path:         '/connections',
    section:      'system',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/connections'],
    sourceFile:   'src/mcp/pages/MCPIntegrationsPage.jsx',
    description:  'MCP integrations and connected tools.',
  },
  {
    id:           'connections-detail',
    label:        'Integration Detail',
    path:         '/connections/:id',
    section:      'system',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'connections',
    navPath:      ['/', '/connections', '/connections/:id'],
    sourceFile:   'src/mcp/pages/MCPIntegrationDetailPage.jsx',
    description:  'Individual integration config and tool list.',
  },
  {
    id:           'connections-tools',
    label:        'Tool Catalog',
    path:         '/connections/tools',
    section:      'system',
    navStatus:    'tab',
    isInNav:      false,
    parentId:     'connections',
    navPath:      ['/', '/connections', '/connections/tools'],
    sourceFile:   'src/mcp/pages/MCPToolCatalogPage.jsx',
    description:  'All available MCP tools across integrations.',
  },
  {
    id:           'connections-tool-detail',
    label:        'Tool Detail',
    path:         '/connections/tools/:toolId',
    section:      'system',
    navStatus:    'child',
    isInNav:      false,
    parentId:     'connections-tools',
    navPath:      ['/', '/connections', '/connections/tools', '/connections/tools/:toolId'],
    sourceFile:   'src/mcp/pages/MCPToolDetailPage.jsx',
    description:  'Individual MCP tool configuration.',
  },
  {
    id:           'connections-log',
    label:        'Execution Log',
    path:         '/connections/log',
    section:      'system',
    navStatus:    'tab',
    isInNav:      false,
    parentId:     'connections',
    navPath:      ['/', '/connections', '/connections/log'],
    sourceFile:   'src/mcp/pages/MCPExecutionLogPage.jsx',
    description:  'History of MCP tool executions.',
  },
  {
    id:           'connections-use-cases',
    label:        'Use Cases',
    path:         '/connections/use-cases',
    section:      'system',
    navStatus:    'tab',
    isInNav:      false,
    parentId:     'connections',
    navPath:      ['/', '/connections', '/connections/use-cases'],
    sourceFile:   'src/mcp/pages/MCPUseCasesPage.jsx',
    description:  'Suggested use cases for connected tools.',
  },
  {
    id:           'system',
    label:        'System',
    path:         '/system',
    section:      'system',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/system'],
    sourceFile:   'src/views/SystemPanel.jsx',
    description:  'Daemon health, scheduler, and execution engine.',
  },
  {
    id:           'sitemap',
    label:        'Sitemap',
    path:         '/sitemap',
    section:      'system',
    navStatus:    'nav',
    isInNav:      true,
    parentId:     null,
    navPath:      ['/', '/sitemap'],
    sourceFile:   'src/views/Sitemap.jsx',
    description:  'App structure map and runtime error log.',
  },

  // ── Unlinked / Orphaned ──────────────────────────────────────────────────────
  {
    id:           'search',
    label:        'Search',
    path:         '/search',
    section:      'unlinked',
    navStatus:    'orphaned',
    isInNav:      false,
    parentId:     null,
    navPath:      null,
    sourceFile:   'src/views/Search.jsx',
    description:  'Full-text search page. Not linked from sidebar.',
  },
  {
    id:           'operator',
    label:        'Operator',
    path:         '/operator',
    section:      'unlinked',
    navStatus:    'orphaned',
    isInNav:      false,
    parentId:     null,
    navPath:      null,
    sourceFile:   'src/views/OperatorWorkspace.jsx',
    description:  'Operator AI workspace. Not linked from sidebar.',
  },
  {
    id:           'operator-terminal',
    label:        'Operator Terminal',
    path:         '/operator/terminal',
    section:      'unlinked',
    navStatus:    'orphaned',
    isInNav:      false,
    parentId:     'operator',
    navPath:      null,
    sourceFile:   'src/views/TerminalControlView.jsx',
    description:  'Terminal control interface within Operator.',
  },
  {
    id:           'operator-settings',
    label:        'Operator Settings',
    path:         '/operator/settings',
    section:      'unlinked',
    navStatus:    'orphaned',
    isInNav:      false,
    parentId:     'operator',
    navPath:      null,
    sourceFile:   'src/views/OperatorSettings.jsx',
    description:  'Operator configuration. Not linked from sidebar.',
  },
  {
    id:           'briefs',
    label:        'Briefs',
    path:         '/briefs',
    section:      'unlinked',
    navStatus:    'redirect',
    isInNav:      false,
    parentId:     'alerts',
    navPath:      null,
    sourceFile:   'src/views/Alerts.jsx',
    description:  'Legacy /briefs path — now merged into /alerts (briefs tab).',
  },
  {
    id:           'venture-scope',
    label:        'Venture Scope',
    path:         '/venture-scope',
    section:      'unlinked',
    navStatus:    'redirect',
    isInNav:      false,
    parentId:     'venture-flow',
    navPath:      null,
    sourceFile:   null,
    description:  'Legacy /venture-scope path — redirects to /venture-flow.',
  },
]

// ── Widget / cross-page connections ──────────────────────────────────────────
// These are persistent UI elements that appear on multiple pages and create
// a visible link to another part of the app — separate from the sidebar hierarchy.

export const WIDGET_CONNECTIONS = [
  {
    id:          'quickchat',
    label:       'Flow.AI Widget',
    description: 'Inline contextual AI panel (QuickChatLauncher). Floating pill at bottom-center. Shares the full chat pipeline — retrieve docs, stream Ollama, TTS, tool calls. Appears on every non-workspace, non-chat page.',
    targetPageId: 'chat',
    sourceFile:  'src/components/flow/QuickChatLauncher.jsx',
    // From App.jsx: !isWorkspace && !location.pathname.startsWith('/chat')
    // WORKSPACE_ROUTES = ['/flow-trade', '/globe']
    absentOnPaths: ['/flow-trade', '/globe'],
    absentOnPathPrefix: ['/chat'],
  },
]

/**
 * Returns the widget connections outgoing FROM a given page
 * (i.e. widgets rendered on that page that link to another page).
 */
export function getOutgoingWidgets(pageId) {
  const page = getPageById(pageId)
  if (!page || page.navStatus === 'redirect') return []

  return WIDGET_CONNECTIONS.filter(widget => {
    // Not on the target page itself
    if (page.id === widget.targetPageId) return false
    // Not on excluded paths
    if (widget.absentOnPaths.includes(page.path)) return false
    // Not on excluded prefixes
    if (widget.absentOnPathPrefix?.some(pfx => page.path.startsWith(pfx))) return false
    return true
  })
}

/**
 * Returns widgets that point TO a given page, with the list of source page IDs.
 */
export function getIncomingWidgets(pageId) {
  return WIDGET_CONNECTIONS
    .filter(w => w.targetPageId === pageId)
    .map(widget => {
      const sourcePages = PAGE_REGISTRY.filter(p => {
        if (p.navStatus === 'redirect') return false
        if (p.id === widget.targetPageId) return false
        if (widget.absentOnPaths.includes(p.path)) return false
        if (widget.absentOnPathPrefix?.some(pfx => p.path.startsWith(pfx))) return false
        return true
      })
      return { ...widget, sourcePageIds: sourcePages.map(p => p.id), count: sourcePages.length }
    })
    .filter(w => w.count > 0)
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Return the page entry for a given route path (exact match only). */
export function getPageByPath(path) {
  return PAGE_REGISTRY.find(p => p.path === path) ?? null
}

/** Return the page entry by id. */
export function getPageById(id) {
  return PAGE_REGISTRY.find(p => p.id === id) ?? null
}

/** Return direct children of a page (parentId === id). */
export function getChildPages(id) {
  return PAGE_REGISTRY.filter(p => p.parentId === id)
}

/** Return pages belonging to a section, excluding children (top-level of section). */
export function getSectionTopPages(sectionId) {
  return PAGE_REGISTRY.filter(p => p.section === sectionId && (p.parentId === null || getPageById(p.parentId)?.section !== sectionId))
}

/** Best-effort match: does a concrete route path match a registry entry's pattern?
 *  e.g. '/topic/ai-news' matches '/topic/:slug' */
export function matchPageForPath(concretePath) {
  // Exact match first
  const exact = PAGE_REGISTRY.find(p => p.path === concretePath)
  if (exact) return exact
  // Pattern match: replace :param segments with [^/]+ regex
  for (const page of PAGE_REGISTRY) {
    if (!page.path.includes(':')) continue
    const pattern = page.path
      .replace(/\//g, '\\/')
      .replace(/:[\w]+/g, '[^/]+')
    if (new RegExp(`^${pattern}$`).test(concretePath)) return page
  }
  return null
}

// ── Data system nodes ─────────────────────────────────────────────────────────
// Backend / infrastructure systems that pages connect to at runtime.
export const DATA_SYSTEM_NODES = [
  { id: 'ollama',       label: 'Ollama AI',     color: '#a78bfa', desc: 'Local LLM inference — streaming chat, embeddings, AI ranking' },
  { id: 'app-store',    label: 'App Store',      color: '#38bdf8', desc: 'Zustand global state: topics, signals, docs, chat history' },
  { id: 'mcp-storage',  label: 'MCP Storage',    color: '#34d399', desc: 'Local MCP tool registry, integration configs, execution log' },
  { id: 'memory-index', label: 'Memory Index',   color: '#22d3ee', desc: 'Vector memory index for semantic retrieval and context' },
  { id: 'local-files',  label: 'Local Files',    color: '#fbbf24', desc: 'Local filesystem: documents, connections.json, media exports' },
  { id: 'telegram',     label: 'Telegram Bot',   color: '#60a5fa', desc: 'Telegram polling — inbound commands, outbound AI replies' },
  { id: 'signal-feed',  label: 'Signal Feed',    color: '#fb923c', desc: 'RSS / aggregator adapter (SearXNG, Jina, etc.)' },
  { id: 'market-data',  label: 'Market Data',    color: '#4ade80', desc: 'Price APIs, market indices, global financial data' },
  { id: 'media-api',    label: 'Media APIs',     color: '#f472b6', desc: 'Image & video generation (Fal.ai, Replicate, etc.)' },
  { id: 'error-store',  label: 'Error Store',    color: '#f87171', desc: 'Runtime error capture: console.error, onerror, rejections' },
]

// ── Data type colour palette ──────────────────────────────────────────────────
export const DATA_TYPE_META = {
  ai:        { color: '#a78bfa', label: 'AI / LLM'    },
  state:     { color: '#38bdf8', label: 'App State'   },
  tools:     { color: '#34d399', label: 'MCP Tools'   },
  memory:    { color: '#22d3ee', label: 'Memory'      },
  files:     { color: '#fbbf24', label: 'Local Files' },
  messaging: { color: '#60a5fa', label: 'Messaging'   },
  feeds:     { color: '#fb923c', label: 'Signal Feed' },
  market:    { color: '#4ade80', label: 'Market Data' },
  media:     { color: '#f472b6', label: 'Media'       },
  errors:    { color: '#f87171', label: 'Errors'      },
}

// ── Data connections (page → data system) ────────────────────────────────────
// from: page id, to: DATA_SYSTEM_NODES id, dataType: key in DATA_TYPE_META
export const DATA_CONNECTIONS = [
  // ── AI inference (Ollama) ────────────────────────────────────────────────
  { from: 'chat',            to: 'ollama',        dataType: 'ai',        label: 'stream inference'  },
  { from: 'flowtask',        to: 'ollama',        dataType: 'ai',        label: 'AI task ranking'   },
  { from: 'workflows',       to: 'ollama',        dataType: 'ai',        label: 'AI steps'          },
  { from: 'flow-trade',      to: 'ollama',        dataType: 'ai',        label: 'trade analysis'    },
  { from: 'venture-flow',    to: 'ollama',        dataType: 'ai',        label: 'opportunity score' },
  { from: 'document-detail', to: 'ollama',        dataType: 'ai',        label: 'doc analysis'      },
  { from: 'create',          to: 'ollama',        dataType: 'ai',        label: 'content gen'       },

  // ── App Store (Zustand) ──────────────────────────────────────────────────
  { from: 'flow-map',        to: 'app-store',     dataType: 'state',     label: 'graph data'        },
  { from: 'signals',         to: 'app-store',     dataType: 'state',     label: 'signal feed'       },
  { from: 'alerts',          to: 'app-store',     dataType: 'state',     label: 'alert rules'       },
  { from: 'flowtask',        to: 'app-store',     dataType: 'state',     label: 'task queue'        },
  { from: 'workflows',       to: 'app-store',     dataType: 'state',     label: 'workflow defs'     },
  { from: 'topics',          to: 'app-store',     dataType: 'state',     label: 'topic subs'        },
  { from: 'documents',       to: 'app-store',     dataType: 'state',     label: 'doc list'          },
  { from: 'chat',            to: 'app-store',     dataType: 'state',     label: 'chat history'      },
  { from: 'memory',          to: 'app-store',     dataType: 'state',     label: 'memory nodes'      },
  { from: 'venture-flow',    to: 'app-store',     dataType: 'state',     label: 'venture pipeline'  },

  // ── MCP Storage ──────────────────────────────────────────────────────────
  { from: 'chat',            to: 'mcp-storage',   dataType: 'tools',     label: 'tool calls'        },
  { from: 'workflows',       to: 'mcp-storage',   dataType: 'tools',     label: 'tool execution'    },
  { from: 'connections',     to: 'mcp-storage',   dataType: 'tools',     label: 'integration cfg'   },

  // ── Memory Index ─────────────────────────────────────────────────────────
  { from: 'chat',            to: 'memory-index',  dataType: 'memory',    label: 'retrieve context'  },
  { from: 'memory',          to: 'memory-index',  dataType: 'memory',    label: 'index docs'        },
  { from: 'document-detail', to: 'memory-index',  dataType: 'memory',    label: 'embed chunks'      },
  { from: 'documents',       to: 'memory-index',  dataType: 'memory',    label: 'doc ingestion'     },

  // ── Documents → AI inference ──────────────────────────────────────────────
  { from: 'documents',       to: 'ollama',        dataType: 'ai',        label: 'AI doc ranking'    },

  // ── Local Files ──────────────────────────────────────────────────────────
  { from: 'documents',       to: 'local-files',   dataType: 'files',     label: 'read docs'         },
  { from: 'connections',     to: 'local-files',   dataType: 'files',     label: 'connections.json'  },
  { from: 'create',          to: 'local-files',   dataType: 'files',     label: 'save media'        },

  // ── Telegram Bot ─────────────────────────────────────────────────────────
  { from: 'connections',     to: 'telegram',      dataType: 'messaging', label: 'bot config'        },
  { from: 'connections',     to: 'ollama',        dataType: 'ai',        label: 'Telegram AI reply' },

  // ── Signal Feed ──────────────────────────────────────────────────────────
  { from: 'signals',         to: 'signal-feed',   dataType: 'feeds',     label: 'pull signals'      },
  { from: 'topic-detail',    to: 'signal-feed',   dataType: 'feeds',     label: 'topic signals'     },

  // ── Market Data ──────────────────────────────────────────────────────────
  { from: 'flow-trade',      to: 'market-data',   dataType: 'market',    label: 'price feed'        },
  { from: 'globe',           to: 'market-data',   dataType: 'market',    label: 'global data'       },

  // ── Media APIs ───────────────────────────────────────────────────────────
  { from: 'create',          to: 'media-api',     dataType: 'media',     label: 'gen requests'      },

  // ── Error Store ──────────────────────────────────────────────────────────
  { from: 'system',          to: 'error-store',   dataType: 'errors',    label: 'error log'         },
  { from: 'sitemap',         to: 'error-store',   dataType: 'errors',    label: 'diagnostics'       },
]

// ── Modal / Overlay registry ──────────────────────────────────────────────────
// UI overlays that aren't routes: panels, dialogs, modals.
// scope: 'global' = mounted at app root, always available
//        'page'   = rendered within a specific page/component
export const MODAL_REGISTRY = [
  // ── Global (App root) ───────────────────────────────────────────────────
  {
    id:             'flow-create-panel',
    label:          'Flow Create Panel',
    scope:          'global',
    triggerPageIds: null,
    parentPageId:   'flow-create',
    trigger:        'flow-create:open event · /create route',
    sourceFile:     'src/components/create/FlowCreatePanel.jsx',
    description:    'Slide-in panel for AI content generation (images, video, text). Accessible from any page or the /create route.',
  },
  {
    id:             'confirm-dialog',
    label:          'Confirm Dialog',
    scope:          'global',
    triggerPageIds: null,
    trigger:        'useConfirm() hook',
    sourceFile:     'src/components/ui/ConfirmDialog.jsx',
    description:    'Generic yes / no confirmation overlay used throughout the app.',
  },
  {
    id:             'approval-dialog',
    label:          'Approval Dialog',
    scope:          'global',
    triggerPageIds: ['chat', 'workflows', 'operator'],
    trigger:        'Agent action requiring human approval',
    sourceFile:     'src/components/ui/ApprovalDialog.jsx',
    description:    'Human-in-the-loop gate shown when an agent wants to run a sensitive tool.',
  },
  // ── Knowledge ───────────────────────────────────────────────────────────
  {
    id:             'new-topic-modal',
    label:          'New Topic',
    scope:          'page',
    triggerPageIds: ['topics'],
    trigger:        '+ New Topic button',
    sourceFile:     'src/components/topic/NewTopicModal.jsx',
    description:    'Create or import a new research topic with seed keywords.',
  },
  {
    id:             'summary-modal',
    label:          'Topic Summary',
    scope:          'page',
    triggerPageIds: ['topic-detail'],
    trigger:        'Summary button on topic card',
    sourceFile:     'src/components/topic/SummaryModal.jsx',
    description:    'AI-generated summary of a topic with key highlights.',
  },
  {
    id:             'paste-document-modal',
    label:          'Paste Document',
    scope:          'page',
    triggerPageIds: ['documents'],
    trigger:        'Paste text button',
    sourceFile:     'src/components/document/PasteDocumentModal.jsx',
    description:    'Create a new document by pasting text content directly.',
  },
  {
    id:             'url-ingest-modal',
    label:          'URL Ingest',
    scope:          'page',
    triggerPageIds: ['documents'],
    trigger:        'Import from URL',
    sourceFile:     'src/components/ingest/UrlIngestModal.jsx',
    description:    'Fetch and parse a web page URL as a document.',
  },
  {
    id:             'video-player-modal',
    label:          'Video Player',
    scope:          'page',
    triggerPageIds: ['signals', 'topic-detail'],
    trigger:        'Video card click',
    sourceFile:     'src/components/content/VideoPlayerModal.jsx',
    description:    'In-app video player with transcript overlay and note-taking.',
  },
  // ── Intelligence / Signals ──────────────────────────────────────────────
  {
    id:             'brief-modal',
    label:          'Brief Detail',
    scope:          'page',
    triggerPageIds: ['alerts'],
    trigger:        'Brief card click',
    sourceFile:     'src/components/briefs/BriefModal.jsx',
    description:    'Full brief detail with source links and AI summary.',
  },
  {
    id:             'workflow-run-modal',
    label:          'Workflow Run',
    scope:          'page',
    triggerPageIds: ['workflows'],
    trigger:        'Run workflow button',
    sourceFile:     'src/views/workflows/WorkflowRunModal.jsx',
    description:    'Configure inputs and trigger a workflow execution run.',
  },
  // ── Markets ─────────────────────────────────────────────────────────────
  {
    id:             'signal-detail-modal',
    label:          'Signal Detail',
    scope:          'page',
    triggerPageIds: ['flow-trade'],
    trigger:        'Signal card click',
    sourceFile:     'src/flow-trade/SignalDetailModal.jsx',
    description:    'Trade signal detail with risk metrics and entry points.',
  },
]
