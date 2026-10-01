/**
 * Ollama behind the provider interface.
 *
 * `available()` and simple text chat go through the daemon's existing
 * `ai/ollamaClient`, so base URL, default model and timeouts stay in one place.
 * Tool calling and image input do not: that client has no field for either, and
 * adding them would change a shared component every daemon agent depends on to
 * serve one feature. Those two go straight to `/api/chat` from here.
 *
 * `capabilities` is the reason this wrapper exists at all. `/api/show` reports
 * what a model can do, and spec §3 wants that answer before a run starts. When
 * it cannot be obtained the result is `source: 'unknown'` with both false —
 * never optimistic defaults, because a critic assumed to have vision produces a
 * critique loop that silently never runs.
 */

import { Agent, fetch as undiciFetch } from 'undici'
import { OllamaClient } from '../../ai/ollamaClient.js'
import {
  ProviderError, isProviderError, isRetryable, transportClassOf, transportDetail, REMEDY,
} from './providerError.js'
import type {
  ChatMessage, CallOptions, ModelProvider, ProviderCapabilities, TextResult,
  ToolSpec, ToolTurnResult, ToolCall, ConversationMessage,
} from './provider.js'

/*
 * ── Undici's own five-minute ceiling ───────────────────────────────────────
 *
 * Node's fetch gives up if response *headers* do not arrive within 300s, and
 * that limit is independent of any AbortController we set. Ollama is called
 * with `stream: false`, so it sends nothing at all until the whole generation
 * is finished — a slow model produces no headers for as long as it is
 * thinking, and undici cuts the request at five minutes regardless of the 420s
 * this file asks for.
 *
 * Seen exactly: a Gate 0 critique started at 12:25:06 and died at 12:30:26
 * with UND_ERR_HEADERS_TIMEOUT. Five minutes to the second is a limit, not a
 * coincidence.
 *
 * A dispatcher with both timeouts disabled hands control back to the
 * AbortController, which was supposed to own it. It comes with undici's own
 * fetch: Node 24's built-in fetch carries a different undici inside it and
 * rejects this Agent outright (UND_ERR_INVALID_ARG), so the two have to be
 * halves of the same pair. Streaming would fix this
 * differently and better — headers arrive with the first token — but that
 * changes how every response here is parsed, and this is the part that is
 * wrong today.
 */
const patientDispatcher = new Agent({ headersTimeout: 0, bodyTimeout: 0 })

const SHOW_TIMEOUT_MS = 8_000
const TOOL_TIMEOUT_MS = 420_000

interface ShowResponse {
  capabilities?: string[]
}

export interface OllamaProviderOptions {
  baseUrl?: string
  defaultModel?: string
}

/**
 * What actually went wrong, instead of "fetch failed".
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * Node's fetch throws `TypeError: fetch failed` for every transport failure
 * there is — connection refused, connection reset, DNS, TLS, socket hang up —
 * and puts the only useful part on `error.cause`. Letting that message escape
 * is how a run ends up recorded as `primitives: fetch failed`, which is a
 * sentence with no information in it: the phase is named, the reason is not,
 * and by the time anyone looks the process that knew has gone.
 *
 * That happened on 2026-09-30 and the cause was unrecoverable afterwards,
 * because nothing had written it down while it existed.
 *
 * So the cause is read here, put in the message for a person *and* in a
 * classification for the code that has to decide what to do about it. The
 * original stays on `cause` for anything that wants to look closer.
 *
 * ── `cause` is the one thing a caller must pass in ───────────────────────
 *
 * An abort and a timeout are the same `AbortError`, and no amount of looking
 * at it will say which happened. Whoever owns the controller knows, so they
 * say: `cause: 'timeout'` when their own timer fired, `cause: 'aborted'` when
 * somebody asked for it to stop. Left unsaid it is `aborted`, because an abort
 * we did not cause is somebody else's.
 */
export function describeOllamaFailure(
  err: unknown,
  url: string,
  timeoutMs: number,
  hint: { abortCause?: 'timeout' | 'aborted' } = {},
): ProviderError {
  if (isProviderError(err)) return err

  /*
   * The caller's word first, and not only for an AbortError.
   *
   * The shared client catches its own abort and rethrows a plain Error — "
   * Ollama request timed out after 120s" — so by the time it arrives here the
   * name is 'Error' and nothing about it says it was an abort at all. That is
   * why it landed in 'unknown', invisible to a retry policy looking for codes.
   * It knows which timer fired and it says so; this believes it.
   */
  const abortCause = hint.abortCause
    ?? (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')
      ? 'aborted'
      : null)

  if (abortCause) {
    const why = abortCause
    return why === 'timeout'
      ? new ProviderError(
        `ollama timed out after ${Math.round(timeoutMs / 1000)}s at ${url}`,
        'timeout', { cause: err, url, waitedMs: timeoutMs },
      )
      : new ProviderError(
        `the request to ollama at ${url} was aborted before it finished`,
        'aborted', { cause: err, url, waitedMs: timeoutMs },
      )
  }

  const transport = transportClassOf(err)
  if (transport) {
    const remedy = REMEDY[transport]
    return new ProviderError(
      `ollama unreachable at ${url}: ${transport}${remedy ? ` — ${remedy}` : ''} (${transportDetail(err)})`,
      transport, { cause: err, url, waitedMs: timeoutMs },
    )
  }

  // A TypeError from fetch with a cause we do not recognise is still a
  // transport failure; saying "unknown" is more honest than picking one.
  if (err instanceof TypeError && (err as { cause?: unknown }).cause) {
    return new ProviderError(
      `ollama unreachable at ${url}: transport failure (${transportDetail(err)})`,
      'unknown', { cause: err, url, waitedMs: timeoutMs },
    )
  }

  return new ProviderError(
    err instanceof Error ? err.message : String(err),
    'unknown', { cause: err, url, waitedMs: timeoutMs },
  )
}

