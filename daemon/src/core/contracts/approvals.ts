// daemon/src/core/contracts/approvals.ts
//
// What the system may not do without being told yes.
//
// ── The rule that shapes this file ───────────────────────────────────────────
//
// "Once a user approves a proposed action: preserve the exact approved action.
// Do not materially alter it. Require fresh approval if the action changes."
//
// That is not enforceable by remembering to be careful. It needs the approved
// action to be fingerprinted at approval time, and the fingerprint re-checked
// before execution — which is what `fingerprintAction` and `approvalStillValid`
// are for. Approve "sell 10 shares", execute "sell 1000": the hash differs and
// the execution is refused. Without this, an approval is a moment of trust that
// anything downstream can quietly redefine.

import { createHash } from 'node:crypto'

export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'expired' | 'cancelled'

export type ApprovalActionType =
  | 'memory_promotion'
  | 'venture_activation'
  | 'experiment_execution'
  | 'financial_action'
  | 'trading_action'
  | 'external_communication'
  | 'data_share'
  | 'delete'
  | 'permission_change'
  | 'restricted_action'

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface ApprovalRequest {
  id: string

  title: string
  description: string

  requestedByAgentId: string
  relatedTaskId?: string
  relatedGoalIds: string[]

  actionType: ApprovalActionType

  riskLevel: RiskLevel

  /** Exactly what will happen if this is approved. */
  proposedAction: Record<string, unknown>

  /** Hash of `proposedAction` taken when the request was raised. Compared again
   *  before execution — see `approvalStillValid`. */
  actionFingerprint: string

  evidenceRefs: string[]
  expectedOutcome?: string
  risks: string[]

  /** Why this needed asking at all, in the user's terms. An approval prompt
   *  that cannot say why it is being shown trains the user to click yes. */
  reasonRequired: string

  status: ApprovalStatus

  requestedAt: string
  resolvedAt?: string
  expiresAt?: string

  /** Free-text note the user left when approving or denying. */
  userNote?: string
}

export const ALL_ACTION_TYPES: readonly ApprovalActionType[] = [
  'memory_promotion', 'venture_activation', 'experiment_execution',
  'financial_action', 'trading_action', 'external_communication',
  'data_share', 'delete', 'permission_change', 'restricted_action',
] as const

/**
 * Actions that always require approval regardless of the agent's permission
 * level, because they are irreversible, outward-facing, or spend something.
 *
 * This is a floor, not a policy: a permission level may require approval for
 * more than this, never for less.
 */
export const ALWAYS_REQUIRE_APPROVAL: readonly ApprovalActionType[] = [
  'financial_action', 'trading_action', 'external_communication',
  'data_share', 'delete', 'permission_change', 'venture_activation',
] as const

export function alwaysNeedsApproval(action: ApprovalActionType): boolean {
  return ALWAYS_REQUIRE_APPROVAL.includes(action)
}

/**
 * Approvals that do NOT hold up the work that raised them.
 *
 * A memory promotion is a side-question: "would you like me to remember this?"
 * The answer changes nothing about whether the next step can run, so stopping a
 * four-step plan on it is wrong twice over — it stalls the work, and it spends
 * the user's attention on a prompt that did not need answering now. §24.4 calls
 * that attention budget, and the same logic applies to approvals.
 *
 * Everything else blocks, because for those the approval IS the next step:
 * running the experiment, sending the message, spending the money.
 */
export const NON_BLOCKING_ACTION_TYPES: readonly ApprovalActionType[] = ['memory_promotion'] as const

export function blocksTheTask(action: ApprovalActionType): boolean {
  return !NON_BLOCKING_ACTION_TYPES.includes(action)
}

/**
 * A stable hash of the proposed action.
 *
 * Object keys are sorted before hashing so that a re-serialisation with a
 * different key order does not read as a changed action — that would invalidate
 * good approvals and teach everyone to bypass the check.
 */
export function fingerprintAction(action: Record<string, unknown>): string {
  const canonical = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canonical)
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, val]) => [k, canonical(val)]),
      )
    }
    return v
  }
  return createHash('sha256').update(JSON.stringify(canonical(action ?? {}))).digest('hex').slice(0, 32)
}

export type ApprovalCheck =
  | { ok: true }
  | { ok: false; reason: string; code: 'not_approved' | 'expired' | 'action_changed' }

/**
 * Whether an approval authorises the action about to be performed.
 *
 * Called immediately before execution, with the action as it now stands. All
 * three failures are distinct and reported as such: never approved, approved
 * but stale, and approved for something else. The third is the dangerous one
 * and the whole reason this function exists.
 */
export function approvalStillValid(
  approval: Pick<ApprovalRequest, 'status' | 'expiresAt' | 'actionFingerprint'>,
  actionAboutToRun: Record<string, unknown>,
  now: Date = new Date(),
): ApprovalCheck {
  if (approval.status !== 'approved') {
    return { ok: false, code: 'not_approved', reason: `approval is ${approval.status}, not approved` }
  }
  if (approval.expiresAt && Date.parse(approval.expiresAt) <= now.getTime()) {
    return { ok: false, code: 'expired', reason: `approval expired at ${approval.expiresAt}` }
  }
  const current = fingerprintAction(actionAboutToRun)
  if (current !== approval.actionFingerprint) {
    return {
      ok: false,
      code: 'action_changed',
      reason: 'the action changed after it was approved — fresh approval is required',
    }
  }
  return { ok: true }
}

// ── Audit ────────────────────────────────────────────────────────────────────

export interface AuditRecord {
  id: string

  at: string

  actorType: 'user' | 'agent' | 'system'
  actorId: string

  agentId?: string
  taskId?: string
  agentRunId?: string

  action: string
  target?: string

  /** References, never payloads — see `REDACTED_KEYS`. */
  contextRefs: string[]
  toolsUsed: string[]

  permissionChecked?: string
  approvalDecision?: 'granted' | 'denied' | 'not_required'

  result: 'success' | 'failure' | 'blocked'
  error?: string
  retries: number

  memoryCandidateIds: string[]
  graphUpdateIds: string[]
}

/** Never written to the audit log, whatever a caller passes. §21.1 forbids
 *  secrets and private reasoning; this is the mechanical enforcement. */
export const REDACTED_KEYS: readonly string[] = [
  'password', 'apiKey', 'api_key', 'token', 'secret', 'credential', 'credentials',
  'authorization', 'auth', 'bearer', 'privateKey', 'private_key',
  'chainOfThought', 'chain_of_thought', 'reasoning', 'thinking',
] as const

/** Strip anything that must never be persisted, at any depth. Key matching is
 *  case-insensitive and substring-based: `userApiKeyValue` is caught too. */
export function redact<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([k, val]) => {
          const lower = k.toLowerCase()
          if (REDACTED_KEYS.some((r) => lower.includes(r.toLowerCase()))) return [k, '[redacted]']
          return [k, walk(val)]
        }),
      )
    }
    return v
  }
  return walk(value) as T
}
