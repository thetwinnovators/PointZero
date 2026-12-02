// daemon/src/pointzero/images/routes.ts — image generation for Copilot.
//
//   GET  /api/images/settings   provider, model, whether credentials are set (never the token)
//   PUT  /api/images/settings   { provider?, model?, cloudflare?: { accountId?, apiToken? }, comfyuiUrl?, pollinationsToken?, dailyCap? }
//   POST /api/images/test       { ok, message }: the chosen provider answers (no image is made)
//   GET  /api/images/quota      { used, cap, remaining, resetsAt }
//   POST /api/images/generate   { prompt, negativePrompt?, aspect_ratio?, count?, seed?, sprintId? }
//                               → { images: [meta], failed, message?, quota }
//   GET  /api/images/:id        the image bytes
//   GET  /api/images/:id/meta   its metadata (AI-generated, prompt, provider, model, seed, date)
//   POST /api/images/:id/save   { alt, altBy: 'person' | 'ai' }: Save to Media (kept; never put in a project)
//   GET  /api/images/saved      { images: [meta] }: what was saved, newest first
//
// Every route needs the server's token (requireAuth). Generate validates and
// caps what it is asked (count 1–4, fixed sizes per aspect ratio, prompt
// length), refuses what the providers' terms forbid (safety.ts), keeps to the
// daily cap and the per-minute rate limit (quota.ts), retries transient
// failures with backoff, and stops the provider call when the browser
// cancels (closes the request).

import type Database from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { ImageSettings, isLoopback } from './settings.js'
import { ImageQuota, RateLimiter } from './quota.js'
import { providerFor } from './registry.js'
import { MediaStore, type MediaMeta } from './store.js'
import { ImageGenError, STATUS_FOR, withRetry } from './provider.js'
import { sanitizePrompt, checkPolicy, nameWordsIn, MAX_PROMPT, MAX_NEGATIVE } from './safety.js'
import { nameWords } from '../covers/unsplash.js'

export const ASPECTS = {
  square: { width: 1024, height: 1024 },
  landscape: { width: 1024, height: 576 },
  portrait: { width: 576, height: 1024 },
} as const
export type Aspect = keyof typeof ASPECTS
export const MAX_COUNT = 4

export interface ImageServiceOptions {
  home: string
  db: Database.Database
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
  /** The project, for the client-name check. */
  getItem?: (id: string) => any
  /** Backoff base for retries (tests shorten it). */
  retryDelayMs?: number
  limiter?: RateLimiter
}

export interface GenerateRequest {
  prompt: string
  negativePrompt: string
  aspect: Aspect
  count: number
  seed: number | null
  sprintId: string | null
}

const bad = (message: string) => new ImageGenError('bad-request', message)

/** The request, checked and capped; throws a bad-request error naming what is wrong. */
export function validateGenerate(body: any): GenerateRequest {
  const b = body && typeof body === 'object' ? body : {}
  if (typeof b.prompt !== 'string') throw bad('Write a prompt: what the image should show.')
  if (b.prompt.length > MAX_PROMPT * 2) throw bad(`A prompt can be at most ${MAX_PROMPT} characters.`)
  const prompt = sanitizePrompt(b.prompt)
  if (prompt.length < 3) throw bad('Write a prompt: what the image should show.')
  if (String(b.prompt).trim().length > MAX_PROMPT) throw bad(`A prompt can be at most ${MAX_PROMPT} characters.`)
  const negativePrompt = sanitizePrompt(b.negativePrompt ?? '', MAX_NEGATIVE)
  const aspect = (b.aspect_ratio ?? 'square') as Aspect
  if (!(aspect in ASPECTS)) throw bad('The aspect ratio is square, landscape or portrait.')
  const count = b.count == null ? 2 : Number(b.count)
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) throw bad(`Ask for 1 to ${MAX_COUNT} images.`)
  const seed = b.seed == null ? null : Number(b.seed)
  if (seed != null && (!Number.isInteger(seed) || seed < 0 || seed > 2_147_483_647)) throw bad('A seed is a whole number from 0 to 2147483647.')
  const sprintId = b.sprintId == null ? null : String(b.sprintId).slice(0, 100)
  return { prompt, negativePrompt, aspect, count, seed, sprintId }
}

export class ImageService {
  readonly settings: ImageSettings
  readonly quota: ImageQuota
  readonly media: MediaStore
  readonly limiter: RateLimiter

  constructor(readonly o: ImageServiceOptions) {
    this.settings = new ImageSettings(o.home, o.env ?? process.env)
    this.quota = new ImageQuota(o.db)
    this.media = new MediaStore(o.db, o.home)
    this.limiter = o.limiter ?? new RateLimiter()
  }

  provider() {
    return providerFor(this.settings.resolve(), { home: this.o.home, ...(this.o.fetchImpl ? { fetchImpl: this.o.fetchImpl } : {}) })
  }

  /** Whether prompts stay on this computer with the current settings. */
  local(): boolean {
    const s = this.settings.resolve()
    return s.provider === 'comfyui' ? isLoopback(s.comfyuiUrl) : this.provider().local
  }

  quotaStatus() { return this.quota.status(this.settings.resolve().dailyCap) }

