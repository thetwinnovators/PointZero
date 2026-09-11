// daemon/src/core/contracts/events.ts
//
// Immutable records of meaningful state changes.
//
// Events are the backbone (§6.4): modules react to each other through these
// rather than by reaching into each other's state. Two properties make that
// work and both are enforced here rather than by convention — an event is
// append-only once written, and it always names who caused it. An event with no
// actor cannot be audited, and an editable event is not a record.

export type FlowEventType =
  | 'goal_created' | 'goal_updated'
  | 'plan_created' | 'plan_updated'
  | 'task_created' | 'task_started' | 'task_progressed'
  | 'task_completed' | 'task_failed' | 'task_cancelled' | 'task_blocked'
  | 'agent_status_changed' | 'agent_run_started' | 'agent_run_completed'
  | 'tool_called' | 'tool_failed'
  | 'research_evidence_created'
  | 'hypothesis_created'
  | 'opportunity_detected'
  | 'decision_created' | 'decision_updated'
  | 'experiment_created' | 'experiment_completed'
  | 'outcome_recorded'
  | 'lesson_created'
  | 'memory_candidate_created' | 'memory_approved' | 'memory_rejected'
  | 'graph_node_created' | 'graph_edge_created'
  | 'graph_relationship_strengthened' | 'graph_contradiction_detected'
  | 'approval_requested' | 'approval_granted' | 'approval_denied'
  | 'watch_signal_created'

export const FLOW_EVENT_TYPES: readonly FlowEventType[] = [
  'goal_created', 'goal_updated',
  'plan_created', 'plan_updated',
  'task_created', 'task_started', 'task_progressed',
  'task_completed', 'task_failed', 'task_cancelled', 'task_blocked',
  'agent_status_changed', 'agent_run_started', 'agent_run_completed',
  'tool_called', 'tool_failed',
  'research_evidence_created',
  'hypothesis_created',
  'opportunity_detected',
  'decision_created', 'decision_updated',
  'experiment_created', 'experiment_completed',
  'outcome_recorded',
  'lesson_created',
  'memory_candidate_created', 'memory_approved', 'memory_rejected',
  'graph_node_created', 'graph_edge_created',
  'graph_relationship_strengthened', 'graph_contradiction_detected',
  'approval_requested', 'approval_granted', 'approval_denied',
  'watch_signal_created',
] as const

export type ActorType = 'user' | 'agent' | 'system'

export interface FlowEvent {
  id: string
  type: FlowEventType

  actorType: ActorType
  actorId: string

  taskId?: string
  goalId?: string
  entityIds: string[]

  title: string
  summary?: string

  metadata?: Record<string, unknown>

  createdAt: string
}

/** What a caller supplies; the store assigns id and timestamp so an event
 *  cannot be backdated by whoever emits it. */
export type FlowEventInput =
  Omit<FlowEvent, 'id' | 'createdAt' | 'entityIds'> & { entityIds?: string[] }

/** Event types that represent something going wrong, for the "recent errors"
 *  panel and for deciding whether a run needs user attention. */
export const FAILURE_EVENT_TYPES: readonly FlowEventType[] = [
  'task_failed', 'tool_failed', 'graph_contradiction_detected',
] as const

/** Event types that represent the system learning something. Agent Watch's
 *  Learning feed is built from exactly these, so that the feed cannot drift
 *  from what the rest of the system calls learning. */
export const LEARNING_EVENT_TYPES: readonly FlowEventType[] = [
  'research_evidence_created', 'hypothesis_created', 'outcome_recorded',
  'lesson_created', 'memory_candidate_created', 'memory_approved', 'memory_rejected',
  'graph_node_created', 'graph_edge_created',
  'graph_relationship_strengthened', 'graph_contradiction_detected',
] as const

export function isFailureEvent(t: FlowEventType): boolean {
  return FAILURE_EVENT_TYPES.includes(t)
}

export function isLearningEvent(t: FlowEventType): boolean {
  return LEARNING_EVENT_TYPES.includes(t)
}
