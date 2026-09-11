// daemon/src/core/contracts/tools.ts
//
// What agents may use, and whether it actually works.
//
// The rule with teeth here is §12.2: "Never present unavailable, disconnected,
// or future tools as connected." `connected` is therefore not something a tool
// definition may assert about itself — it is a claim about the world, and the
// registry only grants it from a health check that actually ran. Everything
// else defaults down, not up.

export type ToolStatus =
  | 'connected'          // verified reachable by a health check
  | 'available'          // implemented and configured, not verified this session
  | 'requires_permission'
  | 'not_configured'     // implemented, but the user has not set it up
  | 'unavailable'        // not implemented, or a dependency is missing
  | 'error'

export type ToolCategory =
  | 'model' | 'research' | 'finance' | 'trading' | 'storage'
  | 'communication' | 'developer' | 'automation' | 'system'

export interface ToolDefinition {
  id: string
  name: string
  description: string

  category: ToolCategory

  status: ToolStatus

  supportedActions: string[]
  allowedAgentIds: string[]

  /** Actions that route through the approval engine even for an agent that is
   *  otherwise permitted to use this tool. */
  requiresUserApprovalFor: string[]

  lastUsedAt?: string
  lastError?: string
  lastCheckedAt?: string
}

export const TOOL_STATUSES: readonly ToolStatus[] = [
  'connected', 'available', 'requires_permission', 'not_configured', 'unavailable', 'error',
] as const

/** Statuses from which a call may actually be attempted. */
export const USABLE_STATUSES: readonly ToolStatus[] = ['connected', 'available'] as const

export function isUsable(status: ToolStatus): boolean {
  return USABLE_STATUSES.includes(status)
}

/** The only status a definition may not declare for itself — see the header. */
export const HEALTH_CHECK_ONLY_STATUS: ToolStatus = 'connected'

export type ToolAccessDecision =
  | { allowed: true; requiresApproval: boolean }
  | { allowed: false; reason: string; code: 'not_registered' | 'agent_not_permitted' | 'action_not_supported' | 'tool_unusable' }

/**
 * Whether this agent may perform this action with this tool, right now.
 *
 * Every failure names which of the four gates stopped it. A single "denied"
 * would leave the user unable to tell a misconfigured tool from a
 * deliberately-restricted one, and those need opposite responses.
 */
export function checkToolAccess(
  tool: ToolDefinition | undefined,
  agentId: string,
  action: string,
): ToolAccessDecision {
  if (!tool) {
    return { allowed: false, code: 'not_registered', reason: `no tool registered with that id` }
  }
  if (!tool.allowedAgentIds.includes(agentId)) {
    return {
      allowed: false,
      code: 'agent_not_permitted',
      reason: `agent ${agentId} is not on the allow-list for ${tool.id}`,
    }
  }
  if (!tool.supportedActions.includes(action)) {
    return {
      allowed: false,
      code: 'action_not_supported',
      reason: `${tool.id} supports ${tool.supportedActions.join(', ') || '(nothing)'} — not "${action}"`,
    }
  }
  if (!isUsable(tool.status)) {
    return {
      allowed: false,
      code: 'tool_unusable',
      reason: `${tool.id} is ${tool.status}${tool.lastError ? `: ${tool.lastError}` : ''}`,
    }
  }
  return { allowed: true, requiresApproval: tool.requiresUserApprovalFor.includes(action) }
}
