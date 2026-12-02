// daemon/src/pointzero/images/pollinations.ts — Pollinations, an experimental
// provider: a free public service with no account needed, and no promise of
// uptime, limits or terms that stay the same. Prompts leave this computer.
//
//   GET https://image.pollinations.ai/prompt/{prompt}?width&height&seed&model&nologo=true&private=true
//   Authorization: Bearer {token}   (optional)
//
// It answers with the image bytes. private=true asks it not to show the
// image in its public feed.

import {
  type GenerateInput, type GeneratedImage, type ImageGenerationProvider,
  ImageGenError, kindForStatus, sniffImage, fetchWithTimeout, errorDetail, randomSeed,
} from './provider.js'

export const POLLINATIONS_DEFAULT_MODEL = 'flux'
export const POLLINATIONS_MODELS = ['flux', 'turbo']
const BASE = 'https://image.pollinations.ai'

export interface PollinationsOptions {
  token?: string
  model?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export class PollinationsProvider implements ImageGenerationProvider {
  readonly id = 'pollinations'
  readonly local = false
  readonly model: string
  private readonly doFetch: typeof fetch
  private readonly timeoutMs: number

  constructor(private readonly o: PollinationsOptions = {}) {
    this.model = (o.model ?? '').trim() || POLLINATIONS_DEFAULT_MODEL
    this.doFetch = o.fetchImpl ?? fetch
    this.timeoutMs = o.timeoutMs ?? 120_000
  }

  private headers(): Record<string, string> { return this.o.token ? { authorization: `Bearer ${this.o.token}` } : {} }

  url(input: GenerateInput, seed: number): string {
    const q = new URLSearchParams({
      width: String(input.width ?? 1024), height: String(input.height ?? 1024), seed: String(seed),
      model: this.model, nologo: 'true', private: 'true',
      ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
    })
    return `${BASE}/prompt/${encodeURIComponent(input.prompt)}?${q}`
  }

  async generate(input: GenerateInput, signal?: AbortSignal): Promise<GeneratedImage> {
    const seed = input.seed ?? randomSeed()
    const res = await fetchWithTimeout(this.doFetch, this.url(input, seed), { headers: this.headers() }, this.timeoutMs, signal, 'Pollinations')
    if (!res.ok) {
      const detail = await errorDetail(res)
      const kind = res.status === 402 ? 'quota' : kindForStatus(res.status)
      const retryAfter = Number(res.headers.get('retry-after')) || undefined
      throw new ImageGenError(kind, kind === 'quota'
        ? 'Pollinations is limiting requests. Try again in a minute, or choose another provider in Settings.'
        : kind === 'auth'
          ? 'Pollinations did not accept the token. Check it in Settings, or leave it empty.'
          : `Pollinations answered ${res.status}${detail ? `: ${detail}` : '.'}`, retryAfter)
    }
    const bytes = Buffer.from(await res.arrayBuffer())
    const mimeType = sniffImage(bytes)
    if (!mimeType) throw new ImageGenError('transient', 'Pollinations\' answer was not an image.')
    return { bytes, mimeType, model: this.model, seed }
  }

  /** Lists the models (no image is made, no prompt is sent). */
  async testConnection(signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await fetchWithTimeout(this.doFetch, `${BASE}/models`, { headers: this.headers() }, 15_000, signal, 'Pollinations')
      if (!res.ok) return { ok: false, message: `Pollinations answered ${res.status}: ${await errorDetail(res)}` }
      const j: any = await res.json().catch(() => [])
      const names: string[] = Array.isArray(j) ? j.map((m: any) => String(m?.name ?? m)) : []
      if (names.length && !names.includes(this.model)) return { ok: false, message: `Pollinations answers, but has no model called ${this.model}. It has: ${names.slice(0, 5).join(', ')}.` }
      return { ok: true, message: `Pollinations answers. Model: ${this.model}. It is experimental: prompts leave this computer and it may change without notice.` }
    } catch (e: any) {
      return { ok: false, message: e?.message ?? String(e) }
    }
  }
}