const RETRY_DELAY_MS = 750

/**
 * One request, with its deadline and its caller's wish to stop both honoured.
 *
 * The two signals are kept separate on purpose. Merging them into one
 * controller would work and would throw away the only fact that distinguishes
 * a timeout from a cancellation — which is the fact the retry policy turns on.
 */
async function sendOnce(
  url: string, body: unknown, timeoutMs: number, signal?: AbortSignal,
): Promise<any> {
  const ctrl = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; ctrl.abort() }, timeoutMs)
  const relay = () => ctrl.abort()
  signal?.addEventListener('abort', relay, { once: true })

  try {
    if (signal?.aborted) {
      throw new ProviderError(`cancelled before the request to ${url} was sent`, 'aborted', { url })
    }
    const res = await undiciFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      dispatcher: patientDispatcher,
    })
    if (!res.ok) {
      const text = (await res.text()).slice(0, 300)
      // A 404 from /api/chat is Ollama saying it has never heard of the model,
      // which is a different problem from a server that is unwell.
      const missing = res.status === 404 && /model|not found/i.test(text)
      throw new ProviderError(
        `ollama ${res.status}: ${text}`,
        missing ? 'model_missing' : 'http_error',
        { url, status: res.status },
      )
    }
    return await res.json()
  } catch (err) {
    /*
     * The hint is only offered when there was actually an abort.
     *
     * Passing `abortCause: timedOut ? 'timeout' : 'aborted'` unconditionally
     * reads fine and is wrong: a dropped socket never aborts anything, so
     * every connection reset on this path was being reported as a
     * cancellation — and cancellations are never retried, which quietly
     * disabled the retry this whole path exists to do.
     */
    throw describeOllamaFailure(err, url, timeoutMs, {
      abortCause: ctrl.signal.aborted ? (timedOut ? 'timeout' : 'aborted') : undefined,
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', relay)
  }
}

async function postJson(
  url: string, body: unknown, timeoutMs: number, signal?: AbortSignal,
): Promise<any> {
  try {
    return await sendOnce(url, body, timeoutMs, signal)
  } catch (err) {
    if (!isRetryable(err)) throw err
    // One more, after long enough for a runner to come back up — unless the
    // caller stopped caring while we waited.
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
    if (signal?.aborted) {
      throw new ProviderError(`cancelled while waiting to retry ${url}`, 'aborted', { url, cause: err })
    }
    return await sendOnce(url, body, timeoutMs, signal)
  }
}

/** Ollama wants images as bare base64 on the message, not as data URLs. */
function toOllamaMessage(m: ConversationMessage): Record<string, unknown> {
  if (m.role === 'tool') return { role: 'tool', content: m.content }
  const out: Record<string, unknown> = { role: m.role, content: m.content }
  if (m.images?.length) {
    out.images = m.images.map((img) => img.replace(/^data:image\/[a-z+]+;base64,/i, ''))
  }
  return out
}

export function createOllamaProvider(opts: OllamaProviderOptions = {}): ModelProvider {
  const client = new OllamaClient({ baseUrl: opts.baseUrl, model: opts.defaultModel })
  const baseUrl = (opts.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '')
  const cache = new Map<string, ProviderCapabilities>()

  const capabilitiesOf = async (model: string): Promise<ProviderCapabilities> => {
    const cached = cache.get(model)
    if (cached) return cached

    const unknown: ProviderCapabilities = { tools: false, vision: false, source: 'unknown' }
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), SHOW_TIMEOUT_MS)
    try {
      const res = await undiciFetch(`${baseUrl}/api/show`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
        signal: ctrl.signal,
        dispatcher: patientDispatcher,
      })
      if (!res.ok) return unknown
      const body = (await res.json()) as ShowResponse
      if (!Array.isArray(body.capabilities)) return unknown

      const caps: ProviderCapabilities = {
        tools: body.capabilities.includes('tools'),
        vision: body.capabilities.includes('vision'),
        source: 'reported',
      }
      cache.set(model, caps)
      return caps
    } catch {
      return unknown
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    id: 'ollama',

    async chat(messages: ChatMessage[], callOpts: CallOptions = {}): Promise<TextResult> {
      const hasImages = messages.some((m) => m.images?.length)
      if (!hasImages) {
        // The shared client's path: keeps timeouts and keep_alive consistent
        // with every other daemon call. Its failures are raw fetch failures
        // like any other, so they get the same treatment — one retry for a
        // dropped socket, and a message that names the cause.
        const url = `${baseUrl}/api/chat`
        /*
         * ── The same model deserves the same patience whichever way it is asked ──
         *
         * The shared client defaults to 120s. The tool path here allows 420s.
         * So the identical 7B model, on the identical machine, got three and a
         * half minutes to emit a tool call and two minutes to write a
         * paragraph — and Gate 0, Research, Architecture and Design all go
         * through the short one.
         *
         * A cold model load on this card is several seconds before a token is
         * produced, and a critique is not a short answer. Gate 0 died at
         * exactly 120s on a fresh run, which is the kind of number that is
         * always a limit rather than a coincidence.
         */
        const timeoutMs = callOpts.timeoutMs ?? TOOL_TIMEOUT_MS
        const send = async () => {
          if (callOpts.signal?.aborted) {
            throw new ProviderError(`cancelled before the request to ${url} was sent`, 'aborted', { url })
          }
          try {
            return await client.chat(messages.map((m) => ({ role: m.role, content: m.content })), {
              model: callOpts.model,
              temperature: callOpts.temperature,
              numCtx: callOpts.numCtx,
              timeoutMs,
              signal: callOpts.signal,
            })
          } catch (err) {
            /*
             * The shared client reports its own timeout as a plain Error with
             * no code at all, which the old retry policy — a set of errno
             * strings — could not see. It says which of the two happened on
             * `abortCause`, and that is passed straight through.
             */
            throw describeOllamaFailure(err, url, timeoutMs, {
              abortCause: (err as { abortCause?: 'timeout' | 'aborted' }).abortCause,
            })
          }
        }

        try {
          return await send()
        } catch (err) {
          if (!isRetryable(err)) throw err
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
          if (callOpts.signal?.aborted) {
            throw new ProviderError(`cancelled while waiting to retry ${url}`, 'aborted', { url, cause: err })
          }
          return await send()
        }
      }

      const model = callOpts.model ?? opts.defaultModel
      if (!model) throw new ProviderError('no model configured for an image request', 'model_missing')
      const caps = await capabilitiesOf(model)
      if (caps.source === 'reported' && !caps.vision) {
        throw new ProviderError(`model_cannot_see: ${model} does not accept images`, 'model_incapable')
      }

      const started = Date.now()
      const json = await postJson(`${baseUrl}/api/chat`, {
        model,
        messages: messages.map(toOllamaMessage),
        stream: false,
        keep_alive: -1,
        options: { temperature: callOpts.temperature ?? 0.3, num_ctx: callOpts.numCtx ?? 8192 },
      }, callOpts.timeoutMs ?? TOOL_TIMEOUT_MS, callOpts.signal)

      const text = String(json?.message?.content ?? '').trim()
      if (!text) {
        throw new ProviderError('the model returned an empty response to an image', 'empty_response')
      }
      return { text, model, ms: Date.now() - started }
    },

    async chatWithTools(messages, tools: ToolSpec[], callOpts: CallOptions = {}): Promise<ToolTurnResult> {
      const model = callOpts.model ?? opts.defaultModel
      if (!model) throw new ProviderError('no model configured for a tool-calling request', 'model_missing')

      const caps = await capabilitiesOf(model)
      if (caps.source === 'reported' && !caps.tools) {
        // Loud, not a fallback. A model that cannot call tools will happily
        // describe the edits it would make, and an agent loop reading prose as
        // success writes nothing and reports progress.
        throw new ProviderError(
          `model_cannot_call_tools: ${model} does not support tool calling`, 'model_incapable',
        )
      }

      const started = Date.now()
      const json = await postJson(`${baseUrl}/api/chat`, {
        model,
        messages: (messages as ConversationMessage[]).map(toOllamaMessage),
        tools: tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
        stream: false,
        keep_alive: -1,
        options: { temperature: callOpts.temperature ?? 0.2, num_ctx: callOpts.numCtx ?? 16384 },
      }, callOpts.timeoutMs ?? TOOL_TIMEOUT_MS, callOpts.signal)

      const raw = json?.message?.tool_calls
      const toolCalls: ToolCall[] = Array.isArray(raw)
        ? raw.map((c: any) => ({
          name: String(c?.function?.name ?? ''),
          // Ollama sometimes sends arguments as a JSON string rather than an
          // object, depending on the model's template.
          arguments: typeof c?.function?.arguments === 'string'
            ? safeParse(c.function.arguments)
            : (c?.function?.arguments ?? {}),
        })).filter((c: ToolCall) => c.name)
        : []

      return {
        text: String(json?.message?.content ?? '').trim(),
        model,
        ms: Date.now() - started,
        toolCalls,
      }
    },

    capabilities: capabilitiesOf,

    async available(): Promise<boolean> {
      try {
        return (await client.probe()).ok
      } catch {
        return false
      }
    },
  }
}

function safeParse(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(s)
    return v && typeof v === 'object' ? v as Record<string, unknown> : {}
  } catch {
    return {}
  }
}
