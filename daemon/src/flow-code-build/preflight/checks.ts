/**
 * The individual checks.
 *
 * ── These deliberately do not use the provider ───────────────────────────
 *
 * Every Ollama check here talks to the HTTP API directly, with its own fetch
 * and its own timeout. That is not duplication for its own sake: the point of a
 * preflight is to tell you whether the runtime works, and a preflight built on
 * the same abstraction as the thing it is checking cannot distinguish "the
 * model is wedged" from "our client is wrong about the model". On 2026-09-30
 * those two were confused for an hour, and the only test that settled it was
 * the one that went straight to the port.
 *
 * So: no OllamaClient, no provider, no retry, no patient dispatcher. Short
 * timeouts and a socket.
 *
 * ── Streaming, for a number worth having ─────────────────────────────────
 *
 * The generation check asks for a stream. Not for the output — twelve tokens
 * of it — but because it separates *time to the first token* from *time to the
 * last*. The first is the model loading and the machine deciding to work on
 * you; the second is how fast it writes. A machine that takes 8s to start and
 * then streams quickly needs different handling from one that starts instantly
 * and crawls, and a single completion figure cannot tell them apart.
 */

import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { runCommand } from '../execution/commandRunner.js'
import {
  type CheckResult, PREFLIGHT_TIMEOUTS, SLOW_THRESHOLDS,
} from './contracts.js'

const now = (): number => Date.now()

/** A fetch that gives up on its own schedule rather than undici's. */
async function fetchWithin(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctrl.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** The reason, not the four words Node puts in front of it. */
function why(err: unknown): string {
  if (err instanceof Error && err.name === 'AbortError') return 'timed out'
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause
  return cause?.code ?? cause?.message ?? (err instanceof Error ? err.message : String(err))
}

// ── Ollama ─────────────────────────────────────────────────────────────────

export async function checkOllamaReachable(
  baseUrl: string,
  timeoutMs: number = PREFLIGHT_TIMEOUTS.reachable,
): Promise<CheckResult> {
  const started = now()
  const base = { id: 'ollama.reachable', label: 'Ollama is answering', required: true }
  try {
    const res = await fetchWithin(`${baseUrl}/api/tags`, {}, timeoutMs)
    const ms = now() - started
    if (!res.ok) {
      return { ...base, status: 'failed', ms, detail: `Ollama answered ${res.status}. Check it is healthy and try again.` }
    }
    const body = (await res.json()) as { models?: Array<{ name: string }> }
    return {
      ...base,
      status: 'ok',
      ms,
      measured: { models: body.models?.length ?? 0 },
    }
  } catch (err) {
    return {
      ...base,
      status: 'failed',
      ms: now() - started,
      detail: `Could not reach Ollama at ${baseUrl} (${why(err)}). Start it, then run this again.`,
    }
  }
}

export async function checkModelPresent(
  baseUrl: string,
  models: string[],
  timeoutMs: number = PREFLIGHT_TIMEOUTS.models,
): Promise<CheckResult> {
  const started = now()
  const base = { id: 'ollama.models', label: 'The configured models are installed', required: true }
  try {
    const res = await fetchWithin(`${baseUrl}/api/tags`, {}, timeoutMs)
    const body = (await res.json()) as { models?: Array<{ name: string }> }
    const have = new Set((body.models ?? []).map((m) => m.name))
    const missing = models.filter((m) => !have.has(m))
    const ms = now() - started
    if (missing.length > 0) {
      return {
        ...base,
        status: 'failed',
        ms,
        detail: `Not installed: ${missing.join(', ')}. Pull them, or choose different models for those roles.`,
        measured: { wanted: models.length, missing: missing.length },
      }
    }
    return { ...base, status: 'ok', ms, measured: { wanted: models.length, missing: 0 } }
  } catch (err) {
    return { ...base, status: 'failed', ms: now() - started, detail: `Could not list models (${why(err)}).` }
  }
}

/**
 * Can it generate at all, and how fast?
 *
 * Twelve tokens. If this cannot be done in thirty seconds nothing downstream is
 * worth attempting, and finding that out here costs thirty seconds rather than
 * an afternoon.
 */
export async function checkGeneration(
  baseUrl: string,
  model: string,
  timeoutMs: number = PREFLIGHT_TIMEOUTS.generate,
): Promise<CheckResult> {
  const started = now()
  const base = { id: 'ollama.generate', label: 'The model generates', required: true }
  try {
    const res = await fetchWithin(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        prompt: 'Return exactly: BUILD_HEALTH_OK',
        stream: true,
        options: { num_predict: 12, temperature: 0 },
      }),
    }, timeoutMs)

    if (!res.ok || !res.body) {
      return {
        ...base,
        status: 'failed',
        ms: now() - started,
        detail: `Ollama answered ${res.status} to a generate request for ${model}.`,
      }
    }

    let firstTokenMs = 0
    let text = ''
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!firstTokenMs) firstTokenMs = now() - started
      for (const line of decoder.decode(value, { stream: true }).split('\n')) {
        if (!line.trim()) continue
        try { text += (JSON.parse(line) as { response?: string }).response ?? '' } catch { /* partial line */ }
      }
    }

    const ms = now() - started
    const measured = { firstTokenMs, totalMs: ms, replied: text.trim().slice(0, 40) }

    if (!text.trim()) {
      return { ...base, status: 'failed', ms, measured, detail: 'The model returned nothing at all.' }
    }
    if (ms > SLOW_THRESHOLDS.generateMs) {
      return {
        ...base,
        status: 'slow',
        ms,
        measured,
        detail: `Twelve tokens took ${(ms / 1000).toFixed(1)}s (${(firstTokenMs / 1000).toFixed(1)}s to the first). `
          + 'A full build will be measured in hours at this rate. Expect to work in small steps.',
      }
    }
    return { ...base, status: 'ok', ms, measured }
  } catch (err) {
    const ms = now() - started
    return {
      ...base,
      status: 'failed',
      ms,
      detail: `The model did not answer a twelve-token prompt within ${(timeoutMs / 1000).toFixed(0)}s (${why(err)}). `
        + 'Ollama is up but not generating — restarting it is the usual fix.',
    }
  }
}

