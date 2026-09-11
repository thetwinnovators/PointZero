// daemon/src/core/contracts/learning.ts
//
// Evidence, decisions, experiments, outcomes, lessons, memory.
//
// ── Why these are separate types ─────────────────────────────────────────────
//
// §18.1 forbids treating knowledge, evidence, hypothesis, outcome and lesson as
// interchangeable, and the distinction is not pedantry. "Bootstrapped SaaS
// companies reach profitability faster" is a claim; the article saying so is
// evidence; "our venture will too" is a hypothesis; what happened when we tried
// is an outcome; what that teaches is a lesson. Collapsing them into one
// "memory" blob is how a system ends up equally confident about an article it
// skimmed and a result it measured.
//
// The chain they form is the actual learning mechanism:
//
//     Decision → Action → Outcome → Lesson → future Decision

export type EvidenceStance = 'supports' | 'contradicts' | 'neutral'

export type EvidenceKind =
  | 'document' | 'web_source' | 'measurement' | 'user_statement'
  | 'application_data' | 'experiment_result'

export interface FlowEvidence {
  id: string

  claim: string
  stance: EvidenceStance
  kind: EvidenceKind

  /** Where this came from — a URL, a document id, a table and row. Evidence
   *  with no provenance is an assertion wearing a costume. */
  sourceRef: string
  excerpt?: string

  /** 0-1 — how much weight this source deserves, not how true the claim is. */
  reliability: number

  relatedEntityIds: string[]
  goalIds: string[]

  createdByAgentId?: string
  taskId?: string

  createdAt: string
}

// ── Decisions ────────────────────────────────────────────────────────────────

export type DecisionStatus =
  | 'open' | 'awaiting_user' | 'decided' | 'completed' | 'revisited' | 'archived'

export interface DecisionOption {
  id: string
  label: string
  description?: string
}

export interface FlowDecision {
  id: string

  question: string
  context: string

  goalIds: string[]
  relatedTaskIds: string[]
  relatedEntityIds: string[]

  options: DecisionOption[]

  evidenceRefs: string[]
  assumptions: string[]
  risks: string[]

  criticReviewId?: string

  recommendation?: string
  confidence?: number

  userDecision?: string

  outcomeId?: string
  lessonId?: string

  status: DecisionStatus

  createdAt: string
  updatedAt: string
}

// ── Outcomes ─────────────────────────────────────────────────────────────────

export type OutcomeVerdict = 'better_than_expected' | 'as_expected' | 'worse_than_expected' | 'inconclusive'

export interface FlowOutcome {
  id: string

  /** What was done that produced this. */
  decisionId?: string
  experimentId?: string
  taskId?: string

  summary: string

  expected?: string
  actual: string

  verdict: OutcomeVerdict

  /** Numbers where there are numbers. An outcome recorded only in prose cannot
   *  later be aggregated into a strategy. */
  measurements: Array<{ name: string; value: number; unit?: string }>

  goalIds: string[]

  recordedAt: string
}

// ── Lessons ──────────────────────────────────────────────────────────────────

export interface FlowLesson {
  id: string

  /** What the outcome appears to teach. */
  statement: string

  outcomeIds: string[]
  evidenceRefs: string[]

  /** 0-1. One outcome is an anecdote. The field exists so the system can say
   *  so rather than promoting a single result into a rule. */
  confidence: number

  /** How many independent outcomes support this. Kept separate from confidence
   *  because "confident from one result" and "confident from twelve" are
   *  different claims that must not render identically. */
  supportingOutcomeCount: number

  goalIds: string[]
  relatedEntityIds: string[]

  status: 'candidate' | 'approved' | 'superseded' | 'rejected'

  createdAt: string
  updatedAt: string
}

/**
 * Whether a lesson has enough behind it to be offered as a rule.
 *
 * Deliberately conservative: a lesson drawn from a single outcome is reported
 * as a candidate however clean that outcome was. This is the same discipline
 * the trading scorecard applies to strategy promotion, for the same reason —
 * a small number of positive results is not validation.
 */
export const MIN_OUTCOMES_FOR_LESSON = 3

