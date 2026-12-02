// daemon/src/pointzero/images/cloudflare.ts — Cloudflare Workers AI, the
// default image provider (free daily allowance).
//
//   POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/run/{MODEL}
//   Authorization: Bearer {API_TOKEN}
//
// Models answer in two shapes (Cloudflare's model pages, checked 2026-12-02):
//   - FLUX.1 [schnell] and Lucid Origin: JSON { result: { image: <base64 JPEG> } };
//     schnell takes only prompt, steps (at most 8) and seed;
//   - the Stable Diffusion family (SDXL Lightning, DreamShaper): the PNG bytes
//     themselves (content-type image/png), with negative_prompt, width,
//     height, num_steps (at most 20) and seed;
//   - FLUX.2 models take multipart form data, even for a prompt alone.
// Both answers are handled whatever the model, by content type.
//
// SDXL base 1.0 reached its planned deprecation on 2026-11-20, so the
// default is FLUX.1 [schnell].

import {
  type GenerateInput, type GeneratedImage, type ImageGenerationProvider,
  ImageGenError, kindForStatus, sniffImage, fetchWithTimeout, errorDetail, randomSeed,
} from './provider.js'

export const CLOUDFLARE_DEFAULT_MODEL = '@cf/black-forest-labs/flux-1-schnell'
export const CLOUDFLARE_MODELS = [
  CLOUDFLARE_DEFAULT_MODEL,
  '@cf/bytedance/stable-diffusion-xl-lightning',
  '@cf/lykon/dreamshaper-8-lcm',
  '@cf/leonardo/lucid-origin',
]
const API = 'https://api.cloudflare.com/client/v4'
const MODEL_RE = /^@cf\/[a-z0-9._-]+\/[a-z0-9._-]+$/i

export interface CloudflareOptions {
  accountId: string
  apiToken: string
  model?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

/** Quota messages Cloudflare sends with a 4xx: the free daily allocation of "neurons". */
const QUOTA_RE = /neurons|daily free allocation|rate limit|too many requests|capacity/i

export class CloudflareWorkersAIProvider implements ImageGenerationProvider {
  readonly id = 'cloudflare'
  readonly local = false
  readonly model: string
  private readonly doFetch: typeof fetch
  private readonly timeoutMs: number

  constructor(private readonly o: CloudflareOptions) {
    this.model = (o.model ?? '').trim() || CLOUDFLARE_DEFAULT_MODEL
    this.doFetch = o.fetchImpl ?? fetch
    this.timeoutMs = o.timeoutMs ?? 90_000
  }

  private check(): void {
    if (!this.o.accountId || !this.o.apiToken) throw new ImageGenError('not-configured', 'Add your Cloudflare account ID and API token in Settings, Image generation.')
    if (!/^[a-f0-9]{32}$/i.test(this.o.accountId)) throw new ImageGenError('not-configured', 'The Cloudflare account ID should be 32 letters and digits (Dashboard, Workers AI, Account ID).')
    if (!MODEL_RE.test(this.model)) throw new ImageGenError('not-configured', `“${this.model}” is not a Workers AI model ID. They look like ${CLOUDFLARE_DEFAULT_MODEL}.`)
  }

  private headers(): Record<string, string> { return { authorization: `Bearer ${this.o.apiToken}` } }

  /** The request body for this model's family. */
  body(input: GenerateInput, seed: number): { body: string | FormData; json: boolean } {
    const m = this.model.toLowerCase()
    if (m.includes('flux-2')) {
      const f = new FormData()
      f.append('prompt', input.prompt)
      if (input.width) f.append('width', String(input.width))
      if (input.height) f.append('height', String(input.height))
      f.append('seed', String(seed))
      if (input.steps && !m.includes('klein')) f.append('steps', String(input.steps))
      return { body: f, json: false }
    }
    if (m.includes('flux-1-schnell')) {
      return { body: JSON.stringify({ prompt: input.prompt, steps: Math.min(8, Math.max(1, input.steps ?? 4)), seed }), json: true }
    }
    return {
      body: JSON.stringify({
        prompt: input.prompt,
        ...(input.negativePrompt ? { negative_prompt: input.negativePrompt } : {}),
        ...(input.width ? { width: input.width } : {}),
        ...(input.height ? { height: input.height } : {}),
        num_steps: Math.min(20, Math.max(1, input.steps ?? (m.includes('lightning') || m.includes('lcm') ? 8 : 20))),
        seed,
      }),
      json: true,
    }
  }