/**
 * Tool calling, which is a different capability from generation.
 *
 * `/api/show` reports what a model's template claims; this is what it does.
 * That distinction cost a model swap on 2026-09-30: qwen2.5-coder:7b reports
 * `tools` and then writes the call into the message content as text, where
 * nothing is listening. A coder that cannot do this cannot touch the workspace,
 * so it is checked by making one.
 */
export async function checkToolCall(
  baseUrl: string,
  model: string,
  timeoutMs: number = PREFLIGHT_TIMEOUTS.toolCall,
): Promise<CheckResult> {
  const started = now()
  const base = { id: 'ollama.tools', label: 'The coder model calls tools', required: true }
  try {
    const res = await fetchWithin(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        options: { temperature: 0 },
        messages: [{ role: 'user', content: 'Write a file called hello.txt containing the word hi. Call the tool; do not describe it.' }],
        tools: [{
          type: 'function',
          function: {
            name: 'write_file',
            description: 'Write a file to the workspace.',
            parameters: {
              type: 'object',
              properties: { path: { type: 'string' }, content: { type: 'string' } },
              required: ['path', 'content'],
            },
          },
        }],
      }),
    }, timeoutMs)

    const ms = now() - started
    if (!res.ok) {
      return { ...base, status: 'failed', ms, detail: `Ollama answered ${res.status} to a tool-calling request.` }
    }
    const body = (await res.json()) as { message?: { content?: string; tool_calls?: unknown[] } }
    const calls = body.message?.tool_calls?.length ?? 0
    const measured = { toolCalls: calls, ms }

    if (calls === 0) {
      return {
        ...base,
        status: 'failed',
        ms,
        measured,
        detail: `${model} did not make a tool call when asked to. It answered with text instead, which means it `
          + 'cannot edit the workspace however it is prompted. Choose a different model for the coder role.',
      }
    }
    if (ms > SLOW_THRESHOLDS.toolCallMs) {
      return { ...base, status: 'slow', ms, measured, detail: `One tool call took ${(ms / 1000).toFixed(1)}s.` }
    }
    return { ...base, status: 'ok', ms, measured }
  } catch (err) {
    return {
      ...base,
      status: 'failed',
      ms: now() - started,
      detail: `No tool call within ${(timeoutMs / 1000).toFixed(0)}s (${why(err)}).`,
    }
  }
}

// ── The machine, rather than the model ─────────────────────────────────────

