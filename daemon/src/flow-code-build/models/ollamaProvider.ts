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

import { OllamaClient } from '../../ai/ollamaClient.js'
import type {
  ChatMessage, CallOptions, ModelProvider, ProviderCapabilities, TextResult,
  ToolSpec, ToolTurnResult, ToolCall, ConversationMessage,
} from './provider.js'

const SHOW_TIMEOUT_MS = 8_000
const TOOL_TIMEOUT_MS = 180_000

interface ShowResponse {
  capabilities?: string[]
}

export interface OllamaProviderOptions {
  baseUrl?: string
  defaultModel?: string
}

async function postJson(url: string, body: unknown, timeoutMs: number): Promise<any> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`ollama ${res.status}: ${(await res.text()).slice(0, 300)}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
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
      const res = await fetch(`${baseUrl}/api/show`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model }),
        signal: ctrl.signal,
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
        // with every other daemon call.
        return client.chat(messages.map((m) => ({ role: m.role, content: m.content })), {
          model: callOpts.model,
          temperature: callOpts.temperature,
          numCtx: callOpts.numCtx,
          timeoutMs: callOpts.timeoutMs,
        })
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
