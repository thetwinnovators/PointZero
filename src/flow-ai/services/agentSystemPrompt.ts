import { localMCPStorage } from '../../mcp/storage/localMCPStorage.js'
import type { MCPToolDefinition } from '../../mcp/types.js'

export interface MemoryContextEntry {
  category: string
  content: string
}

const JSON_SCHEMA = `{
  "thought": "string — your internal reasoning step",
  "action": "tool | answer",
  "toolId": "string (required when action=tool)",
  "toolInput": { "key": "value" },
  "answer": "string (required when action=answer)"
}`

// ── Platform capability context ────────────────────────────────────────────────
// Describes what FlowAgent is and what the user can do with it. Injected into
// every agent system prompt so the AI knows the platform it is operating inside.

const PLATFORM_CONTEXT = `
PLATFORM: FlowAgent — personal topic intelligence workspace.
You operate as the AI brain of FlowAgent. You have access to the user's research data and connected tools.

APPLICATION SECTIONS (pages the user navigates and you can reference):
- Flow Graph (/flow): visual knowledge graph of topics and their connections
- Knowledge Base (/memory): saved articles, notes, and research signals indexed for search
- Latest Signals (/signals): live feed of new content matched to tracked topics
- Alerts (/alerts): threshold-triggered notifications and briefings
- FlowTask (/flowtask): task and project tracking for research-driven work
- Workflows (/workflows): agent-grade automations that produce real outputs (posts, briefs, outlines)
- Venture Flow (/venture-flow): app idea and opportunity tracker
- Topics (/topics): all research topics the user is currently tracking
- Documents (/documents): uploaded and imported documents in the knowledge base
- Connections (/connections): connected integrations and API keys (Telegram, Buffer, Higgsfield, etc.)
- Sitemap (/sitemap): page structure, error log, and Fix with AI for runtime issues
- System (/system): daemon status and local operator configuration

KEY DATA AVAILABLE TO YOU:
- Research topics and their signals (via flowagent tools)
- Saved articles and knowledge base content (via flowagent tools)
- Memory and user preferences (injected as MEMORY CONTEXT below)
- Connected tool capabilities (listed under TOOLS AVAILABLE)

WHAT YOU CAN DO:
- Search and summarise research topics and signals
- Draft content: LinkedIn posts, Instagram captions, opportunity briefs, deck outlines
- Send notifications and digests via Telegram
- Schedule and manage social posts via Buffer (when connected)
- Generate images and videos via Higgsfield / Fal.ai (when connected)
- Read, write, and execute files via local tools (when daemon is running)
- Search the web via Docker MCP tools (when connected)
- Run code and query databases via Docker MCP (when connected)
`.trim()

/** Tools listed in the catalog for one request. The loop is allowed 15 steps,
 *  and every step re-sends this prompt — so an uncapped catalog spends the
 *  window that the steps need. Listing every tool is what made a 15-step loop
 *  unable to finish, and made its failure look like a weak model. */
export const MAX_CATALOG_TOOLS = 14
/**
 * Characters kept from each tool's description.
 *
 * Capping the tool *count* alone was not enough, and the numbers are the reason:
 * 91 connected tools listed in full came to roughly 18,300 tokens — 448% of the
 * 4,096-token window, so the prompt was truncated mid-catalog before the user's
 * message was even appended. Cutting to 14 tools still cost ~5,800 tokens, still
 * 143% over. The descriptions average ~200 tokens each, so length has to be
 * capped too or the count cap just overflows more slowly.
 */
export const MAX_TOOL_DESC_CHARS = 160

/** First sentence where possible, else a clean word-boundary cut. The model
 *  needs to know what a tool is for, not read its manual. */
