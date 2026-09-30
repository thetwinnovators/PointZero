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
  planner:  { provider: 'ollama', model: 'qwen2.5:7b-instruct' },
  designer: { provider: 'ollama', model: 'qwen2.5:7b-instruct' },
  /*
   * The coder is the one role where the general instruct model was visibly the
   * wrong tool. Watched on 2026-09-30: told not to change anything it wrote a
   * file anyway, it emitted 60 tool calls in a single turn, and it wrote a CI
   * workflow twice while it was supposed to be scaffolding an application.
   * qwen2.5-coder is the same size and trained for this.
   *
   * It costs something and the cost is worth naming: two different 7B models
   * across the roles, and this card has 8GB with keep_alive: -1 pinning
   * whichever loaded last. Moving from the planner's phases to the coder's
   * evicts one for the other. That is once per phase boundary rather than once
   * per call — the phases are sequential — and an eviction that lands mid
   * request is retried by the provider now.
   */
  coder:    { provider: 'ollama', model: 'qwen2.5-coder:7b' },
  critic:   { provider: 'ollama', model: 'llava:latest' },
}
