// src/lib/flowAI/flowAgentKnowledgeBase.js
// Structured knowledge base of every FlowAgent feature.
// Embed in the system prompt via buildProductKnowledgeBlock() so FlowAI
// can answer product questions from authoritative content, not LLM hallucination.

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
      'Run any workflow with isRunnable: true',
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
    location: { route: '/create', leftRailLabel: 'Flow Create' },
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
    location: { route: '/flow-trade', leftRailLabel: 'Flow Trade' },
    capabilities: [
      'Ticker price + chart',
      'Watchlist',
      'Per-ticker chat (FlowTradeChat)',
      'Virtualized card list',
      'Progress bar on data fetch',
    ],
    inputs: ['Tickers', 'Watchlist additions'],
    outputs: ['Price data', 'Ticker analysis from chat'],
    related: ['globe', 'money-flow'],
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
      "Some markers may lack geolocation and don't appear",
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
    location: { route: '/chat', leftRailLabel: null },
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
    location: { route: null, leftRailLabel: null },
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
    location: { route: '/connections', leftRailLabel: 'Connections' },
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
    location: { route: '/briefs', leftRailLabel: null },
    capabilities: [
      'Morning news brief',
      'Scheduled digest customization',
    ],
    inputs: ['News fetch (fetchAiNews.js)', 'Signal diff'],
    outputs: ['Digest documents'],
    related: ['signals', 'chat'],
    limitations: [
      'Duplicate-digest fix landed (FlowAgent-News-Digest-Duplicate-Fix.md)',
    ],
    cost: 'free',
  },
  {
    key: 'alerts',
    name: 'Alerts',
    category: 'core',
    status: 'production',
    purpose: 'Notifications inbox. System events, workflow completions, shared items from Flow Share.',
    location: { route: '/alerts', leftRailLabel: 'Alerts' },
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
    location: { route: '/operator', leftRailLabel: null },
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
  {
    key: 'money-flow',
    name: 'Money Flow',
    category: 'intelligence',
    status: 'production',
    purpose: 'Personal finance education workspace — Cash, Invest, 401k, Plan, Tax, Property modules. Education and observation only. Never advice.',
    location: { route: '/money-flow', leftRailLabel: 'Money Flow' },
    capabilities: [
      'Cash flow tracking (FlowCash)',
      '401(k) contribution calculators with IRS 2025 limits (SECURE 2.0)',
      'Investment portfolio view (FlowInvest)',
      'Tax opportunity checklists (FlowTax)',
      'Financial planning stubs (FlowPlan, FlowProperty — v2)',
      'Refer-out to CPA/EA/advisor at every decision point',
    ],
    inputs: ['User-supplied numbers', 'Manual cashflow imports'],
    outputs: ['Worked-example math', 'Sensitivity tables', 'Education content'],
    related: ['flow-trade'],
    limitations: [
      'Never gives investment or tax advice — education only',
      'No Plaid, no Stripe, no payment features',
      'No connection to Sayvings (separate product)',
      'Audit log is local only, never synced',
    ],
    cost: 'free',
  },
  {
    key: 'flow-share',
    name: 'Flow Share',
    category: 'integration',
    status: 'planned',
    purpose: 'Two-user data-sharing layer. Selectively share connections, knowledge, and context. HMAC-authenticated Cloudflare D1+Workers backend.',
    location: { route: '/shared-topics', leftRailLabel: null },
    capabilities: ['Share cards with notes', 'Consent flow', 'Threaded notes', 'Pooled connections'],
    inputs: ['Right-click → Share', 'Share dialog'],
    outputs: ['Pending inbox', 'Shared items', 'Reply threads'],
    related: ['integrations', 'flow-academy', 'alerts'],
    limitations: ['Two-user only', 'No payment features', 'Not yet built'],
    cost: 'free',
  },
]

// Cross-feature relationship lookup — O(1) access by key
export const FEATURE_BY_KEY = Object.fromEntries(FEATURES.map(f => [f.key, f]))

