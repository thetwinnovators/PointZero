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
 * So the cause is read here and put in the message, the original is kept on
 * `cause` for anything that wants to inspect it, and the two failures a person
 * can actually act on — Ollama not running, and Ollama dropping the connection
 * — say what to do about it.
 */
export function describeOllamaFailure(err: unknown, url: string, timeoutMs: number): Error {
  // An abort is our own timer, not a transport failure. Say how long it waited,
  // because the next question is always "how long is the limit".
  if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    const out = new Error(`ollama timed out after ${Math.round(timeoutMs / 1000)}s at ${url}`)
    out.cause = err
    return out
  }

  const cause = (err as { cause?: { code?: string; message?: string } })?.cause
  if (err instanceof TypeError && cause) {
    const code = cause.code ?? ''
    const detail = cause.message ?? String(cause)
    const hint = code === 'ECONNREFUSED'
      ? ' — nothing is listening there; is `ollama serve` running?'
      : code === 'ECONNRESET' || code === 'UND_ERR_SOCKET'
        ? ' — the server closed the connection mid-request, which it does when it evicts a model to make room for another'
        : ''
    const out = new Error(`ollama unreachable at ${url}: ${code || 'transport failure'}${hint} (${detail})`)
    out.cause = err
    return out
  }

  return err instanceof Error ? err : new Error(String(err))
}

/**
 * Whether a failure is worth one more attempt.
 *
 * A dropped socket to a server on this machine is not a model that cannot do
 * the work — it is Ollama restarting a runner, which it does under VRAM
 * pressure. Retrying the same request is safe: a refused connection ran
 * nothing, and a reset one lost its result either way.
 *
 * A timeout is deliberately not in here. That one is handled a layer up, by
 * retrying with less context, because a timeout usually means the request was
 * too big rather than that the connection was unlucky.
 */
const TRANSIENT_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'UND_ERR_SOCKET', 'EPIPE', 'ECONNABORTED'])

function isTransientTransport(err: unknown): boolean {
  /*
   * Walks the cause chain rather than checking one level.
   *
   * The shared client wraps a fetch failure in an Error of its own, so the
   * TypeError carrying the code sits one link down. Checking only the top
   * meant the text phases — Gate 0, Research, Architecture, Design — got no
   * retry at all, while the tool path did. On this machine Ollama runs in WSL
   * behind a port relay, and a relay dropping a long generation is the most
   * ordinary failure there is.
   */
  let node: unknown = err
  for (let depth = 0; node && depth < 5; depth++) {
    const code = (node as { code?: string }).code
    if (code && TRANSIENT_CODES.has(code)) return true
    node = (node as { cause?: unknown }).cause
  }
  return false
}

const RETRY_DELAY_MS = 750

async function postJson(url: string, body: unknown, timeoutMs: number): Promise<any> {
  const attempt = async (): Promise<any> => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await undiciFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
        dispatcher: patientDispatcher,
      })
      if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`)
      return await res.json()
    } finally {
      clearTimeout(timer)
    }
  }

  try {
    return await attempt()
  } catch (err) {
    if (!isTransientTransport(err)) throw describeOllamaFailure(err, url, timeoutMs)
    // One more, after long enough for a runner to come back up.
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
    try {
      return await attempt()
    } catch (again) {
      throw describeOllamaFailure(again, url, timeoutMs)
    }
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
        const send = () => client.chat(messages.map((m) => ({ role: m.role, content: m.content })), {
          model: callOpts.model,
          temperature: callOpts.temperature,
          numCtx: callOpts.numCtx,
          timeoutMs,
        })
        try {
          return await send()
        } catch (err) {
          if (!isTransientTransport(err)) throw describeOllamaFailure(err, url, timeoutMs)
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
          try {
            return await send()
          } catch (again) {
            throw describeOllamaFailure(again, url, timeoutMs)
          }
        }
      }

      const model = callOpts.model ?? opts.defaultModel
      if (!model) throw new Error('no model configured for an image request')
      const caps = await capabilitiesOf(model)
      if (caps.source === 'reported' && !caps.vision) {
        throw new Error(`model_cannot_see: ${model} does not accept images`)
      }

      const started = Date.now()
      const json = await postJson(`${baseUrl}/api/chat`, {
        model,
        messages: messages.map(toOllamaMessage),
        stream: false,
        keep_alive: -1,
        options: { temperature: callOpts.temperature ?? 0.3, num_ctx: callOpts.numCtx ?? 8192 },
      }, callOpts.timeoutMs ?? TOOL_TIMEOUT_MS)

      const text = String(json?.message?.content ?? '').trim()
      if (!text) throw new Error('the model returned an empty response to an image')
      return { text, model, ms: Date.now() - started }
    },

    async chatWithTools(messages, tools: ToolSpec[], callOpts: CallOptions = {}): Promise<ToolTurnResult> {
      const model = callOpts.model ?? opts.defaultModel
      if (!model) throw new Error('no model configured for a tool-calling request')

      const caps = await capabilitiesOf(model)
      if (caps.source === 'reported' && !caps.tools) {
        // Loud, not a fallback. A model that cannot call tools will happily
        // describe the edits it would make, and an agent loop reading prose as
        // success writes nothing and reports progress.
        throw new Error(`model_cannot_call_tools: ${model} does not support tool calling`)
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
      }, callOpts.timeoutMs ?? TOOL_TIMEOUT_MS)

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