export async function checkWorkspaceWritable(projectsRoot: string): Promise<CheckResult> {
  const started = now()
  const base = { id: 'workspace.write', label: 'Build can write to its workspace', required: true }
  let dir: string | null = null
  try {
    dir = mkdtempSync(join(projectsRoot, '.preflight-'))
    const file = join(dir, 'probe.txt')
    writeFileSync(file, 'BUILD_HEALTH_OK', 'utf8')
    const read = readFileSync(file, 'utf8')
    if (read !== 'BUILD_HEALTH_OK') {
      return { ...base, status: 'failed', ms: now() - started, detail: 'A file written to the workspace read back as something else.' }
    }
    return { ...base, status: 'ok', ms: now() - started }
  } catch (err) {
    return {
      ...base,
      status: 'failed',
      ms: now() - started,
      detail: `Could not write under ${projectsRoot} (${why(err)}).`,
    }
  } finally {
    if (dir) { try { rmSync(dir, { recursive: true, force: true }) } catch { /* a temp dir */ } }
  }
}

/**
 * Commands run, and a failing one is reported as failing.
 *
 * Both halves matter. A runtime that runs commands but reports failures as
 * successes is worse than one that cannot run them at all, because the model
 * believes it. That exact fault was live until 2026-09-30, so the check exists
 * to notice it coming back.
 */
export async function checkCommandExecution(cwd: string): Promise<CheckResult> {
  const started = now()
  const base = { id: 'command.run', label: 'Commands run, and failures are seen as failures', required: true }
  try {
    const ok = await runCommand({
      command: 'node',
      args: ['-e', 'console.log("BUILD_HEALTH_OK")'],
      cwd,
      timeoutMs: PREFLIGHT_TIMEOUTS.command,
    })
    if (ok.exitCode !== 0 || !ok.stdout.includes('BUILD_HEALTH_OK')) {
      return { ...base, status: 'failed', ms: now() - started, detail: 'A command that should succeed did not.' }
    }

    const bad = await runCommand({
      command: 'node',
      args: ['-e', 'process.exit(3)'],
      cwd,
      timeoutMs: PREFLIGHT_TIMEOUTS.command,
    })
    if (bad.exitCode === 0) {
      return {
        ...base,
        status: 'failed',
        ms: now() - started,
        detail: 'A command that exits 3 was reported as exiting 0. Failures would reach the model as successes.',
      }
    }
    return { ...base, status: 'ok', ms: now() - started, measured: { failureExitCode: bad.exitCode } }
  } catch (err) {
    return { ...base, status: 'failed', ms: now() - started, detail: `Could not run a command (${why(err)}).` }
  }
}

// ── Optional: Build starts without these, and does less ────────────────────

export async function checkSearxng(
  searx: { health(): Promise<{ ok: boolean; jsonApi: boolean; detail: string }> } | null,
): Promise<CheckResult> {
  const started = now()
  const base = { id: 'searxng', label: 'SearXNG answers', required: false }
  if (!searx) {
    return { ...base, status: 'skipped', ms: 0, detail: 'Not configured. Research will work from the concept alone.' }
  }
  try {
    const health = await searx.health()
    const ms = now() - started
    if (!health.ok) {
      return { ...base, status: 'failed', ms, detail: `${health.detail} Research will work from the concept alone.` }
    }
    if (ms > SLOW_THRESHOLDS.searxngMs) {
      return { ...base, status: 'slow', ms, detail: health.detail, measured: { ms } }
    }
    return { ...base, status: 'ok', ms, measured: { ms, jsonApi: health.jsonApi } }
  } catch (err) {
    return { ...base, status: 'failed', ms: now() - started, detail: `SearXNG did not answer (${why(err)}).` }
  }
}

/**
 * A browser, which the critique loop cannot run without.
 *
 * Optional in the sense that a build can be made and looked at by hand; the
 * critique phase is what it costs, and that is the loop that does most of the
 * work of not looking generic. So it is reported loudly and does not block.
 */
export async function checkBrowser(): Promise<CheckResult> {
  const started = now()
  const base = { id: 'browser', label: 'A browser is available for the critique loop', required: false }
  try {
    const { chromium } = await import('playwright')
    const browser = await chromium.launch()
    try {
      const version = browser.version()
      return { ...base, status: 'ok', ms: now() - started, measured: { version } }
    } finally {
      await browser.close()
    }
  } catch (err) {
    return {
      ...base,
      status: 'failed',
      ms: now() - started,
      detail: `No usable browser (${why(err)}). Critique cannot photograph the build, so it will be skipped.`,
    }
  }
}
