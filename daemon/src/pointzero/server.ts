// daemon/src/pointzero/server.ts
//
// The PointZero server: one process that serves the built PointZero app and
// everything it calls. It registers the venture routes and nothing else from
// the FlowAgent daemon: no Flow OS, trade, memory, workflows, MCP, media or
// schedulers.
//
// It replaces four things the FlowAgent build only gets from the Vite dev
// server (vite-plugin-daemon-info.js and vite.config.js proxies), which is why
// a FlowAgent production build has no API:
//
//   GET  /api/daemon/info        { port, token } for the client's Bearer auth
//   ANY  /api/daemon-proxy/*     the venture routes, mounted in-process
//   ANY  /api/ollama/*           streamed through to Ollama
//   ANY  /api/searxng/*          streamed through to SearXNG
//
// Plus the app itself from dist-pointzero/, with a 404 status for any path
// that is not a PointZero route (the client renders its not-found page).
//
// ── Data location (Phase 2) ─────────────────────────────────────────────────
// Until the Phase 3 migration, PointZero reads and writes the same SQLite file
// FlowAgent uses (~/.flowagent/jobs.db, table venture_flow_items), so both
// apps see the same sprints. SQLite in WAL mode handles the two processes.
// Its own config (port, token) lives in ~/.pointzero/daemon.json.
//
// Environment:
//   POINTZERO_PORT   default 5180
//   POINTZERO_HOME   default ~/.pointzero
//   POINTZERO_DB     default ~/.flowagent/jobs.db
//   POINTZERO_DIST   default <repo>/dist-pointzero
//   OLLAMA_BASE_URL  default http://127.0.0.1:11434
//   SEARXNG_URL      default http://127.0.0.1:8888
//   IDEA_SCOUT=off   disables the weekly scout (on-demand still works)

import Fastify, { type FastifyInstance } from 'fastify'
import fastifyStatic from '@fastify/static'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOrCreateConfig } from '../config.js'
import { verifyAuthHeader } from '../auth.js'
import { VentureFlowService } from '../venture-flow/ventureFlowService.js'
import { registerVentureFlowRoutes } from '../venture-flow/routes.js'
import { IdeaScout } from '../venture-flow/ideaScout.js'
import { OllamaClient } from '../ai/ollamaClient.js'

const here = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(here, '..', '..', '..')

/** Client-side routes the app answers. Anything else gets a 404 status. */
export const APP_ROUTES = [
  /^\/$/,
  /^\/venture-flow\/?$/,
  /^\/venture-flow\/[^/]+\/?$/,
  /^\/venture-flow\/[^/]+\/print\/(sprint|user-test|prd)\/?$/,
]
export const isAppRoute = (path: string): boolean => APP_ROUTES.some((re) => re.test(path))

