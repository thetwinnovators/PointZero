// src/lib/flowAI/flowAgentKnowledgeBase.js
// Structured knowledge base of every FlowAgent feature.
// Embed in the system prompt via buildProductKnowledgeBlock() so FlowAI
// can answer product questions from authoritative content, not LLM hallucination.

export const PRODUCT_OVERVIEW = `
FlowAgent is a local-first AI workspace combining a knowledge graph (Flow Graph),
content saving + retrieval, automated workflows (Workflows + Flow Task), AI-assisted
creation (Flow Create + Flow Drafts), market data exploration (Flow Trade + Globe),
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
    name: 'Flow Drafts',
    category: 'creation',
    status: 'production',
    purpose: 'Output bin for AI-generated artifacts — written posts, images, videos, audio. Edit, re-roll, export, or share.',
    location: { route: '/content-drafts', leftRailLabel: 'Flow Drafts' },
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
      'Outputs land in Flow Drafts',
    ],
    inputs: ['Prompts', 'Reference images', 'Voice scripts'],
    outputs: ['Generated media in Flow Drafts'],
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
    key: 'flow-reports',
    name: 'Flow Reports',
    category: 'intelligence',
    status: 'production',
    purpose: 'Static analysis of a code repository on this machine. Point it at a folder and it reads the code and reports in fifteen sections, from error handling to security and accessibility. It is about software quality — nothing to do with money, transactions or financial metrics.',
    location: { route: '/flow-reports', leftRailLabel: 'Flow Reports' },
    capabilities: [
      'Reads a local folder and scores fifteen sections out of 100',
      'Findings carry severity, confidence, evidence with file paths, and a recommendation',
      'Responses: write an account of what was done about a finding, edit it, delete it',
      'Import responses from a Markdown document that answers the report',
      'Resolve a finding, mark it not applicable, or leave a response on record',
      'Exports a Markdown and a PDF per run, plus one Markdown per section',
      'Run history with a score trend; runs that produced nothing can be removed',
    ],
    inputs: ['A repository folder on this machine', 'A response document answering a previous report'],
    outputs: ['Scored sections', 'Findings with evidence', 'Markdown and PDF reports'],
    related: ['poschi-reports', 'flow-code', 'agent-watch'],
    limitations: [
      'Static analysis only — nothing in the repository is executed, installed or built',
      'Reads only inside the folder chosen, never outside it',
      'A score is a measurement; resolving a finding records a claim about work done, not a measurement',
    ],
    cost: 'free',
  },
  {
    key: 'token-flow',
    name: 'Token Flow',
    category: 'tools',
    status: 'production',
    purpose: 'Counts the tokens in a piece of text and cuts it down so it fits a model context window. For trimming prompts and documents before sending them to an LLM — not a cryptocurrency or payments feature.',
    location: { route: '/token-flow', leftRailLabel: 'Token Flow' },
    capabilities: [
      'Counts tokens and characters as you type or paste',
      'Four reduction modes that shorten text deterministically',
      'Optional rewrite by the local model, with a stated character limit',
      'Upload a file instead of pasting',
      'Runs standalone in a browser as well as inside FlowAgent',
    ],
    inputs: ['Pasted text', 'An uploaded text file'],
    outputs: ['Token and character counts', 'Reduced or rewritten text'],
    related: ['chat', 'documents'],
    limitations: [
      'The local model can only rewrite what fits its context window; the limit is shown on screen',
    ],
    cost: 'free',
  },
  {
    key: 'poschi-reports',
    name: 'POSCHI Reports',
    category: 'intelligence',
    status: 'production',
    purpose: 'The reports FlowAgent produces about the POSCHI product specifically, kept apart from the general repository analysis.',
    location: { route: '/poschi/reports', leftRailLabel: 'POSCHI Reports' },
    capabilities: ['Lists POSCHI reports', 'Opens a report and its findings'],
    inputs: ['POSCHI analysis runs'],
    outputs: ['Reports and findings'],
    related: ['flow-reports', 'agent-watch'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'agent-watch',
    name: 'Agent Watch',
    category: 'intelligence',
    status: 'production',
    purpose: 'Watches what the background agents are doing — what has run, what is running and what they produced.',
    location: { route: '/agent-watch', leftRailLabel: 'Agent Watch' },
    capabilities: ['Shows agent activity', 'Surfaces what each run produced'],
    inputs: ['Agent and daemon activity'],
    outputs: ['Activity view'],
    related: ['flow-reports', 'workflows', 'operator'],
    limitations: [],
    cost: 'free',
  },
  {
    key: 'flow-code',
    name: 'Flow Code',
    category: 'intelligence',
    status: 'production',
    purpose: 'Yes — FlowAgent teaches programming, and this is where. A full Python course you work through in the browser, writing and running real code as you go. Python is the track that is built; seven more are listed as coming.',
    location: { route: '/code-academy', leftRailLabel: 'Flow Code' },
    capabilities: [
      'A Python curriculum of 86 lessons, from "What is Python?" and your first program onwards',
      'Write and run Python in the page itself — Pyodide executes it in the browser, nothing is installed',
      'Progress is kept as you work through the lessons',
      'A language picker listing what is available and what is not',
    ],
    inputs: ['Nothing — the course is already here', 'Code you write in the lesson'],
    outputs: ['Lessons worked through', 'Code you have run', 'Progress through the track'],
    related: ['flow-academy', 'chat'],
    limitations: [
      'Python is the only track built. JavaScript, HTML, CSS, SQL, TypeScript, React and Node.js are shown as coming soon and cannot be started yet',
      'The Python runtime is fetched from a CDN the first time, so the first run needs a connection',
    ],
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

/**
 * The feature a question is about, found by name in the text.
 *
 * Longest name first, so "Flow Reports" is not matched as "Flow" by something
 * else, and word-bounded so "Flow Code" does not match inside "Flow Coder".
 * Returns null when the question names nothing, which is the common case.
 */
export function featureFromQuery(query) {
  const text = String(query || '').toLowerCase()
  if (!text) return null
  return [...FEATURES]
    .sort((a, b) => b.name.length - a.name.length)
    .find((f) => new RegExp(`\\b${f.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
      .test(text)) ?? null
}

