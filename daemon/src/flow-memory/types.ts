// daemon/src/flow-memory/types.ts
//
// Permissioned memory — the contract between FlowAI and durable user memory.
//
// The governing rule: nothing here becomes persistent without either an
// explicit user confirmation or an autosave permission the user granted for
// that exact category. "Suggested" is a first-class state, not a shortcut on
// the way to "saved".

export type MemoryCategory =
  | 'strategy_rule'
  | 'pattern_performance'
  | 'market_context'
  | 'risk_rule'
  | 'trade_lesson'
  | 'user_preference'
  | 'research_topic'
  | 'research_finding'
  | 'trend_topic'
  | 'source_preference'

export type MemoryDomain = 'flow_trade' | 'research' | 'general'

export type MemoryStatus =
  | 'active'
  | 'pending_review'
  | 'paused'
  | 'needs_revalidation'
  | 'archived'
  | 'deleted'

export type ConfidenceLevel =
  | 'experimental'
  | 'emerging'
  | 'validated'
  | 'high_confidence'
  | 'needs_revalidation'

export type SourceType =
  | 'user'
  | 'flowai_analysis'
  | 'backtest'
  | 'trade_history'
  | 'research'
  | 'trend_detection'

export type SavedBy = 'user_confirmation' | 'category_autosave' | 'manual_user_entry'

/** Which domain a category belongs to. Drives the Memory Center's grouping and
 *  the "delete all Flow Trade memory" style privacy controls. */
export const CATEGORY_DOMAIN: Record<MemoryCategory, MemoryDomain> = {
  strategy_rule:       'flow_trade',
  pattern_performance: 'flow_trade',
  market_context:      'flow_trade',
  risk_rule:           'flow_trade',
  trade_lesson:        'flow_trade',
  user_preference:     'flow_trade',
  research_topic:      'research',
  research_finding:    'research',
  trend_topic:         'research',
  source_preference:   'research',
}

export const ALL_CATEGORIES = Object.keys(CATEGORY_DOMAIN) as MemoryCategory[]

/** Categories a user may switch to autosave. Deliberately a subset:
 *  `market_context` and `trade_lesson` are interpretive rather than measured,
 *  so they always require a human read. */
export const AUTOSAVABLE_CATEGORIES: MemoryCategory[] = [
  'strategy_rule',
  'pattern_performance',
  'risk_rule',
  'user_preference',
  'trade_lesson',
  'research_finding',
  'research_topic',
  'trend_topic',
  'source_preference',
]

export type MemoryMode =
  | 'always_ask'        // default — every suggestion needs a decision
  | 'autosave_approved' // autosave categories fire; everything else asks
  | 'review_queue'      // nothing interrupts; everything lands in Pending Review

export interface MemoryConfidence {
  score: number
  level: ConfidenceLevel
  explanation?: string
}

export interface MemoryValidation {
  sampleSize?: number
  winRate?: number
  profitFactor?: number
  averageReturn?: number
  maxDrawdown?: number
  marketRegimes?: string[]
  timeWindows?: string[]
  lastValidatedAt?: string
}

export interface MemorySource {
  type: SourceType
  referenceIds?: string[]
  createdFromSessionId?: string
}

export interface MemoryPermission {
  savedBy: SavedBy
  approvedAt: string
  autosaveCategory?: string
}

export interface FlowMemory {
  id: string
  title: string
  content: string
  category: MemoryCategory
  domain: MemoryDomain
  status: MemoryStatus
  source: MemorySource
  confidence: MemoryConfidence
  permission: MemoryPermission
  validation?: MemoryValidation
  tags: string[]
  createdAt: string
  updatedAt: string
  expiresAt?: string
  lastUsedAt?: string
}

export type AuditAction =
  | 'suggested'
  | 'saved'
  | 'edited'
  | 'rejected'
  | 'autosaved'
  | 'paused'
  | 'archived'
  | 'deleted'
  | 'restored'
  | 'revalidated'
  | 'used_in_response'
  | 'deferred'
  | 'category_muted'
  | 'autosave_enabled'
  | 'autosave_disabled'
  | 'undone'

export interface MemoryAuditEvent {
  id: string
  memoryId?: string
  action: AuditAction
  actor: 'user' | 'flowai'
  reason?: string
  timestamp: string
}

/** A suggestion awaiting a decision. Distinct from a saved memory: it has no
 *  permission record, and FlowAI must never read it back as knowledge. */
export interface MemorySuggestion {
  id: string
  title: string
  content: string
  category: MemoryCategory
  domain: MemoryDomain
  /** Why FlowAI thinks this is worth keeping — shown verbatim on the card. */
  rationale: string
  evidenceSummary: string
  confidence: MemoryConfidence
  validation?: MemoryValidation
  source: MemorySource
  tags: string[]
  status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'snoozed'
  /** Set when the user defers; the queue re-surfaces it after this time. */
  snoozedUntil?: string
  conflictsWith?: string[]
  createdAt: string
  updatedAt: string
}

export type ResearchTopicCategory =
  | 'market' | 'strategy' | 'company' | 'sector' | 'technology' | 'personal_interest'

export interface ResearchTopic {
  id: string
  name: string
  description?: string
  category: ResearchTopicCategory
  source: 'user_created' | 'flowai_suggested' | 'trend_detected'
  status: 'active' | 'paused' | 'archived'
  monitoringEnabled: boolean
  createdAt: string
  updatedAt: string
  permissionStatus: 'user_approved' | 'autosaved' | 'pending_review'
  confidenceScore?: number
}

export interface MemorySettings {
  mode: MemoryMode
  /** Per-category autosave. Absent or false means "ask". Enabling one category
   *  never implies another — enforced in the service, not just the UI. */
  autosave: Partial<Record<MemoryCategory, boolean>>
  /** Categories the user asked never to be prompted about again. */
  mutedCategories: MemoryCategory[]
  notifications: {
    autosaveConfirmations: boolean
    revalidationNeeded: boolean
    newTrendTopic: boolean
    strategyUnderperforming: boolean
  }
  trendSuggestionsEnabled: boolean
  updatedAt: string
}

export const DEFAULT_SETTINGS: MemorySettings = {
  mode: 'always_ask',
  autosave: {},
  mutedCategories: [],
  notifications: {
    autosaveConfirmations: true,
    revalidationNeeded: true,
    newTrendTopic: true,
    strategyUnderperforming: true,
  },
  trendSuggestionsEnabled: true,
  updatedAt: new Date(0).toISOString(),
}

/** A behavioural observation that may eventually justify a topic suggestion. */
export interface TrendSignal {
  id: string
  subject: string
  kind: 'search' | 'question' | 'symbol' | 'strategy' | 'watchlist' | 'news' | 'document'
  weight: number
  occurredAt: string
  metadata?: Record<string, unknown>
}

export type StrategyState =
  | 'observing'
  | 'testing'
  | 'validated'
  | 'approved_for_permission_mode'
  | 'approved_for_autopilot'
  | 'paused'
  | 'retired'