// Design constraints + anti-patterns the model must respect
export const PRODUCT_CONSTRAINTS = `
DESIGN LANGUAGE:
- Dark canvas + glassmorphic cards. Teal #14b8a6 primary accent. Purple #a855f7 secondary.
- Soft gradients (top-left teal, bottom-right purple). Dot grid backdrop.
- Plus Jakarta Sans for UI, Atkinson Hyperlegible for chat, Roboto Serif for reader.
- Page transitions: fade out 140ms → fade in 180ms. Never jarring page switches.

HARD CONSTRAINTS:
- No payment features (no Stripe, no Plaid, no monetization rails).
- Money Flow is education-only. Never advisory. Refer-out to CPA/EA/advisor.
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

/**
 * Build the product knowledge block for injection into the system prompt.
 * Capped at maxLen chars to avoid blowing the context window.
 * If over budget, drops the "other features" list first (preserves current-page deep context).
 *
 * @param {object|null} routeContext - from getCurrentRouteContext() — may be null
 * @param {{ maxLen?: number }} opts
 * @returns {string}
 */
// ── What's new ─────────────────────────────────────────────────────────────────
// Keep under ~300 tokens. Update this whenever a significant feature ships.

export const WHATS_NEW = `RECENT FLOWAGENT UPDATES (last 30 days):
- Money Flow V2 shipped: 17 new views — transactions, accounts, goals, tax, property, payroll, investments
- Plaid integration (read-only): bank balances + transactions via Cloudflare worker; Alpaca paper trading
- Flow Trade SMC agent: Smart Money Concepts signals + risk dashboard + 30-day net-worth graph
- Buffer/Higgsfield execution: Flow.AI can now schedule Buffer posts and generate Higgsfield images/video
- API-key tool detail pages fixed: Buffer/Higgsfield tools now open correctly from Connections
- Telegram: video generation request now redirects rather than silently sending an image
- Finny persona layer: 50 locked catchphrases, opener+closer slots for consistent voice
- usePublishFocus wired in 5+ views for chat context awareness
- .money CSS class moved to Roboto Mono (brand compliance)
- V1 Money Flow surface removed — V2 is canonical at /money-flow`

export function buildProductKnowledgeBlock(routeContext, opts = {}) {
  const maxLen = opts.maxLen ?? 3500

  // Find the feature record matching the current page (by route or by viewKey)
  const here = FEATURES.find(f => f.location.route === routeContext?.pathname)
    ?? (routeContext?.viewKey ? FEATURES.find(f => f.key === routeContext.viewKey) : null)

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
${here.limitations.map(l => `  - ${l}`).join('\n')}${here.requires ? `\nRequires: ${here.requires.join(', ')}` : ''}`
    : `CURRENT PAGE: Unknown route (${routeContext?.pathname ?? 'unset'}). User may be on a transient or admin surface.`

  const otherFeaturesBlock = FEATURES
    .filter(f => f.key !== here?.key)
    .map(f => `  - ${f.name} (${f.location.route ?? 'no route'}, ${f.status}): ${f.purpose}`)
    .join('\n')

  let block =
`FLOWAGENT PRODUCT KNOWLEDGE (you are the resident expert on this product):

${PRODUCT_OVERVIEW.trim()}

${currentPageBlock}

OTHER FEATURES IN FLOWAGENT:
${otherFeaturesBlock}

${PRODUCT_CONSTRAINTS.trim()}
`

  // Append WHATS_NEW block before capping
  block += `\n${WHATS_NEW}\n`

  // Cap length — drop other-features block first if over budget
  if (block.length > maxLen) {
    block =
`FLOWAGENT PRODUCT KNOWLEDGE (you are the resident expert on this product):

${PRODUCT_OVERVIEW.trim()}

${currentPageBlock}

${PRODUCT_CONSTRAINTS.trim()}

${WHATS_NEW}
`
  }

  return block
}
