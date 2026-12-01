/**
 * Which model does which job, and whether it can.
 *
 * Spec §3 is blunt about this: output quality is capped by the model doing the
 * design and code work, and the product should say so rather than hide it. So
 * the router's most important method is not `for()` but `check()` — it asks
 * every configured model what it can do and returns the gaps in the words the
 * intake screen and the run header will show.
 *
 * The check is not advisory. A critic without image input cannot run the
 * critique loop at all, which is the loop that does most of the work of not
 * looking generic. Starting a run anyway and quietly skipping it would produce
 * a build that passes every check this system has and fails the only one that
 * matters.
 */

import { ROLES, ROLE_REQUIREMENTS, type Role, type RoleConfig, type RoleReport } from '../contracts.js'
import type { ModelProvider } from './provider.js'

export interface RouterOptions {
  providers: Record<string, ModelProvider>
  /** Used for any role the project has not configured. */
  defaults: Record<Role, RoleConfig>
}

export interface ModelRouter {
  configure(roles: Partial<Record<Role, RoleConfig>>): void
  configFor(role: Role): RoleConfig
  providerFor(role: Role): ModelProvider
  /** What each role is configured with, and what it cannot do. */
  check(): Promise<RoleReport[]>
  /** The single line a run header shows when something is wrong, or null. */
  warning(reports: RoleReport[]): string | null
}

export function createModelRouter(opts: RouterOptions): ModelRouter {
  const roles: Record<Role, RoleConfig> = { ...opts.defaults }

  const providerFor = (role: Role): ModelProvider => {
    const cfg = roles[role]
    const provider = opts.providers[cfg.provider]
    if (!provider) throw new Error(`no_provider: '${cfg.provider}' is not configured (role ${role})`)
    return provider
  }

  return {
    configure(next) {
      for (const role of ROLES) {
        const cfg = next[role]
        if (cfg) roles[role] = cfg
      }
    },

    configFor: (role) => roles[role],
    providerFor,

    async check() {
      const reports: RoleReport[] = []
      for (const role of ROLES) {
        const cfg = roles[role]
        const provider = opts.providers[cfg.provider]
        const need = ROLE_REQUIREMENTS[role]

        if (!provider) {
          reports.push({
            role, model: cfg.model, provider: cfg.provider,
            capabilities: { tools: false, vision: false, source: 'unknown' },
            problems: [`Provider '${cfg.provider}' is not configured.`],
          })
          continue
        }

        const capabilities = await provider.capabilities(cfg.model)
        const problems: string[] = []

        if (capabilities.source === 'unknown') {
          // Not treated as a failure, and not treated as a pass either. The
          // distinction matters: "we asked and it said no" and "we could not
          // ask" call for different words in front of the user.
          problems.push(
            `Could not confirm what ${cfg.model} can do — ${cfg.provider} did not report its capabilities. `
            + 'It may be unreachable, or the model may not be pulled.',
          )
        } else {
          if (need.tools && !capabilities.tools) {
            problems.push(
              `${cfg.model} does not support tool calling, and the ${role} ${need.why}.`,
            )
          }
          if (need.vision && !capabilities.vision) {
            problems.push(
              `Visual critique unavailable: ${cfg.model} does not accept images. Design quality will be significantly lower.`,
            )
          }
        }

        reports.push({ role, model: cfg.model, provider: cfg.provider, capabilities, problems })
      }
      return reports
    },

    warning(reports) {
      const bad = reports.filter((r) => r.problems.length > 0)
      if (bad.length === 0) return null
      return bad.flatMap((r) => r.problems).join(' ')
    },
  }
}

/**
 * Sensible starting points from what Ollama usually has, overridden per project
 * in settings. Deliberately different per role rather than one model everywhere:
 * the coder needs tool calling and the critic needs vision, and pretending one
 * small local model does both is how §3's warning gets skipped.
 */
export const DEFAULT_ROLES: Record<Role, RoleConfig> = {
  planner:  { provider: 'ollama', model: 'qwen2.5:7b' },
  designer: { provider: 'ollama', model: 'qwen2.5:7b' },
  /*
   * ── Do not put qwen2.5-coder:7b here ────────────────────────────────────
   *
   * It was tried on 2026-09-30 and reverted the same hour. `/api/show` reports
   * `completion, tools, insert`, and the router's capability check passed it —
   * but reporting tool support and emitting a tool call are different things.
   * Asked to write a file, with the tool declared and the instruction "call the
   * tool; do not describe it", the two models behave like this:
   *
   *   qwen2.5-coder:7b     0 tool calls — it put
   *                        {"name": "write_file", "arguments": {...}}
   *                        in the message *content* as text
   *   qwen2.5:7b-instruct  1 tool call, correctly in message.tool_calls
   *
   * So every layer of Implementation saw prose, wrote nothing, and reported
   * no_progress. The capability report is about the model's template metadata;
   * it is not a measurement of behaviour, and this role needs the behaviour.
   *
   * Using it would mean parsing tool calls out of message content, which is a
   * real technique and a deliberate piece of work — not something to acquire by
   * accident while changing a default.
   */
  coder:    { provider: 'ollama', model: 'qwen2.5:7b' },
  // llava:latest was removed too. qwen2.5vl:3b is the only vision model
  // present, and the critic cannot work without one.
  critic:   { provider: 'ollama', model: 'qwen2.5vl:3b' },
}
