/**
 * Running the checks, and deciding what the answers add up to.
 *
 * ── Order matters, and so does stopping ──────────────────────────────────
 *
 * The Ollama checks are a chain: there is no point asking a model to generate
 * when nothing is listening on the port, and no point asking for a tool call
 * when it cannot produce a token. Each failure skips what depends on it, so a
 * dead Ollama produces one failure and three `skipped`, rather than four
 * timeouts and four minutes.
 *
 * The machine checks are independent of the model ones and of each other, so
 * they run together. On a healthy machine the whole report lands in a few
 * seconds; on a wedged one the generation timeout dominates, which is thirty
 * seconds and the answer.
 */

import type { SearxngClient } from '../../producers/searxng.js'
import type { ModelRouter } from '../models/router.js'
import { ROLES } from '../contracts.js'
import type { CheckResult, PreflightReport } from './contracts.js'
import {
  checkOllamaReachable, checkModelPresent, checkGeneration, checkToolCall,
  checkWorkspaceWritable, checkCommandExecution, checkSearxng, checkBrowser,
} from './checks.js'

export * from './contracts.js'

export interface PreflightDeps {
  router: ModelRouter
  searx: SearxngClient | null
  /** Where project workspaces live; the write probe goes here and is removed. */
  projectsRoot: string
  baseUrl?: string
}

const skipped = (id: string, label: string, required: boolean, detail: string): CheckResult =>
  ({ id, label, required, status: 'skipped', ms: 0, detail })

/** One line for the top of a screen: the worst true thing about this machine. */
function summarise(checks: CheckResult[], blocking: string[], degraded: string[]): string {
  if (blocking.length > 0) {
    const first = checks.find((c) => c.id === blocking[0])
    return `Build cannot start: ${first?.label.toLowerCase() ?? blocking[0]} — ${first?.detail ?? 'see the report'}`
  }
  const slow = checks.filter((c) => c.status === 'slow')
  if (slow.length > 0) {
    return `Build can start, slowly. ${slow.map((c) => c.detail ?? c.label).join(' ')}`
  }
  if (degraded.length > 0) {
    return `Build can start. ${degraded.length} optional capabilit${degraded.length === 1 ? 'y is' : 'ies are'} missing, `
      + `so some phases will do less: ${degraded.join(', ')}.`
  }
  return 'Everything Build needs is working.'
}

export async function runPreflight(deps: PreflightDeps): Promise<PreflightReport> {
  const startedAt = new Date().toISOString()
  const began = Date.now()
  const baseUrl = (deps.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '')

  const coder = deps.router.configFor('coder').model
  const wanted = [...new Set(ROLES.map((role) => deps.router.configFor(role).model))]

  // ── The model chain, which stops at the first thing that is not true ─────
  const ollama: CheckResult[] = []
  const reachable = await checkOllamaReachable(baseUrl)
  ollama.push(reachable)

  if (reachable.status === 'failed') {
    ollama.push(
      skipped('ollama.models', 'The configured models are installed', true, 'Not checked: Ollama is not answering.'),
      skipped('ollama.generate', 'The model generates', true, 'Not checked: Ollama is not answering.'),
      skipped('ollama.tools', 'The coder model calls tools', true, 'Not checked: Ollama is not answering.'),
    )
  } else {
    const models = await checkModelPresent(baseUrl, wanted)
    ollama.push(models)

    if (models.status === 'failed') {
      ollama.push(
        skipped('ollama.generate', 'The model generates', true, 'Not checked: a configured model is missing.'),
        skipped('ollama.tools', 'The coder model calls tools', true, 'Not checked: a configured model is missing.'),
      )
    } else {
      const generate = await checkGeneration(baseUrl, coder)
      ollama.push(generate)
      ollama.push(generate.status === 'failed'
        ? skipped('ollama.tools', 'The coder model calls tools', true, 'Not checked: the model is not generating.')
        : await checkToolCall(baseUrl, coder))
    }
  }

  // ── The machine, which has nothing to do with the model ──────────────────
  const [workspace, command, searx, browser] = await Promise.all([
    checkWorkspaceWritable(deps.projectsRoot),
    checkCommandExecution(deps.projectsRoot),
    checkSearxng(deps.searx),
    checkBrowser(),
  ])

  const checks = [...ollama, workspace, command, searx, browser]
  const blocking = checks.filter((c) => c.required && c.status !== 'ok' && c.status !== 'slow').map((c) => c.id)
  const degraded = checks.filter((c) => !c.required && c.status === 'failed').map((c) => c.id)

  return {
    ok: blocking.length === 0,
    startedAt,
    ms: Date.now() - began,
    checks,
    blocking,
    degraded,
    summary: summarise(checks, blocking, degraded),
  }
}