/** One feature, in full. */
function deepBlock(f, heading) {
  return `${heading}
Feature: ${f.name} (key: ${f.key}, status: ${f.status})
Route: ${f.location.route ?? 'no route'}
Purpose: ${f.purpose}
Capabilities:
${f.capabilities.map(c => `  - ${c}`).join('\n')}
Inputs: ${f.inputs.join(' · ')}
Outputs: ${f.outputs.join(' · ')}
Related features: ${f.related.join(', ')}
Limitations:
${f.limitations.map(l => `  - ${l}`).join('\n')}${f.requires ? `\nRequires: ${f.requires.join(', ')}` : ''}`
}

/**
 * What FlowAgent is, for a model answering questions about it.
 *
 * ── The list of features is never dropped ────────────────────────────────────
 *
 * An earlier version capped the block and, when over budget, rebuilt it without
 * the one-line list of every feature. That list is the whole point: without it
 * the model has no idea Flow Academy or Token Flow exist, and it answers from
 * whatever documents retrieval happened to supply — which is how "Flow Reports"
 * came back as a view of financial metrics and transactions. The list is the
 * last thing to go, not the first. What gets trimmed instead is the deep
 * context, which is a luxury beside knowing the thing exists at all.
 *
 * ── The question is read, not just the route ─────────────────────────────────
 *
 * Somebody standing on Flow Reports may ask about Flow Academy. Naming a
 * feature in the question pulls that feature's full record in, so the answer
 * comes from the record rather than from the name alone.
 */
export function buildProductKnowledgeBlock(routeContext, opts = {}) {
  // The feature list alone is ~4,500 characters across 27 features, and it is
  // the part that must never be dropped. The budget is set above it with room
  // for one feature in full, rather than below it as the old 3,500 was.
  const maxLen = opts.maxLen ?? 7500

  // Find the feature record matching the current page (by route or by viewKey)
  const here = FEATURES.find(f => f.location.route === routeContext?.pathname)
    ?? (routeContext?.viewKey ? FEATURES.find(f => f.key === routeContext.viewKey) : null)

  const asked = featureFromQuery(opts.query)

  const currentPageBlock = here
    ? deepBlock(here, 'CURRENT PAGE — DEEP CONTEXT:')
    : `CURRENT PAGE: Unknown route (${routeContext?.pathname ?? 'unset'}). User may be on a transient or admin surface.`

  // The feature the question named, when it is not already the one in full.
  const askedBlock = asked && asked.key !== here?.key
    ? `\n${deepBlock(asked, 'THE FEATURE THIS QUESTION IS ABOUT:')}\n`
    : ''

  // Every feature, one line each, with nothing filtered out.
  //
  // Not even the one already described in full above. Filtering the current or
  // asked-about feature out of this list saves a line and costs correctness:
  // the deep blocks are the first thing trimmed when the budget is tight, so a
  // feature excluded from here on the grounds that it appears above can end up
  // in neither. A repeated line is cheap; a missing feature is the whole bug.
  const allFeaturesBlock = FEATURES
    .map(f => `  - ${f.name} (${f.location.route ?? 'no route'}, ${f.status}): ${f.purpose}`)
    .join('\n')

  // Named as what it is. This is not reference material handed to an outsider;
  // it is the app describing itself to the part of itself that answers
  // questions. The wording matters: "knowledge base" invited the model to treat
  // it as another retrieved source and to say it had no document on a feature,
  // with the feature described two lines above.
  const head = `FLOWAGENT PRODUCT KNOWLEDGE — THIS IS SELF-KNOWLEDGE, NOT A DOCUMENT.
You are part of FlowAgent. This is what you are part of. Answer questions about
any of it directly and without hedging, the way somebody says what their own
hands do. Never describe it as a document, and never say one is missing.

${PRODUCT_OVERVIEW.trim()}
`

  const featureList = `
EVERY FEATURE IN FLOWAGENT:
${allFeaturesBlock}

If a question names one of these, answer from this list and from any deep context
above it. Never answer a question about a FlowAgent feature from retrieved
documents or from general knowledge — the documents are the user's own research
and say nothing about this product. If a feature is not listed here, say it is
not a FlowAgent feature rather than describing what the name sounds like.
`

  const tail = `\n${PRODUCT_CONSTRAINTS.trim()}\n\n${WHATS_NEW}\n`

  // Trimmed in order of what can be spared, and the feature list is never in
  // that order. A model that does not know a feature exists invents one: that
  // is how "Flow Reports" came back as a view of financial metrics.
  //
  // What was asked about outranks the page it was asked from. Somebody on Flow
  // Reports asking about Token Flow wants Token Flow described, and the record
  // for the page they happen to be standing on can go first.
  const layers = [
    () => head + currentPageBlock + '\n' + askedBlock + featureList + tail,
    () => head + currentPageBlock + '\n' + askedBlock + featureList,
    () => head + askedBlock + featureList + tail,
    () => head + askedBlock + featureList,
    () => head + featureList,
  ]
  for (const build of layers) {
    const candidate = build()
    if (candidate.length <= maxLen) return candidate
  }
  return layers[layers.length - 1]()
}
