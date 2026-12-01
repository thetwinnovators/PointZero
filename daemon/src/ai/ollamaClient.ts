// daemon/src/ai/ollamaClient.ts
//
// Daemon-side Ollama client — the LLM bridge from the cross-app platform spec
// §2.1. Same HTTP API the browser adapter (src/lib/llm/ollama.js) wraps, but
// callable from daemon modules (workflow ai steps, future headless agents) and
// exposed over POST /ai/generate + GET /ai/health in server.ts.
//
// Non-streaming for v1: generate()/chat() collect the full response. Every
// failure path rejects with a clear Error — never hangs (AbortController
// timeout) and never resolves with fake output. Config comes from env.json /
// process.env via envConfig (OLLAMA_BASE_URL, OLLAMA_MODEL); values are used
// but never logged.

import { getEnv } from '../envConfig.js'
import { Agent, fetch as undiciFetch } from 'undici'

/*
 * Node's fetch abandons a request whose response headers take more than 300s,
 * whatever timeout the caller set. Ollama answers non-streaming requests with
 * nothing at all until the generation is complete, so a slow local model hits
 * that ceiling and the caller's own timeout never gets a say. Disabling both
 * undici timeouts gives control back to the AbortController below. It needs
 * undici's own fetch too: Node's built-in fetch has a different undici inside
 * and refuses this Agent.
 */
const patientDispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

const DEFAULT_BASE_URL = 'http://127.0.0.1:11434'
/*
 * ── This is the model every feature falls back to, so it must exist ──────
 *
 * It read `qwen2.5:7b-instruct` until 2026-11-13, by which time that tag had
 * been removed from the local Ollama. Every call that did not override it
 * returned `model 'qwen2.5:7b-instruct' not found`, and the features built on
 * this client — Venture Flow among them — failed the moment anybody pressed
 * Run. Ollama itself was healthy and answering /api/tags in 88ms, which is
 * what made it look like the server was fine.
 *
 * `qwen2.5:7b` is the same family without the instruct tag and is present.
 *
 * ── Why not qwen3 ────────────────────────────────────────────────────────
 *
 * qwen3:8b and qwen3:14b are installed, newer, and report `thinking`. Asked
 * for one word with a small token budget they return an *empty* response:
 * the budget is spent reasoning, and Ollama puts that in a separate
 * `thinking` field. Measured — qwen3:8b needed 69 tokens and 12.3s to say
 * "READY", where qwen2.5:7b said it immediately.
 *
 * Anywhere this client is called with a tight `num_predict`, a thinking
 * model would return nothing and look like a silent failure rather than a
 * misconfiguration. Adopting one needs thinking-aware budgets first.
 */
const DEFAULT_MODEL = 'qwen2.5:7b'
const DEFAULT_NUM_CTX = 4096      // hard ceiling — larger values hang local GPUs
const DEFAULT_TIMEOUT_MS = 120_000
const PROBE_TIMEOUT_MS = 5_000

export interface OllamaChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface OllamaCallOptions {
  model?: string
  temperature?: number
  numCtx?: number
  timeoutMs?: number
  /**
   * The caller's wish to stop, separate from the deadline.
   *
   * Optional and additive: every existing caller passes nothing and behaves
   * exactly as before. One that does pass a signal gets `abortCause` on the
   * thrown error saying which of the two fired, because the error itself is
   * identical either way and the distinction decides whether a retry is
   * reasonable or insulting.
   */
  signal?: AbortSignal
}

export interface OllamaTextResult {
  text: string
  model: string
  ms: number
}

export type OllamaProbeStatus = 'ok' | 'no-instance' | 'no-model'

export interface OllamaProbeResult {
  ok: boolean
  status: OllamaProbeStatus
  model: string
  models: string[]
  ms: number
}

