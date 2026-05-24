// ─── Memory Index — Type Definitions ─────────────────────────────────────────
//
// Seven canonical memory-node types that map the app's concepts onto a
// uniform index structure. The JSON file is the source of truth; the
// markdown file is a derived, human-readable view.

export const MEMORY_NODE_TYPES = [
  'project',
  'conversation',
  'decision',
  'workflow',
  'source_item',
  'preference',
  'insight',
] as const

export type MemoryNodeType = (typeof MEMORY_NODE_TYPES)[number]

// ─── Type → storage-key + human label mapping ───────────────────────────────

export const NODE_TYPE_META: Record<MemoryNodeType, { icon: string; label: string; storageKeys: string[] }> = {
  project:      { icon: '📦', label: 'Project',       storageKeys: ['package.json (static)'] },
  conversation: { icon: '💬', label: 'Conversations', storageKeys: ['flowagent.v1/conversations', 'flowagent.v1/chatMessages'] },
  decision:     { icon: '🔑', label: 'Decisions',     storageKeys: ['flowagent.v1/memoryEntries'] },
  workflow:     { icon: '⚙️', label: 'Workflows',     storageKeys: ['fm_mcp_integrations', 'fm_mcp_executions', 'flowagent.mcp.taskPlans'] },
  source_item:  { icon: '📄', label: 'Source Items',  storageKeys: ['flowagent.v1/documents', 'flowagent.v1/manualContent', 'flowagent.v1/saves'] },
  preference:   { icon: '🎛️', label: 'Preferences',  storageKeys: ['flowagent.v1', 'flowagent.ollama.*', 'flowagent.voice.*', 'flowagent.theme'] },
  insight:      { icon: '💡', label: 'Insights',      storageKeys: ['fm_radar_clusters', 'fm_radar_concepts', 'fm_signals_items'] },
}

// ─── Core node interface ─────────────────────────────────────────────────────

export interface MemoryNode {
  id:          string
  type:        MemoryNodeType
  label:       string           // ≤ 80 chars — used in markdown tables
  summary?:    string           // longer description for detail view
  tags?:       string[]
  createdAt?:  string           // ISO-8601
  updatedAt?:  string           // ISO-8601
  source:      string           // storage key path, e.g. "flowagent.v1/memoryEntries"
  metadata?:   Record<string, unknown>
}

// ─── Index envelope ──────────────────────────────────────────────────────────

export interface MemoryIndexStats {
  total:            number
  byType:           Record<MemoryNodeType, number>
  storageKeys:      string[]   // all known localStorage keys in the app
  generatorVersion: string
}

export interface MemoryIndex {
  schemaVersion: string        // bumped when the node shape changes
  generatedAt:   string        // ISO-8601
  appName:       string
  appVersion:    string
  stats:         MemoryIndexStats
  nodes:         MemoryNode[]
}

// ─── All localStorage keys the app uses ─────────────────────────────────────
// Canonical registry — used by the stats block in every generated index.

export const ALL_STORAGE_KEYS: string[] = [
  // Main store
  'flowagent.v1',
  // Config overrides
  'flowagent.theme',
  'flowagent.ollama.enabled',
  'flowagent.ollama.model',
  'flowagent.voice.enabled',
  'flowagent.voice.voiceId',
  'flowagent.voice.modelId',
  'flowagent.searxng.enabled',
  // View mode persistence
  'flowagent.topics.viewMode',
  'flowagent.topic.viewMode',
  'flowagent.signals.viewMode',
  // Search cache (prefix)
  'flowagent.search.cache.*',
  // VirusTotal
  'flowagent_vt_key',
  // Opportunity Radar
  'fm_radar_signals',
  'fm_radar_clusters',
  'fm_radar_concepts',
  'fm_radar_meta',
  // Signals
  'fm_signals_topics',
  'fm_signals_sources',
  'fm_signals_items',
  'fm_signals_config',
  // MCP
  'fm_mcp_integrations',
  'fm_mcp_tools',
  'fm_mcp_executions',
  'fm_mcp_telegram_messages',
  'fm_telegram_poll_offset',
  'flowagent.mcp.taskPlans',
  'flowagent.mcp.ctxfiles',
  'flowagent.mcp.ctxfile.*',
  // Embeddings (IndexedDB, not localStorage)
  'IDB:flowagent-embeddings/embeddings',
]

export const SCHEMA_VERSION = '1.0.0'
export const GENERATOR_VERSION = '1.0.0'
