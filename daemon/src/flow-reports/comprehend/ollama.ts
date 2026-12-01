// daemon/src/flow-reports/comprehend/ollama.ts
//
// The local model, for the daemon.
//
// ── Why the daemon needs its own client ──────────────────────────────────────
//
// `src/lib/llm/ollama.js` is the browser's client and Code Academy uses it, but
// Flow Reports runs in the daemon and cannot reach it. This is the same
// endpoint and the same contract, over `fetch`, with no dependency added.
//
// ── Local means local ────────────────────────────────────────────────────────
//
// 127.0.0.1:11434 is a container on this machine. Nothing a report sends here
// leaves the computer, which is why reading a repository through a model does
// not cost the promise the report makes on its cover. A remote endpoint would,
// and this client refuses to talk to one: the host is fixed rather than
// configurable, so no setting can quietly turn a local analysis into an upload.
//
// ── An absent model is a degraded run, never a failed one ────────────────────
//
// The container is not guaranteed to be up. Every function here returns null
// rather than throwing, and the caller's job is to carry on and say the step
// did not happen. A report that refuses to generate because a model was asleep
// would be worse than the deterministic one it replaced.

const HOST = 'http://127.0.0.1:11434'

/** The app's default. Matches `src/lib/llm/ollamaConfig.js`, so the two halves
 *  of FlowAgent read a repository with the same model unless told otherwise. */
// `qwen2.5:7b-instruct` was removed from the local Ollama; this is the same
// family, present, and the one the shared client now defaults to.
export const DEFAULT_MODEL = 'qwen2.5:7b'

export interface ChatOptions {
  model?: string
  /** Hard ceiling. A comprehension pass that hangs must not hang the run. */
  timeoutMs?: number
  /** 0 for anything whose output is recorded. Two runs of one repository
   *  should not disagree because the sampler rolled differently. */
  temperature?: number
  numCtx?: number
  signal?: AbortSignal
}

export interface ModelStatus {
  available: boolean
  /** The models actually pulled, so a caller can fall back to one that exists
   *  rather than asking for one that does not and reading the 404 as "down". */
  models: string[]
  reason?: string
}

/** Is there a model to talk to, and which ones. Never throws. */
export async function modelStatus(timeoutMs = 2500): Promise<ModelStatus> {
  try {
    const res = await fetch(`${HOST}/api/tags`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return { available: false, models: [], reason: `Ollama answered ${res.status}.` }
    const body = await res.json() as { models?: Array<{ name?: string }> }
    const models = (body.models ?? []).map((m) => m.name ?? '').filter(Boolean)
    return models.length > 0
      ? { available: true, models }
      : { available: false, models: [], reason: 'Ollama is running but has no models pulled.' }
  } catch (err: any) {
    return {
      available: false,
      models: [],
      reason: `No local model is reachable at ${HOST}: ${String(err?.message ?? err)}`,
    }
  }
}

/**
 * Pick a model that is actually installed.
 *
 * Asking for one that is not pulled returns a 404 that reads exactly like the
 * container being down, and the run would report "no model available" while a
 * perfectly good one sat there.
 */
export function chooseModel(status: ModelStatus, preferred = DEFAULT_MODEL): string | null {
  if (!status.available) return null
  if (status.models.includes(preferred)) return preferred
  // Same family without the tag — `qwen2.5:7b-instruct` against `qwen2.5:7b`.
  const base = preferred.split(':')[0]!
  const family = status.models.find((m) => m.startsWith(`${base}:`))
  return family ?? status.models[0] ?? null
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

/**
 * One JSON-returning exchange.
 *
 * `format: 'json'` makes Ollama constrain decoding to valid JSON, which removes
 * the whole class of failure where a model wraps its answer in prose and the
 * parse throws. The result is still validated by the caller, because
 * well-formed JSON and the right shape are different things.
 *
 * Returns null on any failure — unreachable, timed out, unparseable. The caller
 * degrades; it does not retry here, because a comprehension pass that retries
 * three times on a sleeping container costs a minute of a user's run to arrive
 * at the same answer.
 */
export async function chatJson<T>(
  messages: ChatMessage[],
  o: ChatOptions = {},
): Promise<T | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? 120_000)
  const onAbort = () => controller.abort()
  o.signal?.addEventListener('abort', onAbort, { once: true })

  try {
    const res = await fetch(`${HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: o.model ?? DEFAULT_MODEL,
        messages,
        stream: false,
        format: 'json',
        options: {
          // Recorded output has to be reproducible, or a hash against it is
          // decoration.
          temperature: o.temperature ?? 0,
          num_ctx: o.numCtx ?? 8192,
        },
      }),
    })
    if (!res.ok) return null
    const body = await res.json() as { message?: { content?: string } }
    const text = body.message?.content
    if (!text) return null
    return JSON.parse(text) as T
  } catch {
    return null
  } finally {
    clearTimeout(timer)
    o.signal?.removeEventListener('abort', onAbort)
  }
}