  /**
   * Make the images one at a time. The day's cap is reserved first and what
   * was not made is given back. A quota, auth or policy error stops the rest;
   * images already made are kept and returned.
   */
  async generate(req: GenerateRequest, signal?: AbortSignal): Promise<{ images: MediaMeta[]; failed: number; message?: string }> {
    const policy = checkPolicy(`${req.prompt} ${req.negativePrompt}`)
    if (!policy.ok) throw new ImageGenError('policy', policy.reason!)
    const provider = this.provider()
    const local = this.local()
    if (!local && req.sprintId) {
      const item = this.o.getItem?.(req.sprintId)
      const hits = item ? nameWordsIn(req.prompt, nameWords(item)) : []
      if (hits.length) throw new ImageGenError('policy', `The prompt contains “${hits.join('”, “')}” from the client's name, so it is not sent off this computer. Describe the scene without the name, or use ComfyUI on this computer.`)
    }
    const release = this.limiter.enter()
    let made = 0
    try {
      this.quota.take(req.count, this.settings.resolve().dailyCap)
      const { width, height } = ASPECTS[req.aspect]
      const images: MediaMeta[] = []
      let stop: ImageGenError | null = null
      for (let i = 0; i < req.count && !stop; i++) {
        try {
          const out = await withRetry(() => provider.generate({
            prompt: req.prompt, width, height,
            ...(req.negativePrompt ? { negativePrompt: req.negativePrompt } : {}),
            ...(req.seed != null ? { seed: req.seed + i } : {}),
          }, signal), { ...(signal ? { signal } : {}), ...(this.o.retryDelayMs != null ? { baseDelayMs: this.o.retryDelayMs } : {}) })
          images.push(this.media.add(out.bytes, {
            prompt: req.prompt, ...(req.negativePrompt ? { negativePrompt: req.negativePrompt } : {}),
            provider: provider.id, model: out.model, seed: out.seed ?? null, width, height, mimeType: out.mimeType,
          }))
          made++
        } catch (e) {
          stop = e instanceof ImageGenError ? e : new ImageGenError('transient', String((e as any)?.message ?? e))
        }
      }
      if (stop && !images.length) throw stop
      return { images, failed: req.count - images.length, ...(stop ? { message: `${images.length} of ${req.count} made. ${stop.message}` } : {}) }
    } finally {
      this.quota.refund(Math.max(0, req.count - made))
      release()
    }
  }
}

function sendError(reply: any, e: any) {
  if (e instanceof ImageGenError) {
    if (e.retryAfterS) reply.header('retry-after', String(e.retryAfterS))
    return reply.code(STATUS_FOR[e.kind]).send({ error: e.message, kind: e.kind, ...(e.retryAfterS ? { retryAfterS: e.retryAfterS } : {}) })
  }
  return reply.code(e?.statusCode ?? 500).send({ error: e?.message ?? String(e) })
}

export function registerImageRoutes(api: FastifyInstance, images: ImageService, requireAuth: (req: any, reply: any) => boolean): void {
  api.get('/images/settings', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return images.settings.view()
  })
  api.put('/images/settings', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    try { images.settings.save(req.body ?? {}) } catch (e: any) { return reply.code(e.statusCode ?? 500).send({ error: e.message }) }
    return images.settings.view()
  })
  api.post('/images/test', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return images.provider().testConnection()
  })
  api.get('/images/quota', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return images.quotaStatus()
  })

  api.post('/images/generate', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    let input: GenerateRequest
    try { input = validateGenerate(req.body) } catch (e) { return sendError(reply, e) }
    // The browser's Cancel closes the request: stop the provider call, give back the quota.
    const ctrl = new AbortController()
    const onClose = () => { if (!reply.raw.writableFinished) ctrl.abort() }
    reply.raw.on('close', onClose)
    try {
      const out = await images.generate(input, ctrl.signal)
      return { ...out, quota: images.quotaStatus() }
    } catch (e) {
      return sendError(reply, e)
    } finally {
      reply.raw.off('close', onClose)
    }
  })

  // Media: generated images the person chose to keep (no media library exists; this is its place).
  api.get('/images/saved', async (req, reply) => {
    if (!requireAuth(req, reply)) return reply
    return { images: images.media.listSaved() }
  })
  api.post('/images/:id/save', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    const alt = typeof req.body?.alt === 'string' ? req.body.alt : ''
    if (alt.length > 300) return reply.code(400).send({ error: 'Keep alt text under 300 characters.' })
    const altBy = req.body?.altBy === 'ai' ? 'ai' : 'person'
    const m = images.media.save(String(req.params.id), sanitizePrompt(alt, 300), altBy)
    return m ?? reply.code(404).send({ error: 'No such image. Images nobody saved are removed after a week.' })
  })

  api.get('/images/:id', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    const r = images.media.read(String(req.params.id))
    if (!r) return reply.code(404).send({ error: 'No such image.' })
    return reply.type(r.meta.mimeType).header('cache-control', 'private, max-age=3600').header('x-content-type-options', 'nosniff').send(r.bytes)
  })
  api.get('/images/:id/meta', async (req: any, reply) => {
    if (!requireAuth(req, reply)) return reply
    const m = images.media.get(String(req.params.id))
    return m ?? reply.code(404).send({ error: 'No such image.' })
  })
}
