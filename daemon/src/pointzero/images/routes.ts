// daemon/src/pointzero/images/routes.ts — image generation for Copilot.
//
//   GET  /api/images/settings   provider, model, whether credentials are set (never the token)
//   PUT  /api/images/settings   { provider?, model?, cloudflare?: { accountId?, apiToken? }, comfyuiUrl?, pollinationsToken?, dailyCap? }
//   POST /api/images/test       { ok, message }: the chosen provider answers (no image is made)
//   GET  /api/images/quota      { used, cap, remaining, resetsAt }
//
// Every route needs the server's token (requireAuth).

import type Database from 'better-sqlite3'
import type { FastifyInstance } from 'fastify'
import { ImageSettings } from './settings.js'
import { ImageQuota } from './quota.js'
import { providerFor } from './registry.js'

export interface ImageServiceOptions {
  home: string
  db: Database.Database
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
}

export class ImageService {
  readonly settings: ImageSettings
  readonly quota: ImageQuota

  constructor(readonly o: ImageServiceOptions) {
    this.settings = new ImageSettings(o.home, o.env ?? process.env)
    this.quota = new ImageQuota(o.db)
  }

  provider() {
    return providerFor(this.settings.resolve(), { home: this.o.home, ...(this.o.fetchImpl ? { fetchImpl: this.o.fetchImpl } : {}) })
  }

  quotaStatus() { return this.quota.status(this.settings.resolve().dailyCap) }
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
}