function clampNumCtx(requested?: number): number {
  const want = Number(requested) > 0 ? Number(requested) : DEFAULT_NUM_CTX
  return Math.min(want, DEFAULT_NUM_CTX)
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  callerSignal?: AbortSignal,
): Promise<any> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
  const relay = () => ctrl.abort()
  callerSignal?.addEventListener('abort', relay, { once: true })
  let res: Response
  try {
    if (callerSignal?.aborted) {
      throw Object.assign(new Error('Ollama request cancelled before it was sent'), { abortCause: 'aborted' })
    }
    res = await undiciFetch(url, { ...init, signal: ctrl.signal, dispatcher: patientDispatcher } as never) as unknown as Response
  } catch (err: any) {
    if (err?.abortCause) throw err
    if (ctrl.signal.aborted) {
      /*
       * The same AbortError either way, so the reason comes from which timer
       * fired rather than from the error. `abortCause` carries it; the timeout
       * message is unchanged, because things match on it.
       */
      if (!timedOut) {
        throw Object.assign(new Error('Ollama request was cancelled'), { abortCause: 'aborted' })
      }
      throw Object.assign(
        new Error(`Ollama request timed out after ${Math.round(timeoutMs / 1000)}s`),
        { abortCause: 'timeout' },
      )
    }
    /*
     * `err.message` here is always the four words "fetch failed" — Node puts
     * the reason that matters on `err.cause`, and interpolating the message
     * threw it away. ECONNRESET and ECONNREFUSED mean different things and
     * call for different actions, and both arrived as the same sentence.
     *
     * The prefix is unchanged, so anything matching on it still matches. What
     * is added is the part worth reading, and the original on `cause` for
     * callers that want to branch on the code.
     */
    const cause = (err as { cause?: { code?: string; message?: string } })?.cause
    const detail = cause?.code ?? cause?.message ?? err?.message ?? String(err)
    const wrapped = new Error(`Ollama unreachable — is the container running? (${detail})`)
    wrapped.cause = err
    throw wrapped
  } finally {
    clearTimeout(timer)
    callerSignal?.removeEventListener('abort', relay)
  }
  if (!res.ok) {
    const hint =
      res.status === 404 ? ' — model not available (is it pulled?)'
      : res.status === 503 ? ' — Ollama is busy'
      : res.status >= 500 ? ' — container is having problems' : ''
    throw new Error(`Ollama returned HTTP ${res.status}${hint}`)
  }
  try {
    return await res.json()
  } catch {
    throw new Error('Ollama returned a malformed response')
  }
}

export class OllamaClient {
  private resolved: { baseUrl: string; model: string } | null = null

  constructor(private readonly overrides: { baseUrl?: string; model?: string } = {}) {}

  /** Resolve base URL + default model once: explicit override > env > default. */
  private async config(): Promise<{ baseUrl: string; model: string }> {
    if (this.resolved) return this.resolved
    const baseUrl = (this.overrides.baseUrl ?? (await getEnv('OLLAMA_BASE_URL')) ?? DEFAULT_BASE_URL)
      .replace(/\/+$/, '')
    const model = this.overrides.model ?? (await getEnv('OLLAMA_MODEL')) ?? DEFAULT_MODEL
    this.resolved = { baseUrl, model }
    return this.resolved
  }

  /** One-shot completion via /api/generate. Rejects with a clear Error on any failure. */
  async generate(prompt: string, opts: OllamaCallOptions = {}): Promise<OllamaTextResult> {
    const trimmed = String(prompt ?? '').trim()
    if (!trimmed) throw new Error('prompt is empty')
    const { baseUrl, model: defaultModel } = await this.config()
    const model = opts.model ?? defaultModel
    const started = Date.now()
    const json = await fetchJsonWithTimeout(
      `${baseUrl}/api/generate`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt: trimmed,
          stream: false,
          keep_alive: -1,   // keep model resident — eviction adds ~10s cold-start
          options: {
            temperature: opts.temperature ?? 0.3,
            num_ctx: clampNumCtx(opts.numCtx),
          },
        }),
      },
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    )
    const text = String(json?.response ?? '').trim()
    if (!text) throw new Error('Ollama returned an empty response')
    return { text, model, ms: Date.now() - started }
  }

  /** One-shot chat completion via /api/chat (non-streaming). */
  async chat(messages: OllamaChatMessage[], opts: OllamaCallOptions = {}): Promise<OllamaTextResult> {
    if (!Array.isArray(messages) || messages.length === 0) throw new Error('messages array is empty')
    const { baseUrl, model: defaultModel } = await this.config()
    const model = opts.model ?? defaultModel
    const started = Date.now()
    const json = await fetchJsonWithTimeout(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          keep_alive: -1,
          options: {
            temperature: opts.temperature ?? 0.3,
            num_ctx: clampNumCtx(opts.numCtx),
          },
        }),
      },
      opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      opts.signal,
    )
    const text = String(json?.message?.content ?? '').trim()
    if (!text) throw new Error('Ollama returned an empty response')
    return { text, model, ms: Date.now() - started }
  }

  /** Health check via /api/tags. Never throws — reports 'no-instance' instead. */
  async probe(): Promise<OllamaProbeResult> {
    const { baseUrl, model } = await this.config()
    const started = Date.now()
    try {
      const json = await fetchJsonWithTimeout(`${baseUrl}/api/tags`, { method: 'GET' }, PROBE_TIMEOUT_MS)
      const models: string[] = (json?.models ?? []).map((m: any) => String(m?.name ?? '')).filter(Boolean)
      const family = model.split(':')[0]
      const hasModel = models.some((n) => n === model || n.startsWith(`${family}:`))
      return {
        ok: hasModel,
        status: hasModel ? 'ok' : 'no-model',
        model,
        models,
        ms: Date.now() - started,
      }
    } catch {
      return { ok: false, status: 'no-instance', model, models: [], ms: Date.now() - started }
    }
  }
}

/** Shared instance for daemon modules (workflow executor, /ai routes). */
export const ollamaClient = new OllamaClient()
