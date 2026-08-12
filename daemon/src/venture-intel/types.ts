// daemon/src/venture-intel/types.ts
//
// The Venture Flow intelligence loop.
//
// The governing rule is that a signal is not a problem. A complaint, an error
// or a headline is one observation; a problem is something that survived
// clustering, corroboration from independent sources, a search for evidence
// that contradicts it, and a human decision. The maturity ladder below is the
// mechanism — every stage has an entry test, and nothing skips a rung.

export type VentureSignalType =
  | 'application_issue'
  | 'technical_reliability_issue'
  | 'user_pain_point'
  | 'workflow_friction'
  | 'business_problem'
  | 'operational_inefficiency'
  | 'market_shift'
  | 'customer_need'
  | 'competitive_gap'
  | 'emerging_trend'
  | 'innovation_opportunity'
  | 'revenue_opportunity'
  | 'risk_or_threat'

export const ALL_SIGNAL_TYPES: VentureSignalType[] = [
  'application_issue', 'technical_reliability_issue', 'user_pain_point', 'workflow_friction',
  'business_problem', 'operational_inefficiency', 'market_shift', 'customer_need',
  'competitive_gap', 'emerging_trend', 'innovation_opportunity', 'revenue_opportunity',
  'risk_or_threat',
]

/** Where a signal came from. Every signal carries this so a recommendation can
 *  always show its provenance, and so corroboration can require INDEPENDENT
 *  sources rather than the same source repeating itself. */
export type SignalSource =
  | 'app_error' | 'app_performance' | 'workflow_run' | 'usage_pattern'
  | 'user_feedback' | 'user_note' | 'support_request' | 'feature_request'
  | 'venture_flow' | 'business_document' | 'meeting_note'
  | 'market_news' | 'competitor' | 'industry_report'
  | 'research_topic' | 'saved_article' | 'web_search' | 'knowledge_base'
  | 'flow_trade' | 'money_flow' | 'flow_globe' | 'other_module'

/** Independent families. Two signals from `app_error` and `app_performance`
 *  are one family (telemetry) — counting them as two corroborating sources
 *  would let a single noisy subsystem manufacture a "problem". */
export const SOURCE_FAMILY: Record<SignalSource, string> = {
  app_error: 'telemetry', app_performance: 'telemetry', workflow_run: 'telemetry', usage_pattern: 'telemetry',
  user_feedback: 'user', user_note: 'user', support_request: 'user', feature_request: 'user',
  venture_flow: 'internal', business_document: 'internal', meeting_note: 'internal',
  market_news: 'market', competitor: 'market', industry_report: 'market',
  research_topic: 'research', saved_article: 'research', web_search: 'research', knowledge_base: 'research',
  flow_trade: 'module', money_flow: 'module', flow_globe: 'module', other_module: 'module',
}

export interface VentureSignal {
  id: string
  /** Raw text as observed. Never rewritten — the audit trail needs the original. */
  raw: string
  /** Normalised subject used for clustering. */
  subject: string
  types: VentureSignalType[]
  source: SignalSource
  sourceRef?: string
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical'
  occurredAt: string
  createdAt: string
  clusterId?: string
  metadata?: Record<string, unknown>
}

/**
 * How far a candidate has climbed. The spec requires these be distinguishable;
 * making them an explicit ladder means a caller cannot accidentally treat an
 * observation as an opportunity.
 */
export type Maturity =
  | 'single_observation'
  | 'recurring_signal'
  | 'validated_pain_point'
  | 'high_confidence_problem'
  | 'confirmed_opportunity'

export const MATURITY_ORDER: Maturity[] = [
  'single_observation', 'recurring_signal', 'validated_pain_point',
  'high_confidence_problem', 'confirmed_opportunity',
]

/**
 * Entry tests for each rung. Deliberately conservative: the cost of a missed
 * opportunity is a delay, the cost of a fabricated one is wasted innovation
 * capacity and lost trust in the whole loop.
 */
export const MATURITY_RULE = {
  /** Recurring: the same subject seen more than once, across more than a day. */
  recurring:  { minSignals: 3, minDistinctDays: 2, minSourceFamilies: 1 },
  /** Validated: corroborated by genuinely independent source families. */
  validated:  { minSignals: 5, minDistinctDays: 3, minSourceFamilies: 2 },
  /** High confidence: sustained, broadly corroborated, and someone looked for
   *  disconfirming evidence rather than only supporting evidence. */
  highConf:   { minSignals: 8, minDistinctDays: 5, minSourceFamilies: 3, contradictionSearched: true },
} as const

export type ImpactLevel = 'low' | 'medium' | 'high' | 'critical'
export type Urgency = 'low' | 'medium' | 'high' | 'time_sensitive'

export type ConfidenceLevel = 'weak' | 'emerging' | 'validated' | 'high_confidence'

export interface IntelConfidence {
  score: number
  level: ConfidenceLevel
  explanation: string
}

export interface ProblemEvidence {
  signalCount: number
  sources: string[]
  supportingEvidence: string[]
  /** Never optional in practice — an empty array must mean "we looked and found
   *  none", which `contradictionSearched` records separately. */
  contradictoryEvidence: string[]
  contradictionSearched: boolean
  sourceReferences: string[]
}

export type RecommendedNextStep =
  | 'monitor' | 'research' | 'validate_with_users'
  | 'create_innovation_brief' | 'start_innovation_sprint'

