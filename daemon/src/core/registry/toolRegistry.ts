// daemon/src/core/registry/toolRegistry.ts
//
// What agents may use, and whether it actually works right now.
//
// ── Why status is not a field you set ────────────────────────────────────────
//
// "Never present unavailable, disconnected, or future tools as connected."
// The way that rule gets broken is never deliberate — someone writes
// `status: 'connected'` in a definition because the tool is finished, and then
// it reads as connected on a machine where the dependency was never installed.
//
// So `connected` is not accepted from a definition. A tool declares what it is
// (`available`, `not_configured`, `unavailable`) and only a health check that
// actually ran can raise it to `connected`. A check that fails lowers it to
// `error` with the reason attached. The registry cannot report a tool healthy
// on the strength of an intention.

import {
  checkToolAccess, HEALTH_CHECK_ONLY_STATUS,
  type ToolDefinition, type ToolStatus, type ToolAccessDecision, type AgentToolAccess,
} from '../contracts/index.js'
import { nowIso } from '../contracts/ids.js'

export type HealthCheck = () => Promise<{ ok: boolean; detail?: string }>

interface Registered {
  definition: ToolDefinition
  healthCheck?: HealthCheck
}

export class ToolRegistry {
  private tools = new Map<string, Registered>()

  /**
   * Register a tool.
   *
   * A definition claiming `connected` is downgraded to `available` rather than
   * rejected: the tool is probably fine, the claim is just not one a definition
   * is allowed to make. Rejecting would push people to omit the health check
   * entirely, which is worse.
   */
  register(definition: ToolDefinition, healthCheck?: HealthCheck): void {
    const status: ToolStatus = definition.status === HEALTH_CHECK_ONLY_STATUS
      ? 'available'
      : definition.status
    this.tools.set(definition.id, { definition: { ...definition, status }, healthCheck })
  }

  get(id: string): ToolDefinition | undefined {
    return this.tools.get(id)?.definition
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()].map((t) => t.definition)
  }

  /** Tools this agent is on the allow-list for. */
  listForAgent(agentId: string): ToolDefinition[] {
    return this.list().filter((t) => t.allowedAgentIds.includes(agentId))
  }

  /**
   * Run every health check and update statuses from the results.
   *
   * Only ever moves a tool between `available`, `connected` and `error` — a
   * tool the user has not configured stays `not_configured` whatever a check
   * says, because "not set up" is a fact about their machine that a probe
   * cannot overrule.
   */
  async refreshHealth(): Promise<void> {
    await Promise.all([...this.tools.values()].map(async (entry) => {
      if (!entry.healthCheck) return
      if (entry.definition.status === 'not_configured' || entry.definition.status === 'unavailable') return
      try {
        const result = await entry.healthCheck()
        entry.definition = {
          ...entry.definition,
          status: result.ok ? 'connected' : 'error',
          lastError: result.ok ? undefined : (result.detail ?? 'health check failed'),
          lastCheckedAt: nowIso(),
        }
      } catch (e: any) {
        entry.definition = {
          ...entry.definition,
          status: 'error',
          lastError: String(e?.message ?? e).slice(0, 300),
          lastCheckedAt: nowIso(),
        }
      }
    }))
  }

  /** Mark a tool not-configured, e.g. when a credential is removed. */
  setStatus(id: string, status: ToolStatus, detail?: string): void {
    const entry = this.tools.get(id)
    if (!entry) return
    entry.definition = {
      ...entry.definition,
      status,
      lastError: status === 'error' || status === 'unavailable' ? detail : undefined,
      lastCheckedAt: nowIso(),
    }
  }

  check(agentId: string, toolId: string, action: string): ToolAccessDecision {
    return checkToolAccess(this.get(toolId), agentId, action)
  }

  /** Record a use, so Agent Watch can show when a tool was last exercised. */
  noteUse(id: string, error?: string): void {
    const entry = this.tools.get(id)
    if (!entry) return
    entry.definition = {
      ...entry.definition,
      lastUsedAt: nowIso(),
      lastError: error ?? entry.definition.lastError,
      status: error ? 'error' : entry.definition.status,
    }
  }

  /**
   * The tool list as one agent sees it — what the agent contract receives.
   *
   * A tool the agent is not on the allow-list for is omitted rather than listed
   * as unavailable: "you may not use this" and "this is broken" are different
   * statements, and showing the first as the second sends the user off to fix
   * something that is not broken.
   */
  accessFor(agentId: string): AgentToolAccess[] {
    return this.listForAgent(agentId).map((t) => ({
      toolId: t.id,
      label: t.name,
      description: t.description,
      access:
        t.status === 'connected' ? 'connected'
        : t.status === 'available' ? 'available'
        : t.status === 'requires_permission' ? 'requires_permission'
        : 'unavailable',
      actions: t.supportedActions,
      lastUsedAt: t.lastUsedAt,
      error: t.lastError,
    }))
  }
}