export function lessonIsSupported(lesson: Pick<FlowLesson, 'supportingOutcomeCount'>): boolean {
  return lesson.supportingOutcomeCount >= MIN_OUTCOMES_FOR_LESSON
}

// ── Experiments ──────────────────────────────────────────────────────────────

export type ExperimentDomain = 'venture' | 'trade' | 'money' | 'research' | 'operations'

export type ExperimentStatus =
  | 'draft' | 'awaiting_approval' | 'active' | 'completed' | 'paused' | 'cancelled'

export interface FlowExperiment {
  id: string

  title: string
  domain: ExperimentDomain

  hypothesis: string
  expectedOutcome: string

  variables: string[]
  constraints: string[]

  /** Both are required before an experiment may run. An experiment that can
   *  only succeed is not a test, and writing the failure criteria afterwards
   *  is how a negative result gets reinterpreted as a positive one. */
  successCriteria: string[]
  failureCriteria: string[]

  executionPlan: string[]
  measurements: string[]

  status: ExperimentStatus

  result?: string
  interpretation?: string
  confidence?: number

  outcomeId?: string

  linkedGoalIds: string[]
  linkedTaskIds: string[]

  createdAt: string
  updatedAt: string
}

export function experimentIsWellFormed(e: Pick<FlowExperiment, 'successCriteria' | 'failureCriteria' | 'hypothesis'>): boolean {
  return Boolean(e.hypothesis?.trim()) && e.successCriteria.length > 0 && e.failureCriteria.length > 0
}

// ── Critic reviews ───────────────────────────────────────────────────────────

export type CriticRecommendation =
  | 'proceed' | 'research_more' | 'test_first' | 'revise' | 'do_not_proceed'

export interface CriticReview {
  id: string

  claim: string

  supportingEvidence: string[]
  contradictingEvidence: string[]

  assumptions: string[]
  risks: string[]
  alternativeExplanations: string[]

  confidence: number

  recommendation: CriticRecommendation

  recommendedNextTest?: string

  /** What was reviewed. The review is an independent record — it never
   *  overwrites the conclusion it examines (§23.3). */
  subjectType: 'decision' | 'opportunity' | 'experiment' | 'lesson' | 'recommendation'
  subjectId: string

  createdAt: string
}

// ── Memory ───────────────────────────────────────────────────────────────────

export type MemoryRecordType =
  | 'knowledge' | 'evidence' | 'hypothesis' | 'experience'
  | 'outcome' | 'lesson' | 'strategy' | 'decision' | 'preference'

export type MemoryLifecycle = 'candidate' | 'approved' | 'archived' | 'superseded' | 'rejected'

export interface MemoryCandidate {
  id: string

  type: MemoryRecordType
  statement: string

  /** Everything §18.3 requires a promotion to record. */
  reason: string
  evidenceRefs: string[]
  createdByAgentId?: string
  createdByActor: 'user' | 'agent' | 'system'
  taskId?: string
  confidence: number

  goalIds: string[]
  relatedEntityIds: string[]
  decisionIds: string[]

  lifecycle: MemoryLifecycle

  approvalRequestId?: string
  approvedAt?: string
  approvedBy?: 'user' | 'policy'

  /** When this should be checked again, for claims that go stale. */
  revalidateAfter?: string

  createdAt: string
  updatedAt: string
}

/**
 * Whether a candidate may be promoted without asking the user.
 *
 * The default is no. Autosave is permitted only for record types that are
 * observations of the user's own system rather than conclusions about the
 * world, and only above a confidence floor. Everything else — anything
 * strategic, financial, or inferred — goes to the user.
 */
export const AUTOSAVE_ELIGIBLE_TYPES: readonly MemoryRecordType[] = ['experience', 'outcome'] as const
export const AUTOSAVE_MIN_CONFIDENCE = 0.8

export function mayAutosave(c: Pick<MemoryCandidate, 'type' | 'confidence'>): boolean {
  return AUTOSAVE_ELIGIBLE_TYPES.includes(c.type) && c.confidence >= AUTOSAVE_MIN_CONFIDENCE
}