export interface VentureProblemStatement {
  id: string
  title: string
  problemSummary: string
  affectedAudience: string[]
  currentBehavior: string
  desiredOutcome: string
  evidence: ProblemEvidence
  impact: {
    userImpact: ImpactLevel
    businessImpact: ImpactLevel
    urgency: Urgency
    opportunityScore: number
  }
  assumptions: string[]
  unknowns: string[]
  risks: string[]
  recommendedNextStep: RecommendedNextStep
  confidence: IntelConfidence
  maturity: Maturity
  clusterId?: string
  status: 'proposed' | 'approved' | 'rejected' | 'monitoring' | 'archived'
  createdAt: string
  updatedAt: string
}

export type ExperimentType =
  'research' | 'prototype' | 'pilot' | 'product_feature' | 'service' | 'process_change'

export interface VentureSolutionRecord {
  id: string
  linkedProblemIds: string[]
  title: string
  painPointSummary: string
  affectedAudience: string[]
  marketContext?: string[]
  businessContext?: string[]
  solutionApproach: string
  solutionPatterns: string[]
  experimentType?: ExperimentType
  implementationNotes?: string
  outcome: {
    status: 'successful' | 'partially_successful' | 'unsuccessful' | 'inconclusive' | 'ongoing'
    userImpact?: string
    businessImpact?: string
    metrics?: Record<string, number | string>
    lessonsLearned: string[]
    failureReasons?: string[]
  }
  reusableAssets?: {
    researchIds?: string[]
    prototypeIds?: string[]
    workflowIds?: string[]
    designPatterns?: string[]
    technicalPatterns?: string[]
  }
  /** Whether the user has approved this record's patterns as reusable guidance.
   *  Until then it is history, not advice. */
  patternsApproved: boolean
  confidence: number
  recordedAt: string
  createdAt: string
  updatedAt: string
}

export type HistoricalMatchType =
  | 'direct_match' | 'similar_pattern' | 'partial_match'
  | 'contradictory_evidence' | 'no_relevant_history'

export interface HistoricalMatch {
  solutionId: string
  title: string
  matchType: HistoricalMatchType
  similarity: number
  outcomeStatus: VentureSolutionRecord['outcome']['status']
  whatWorked: string[]
  whatFailed: string[]
  /** How stale the precedent is, and therefore what must be revalidated. */
  ageDays: number
  conditionsMayHaveChanged: boolean
  reusablePatterns: string[]
}

export interface CrossCheckResult {
  matches: HistoricalMatch[]
  relatedProblemCount: number
  reusablePatterns: string[]
  failedPatterns: string[]
  mustRevalidate: string[]
  /** Plain-language verdict shown on the card. */
  summary: string
}

export type VentureRecommendation =
  | 'monitor_signal' | 'collect_more_evidence' | 'research_market'
  | 'validate_with_users' | 'review_historical_solutions' | 'create_problem_brief'
  | 'start_innovation_sprint' | 'prototype_solution' | 'run_pilot' | 'do_not_pursue'

export interface RecommendationCard {
  id: string
  problemId: string
  problemTitle: string
  recommendation: VentureRecommendation
  confidence: IntelConfidence
  maturity: Maturity
  evidenceSummary: string
  affected: string[]
  urgency: Urgency
  expectedImpact: ImpactLevel
  crossCheck: CrossCheckResult
  reasons: string[]
  risks: string[]
  openQuestions: string[]
  status: 'pending' | 'approved' | 'rejected' | 'deferred'
  createdAt: string
  updatedAt: string
}

/** What actually happened, fed back to improve future scoring. */
export interface VentureOutcome {
  id: string
  problemId: string
  recommendationId?: string
  problemWasReal: boolean | null
  audienceCorrect: boolean | null
  impactEstimateAccurate: boolean | null
  recommendationUseful: boolean | null
  predictiveEvidence: string[]
  misleadingEvidence: string[]
  patternsThatWorked: string[]
  patternsThatFailed: string[]
  notes?: string
  recordedAt: string
}

export type IntelAuditAction =
  | 'signal_ingested' | 'cluster_formed' | 'problem_drafted' | 'cross_check_run'
  | 'recommendation_made' | 'approved' | 'rejected' | 'deferred' | 'edited'
  | 'promoted' | 'sprint_started' | 'patterns_approved' | 'outcome_recorded'
  | 'archived' | 'dismissed' | 'confidence_adjusted'

export interface IntelAuditEvent {
  id: string
  subjectId?: string
  subjectKind?: 'signal' | 'cluster' | 'problem' | 'solution' | 'recommendation' | 'outcome'
  action: IntelAuditAction
  actor: 'user' | 'flowagent'
  reason?: string
  timestamp: string
}

/** Categories the user may switch to autosave, per the governance section. */
export type IntelAutosaveCategory =
  | 'confirmed_application_issues'
  | 'confirmed_user_pain_points'
  | 'approved_research_topics'
  | 'completed_sprint_outcomes'
  | 'validated_solution_patterns'
  | 'historical_lessons_learned'

export const INTEL_AUTOSAVE_CATEGORIES: IntelAutosaveCategory[] = [
  'confirmed_application_issues', 'confirmed_user_pain_points', 'approved_research_topics',
  'completed_sprint_outcomes', 'validated_solution_patterns', 'historical_lessons_learned',
]

export interface IntelSettings {
  /** Recommendations below this confidence are never surfaced. */
  minConfidenceToSurface: number
  /** Maturity a candidate must reach before a card is offered at all. */
  minMaturityToSurface: Maturity
  autosave: Partial<Record<IntelAutosaveCategory, boolean>>
  trendDetectionEnabled: boolean
  /** Source families the user has switched off. */
  mutedSources: SignalSource[]
  updatedAt: string
}

export const DEFAULT_INTEL_SETTINGS: IntelSettings = {
  minConfidenceToSurface: 0.5,
  minMaturityToSurface: 'validated_pain_point',
  autosave: {},
  trendDetectionEnabled: true,
  mutedSources: [],
  updatedAt: new Date(0).toISOString(),
}
