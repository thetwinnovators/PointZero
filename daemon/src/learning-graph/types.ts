// daemon/src/learning-graph/types.ts
//
// The persistent learning graph.
//
// The graph is four layers, not one: nodes, relationships, the evidence that
// justifies them, and an append-only event log of what changed. The event log
// is the part that turns a diagram into a record of learning — without it the
// graph can only ever answer "what do I believe now", never "what did I learn,
// when, and on what basis".

export type GraphNodeType =
  | 'user' | 'topic' | 'project' | 'module' | 'document' | 'source'
  | 'research_finding' | 'user_preference' | 'strategy' | 'market_pattern'
  | 'company' | 'industry' | 'problem' | 'pain_point' | 'venture_opportunity'
  | 'solution' | 'workflow' | 'tool' | 'insight' | 'task' | 'event'

export type GraphNodeStatus =
  | 'new' | 'active' | 'updated' | 'pending_review'
  | 'needs_revalidation' | 'stale' | 'archived' | 'deleted'

export type NodeConfidenceLevel = 'low' | 'emerging' | 'moderate' | 'high' | 'confirmed'

export type ProvenanceOrigin =
  | 'user' | 'flowai' | 'web_research' | 'knowledge_base' | 'application_data' | 'venture_flow'

export interface GraphNode {
  id: string
  type: GraphNodeType
  label: string
  description?: string
  /** Alternate spellings that resolve to this node, so "FlowTrade", "Flow
   *  Trade" and "Flow Agent trading module" stay one thing. */
  aliases: string[]
  status: GraphNodeStatus
  confidence: { score: number; level: NodeConfidenceLevel; reason?: string }
  provenance: { origin: ProvenanceOrigin; sourceIds: string[]; createdBy: 'user' | 'flowai' | 'system' }
  evidenceCount: number
  firstSeenAt: string
  lastSeenAt: string
  createdAt: string
  updatedAt: string
  lastViewedAt?: string
  lastChangedAt: string
  tags: string[]
  metadata?: Record<string, unknown>
}

export type GraphRelationType =
  | 'related_to' | 'supports' | 'contradicts' | 'causes' | 'affects' | 'solves'
  | 'used_by' | 'created_for' | 'derived_from' | 'researched_with' | 'part_of'
  | 'depends_on' | 'similar_to' | 'improves' | 'underperforms_in'
  | 'validated_by' | 'mentioned_with'

export type GraphEdgeStatus =
  | 'new' | 'active' | 'strengthened' | 'weakened' | 'contradicted'
  | 'pending_review' | 'archived' | 'deleted'

export interface GraphEdge {
  id: string
  sourceNodeId: string
  targetNodeId: string
  relation: GraphRelationType
  label?: string
  status: GraphEdgeStatus
  strength: number
  confidence: number
  evidenceCount: number
  supportingSourceIds: string[]
  contradictingSourceIds: string[]
  firstObservedAt: string
  lastObservedAt: string
  createdAt: string
  updatedAt: string
  lastChangedAt: string
  createdBy: 'user' | 'flowai' | 'system'
  /** Why these two things are connected, in words. Required — an edge nobody
   *  can explain is not knowledge, it is a coincidence with a line drawn on it. */
  explanation: string
  metadata?: Record<string, unknown>
}

export type GraphEventType =
  | 'node_created' | 'node_updated' | 'node_confirmed' | 'node_archived' | 'node_deleted'
  | 'edge_created' | 'edge_strengthened' | 'edge_weakened' | 'edge_contradicted' | 'edge_removed'
  | 'evidence_added' | 'relationship_discovered' | 'topic_detected' | 'insight_generated'
  | 'problem_detected' | 'solution_matched' | 'user_approved' | 'user_rejected'
  | 'revalidation_required' | 'nodes_merged'

export type EventSourceType =
  | 'user' | 'flowai' | 'web_research' | 'knowledge_base'
  | 'application_data' | 'venture_flow' | 'system'

export interface GraphEvent {
  id: string
  type: GraphEventType
  nodeIds: string[]
  edgeIds: string[]
  title: string
  summary: string
  explanation?: string
  sourceType: EventSourceType
  sourceIds: string[]
  importance: 'low' | 'medium' | 'high' | 'critical'
  confidence: number
  createdAt: string
  readAt?: string
  acknowledgedAt?: string
  undoable: boolean
  expiresAt?: string
}

/** One piece of justification. Kept separately so an edge can cite exactly
 *  which observations support it and which argue against it. */
