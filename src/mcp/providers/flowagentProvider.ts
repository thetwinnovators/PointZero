import type { MCPIntegrationProvider } from './types.js'
import type { MCPToolDefinition } from '../types.js'
import {
  loadItems as loadVentureItems,
  saveItem as saveVentureItem,
  createItem as createVentureItem,
} from '../../venture-flow/ventureFlowStorage.js'
import { runVentureFlow } from '../../venture-flow/ventureFlowRunner.js'

const TOOLS: Omit<MCPToolDefinition, 'integrationId'>[] = [
  // ── Topics ─────────────────────────────────────────────────────────────
  {
    id: 'flowagent_get_topics',
    toolName: 'get_topics',
    displayName: 'Get Followed Topics',
    description: 'List all topics you follow with their summaries and signal counts.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      limit: { type: 'number', description: 'Max topics to return (default 20)' },
    },
    tags: ['flowagent', 'topics', 'read'],
  },
  {
    id: 'flowagent_create_topic',
    toolName: 'create_topic',
    displayName: 'Create Topic',
    description: 'Create a new custom topic and optionally follow it immediately.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      name:        { type: 'string', description: 'Topic name' },
      summary:     { type: 'string', description: 'Short description of what this topic covers (optional)' },
      followAfter: { type: 'boolean', description: 'Automatically follow the topic after creation (default true)' },
    },
    tags: ['flowagent', 'topics', 'write'],
  },
  {
    id: 'flowagent_follow_topic',
    toolName: 'follow_topic',
    displayName: 'Follow Topic',
    description: 'Follow a topic by name so it appears in your research graph.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      name: { type: 'string', description: 'Topic name to follow' },
    },
    tags: ['flowagent', 'topics', 'write'],
  },
  {
    id: 'flowagent_trigger_research',
    toolName: 'trigger_research',
    displayName: 'Trigger Topic Research',
    description: 'Queue a fresh research sweep for a topic to pull in new signals.',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    inputSchema: {
      topicId:  { type: 'string', description: 'Topic ID to research' },
      topicName: { type: 'string', description: 'Topic name (used if topicId is omitted)' },
    },
    tags: ['flowagent', 'topics', 'research', 'write'],
  },
  // ── Knowledge search ───────────────────────────────────────────────────
  {
    id: 'flowagent_search_content',
    toolName: 'search_content',
    displayName: 'Search Knowledge Base',
    description: 'Full-text search across saved articles, documents, and notes.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      query:  { type: 'string', description: 'Search query' },
      limit:  { type: 'number', description: 'Max results (default 10)' },
      filter: { type: 'string', description: 'Optional filter: "articles" | "documents" | "notes"' },
    },
    tags: ['flowagent', 'search', 'read'],
  },
  {
    id: 'flowagent_get_saved_items',
    toolName: 'get_saved_items',
    displayName: 'Get Saved Items',
    description: 'Retrieve articles and resources saved to your FlowAgent library.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      topicId: { type: 'string', description: 'Filter by topic ID (optional)' },
      limit:   { type: 'number', description: 'Max items to return (default 20)' },
    },
    tags: ['flowagent', 'saves', 'read'],
  },
  {
    id: 'flowagent_save_article',
    toolName: 'save_article',
    displayName: 'Save Article',
    description: 'Save a URL to your FlowAgent library and optionally attach it to a topic.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      url:     { type: 'string', description: 'Article URL to save' },
      title:   { type: 'string', description: 'Title override (optional — inferred from URL if omitted)' },
      topicId: { type: 'string', description: 'Topic ID to attach the article to (optional)' },
    },
    tags: ['flowagent', 'saves', 'write'],
  },
  // ── Memory ─────────────────────────────────────────────────────────────
  {
    id: 'flowagent_get_memory',
    toolName: 'get_memory',
    displayName: 'Get Memory Entries',
    description: 'Read memory entries from your knowledge base, optionally filtered by category.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      category: {
        type: 'string',
        description: 'Optional category filter: "topic_rule" | "source_pref" | "research_focus" | "personal_stack" | "personal_rule" | "preference" | "behavior" | "personal_fact"',
      },
      limit: { type: 'number', description: 'Max entries to return (default 20)' },
    },
    tags: ['flowagent', 'memory', 'read'],
  },
  {
    id: 'flowagent_add_memory',
    toolName: 'add_memory',
    displayName: 'Add Memory Entry',
    description: 'Create a new memory entry to shape future AI context and research behaviour.',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    inputSchema: {
      content: { type: 'string', description: 'The memory to store (plain text)' },
      category: {
        type: 'string',
        description: 'Category: "topic_rule" | "source_pref" | "research_focus" | "personal_stack" | "personal_rule" | "preference" | "behavior" | "personal_fact"',
      },
    },
    tags: ['flowagent', 'memory', 'write'],
  },
  // ── Documents ──────────────────────────────────────────────────────────
  {
    id: 'flowagent_add_document',
    toolName: 'add_document',
    displayName: 'Add to My Documents',
    description: 'Save content as a Markdown (.md) document to your FlowAgent document library.',
    riskLevel: 'write',
    permissionMode: 'auto',
    inputSchema: {
      title:    { type: 'string', description: 'Document title (used as filename and heading)' },
      content:  { type: 'string', description: 'Markdown content to save' },
      folderId: { type: 'string', description: 'Target folder ID in the document library (optional)' },
      topicId:  { type: 'string', description: 'Associate the document with a topic (optional)' },
    },
    tags: ['flowagent', 'documents', 'write'],
  },
  // ── Export ─────────────────────────────────────────────────────────────
  {
    id: 'flowagent_export_summary',
    toolName: 'export_summary',
    displayName: 'Export Topic Summary',
    description: 'Generate a markdown summary for a topic including top signals and saved articles.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      topicId:  { type: 'string', description: 'Topic ID to summarise' },
      maxItems: { type: 'number', description: 'Max signals/articles to include (default 10)' },
    },
    tags: ['flowagent', 'topics', 'export', 'read'],
  },
  // ── Venture Flow ───────────────────────────────────────────────────────
  // Venture Flow was reachable only through a Flow.AI *action* — a separate,
  // approval-gated registry the agent loop cannot see. So "find an idea and add
  // it to Venture Flow, it has to score above 80" was impossible: the loop had
  // no way to add an idea, and no way to read a score to know whether the bar
  // was met. These three make the loop able to do the work and then check it.
  {
    id: 'flowagent_venture_list',
    toolName: 'venture_list_ideas',
    displayName: 'List Venture Ideas',
    description: 'List ideas in Venture Flow with composite score out of 100, status, every pillar score, and which pillar is weakest. One call answers both "which ideas score below N" and "which pillar is weakest" — no follow-up scoring needed.',
    riskLevel: 'read',
    permissionMode: 'read_only',
    inputSchema: {
      minScore: { type: 'number', description: 'Only ideas scoring AT OR ABOVE this (0-100). Use for "scoring above N".' },
      maxScore: { type: 'number', description: 'Only ideas scoring AT OR BELOW this (0-100). Use for "scoring below N" — do NOT use minScore for that.' },
      limit:    { type: 'number', description: 'Max ideas to return (default 20)' },
    },
    tags: ['flowagent', 'venture', 'read'],
  },
  {
    id: 'flowagent_venture_add',
    toolName: 'venture_add_idea',
    displayName: 'Add Venture Idea',
    description: 'STEP 1 of adding a scored idea. Adds a product or business idea to Venture Flow and returns its id. Call this BEFORE venture_score_idea — an idea must exist before it can be scored.',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    inputSchema: {
      title:   { type: 'string', description: 'REQUIRED. Short name of the idea, e.g. "Household water filter". Aliases accepted: idea, name.' },
      problem: { type: 'string', description: 'The problem it solves, one or two sentences' },
    },
    tags: ['flowagent', 'venture', 'write'],
  },
  {
    id: 'flowagent_venture_score',
    toolName: 'venture_score_idea',
    displayName: 'Score Venture Idea',
    description: 'STEP 2, after venture_add_idea. Scores an existing idea and returns its composite score out of 100 plus each pillar. Requires the ideaId returned by venture_add_idea. Slow multi-stage analysis — call once per idea and read the score it returns.',
    riskLevel: 'write',
    permissionMode: 'approval_required',
    inputSchema: {
      ideaId: { type: 'string', description: 'id of the idea to score, from venture_add_idea or venture_list_ideas' },
    },
    tags: ['flowagent', 'venture', 'score', 'write'],
  },
]


