import type { MCPIntegrationProvider } from './types.js'
import type { MCPToolDefinition } from '../types.js'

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
]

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