export interface GraphEvidence {
  id: string
  subjectId: string
  subjectKind: 'node' | 'edge'
  sourceType: EventSourceType
  sourceId?: string
  /** Independent-source family, used so the same source repeating itself does
   *  not read as corroboration. */
  family: string
  detail: string
  stance: 'supports' | 'contradicts'
  reliability: number
  observedAt: string
  createdAt: string
}

/**
 * Visibility bands. A weak inference must never look like a confirmed fact,
 * so the band decides how (and whether) an edge is drawn.
 */
export const CONFIDENCE_BANDS = {
  candidate: { min: 0,    max: 0.399, visibility: 'hidden'   as const },
  inferred:  { min: 0.40, max: 0.599, visibility: 'opt_in'   as const },
  supported: { min: 0.60, max: 0.799, visibility: 'visible'  as const },
  strong:    { min: 0.80, max: 1,     visibility: 'emphasised' as const },
}

export type ConfidenceBand = keyof typeof CONFIDENCE_BANDS

export function bandOf(confidence: number): ConfidenceBand {
  if (confidence >= 0.8) return 'strong'
  if (confidence >= 0.6) return 'supported'
  if (confidence >= 0.4) return 'inferred'
  return 'candidate'
}

/** The bar a scored venture idea must clear before FlowAgent asks you to keep
 *  it. Below this the scoring has already rejected it, and putting it in the
 *  review queue spends your attention twice on the same rejection. Lives here
 *  rather than in the producer because the queue enforces it too — an idea
 *  ingested before the bar existed must not keep asking. */
export const MIN_VENTURE_SCORE = 85

/** Whether a node is held below the bar rather than awaiting a decision.
 *  Defined once and used by BOTH the review queue and the count beside it —
 *  those two disagreeing is precisely how "12 items waiting for your decision"
 *  came to sit above an empty queue. */
export function isHeldBelowBar(node: { type: string; metadata?: Record<string, unknown> | null }): boolean {
  if (node.type !== 'venture_opportunity') return false
  const score = (node.metadata as any)?.score
  return typeof score === 'number' && score < MIN_VENTURE_SCORE
}

/** Node kinds and provenance that must never decay or be auto-touched. */
export const NON_DECAYING_ORIGINS: ProvenanceOrigin[] = ['user']
export const NON_DECAYING_TYPES: GraphNodeType[] = ['user_preference', 'user', 'project']

export const GRAPH_TUNING = {
  /** Per-day decay applied to stale, non-protected edges. */
  decayRate: 0.004,
  /** Below this an edge is marked stale rather than deleted. */
  staleBelow: 0.35,
  /** Days without fresh evidence before decay starts biting. */
  graceDays: 21,
  /** Days before a node is considered for revalidation. */
  revalidateAfterDays: 120,
  /** Label similarity above which two nodes are proposed as duplicates. */
  duplicateThreshold: 0.62,
  /** Minimum confidence for an edge to be created at all — below this it is
   *  retained as an internal candidate and never drawn. */
  minEdgeConfidence: 0.25,
} as const

/** Changes that need approval before becoming durable knowledge. */
export type GraphPermissionKind =
  | 'save_user_preference'
  | 'save_sensitive_information'
  | 'promote_inference_to_confirmed'
  | 'create_venture_problem'
  | 'save_strategy_rule'
  | 'share_graph_data'
  | 'merge_or_remove_established_node'

export type GraphAutosaveCategory =
  | 'web_research_sources'
  | 'non_sensitive_research_topics'
  | 'application_health_signals'
  | 'repeated_software_errors'
  | 'historical_venture_solutions'
  | 'confirmed_document_relationships'
  | 'low_risk_knowledge_updates'

export const GRAPH_AUTOSAVE_CATEGORIES: GraphAutosaveCategory[] = [
  'web_research_sources', 'non_sensitive_research_topics', 'application_health_signals',
  'repeated_software_errors', 'historical_venture_solutions',
  'confirmed_document_relationships', 'low_risk_knowledge_updates',
]

export interface GraphSettings {
  autosave: Partial<Record<GraphAutosaveCategory, boolean>>
  showInferred: boolean
  decayEnabled: boolean
  autoDeleteDecayed: boolean
  lastVisitedAt?: string
  updatedAt: string
}

export const DEFAULT_GRAPH_SETTINGS: GraphSettings = {
  // Research sources and app health are low-risk and high-volume, so they are
  // on by default; anything touching preferences, strategy or ventures is not.
  autosave: {
    web_research_sources: true,
    application_health_signals: true,
    repeated_software_errors: true,
  },
  showInferred: false,
  decayEnabled: true,
  autoDeleteDecayed: false,
  updatedAt: new Date(0).toISOString(),
}
