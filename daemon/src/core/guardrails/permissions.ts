// daemon/src/core/guardrails/permissions.ts
//
// One place that decides whether an agent may do a thing.
//
// ── Why centralised ──────────────────────────────────────────────────────────
//
// Before this, authority was enforced in three places that each knew part of
// the answer: the tool registry checked allow-lists, the orchestrator checked
// `canCreateChildTasks`-style flags, and the approval floor lived in the
// contracts. Each was right, and together they were a policy nobody could read
// in one sitting — which is how a fourth call site gets added that checks two
// of the three.
//
// So the decision moves here, and the callers ask rather than decide. §34 wants
// "permission boundaries are centralized and enforced"; this is the
// centralisation, and `decide` is the enforcement.
//
// ── What it deliberately does not do ─────────────────────────────────────────
//
// It does not grant. Nothing here can widen an agent's authority — the answer
// is always one of allow / needs approval / refuse, computed from what the
// agent was registered with. A permission service that can be talked into
// yes is a permission service in name.

import {
  alwaysNeedsApproval,
  type AgentDefinition, type PermissionLevel, type ApprovalActionType,
} from '../contracts/index.js'

export type PermissionDecision =
  | { outcome: 'allow'; reason: string }
  | { outcome: 'needs_approval'; reason: string }
  | { outcome: 'refuse'; reason: string }

export interface PermissionRequest {
  agent: AgentDefinition
  /** What the agent wants to do. */
  action: ApprovalActionType | 'read' | 'write' | 'create_child_task' | 'propose_memory'
  /** The scope being touched, where the action has one. */
  scope?: string
}

/**
 * What each level may do on its own.
 *
 * Ordered from least to most permissive, and read as a ceiling: a level never
 * grants more than the row below it, so raising a level can only ever widen and
 * lowering can only ever narrow. That property is what makes the table
 * reviewable — you can check one row without holding the others in your head.
 */
const LEVEL_RANK: Record<PermissionLevel, number> = {
  read_only: 0,
  recommendation: 1,
  user_approval: 2,
  restricted: 3,
}

/** The lowest level that may write at all. */
const MIN_LEVEL_TO_WRITE: PermissionLevel = 'recommendation'

export class PermissionService {
  /**
   * The single decision point.
   *
   * Every branch returns a reason, because a refusal the user cannot explain is
   * indistinguishable from a bug, and they will treat it as one.
   */
  decide(req: PermissionRequest): PermissionDecision {
    const { agent, action, scope } = req
    const level = agent.requiredPermissionLevel

    // Reads are governed by declared scope, not by level. A read_only agent
    // reading what it declared is exactly what read_only is for.
    if (action === 'read') {
      if (!scope) return { outcome: 'allow', reason: 'no scope named' }
      return agent.readableScopes.includes(scope)
        ? { outcome: 'allow', reason: `${agent.id} declares read access to ${scope}` }
        : { outcome: 'refuse', reason: `${agent.id} did not declare read access to ${scope}` }
    }

    if (action === 'write') {
      if (LEVEL_RANK[level] < LEVEL_RANK[MIN_LEVEL_TO_WRITE]) {
        return { outcome: 'refuse', reason: `${agent.id} is ${level} and may not write anything` }
      }
      if (!scope) return { outcome: 'refuse', reason: 'a write must name the scope it touches' }
      if (!agent.writableScopes.includes(scope)) {
        return { outcome: 'refuse', reason: `${agent.id} did not declare write access to ${scope}` }
      }
      // A user_approval agent writes only with a yes, even inside its own
      // declared scope — that is the whole meaning of the level.
      return level === 'user_approval' || level === 'restricted'
        ? { outcome: 'needs_approval', reason: `${agent.id} is ${level}, so writes are confirmed first` }
        : { outcome: 'allow', reason: `${agent.id} declares write access to ${scope}` }
    }

    if (action === 'create_child_task') {
      return agent.canCreateChildTasks
        ? { outcome: 'allow', reason: `${agent.id} may create child tasks` }
        : { outcome: 'refuse', reason: `${agent.id} was not registered to create child tasks` }
    }

    if (action === 'propose_memory') {
      if (!agent.canCreateMemoryCandidates) {
        return { outcome: 'refuse', reason: `${agent.id} was not registered to propose memory` }
      }
      // Proposing is always allowed for an agent that may; whether the proposal
      // is SAVED is the memory policy's question, not this one.
      return { outcome: 'allow', reason: `${agent.id} may propose memory candidates` }
    }

    // Everything left is a real-world action type.
    if (alwaysNeedsApproval(action)) {
      if (!agent.canRequestApproval) {
        return {
          outcome: 'refuse',
          reason: `${action.replace(/_/g, ' ')} always needs approval, and ${agent.id} cannot ask for it`,
        }
      }
      return { outcome: 'needs_approval', reason: `${action.replace(/_/g, ' ')} always requires approval` }
    }

    if (level === 'read_only') {
      return { outcome: 'refuse', reason: `${agent.id} is read_only and may not take actions` }
    }
    if (level === 'recommendation') {
      return {
        outcome: 'refuse',
        reason: `${agent.id} may only recommend — it cannot take this action itself`,
      }
    }
    return agent.canRequestApproval
      ? { outcome: 'needs_approval', reason: `${agent.id} is ${level}, so this is confirmed first` }
      : { outcome: 'refuse', reason: `${agent.id} is ${level} but cannot ask for approval` }
  }

  /** Convenience for the common yes/no case. Anything needing approval is not
   *  a yes, and collapsing it into one would be the exact mistake this service
   *  exists to prevent. */
  allows(req: PermissionRequest): boolean {
    return this.decide(req).outcome === 'allow'
  }
}

export const permissions = new PermissionService()
