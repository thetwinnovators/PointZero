/**
 * Ollama behind the provider interface.
 *
 * Wraps the daemon's existing `ai/ollamaClient` rather than talking to the HTTP
 * API a second time, so base URL, default model and timeouts stay in one place.
 * The one thing it adds is `capabilities`, which that client has no reason to
 * know about: `/api/show` reports what a model can do, and spec §3 requires the
 * answer before a run starts rather than a guess.
 *
 * When the answer cannot be obtained — Ollama down, an older build without the
 * field, a model that is not pulled — the result is `source: 'unknown'` with
 * both capabilities false. Not optimistic defaults: a critic assumed to have
 * vision produces a critique loop that silently never runs, which is exactly
 * the failure §3 says to warn about rather than hide.
 */

import { OllamaClient } from '../../ai/ollamaClient.js'
import type { ChatMessage, CallOptions, ModelProvider, ProviderCapabilities, TextResult } from './provider.js'

const SHOW_TIMEOUT_MS = 8_000

interface ShowResponse {
  capabilities?: string[]
}

export interface OllamaProviderOptions {
  baseUrl?: string
  /** Used when a call does not name one. */
  defaultModel?: string
}

export function createOllamaProvider(opts: OllamaProviderOptions = {}): ModelProvider {
  const client = new OllamaClient({ baseUrl: opts.baseUrl, model: opts.defaultModel })
  const baseUrl = (opts.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/$/, '')
  const cache = new Map<string, ProviderCapabilities>()

  return {
    id: 'ollama',

    async chat(messages: ChatMessage[], callOpts: CallOptions = {}): Promise<TextResult> {
      // Images are dropped rather than passed: the daemon's client has no
      // field for them, and a vision request that silently became a text one
      // would produce a confident critique of nothing. M3 adds the path.
      const flat = messages.map((m) => ({ role: m.role, content: m.content }))
      return client.chat(flat, {
        model: callOpts.model,
        temperature: callOpts.temperature,
        numCtx: callOpts.numCtx,
        timeoutMs: callOpts.timeoutMs,
      })
    },

    async capabilities(model: string): Promise<ProviderCapabilities> {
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
    },

    async available(): Promise<boolean> {
      try {
        const probe = await client.probe()
        return probe.ok
      } catch {
        return false
      }
    },
  }
}