  async generate(input: GenerateInput, signal?: AbortSignal): Promise<GeneratedImage> {
    this.check()
    const seed = input.seed ?? randomSeed()
    const { body, json } = this.body(input, seed)
    const res = await fetchWithTimeout(this.doFetch, `${API}/accounts/${this.o.accountId}/ai/run/${this.model}`, {
      method: 'POST',
      headers: { ...this.headers(), ...(json ? { 'content-type': 'application/json' } : {}) },
      body,
    }, this.timeoutMs, signal, 'Cloudflare')
    if (!res.ok) {
      const detail = await errorDetail(res)
      const kind = res.status !== 429 && QUOTA_RE.test(detail) && res.status < 500 ? 'quota' : kindForStatus(res.status)
      const retryAfter = Number(res.headers.get('retry-after')) || undefined
      const msg = kind === 'quota'
        ? 'Cloudflare\'s free daily allowance for Workers AI is used up, or it is limiting requests. Try again later (the allowance resets at 00:00 UTC), or choose another provider in Settings.'
        : kind === 'auth'
          ? 'Cloudflare did not accept the API token. It needs the Workers AI permission for this account; check it in Settings.'
          : `Cloudflare answered ${res.status}${detail ? `: ${detail}` : '.'}`
      throw new ImageGenError(kind, msg, retryAfter)
    }
    const type = String(res.headers.get('content-type') ?? '')
    let bytes: Buffer
    if (type.includes('json')) {
      const j: any = await res.json().catch(() => null)
      if (j && j.success === false) throw new ImageGenError('transient', `Cloudflare: ${j.errors?.[0]?.message ?? 'the model failed'}`)
      const b64 = j?.result?.image ?? j?.image
      if (typeof b64 !== 'string' || !b64) throw new ImageGenError('transient', 'Cloudflare answered without an image.')
      bytes = Buffer.from(b64.replace(/^data:[^,]+,/, ''), 'base64')
    } else {
      bytes = Buffer.from(await res.arrayBuffer())
    }
    const mimeType = sniffImage(bytes)
    if (!mimeType) throw new ImageGenError('transient', 'Cloudflare\'s answer was not an image.')
    return { bytes, mimeType, model: this.model, seed }
  }

  /**
   * Checks the token and the model without spending the daily allowance: the
   * model search needs the same Workers AI permission as a run.
   */
  async testConnection(signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
    try { this.check() } catch (e: any) { return { ok: false, message: e.message } }
    try {
      const q = new URLSearchParams({ search: this.model.split('/').pop() ?? this.model, per_page: '20' })
      const res = await fetchWithTimeout(this.doFetch, `${API}/accounts/${this.o.accountId}/ai/models/search?${q}`, { headers: this.headers() }, 15_000, signal, 'Cloudflare')
      if (res.status === 401 || res.status === 403) return { ok: false, message: 'Cloudflare did not accept the API token for this account. It needs the Workers AI Read and Edit permissions.' }
      if (res.status === 404) return { ok: false, message: 'Cloudflare does not know this account ID.' }
      if (!res.ok) return { ok: false, message: `Cloudflare answered ${res.status}: ${await errorDetail(res)}` }
      const j: any = await res.json().catch(() => ({}))
      const names: string[] = (j?.result ?? []).map((r: any) => String(r?.name ?? ''))
      if (names.length && !names.includes(this.model)) return { ok: false, message: `The token works, but Workers AI has no model called ${this.model}.` }
      return { ok: true, message: `Connected to Cloudflare Workers AI. Model: ${this.model}.` }
    } catch (e: any) {
      return { ok: false, message: e?.message ?? String(e) }
    }
  }
}