/** The pillar breakdown a caller needs to reason about a score, without
 *  dumping five pillars and their sub-factors for every idea into a
 *  4,096-token window. Weakest first, because that is what gets asked. */
function summarisePillars(item: any): Record<string, unknown> {
  const pillars = item?.stage5?.pillars ?? item?.pillars
  if (!pillars || typeof pillars !== 'object') return {}
  const entries = Object.entries(pillars as Record<string, any>)
    .map(([name, v]) => ({ name, score: Number(v?.score) }))
    .filter((p) => Number.isFinite(p.score))
  if (!entries.length) return {}
  const sorted = [...entries].sort((a, b) => a.score - b.score)
  return {
    weakestPillar: { name: sorted[0].name, score: sorted[0].score },
    pillarScores: Object.fromEntries(entries.map((p) => [p.name, p.score])),
  }
}

export const flowagentProvider: MCPIntegrationProvider = {
  async listTools(integration) {
    return TOOLS.map((t) => ({ ...t, integrationId: integration.id }))
  },

  async executeTool({ tool, input }) {
    // Read operations are wired directly to the FlowAgent localStorage store.
    // Write operations still require a Phase 3 store mutation bridge.
    try {
      const raw = localStorage.getItem('flowagent.v1')
      const state = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}

      switch (tool.id) {
        case 'flowagent_get_topics': {
          const topics = Object.values((state.userTopics as Record<string, unknown>) ?? {})
          const limit = ((input.limit as number) ?? 20)
          return { success: true, output: topics.slice(0, limit) }
        }
        case 'flowagent_search_content': {
          const query = String((input.query as string) ?? '').toLowerCase()
          const limit = ((input.limit as number) ?? 10)
          const saves  = Object.values((state.saves  as Record<string, unknown>) ?? {})
          const manual = Object.values((state.manualContent as Record<string, unknown>) ?? {})
          const all    = [...saves, ...manual]
          const filtered = query
            ? all.filter((item) => JSON.stringify(item).toLowerCase().includes(query))
            : all
          return { success: true, output: filtered.slice(0, limit) }
        }
        case 'flowagent_get_saved_items': {
          const items   = Object.values((state.saves as Record<string, unknown>) ?? {})
          const limit   = ((input.limit as number) ?? 20)
          const topicId = (input.topicId as string | undefined)
          const filtered = topicId
            ? items.filter((item: any) =>
                item?.topicId === topicId ||
                (Array.isArray(item?.topicIds) && item.topicIds.includes(topicId)),
              )
            : items
          return { success: true, output: filtered.slice(0, limit) }
        }
        case 'flowagent_get_memory': {
          const entries  = Object.values((state.memoryEntries as Record<string, unknown>) ?? {})
          const limit    = ((input.limit as number) ?? 20)
          const category = (input.category as string | undefined)
          const filtered = category
            ? entries.filter((e: any) => e?.category === category)
            : entries
          return { success: true, output: filtered.slice(0, limit) }
        }
        case 'flowagent_export_summary': {
          const topicId  = (input.topicId as string | undefined)
          const limit    = ((input.maxItems as number) ?? 10)
          const topics   = Object.values((state.userTopics as Record<string, unknown>) ?? {})
          const topic: any = topicId
            ? topics.find((t: any) => t?.id === topicId || t?.slug === topicId)
            : topics[0]
          if (!topic) return { success: false, error: 'Topic not found' }
          const saves = Object.values((state.saves as Record<string, unknown>) ?? {})
            .filter((s: any) => s?.topicId === (topic.id ?? topicId))
            .slice(0, limit)
          const summary = `# ${topic.name ?? 'Topic'} — Export\n\n${saves.length} saved items.`
          return { success: true, output: summary }
        }
        // ── Venture Flow ───────────────────────────────────────────────
        case 'flowagent_venture_list': {
          const items = await loadVentureItems()
          // Both directions. With only a floor, "ideas scoring BELOW 85" had no
          // expressible form: the model passed minScore 85, got the ideas at or
          // above 85 (none), and reported "there are no ideas below 85" — the
          // exact opposite of the truth, from a tool result that read as valid.
          const min = Number(input.minScore ?? input.minimumScore)
          const max = Number(input.maxScore ?? input.belowScore ?? input.maximumScore)
          const limit = (input.limit as number) ?? 20
          const filtered = items.filter((i) => {
            if (!Number.isFinite(min) && !Number.isFinite(max)) return true
            if (typeof i.compositeScore !== 'number') return false
            if (Number.isFinite(min) && i.compositeScore < min) return false
            if (Number.isFinite(max) && i.compositeScore > max) return false
            return true
          })
          // A bound that matched nothing is where this goes wrong silently.
          // Telling the description "do NOT use minScore for below" did not
          // work — the model passed {"minScore": 85} for "ideas below 85",
          // got an empty list, and reported "there are no ideas below 85": the
          // opposite of the truth, stated confidently, from a result that read
          // as valid. An empty filter now reports the scores that DO exist and
          // names the parameter that would have worked.
          const bounded = Number.isFinite(min) || Number.isFinite(max)
          if (bounded && filtered.length === 0) {
            const scores = items
              .map((i) => i.compositeScore)
              .filter((v): v is number => typeof v === 'number')
              .sort((a, b) => a - b)
            if (!scores.length) {
              return { success: false, error: 'No idea has been scored yet, so no idea can match a score filter. Call venture_score_idea first.' }
            }
            const range = `${scores[0]}–${scores[scores.length - 1]}`
            const hint = Number.isFinite(min) && !Number.isFinite(max)
              ? ` Every scored idea is below ${min}. If you wanted the ideas BELOW ${min}, call again with maxScore: ${min} instead of minScore.`
              : Number.isFinite(max) && !Number.isFinite(min)
                ? ` Every scored idea is above ${max}. If you wanted the ideas ABOVE ${max}, call again with minScore: ${max} instead of maxScore.`
                : ''
            return {
              success: false,
              error: `No idea matches that score filter. ${scores.length} scored idea(s) exist, ranging ${range}.${hint}`,
            }
          }

          return {
            success: true,
            output: filtered.slice(0, limit).map((i) => ({
              id: i.id,
              title: i.title,
              status: i.status,
              // Distinguish "not scored yet" from "scored badly" — they call for
              // different next steps, and null renders the same as zero if the
              // caller is careless.
              compositeScore: typeof i.compositeScore === 'number' ? i.compositeScore : null,
              scored: typeof i.compositeScore === 'number',
              // Asked "which ideas score below 85 and which pillar is weakest",
              // the loop listed the ideas and then said it would need to analyse
              // each one — because this tool returned a composite and nothing
              // else. The pillars are already stored on every scored idea, so
              // the second half of that question costs no extra call.
              ...summarisePillars(i),
            })),
          }
        }
        case 'flowagent_venture_add': {
          // Accept the names a model actually reaches for. Asked to invent an
          // idea, qwen2.5 called this with {"idea": "A universal, high-quality
          // water filter for households..."} — a perfectly sensible key that the
          // schema did not declare, so the call failed twice and the run died on
          // a parameter-name mismatch rather than on anything real.
          const rawTitle = String(
            (input.title as string) ?? (input.idea as string) ??
            (input.name as string) ?? (input.ideaTitle as string) ?? '',
          ).trim()
          if (!rawTitle) {
            // Name the parameter and show what did arrive, so a retry can fix
            // itself instead of guessing again.
            return {
              success: false,
              error: 'venture_add_idea needs the idea itself. Pass it as "title" '
                + `(a short name) and optionally "problem". Received keys: ${
                  Object.keys(input).length ? Object.keys(input).join(', ') : '(none)'}.`,
            }
          }
          // A model given one field often puts the whole pitch in it. Keep a
          // short name for the card and the full text as the problem statement,
          // rather than storing a paragraph as a title.
          const firstClause = rawTitle.split(/(?<=[.!?])\s|\s[—–-]\s/)[0].trim()
          const title = firstClause.length >= 8 && firstClause.length <= 80
            ? firstClause
            : rawTitle.slice(0, 80).trim()
          const problem = String((input.problem as string) ?? (input.problemStatement as string) ?? '').trim()
            || rawTitle
          const item = createVentureItem(title, problem)
          await saveVentureItem(item)
          return {
            success: true,
            output: {
              id: item.id,
              title: item.title,
              status: item.status,
              compositeScore: null,
              scored: false,
              next: 'Call venture_score_idea with this id to score it.',
            },
          }
        }
        case 'flowagent_venture_score': {
          const ideaId = String(
            (input.ideaId as string) ?? (input.id as string) ??
            (input.itemId as string) ?? (input.ideaID as string) ?? '',
          ).trim()
          const items = await loadVentureItems()
          if (!ideaId) {
            // Naming the tool was not enough — the model called this twice with
            // no id, before the idea existed. An error has to say what to do
            // NEXT, with the actual ids, or it just gets retried verbatim.
            const unscored = items.filter((i) => typeof i.compositeScore !== 'number')
            if (!items.length) {
              return { success: false, error: 'There are no ideas in Venture Flow yet. Call venture_add_idea first, then pass the id it returns to this tool.' }
            }
            if (unscored.length) {
              const list = unscored.slice(0, 5).map((i) => `"${i.id}" (${i.title})`).join(', ')
              return { success: false, error: `No ideaId given. Unscored ideas you can score now: ${list}. Call this again with ideaId set to one of those.` }
            }
            return { success: false, error: 'No ideaId given, and every idea is already scored. Call venture_list_ideas to read their scores instead of scoring again.' }
          }
          const item = items.find((i) => i.id === ideaId)
          if (!item) {
            return {
              success: false,
              error: `No Venture Flow idea with id "${ideaId}". Call venture_list_ideas to see the ids that exist.`,
            }
          }
          const scored = await runVentureFlow(item, () => {}, undefined)
          const composite = typeof scored?.compositeScore === 'number' ? scored.compositeScore : null
          await saveVentureItem(scored ?? item)
          if (composite === null) {
            // Scoring that produced no number is a failure, not a zero.
            return { success: false, error: 'Scoring finished without producing a composite score. The idea was not scored.' }
          }
          return {
            success: true,
            output: {
              id: item.id,
              title: item.title,
              compositeScore: composite,
              pillars: scored?.stage5?.pillars ?? null,
            },
          }
        }
        default:
          return {
            success: false,
            error: `FlowAgent write tool "${tool.displayName}" requires Phase 3 store-mutation bridge.`,
          }
      }
    } catch (e) {
      return { success: false, error: `FlowAgent provider error: ${e instanceof Error ? e.message : String(e)}` }
    }
  },

  async testConnection() {
    // The FlowAgent integration is always available — it's the app itself.
    return { success: true }
  },
}