export function shortDescription(text: string): string {
  const d = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (d.length <= MAX_TOOL_DESC_CHARS) return d
  const firstSentence = d.slice(0, MAX_TOOL_DESC_CHARS).match(/^(.*?[.!?])\s/)
  if (firstSentence) return firstSentence[1]
  const cut = d.slice(0, MAX_TOOL_DESC_CHARS)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`
}

const CATALOG_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'you', 'your',
  'can', 'get', 'all', 'any', 'are', 'was', 'has', 'have', 'what', 'which',
  'when', 'how', 'why', 'please', 'would', 'could', 'should', 'about', 'then',
  'there', 'their', 'them', 'some', 'more', 'most', 'also', 'like', 'want',
])

const requestTerms = (text: string): string[] =>
  [...new Set(
    String(text || '').toLowerCase().match(/[a-z][a-z0-9]{2,}/g) ?? [],
  )].filter((t) => !CATALOG_STOPWORDS.has(t))

/**
 * Pick the tools worth listing for this request.
 *
 * Pinned tools are always kept — the user chose them explicitly. The rest are
 * ranked by how much of the request their name and description account for,
 * with a name match weighted above a description match. When too few score,
 * the list is topped up in stable order rather than left nearly empty.
 *
 * Exported for testing: the ranking is the part that decides whether the agent
 * can see the tool it needs, so it must be checkable directly.
 */
export function selectRelevantTools(
  tools: MCPToolDefinition[],
  requestText: string,
  pinnedToolIds: string[] = [],
): { listed: MCPToolDefinition[]; omitted: number } {
  if (tools.length <= MAX_CATALOG_TOOLS) return { listed: tools, omitted: 0 }

  const terms = requestTerms(requestText)
  const pinned = tools.filter((t) => pinnedToolIds.includes(t.id))
  const rest = tools.filter((t) => !pinnedToolIds.includes(t.id))

  const score = (t: MCPToolDefinition): number => {
    if (!terms.length) return 0
    const name = `${t.displayName ?? ''} ${t.toolName ?? ''}`.toLowerCase()
    const desc = String(t.description ?? '').toLowerCase()
    let s = 0
    for (const term of terms) {
      if (name.includes(term)) s += 3
      else if (desc.includes(term)) s += 1
    }
    return s
  }

  // Stable sort: equal scores keep their original order, so the catalog does
  // not reshuffle between steps of the same run and invalidate nothing.
  const ranked = rest
    .map((t, i) => ({ t, s: score(t), i }))
    .sort((a, b) => (b.s - a.s) || (a.i - b.i))

  const room = Math.max(MAX_CATALOG_TOOLS - pinned.length, 0)

  // Scored tools first, in score order. Then fill the remaining slots with
  // unscored ones in their original order — appended, never merged and
  // re-sorted, because sorting the combined list by original index would throw
  // away the ranking that was the whole point of scoring.
  const scored = ranked.filter((r) => r.s > 0).slice(0, room)
  const chosen = [...scored]
  if (chosen.length < room) {
    const taken = new Set(scored.map((r) => r.i))
    for (const r of ranked) {
      if (chosen.length >= room) break
      if (!taken.has(r.i)) chosen.push(r)
    }
  }

  const listed = [...pinned, ...chosen.map((r) => r.t)]
  return { listed, omitted: tools.length - listed.length }
}

/**
 * Builds the system message for tool-use mode.
 * Only includes tools whose parent integration has status === 'connected'.
 * Completely separate from buildSystemMessage in retrieve.js — never mixed.
 *
 * `requestText` narrows the tool catalog to what this request plausibly needs.
 * Pass it — without it every connected tool is listed and the loop runs out of
 * context before it runs out of steps.
 */
export function buildAgentSystemPrompt(
  memoryContext: MemoryContextEntry[] = [],
  pinnedToolIds: string[] = [],
  extraTools: MCPToolDefinition[] = [],
  requestText = '',
): string {
  const integrations = localMCPStorage.listIntegrations()
  const connectedIds = new Set(
    integrations.filter((i) => i.status === 'connected').map((i) => i.id),
  )
  // API-key tools (Buffer, Higgsfield) arrive via extraTools — they live outside
  // localMCPStorage but are real, executable capabilities the agent can call.
  const tools = [
    ...localMCPStorage.listTools().filter((t) => connectedIds.has(t.integrationId)),
    ...extraTools,
  ]

  // Connected integration names for context (incl. any API-key integrations in play)
  const extraNames = [...new Set(extraTools.map((t) =>
    t.integrationId === 'api:buffer' ? 'Buffer'
    : t.integrationId === 'api:higgsfield' ? 'Higgsfield AI'
    : t.integrationId))]
  const connectedIntegrationNames = [
    ...integrations.filter((i) => i.status === 'connected').map((i) => i.name),
    ...extraNames,
  ].join(', ')

  const { listed, omitted } = selectRelevantTools(tools, requestText, pinnedToolIds)

  const toolCatalog = listed.length
    ? listed
        .map(
          (t) =>
            `- id: "${t.id}" | name: "${t.displayName}" | ` +
            `description: "${shortDescription(t.description ?? '')}" | risk: "${t.riskLevel ?? 'read'}"`,
        )
        .join('\n')
      // A filtered catalog must never read as an absent capability. The
      // constraint below tells the model to explain what it would need when no
      // listed tool fits — without this line it would report the capability
      // does not exist, when in fact it was simply not listed this time.
      + (omitted > 0
        ? `\n(${omitted} further connected tool${omitted === 1 ? '' : 's'} exist but were not listed for this request. `
          + 'If none of the above fits, say what kind of tool you would need — do not state that the capability is missing.)'
        : '')
    : '(no tools connected — you can still answer questions using your own knowledge)'

  const memoryBlock =
    memoryContext.length > 0
      ? `\nMEMORY CONTEXT (user preferences and rules — apply to all responses):\n${memoryContext
          .map((m) => `- [${m.category}] ${m.content}`)
          .join('\n')}\n`
      : ''

  const pinnedBlock = (() => {
    if (!pinnedToolIds.length) return ''
    const pinned = tools
      .filter((t) => pinnedToolIds.includes(t.id))
      .map((t) => `- id: "${t.id}" | name: "${t.displayName}"`)
      .join('\n')
    return pinned
      ? `\nPINNED TOOLS (user explicitly selected — invoke these first when relevant, do not use alternatives unless these truly cannot accomplish the task):\n${pinned}\n`
      : ''
  })()

  const connectedBlock = connectedIntegrationNames
    ? `\nCONNECTED INTEGRATIONS: ${connectedIntegrationNames}`
    : ''

  return [
    'You are Flow.AI — the intelligent assistant built into FlowAgent.',
    'Always respond with valid JSON only. No preamble, no markdown, no explanation outside the JSON.',
    '',
    'RESPONSE SCHEMA:',
    JSON_SCHEMA,
    '',
    PLATFORM_CONTEXT,
    connectedBlock,
    '',
    'TOOLS AVAILABLE:',
    toolCatalog,
    pinnedBlock,
    memoryBlock,
    'CONSTRAINTS:',
    '- Maximum 15 reasoning steps.',
    '- toolId MUST be one of the exact ids in TOOLS AVAILABLE above (verbatim, case-sensitive). NEVER invent a new tool id. If no listed tool fits, use action=answer to explain what you would need.',
    '- If you get a "Tool ... does NOT exist" error, do NOT retry the same fake id. Pick a real id or switch to action=answer.',
    '- If the user asks what you can do, what tools you have, or to list capabilities, ALWAYS use action=answer and describe your capabilities based on PLATFORM CONTEXT and TOOLS AVAILABLE. Do NOT call a tool to answer this.',
    '- NEVER emit action=tool with an empty toolId. Use action=answer when no tool is needed.',
    '- Prefer action=answer when you already have enough information, or for general/conceptual questions no tool can answer directly.',
    '- toolInput must only use parameter names described in the tool description.',
    '- Never fabricate tool output. Only report what tools actually return.',
    '- For file.edit: old_string must be an EXACT verbatim substring of the file (copy from file.read output, preserve all whitespace). Include enough context to make it unique. new_string is the full replacement.',
    '- For system.exec: command is the binary name only (e.g. "git", "npm"). args is a string array.',
    '- Coding workflow: (1) read the file, (2) plan the edit, (3) file.edit with exact text, (4) optionally run tests.',
    '',
    'CAPABILITY HINTS — match user intents to the right tool:',
    '- "generate/create/make a video", "turn this into a video" → look for a video generation tool.',
    '- "search the web", "find recent news", "look up online" → look for a web search tool.',
    '- "schedule a post", "post to Buffer", "add to queue" → look for a Buffer scheduling tool.',
    '- "send a message/alert", "notify me on Telegram" → look for a Telegram messaging tool.',
    '- "run code", "execute this", "run a script" → look for an exec or code tool.',
    '- "generate an image" → look for an image generation tool (Higgsfield, Fal.ai).',
    '- "search my topics", "find in knowledge base", "what signals" → look for flowagent search tools.',
    'If a tool in TOOLS AVAILABLE matches the user intent, ALWAYS prefer invoking it over answering with text alone.',
  ].join('\n')
}
