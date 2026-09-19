// daemon/src/ui/serveUi.ts
//
// The built application, served by the daemon.
//
// ── The fallback has to be selective ─────────────────────────────────────────
//
// A single-page app needs unknown paths to return index.html, or a refresh on
// /poschi/reports 404s. But applying that to /api/* turns every missing
// endpoint into a 200 with an HTML body, which a fetch() parses as JSON and
// fails on somewhere far away from the cause. So the fallback explicitly
// excludes the API surface, and an unknown /api path stays a 404.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import fastifyStatic from '@fastify/static'
import type { FastifyInstance } from 'fastify'

export interface UiOptions {
  /** Absolute path to the Vite build output. */
  dist: string
}

/** Paths the SPA fallback must never claim. */
const NOT_THE_APP = /^\/(api|os|health|mcp)(\/|$)/

export async function registerUi(app: FastifyInstance, o: UiOptions): Promise<void> {
  const built = existsSync(join(o.dist, 'index.html'))

  if (!built) {
    // A blank window with a 404 in the console is the least useful thing this
    // could do. Say what is missing and how to fix it.
    app.get('/', async (_req, reply) => {
      reply.code(503).type('text/html')
      return '<!doctype html><meta charset="utf-8">'
        + '<title>FlowAgent is not built</title>'
        + '<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;line-height:1.6">'
        + '<h1>FlowAgent is not built yet</h1>'
        + '<p>The daemon is running, but there is no <code>dist/</code> to serve.</p>'
        + '<p>From the project root, run:</p>'
        + '<pre style="background:#f4f4f4;padding:1rem">npm run build</pre>'
        + '<p>Then reload this page.</p>'
    })
    return
  }

  await app.register(fastifyStatic, { root: o.dist, wildcard: false })

  app.setNotFoundHandler(async (req, reply) => {
    if (NOT_THE_APP.test(req.url.split('?')[0] ?? '')) {
      reply.code(404)
      return { error: 'not found' }
    }
    return reply.sendFile('index.html')
  })
}