export interface PointZeroOptions {
  port?: number
  home?: string
  dbPath?: string
  dist?: string
  ollamaUrl?: string
  searxngUrl?: string
  ideaScoutSchedule?: boolean
  /** Bind address. Loopback only: this server hands out its token. */
  host?: string
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Stream a request through to `targetBase`, keeping the body unread until it
 * is piped (the encapsulated content-type parser below makes sure Fastify
 * does not consume it). Idle timeout matches the Vite proxy: 60 s of silence
 * ends a stalled call without touching an active token stream.
 */
function registerPassthrough(app: FastifyInstance, prefix: string, targetBase: string, allowedOrigins: Set<string>): void {
  const base = new URL(targetBase)
  const basePath = base.pathname.replace(/\/+$/, '')
  app.register(async (scope) => {
    scope.removeAllContentTypeParsers()
    scope.addContentTypeParser('*', (_req, _payload, done) => done(null))
    scope.all(`${prefix}/*`, (req, reply) => {
      // Only PointZero's own pages may use the proxies. Browsers send Origin
      // on cross-origin requests (even "no-cors" ones), so a page on another
      // site cannot drive the local model or search through this server.
      const origin = req.headers.origin
      if (origin && !allowedOrigins.has(origin)) {
        return reply.code(403).send({ error: 'cross-origin requests to this proxy are not allowed' })
      }
      // The target is pinned. Resolving the path against the base would let
      // `${prefix}//other.host/x` (protocol-relative) or a full URL reach any
      // host, so the path is appended to the base instead, and the result
      // must still be the configured host and protocol.
      const rest = req.url.slice(prefix.length) || '/'
      if (!rest.startsWith('/') || /^\/[/\\]/.test(rest) || rest.includes('\\') || /^\/[a-z][a-z0-9+.-]*:/i.test(rest)) {
        return reply.code(400).send({ error: 'bad proxy path' })
      }
      const target = new URL(`${base.origin}${basePath}${rest}`)
      if (target.host !== base.host || target.protocol !== base.protocol) {
        return reply.code(400).send({ error: 'bad proxy target' })
      }
      const headers = { ...req.headers, host: target.host }
      delete headers['authorization']
      delete headers['cookie']
      const send = target.protocol === 'https:' ? httpsRequest : httpRequest
      reply.hijack()
      const upstream = send(target, { method: req.method, headers }, (res) => {
        reply.raw.writeHead(res.statusCode ?? 502, res.headers)
        res.pipe(reply.raw)
      })
      upstream.setTimeout(60_000, () => upstream.destroy(new Error('upstream idle for 60s')))
      upstream.on('error', (err) => {
        if (!reply.raw.headersSent) {
          reply.raw.writeHead(502, { 'content-type': 'application/json' })
          reply.raw.end(JSON.stringify({ error: `${prefix} unreachable: ${err.message}` }))
        } else {
          reply.raw.destroy(err)
        }
      })
      req.raw.pipe(upstream)
    })
  })
}

export async function createPointZeroServer(o: PointZeroOptions = {}): Promise<{ app: FastifyInstance; port: number; token: string }> {
  const port = o.port ?? Number(process.env['POINTZERO_PORT'] ?? 5180)
  const home = o.home ?? process.env['POINTZERO_HOME'] ?? join(homedir(), '.pointzero')
  const dbPath = o.dbPath ?? process.env['POINTZERO_DB'] ?? join(homedir(), '.flowagent', 'jobs.db')
  const dist = o.dist ?? process.env['POINTZERO_DIST'] ?? join(REPO_ROOT, 'dist-pointzero')
  const ollamaUrl = o.ollamaUrl ?? process.env['OLLAMA_BASE_URL'] ?? 'http://127.0.0.1:11434'
  const searxngUrl = o.searxngUrl ?? process.env['SEARXNG_URL'] ?? 'http://127.0.0.1:8888'

  const { token } = loadOrCreateConfig(home)
  const app = Fastify({ logger: false, bodyLimit: 50 * 1024 * 1024 })

  // DNS-rebinding guard: a page on another site that resolves its own name to
  // 127.0.0.1 would otherwise be same-origin with this server and could read
  // the token. Only loopback host names are answered.
  app.addHook('onRequest', async (req, reply) => {
    const hostname = String(req.headers.host ?? '').replace(/:\d+$/, '')
    if (!LOOPBACK_HOSTS.has(hostname)) {
      return reply.code(421).send({ error: 'PointZero only answers on localhost' })
    }
  })

  function requireAuth(req: any, reply: any): boolean {
    if (!verifyAuthHeader(req.headers.authorization, token)) {
      reply.code(401).send({ error: 'unauthorized' })
      return false
    }
    return true
  }

  // ── API ───────────────────────────────────────────────────────────────────
  app.get('/api/health', async () => ({ ok: true, app: 'pointzero' }))
  app.get('/api/daemon/info', async () => ({ port, token, app: 'pointzero' }))

  const svc = new VentureFlowService(dbPath)
  const ollama = new OllamaClient({ baseUrl: ollamaUrl })

  // Idea Scout on PointZero's own sprints only: no FlowAgent state.json, no
  // knowledge.db. The user's existing sprints stand in for the documents it
  // would otherwise read as evidence.
  const ideaScout = new IdeaScout({
    loadState: async () => null,
    listDocuments: () => svc.listItems({ limit: 200 })
      .filter((i: any) => i.status !== 'proposed')
      .map((i: any) => ({ title: i.title, excerpt: i.shortSummary || i.problemStatement || null, tags: ['sprint'] })),
    listVentureItems: () => svc.listItems({ limit: 200 }) as any[],
    generate: async (prompt) => (await ollama.generate(prompt, { temperature: 0.7, timeoutMs: 180_000 })).text,
    saveItem: (item) => { svc.upsertItem(item as any) },
    notify: (n) => { console.info(`[PointZero] ${n.title}${n.body ? ` — ${n.body}` : ''}`) },
  })
  if (o.ideaScoutSchedule ?? process.env['IDEA_SCOUT'] !== 'off') ideaScout.start()

  await app.register(async (api) => {
    registerVentureFlowRoutes(api, svc, requireAuth, { scout: () => ideaScout })
  }, { prefix: '/api/daemon-proxy' })

  // PointZero's own origins: this server, and the Vite dev server (:5181)
  // whose proxy forwards the browser's Origin unchanged.
  const allowedOrigins = new Set(
    [port, 5181].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`, `http://[::1]:${p}`]),
  )
  registerPassthrough(app, '/api/ollama', ollamaUrl, allowedOrigins)
  registerPassthrough(app, '/api/searxng', searxngUrl, allowedOrigins)

  // ── The app ───────────────────────────────────────────────────────────────
  const indexFile = join(dist, 'pointzero.html')
  const built = existsSync(indexFile)
  if (built) {
    await app.register(fastifyStatic, { root: dist, prefix: '/', index: false, wildcard: false })
  }
  const page = (): string => readFileSync(indexFile, 'utf8')

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0] ?? '/'
    if (path.startsWith('/api/')) return reply.code(404).send({ error: 'not found' })
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply.code(404).send({ error: 'not found' })
    if (!built) {
      return reply.code(503).type('text/html').send(
        '<!doctype html><meta charset="utf-8"><title>PointZero is not built</title>'
        + '<body style="font-family:system-ui;max-width:40rem;margin:4rem auto;line-height:1.6">'
        + '<h1>PointZero is not built yet</h1><p>From the project root, run:</p>'
        + '<pre style="background:#f4f4f4;padding:1rem">npm run build:pointzero</pre><p>Then reload this page.</p>',
      )
    }
    // Every path gets the app, so the client can render its own not-found
    // page; only real PointZero routes get a 200.
    return reply.code(isAppRoute(path) ? 200 : 404).type('text/html').send(page())
  })

  app.addHook('onClose', async () => { ideaScout.stop(); svc.close() })

  return { app, port, token }
}

// Run directly: `tsx src/pointzero/server.ts`
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { app, port } = await createPointZeroServer()
  await app.listen({ port, host: '127.0.0.1' })
  console.info(`[PointZero] http://localhost:${port}`)
  const stop = () => { app.close().finally(() => process.exit(0)) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
