// daemon/src/pointzero/server.ts
//
// The PointZero server: one process that serves the built app and everything
// it calls, and nothing else.
//
//   GET  /api/info        { port, token } for the app's Bearer auth
//   GET  /api/health      liveness
//   ...  /api/sprints/*   sprint storage, PDF export, Idea Scout (sprints/routes.ts)
//   ANY  /api/ollama/*    streamed through to Ollama (target pinned, same-origin only)
//   ...  /api/research/*  web research through SearXNG, server-side only (research/routes.ts)
//   GET  /api/models/*    dictation's speech model, downloaded once (speech/models.ts)
//   ...  /api/covers/*    card cover photos from Unsplash (covers/unsplash.ts)
//   ...  /api/images/*    Copilot's image generation, provider chosen in Settings (images/routes.ts)
//   ...  /api/backups/*   back up now, the list, check and restore (backup/routes.ts)
//   GET  /api/outside     every service that can leave this computer, with its state (outside.ts)
//
// Plus the app from dist-pointzero/, with a 404 status for any path that is
// not a PointZero route (the app renders its not-found page).
//
// On start it imports sprints from the previous product once (see
// migrate/legacyImport.ts), before it accepts a request.
//
// Environment:
//   POINTZERO_PORT        default 5180
//   POINTZERO_HOME        default ~/.pointzero          (server.json, backups/)
//   POINTZERO_DB          default <home>/pointzero.db
//   POINTZERO_LEGACY_DB   where to import from ("none" to skip); default in migrate/legacyImport.ts
//   POINTZERO_DIST        default <repo>/dist-pointzero
//   OLLAMA_BASE_URL       default http://127.0.0.1:11434
//   SEARXNG_URL           first-run default for the research settings (then ~/.pointzero/research.json)
//   IDEA_SCOUT=off        disables the weekly scout (on-demand still works)
//   POINTZERO_BACKUP=off  disables the daily backup (Back up now still works)
//   POINTZERO_TAILNET_HOST  opt-in: this computer's Tailscale address; the server then listens
//                         only there, answers only Tailscale peers, and pairs devices by code (tailnet.ts)
//   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, COMFYUI_URL
//                         image generation credentials, server-side only; values saved
//                         in Settings win (images/settings.ts)

import Fastify, { type FastifyInstance } from 'fastify'
import fastifyStatic from '@fastify/static'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { timingSafeEqual, createHmac } from 'node:crypto'
import tls from 'node:tls'
import { existsSync, readFileSync } from 'node:fs'
import { isLoopbackAddress, isTailnetAddress, tailnetHostFrom, loadOrCreatePairingCode, PairingGuard } from './tailnet.js'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOrCreateConfig, DEFAULT_HOME } from './config.js'
import { SprintService } from './sprints/service.js'
import { registerSprintRoutes } from './sprints/routes.js'
import { CopilotAudit, registerCopilotRoutes } from './copilot/audit.js'
import { AttachmentStore, registerAttachmentRoutes } from './attachments/store.js'
import { IdeaScout, scoutMayRead, SCOUT_TEMPERATURE } from './sprints/ideaScout.js'
import { OllamaClient } from './llm/ollama.js'
import { callModel } from './llm/callModel.js'
import { ModelSetting, registerModelRoutes } from './llm/modelSetting.js'
import { importLegacySprints, type ImportReport } from './migrate/legacyImport.js'
import { ResearchService } from './research/service.js'
import { ResearchRunner } from './research/runner.js'
import { registerResearchRoutes } from './research/routes.js'
import { registerPreferenceRoutes } from './preferences.js'
import { registerProposalSettingsRoutes } from './proposalSettings.js'
import { fetchPageDate } from './research/pageDate.js'
import { registerSpeechModelRoutes } from './speech/models.js'
import { CoverService, registerCoverRoutes } from './covers/unsplash.js'
import { ImageService, registerImageRoutes } from './images/routes.js'
import { BackupService } from './backup/service.js'
import { registerBackupRoutes } from './backup/routes.js'
import { registerOutsideRoutes } from './outside.js'
import { initPointZeroDb } from './sprints/db.js'

// Trust this computer's certificate store as well as Node's own, as
// --use-system-ca does: launchers such as tsx start a child process without
// that flag, and on a computer whose security software inspects HTTPS every
// outbound call (the speech model's download, web research) would fail.
try {
  const t = tls as any
  if (typeof t.setDefaultCACertificates === 'function') {
    t.setDefaultCACertificates([...new Set([...t.getCACertificates('default'), ...t.getCACertificates('system')])])
  }
} catch { /* older Node: --use-system-ca still works */ }

const here = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(here, '..', '..', '..')

/** Client-side routes the app answers. Anything else gets a 404 status. */
export const APP_ROUTES = [
  /^\/$/,
  /^\/ideas\/?$/,
  /^\/settings\/?$/,
  /^\/help\/?$/,
  /^\/review\/?$/,
  /^\/compare\/?$/,
  /^\/sprints\/[^/]+\/?$/,
  /^\/sprints\/[^/]+\/print\/(sprint|user-test|prd)\/?$/,
]
export const isAppRoute = (path: string): boolean => APP_ROUTES.some((re) => re.test(path))

export interface PointZeroOptions {
  port?: number
  home?: string
  dbPath?: string
  /** The previous product's database to import from; false skips the import. */
  legacyDbPath?: string | false
  dist?: string
  ollamaUrl?: string
  searxngUrl?: string
  ideaScoutSchedule?: boolean
  /** The daily backup (backup/service.ts). Default: on, unless POINTZERO_BACKUP=off. */
  backupSchedule?: boolean
  /** Bind address. Loopback only: this server hands out its token. */
  host?: string
  /** Opt-in: this computer's Tailscale address (tailnet.ts). Default: POINTZERO_TAILNET_HOST, else off. */
  tailnetHost?: string | null
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Stream a request through to `targetBase`, keeping the body unread until it
 * is piped (the encapsulated content-type parser below makes sure Fastify
 * does not consume it). Idle timeout matches the Vite proxy: 60 s of silence
 * ends a stalled call without touching an active token stream.
 */
function registerPassthrough(app: FastifyInstance, prefix: string, targetBase: string, allowedOrigins: Set<string>, allowed: (req: any) => boolean = () => true): void {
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
      // A paired device only (Tailscale access); this computer as before.
      if (!allowed(req)) return reply.code(401).send({ error: 'This device is not paired. Open the pairing link shown where PointZero runs.' })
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

export async function createPointZeroServer(o: PointZeroOptions = {}): Promise<{
  app: FastifyInstance; port: number; token: string; legacyImport: ImportReport | null; research: ResearchService
  tailnet: string | null; pairingCode: string | null
}> {
  const port = o.port ?? Number(process.env['POINTZERO_PORT'] ?? 5180)
  const home = o.home ?? process.env['POINTZERO_HOME'] ?? DEFAULT_HOME
  const dbPath = o.dbPath ?? process.env['POINTZERO_DB'] ?? join(home, 'pointzero.db')
  const envLegacy = process.env['POINTZERO_LEGACY_DB']
  const legacyDbPath = o.legacyDbPath ?? (envLegacy === 'none' ? false : envLegacy)
  const dist = o.dist ?? process.env['POINTZERO_DIST'] ?? join(REPO_ROOT, 'dist-pointzero')
  const ollamaUrl = o.ollamaUrl ?? process.env['OLLAMA_BASE_URL'] ?? 'http://127.0.0.1:11434'
  const searxngUrl = o.searxngUrl ?? process.env['SEARXNG_URL'] ?? 'http://127.0.0.1:8888'

  const { token } = loadOrCreateConfig(home)
  // Tailscale access is off unless asked for; then devices pair by code before they get the token.
  const tailnet = o.tailnetHost !== undefined ? tailnetHostFrom(o.tailnetHost) : tailnetHostFrom(process.env['POINTZERO_TAILNET_HOST'])
  const pairingCode = tailnet ? loadOrCreatePairingCode(home) : null
  const pairing = pairingCode ? new PairingGuard(pairingCode) : null
  // A paired device's browser carries this (HttpOnly) for the model proxy, which takes no token.
  const deviceKey = createHmac('sha256', token).update('pointzero-paired-device').digest('hex')
  const fromThisComputer = (req: any) => isLoopbackAddress(req.socket?.remoteAddress ?? req.ip)
  const pairedDevice = (req: any) => {
    const m = /(?:^|;\s*)pz_device=([0-9a-f]{64})(?:;|$)/.exec(String(req.headers.cookie ?? ''))
    return !!m && timingSafeEqual(Buffer.from(m[1]!), Buffer.from(deviceKey))
  }
  const app = Fastify({ logger: false, bodyLimit: 50 * 1024 * 1024 })

  // DNS-rebinding guard: a page on another site that resolves its own name to
  // 127.0.0.1 would otherwise be same-origin with this server and could read
  // the token. Only loopback host names are answered.
  app.addHook('onRequest', async (req, reply) => {
    const hostname = String(req.headers.host ?? '').replace(/:\d+$/, '')
    if (!LOOPBACK_HOSTS.has(hostname) && hostname !== tailnet) {
      return reply.code(421).send({ error: 'PointZero only answers on localhost' })
    }
    // With Tailscale on: only this computer and Tailscale peers, whatever the Host says.
    if (tailnet) {
      const from = req.socket?.remoteAddress ?? req.ip
      if (!isLoopbackAddress(from) && !isTailnetAddress(from)) return reply.code(403).send({ error: 'PointZero answers only your Tailscale devices' })
    }
  })

  const expected = Buffer.from(`Bearer ${token}`)
  function requireAuth(req: any, reply: any): boolean {
    const got = Buffer.from(String(req.headers.authorization ?? ''))
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
      reply.code(401).send({ error: 'unauthorized' })
      return false
    }
    return true
  }

  // ── API ───────────────────────────────────────────────────────────────────
  app.get('/api/health', async () => ({ ok: true, app: 'pointzero' }))
  app.get('/api/info', async (req, reply) => {
    // This computer gets the token as before; another device only with the pairing code.
    if (!tailnet || fromThisComputer(req)) return { port, token, app: 'pointzero' }
    if (pairing!.check((req.query as Record<string, unknown> | undefined)?.['pair'])) {
      reply.header('set-cookie', `pz_device=${deviceKey}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`)
      return { port, token, app: 'pointzero' }
    }
    return reply.code(403).send({
      error: pairing!.locked
        ? 'Pairing is locked after too many wrong codes. Restart PointZero, then open the pairing link again.'
        : 'This device is not paired. Open the pairing link shown where PointZero runs.',
      pairing: true,
    })
  })

  const svc = new SprintService(dbPath)
  const copilotAudit = new CopilotAudit(svc.db)
  // Files attached to sprints (5d). Files of deleted sprints go at start-up.
  const attachments = new AttachmentStore(svc.db, home)
  attachments.prune((id) => !!svc.getItem(id))
  attachments.reextract().catch(() => 0)
  // Before any request: sprints from the previous product, once.
  const legacyImport = legacyDbPath === false ? null
    : await importLegacySprints({ db: svc.db, home, ...(legacyDbPath ? { legacyDbPath } : {}) })
  // Backups of the projects in <home>/backups: on demand, daily (the last 7 kept), and
  // before every restore. After a restore, the restored database is brought up to this schema.
  const backups = new BackupService({ db: svc.db, dbPath, home, reinit: initPointZeroDb, log: (m) => console.info(m) })
  if (o.backupSchedule ?? process.env['POINTZERO_BACKUP'] !== 'off') backups.startSchedule()
  // One model setting (F-2): the model chosen in Settings, read on every call.
  const modelSetting = new ModelSetting(home)
  const ollama = new OllamaClient({ baseUrl: ollamaUrl, model: () => modelSetting.saved() })

  // Web research (research update): the browser never talks to SearXNG; this
  // server does, and only to the configured URL.
  const research = new ResearchService({ home, db: svc.db, defaultUrl: searxngUrl })
  const runner = new ResearchRunner({
    sprints: svc,
    research,
    generate: async (prompt, { schema, label, ...opts }) => schema
      ? (await callModel(ollama, { prompt, schema, ...(label ? { label } : {}), ...opts, timeoutMs: 180_000 })).text
      : (await ollama.generate(prompt, { ...opts, timeoutMs: 180_000 })).text,
    pageDate: (url, signal) => fetchPageDate(url, { signal }),
  })

  const covers = new CoverService({
    home, db: svc.db, getItem: (id) => svc.getItem(id),
    generate: async (prompt) => (await ollama.generate(prompt, { temperature: 0.2, maxTokens: 20, timeoutMs: 60_000 })).text,
  })

  // Copilot's image generation (images/): settings, quota, storage and the provider chosen in Settings.
  const images = new ImageService({ home, db: svc.db, getItem: (id) => svc.getItem(id) })
  // Generated images nobody saved to Media go after a week (images/store.ts).
  images.media.pruneUnsaved()

  // Idea Scout works from PointZero's own sprints: they stand in for the
  // documents and saved research it would otherwise read as evidence.
  // Never client projects (agent-quality F5): one client's facts must not
  // reach another project, and Scout's own drafts are not evidence either,
  // or each run would blend the blends of the last.
  const ideaScout = new IdeaScout({
    loadState: async () => null,
    listDocuments: () => svc.listItems({ limit: 200 })
      .filter((i: any) => scoutMayRead(i))
      .map((i: any) => ({ title: i.title, excerpt: i.shortSummary || i.problemStatement || null, tags: ['sprint'] })),
    listVentureItems: () => (svc.listItems({ limit: 200 }) as any[]).filter((i: any) => i.projectMode !== 'client_discovery'),
    generate: async (prompt) => (await ollama.generate(prompt, { temperature: SCOUT_TEMPERATURE, timeoutMs: 180_000 })).text,
    saveItem: (item) => { svc.upsertItem(item as any) },
    notify: (n) => { console.info(`[PointZero] ${n.title}${n.body ? ` — ${n.body}` : ''}`) },
  })
  if (o.ideaScoutSchedule ?? process.env['IDEA_SCOUT'] !== 'off') ideaScout.start()

  await app.register(async (api) => {
    registerSprintRoutes(api, svc, requireAuth, { scout: () => ideaScout, attachments: (id) => attachments.list(id) })
    registerResearchRoutes(api, { research, runner, sprints: svc }, requireAuth)
    registerPreferenceRoutes(api, { home }, requireAuth)
    // Who a client proposal is from, and its rates (proposalSettings.ts).
    registerProposalSettingsRoutes(api, { home }, requireAuth)
    registerCopilotRoutes(api, copilotAudit, requireAuth)
    // Dictation's speech model: fetched once from huggingface.co, then served from <home>/models/.
    registerSpeechModelRoutes(api, { home, requireAuth })
    // Card cover photos from Unsplash, searched with a short local-model phrase (covers/unsplash.ts).
    registerCoverRoutes(api, covers, requireAuth)
    registerImageRoutes(api, images, requireAuth)
    registerBackupRoutes(api, backups, requireAuth)
    registerOutsideRoutes(api, {
      db: svc.db, home, ollamaUrl, tailnet,
      coversConfigured: () => covers.configured(), images: () => images.settings.view(),
    }, requireAuth)
    registerModelRoutes(api, modelSetting, requireAuth)
    registerAttachmentRoutes(api, attachments, {
      requireAuth, sprintExists: (id) => !!svc.getItem(id), audit: copilotAudit,
      // AT-8: reading a file sends its passages to the model server; say so when that server is not this computer.
      ollamaRemote: !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(new URL(ollamaUrl).hostname),
    })
  }, { prefix: '/api' })

  // PointZero's own origins: this server, and the Vite dev server (:5181)
  // whose proxy forwards the browser's Origin unchanged.
  const allowedOrigins = new Set(
    [port, 5181].flatMap((p) => [`http://localhost:${p}`, `http://127.0.0.1:${p}`, `http://[::1]:${p}`])
      .concat(tailnet ? [`http://${tailnet}:${port}`] : []),
  )
  registerPassthrough(app, '/api/ollama', ollamaUrl, allowedOrigins, (req) => !tailnet || fromThisComputer(req) || pairedDevice(req))

  // ── The app ───────────────────────────────────────────────────────────────
  const indexFile = join(dist, 'pointzero.html')
  const built = existsSync(indexFile)
  if (built) {
    // wildcard: true looks each file up when it is requested. With false, the
    // plugin registers one route per file present at start, and a rebuild
    // while the server runs (new hashed names) answers the app's own scripts
    // with 404: a blank page. Unknown paths fall through to the handler below.
    await app.register(fastifyStatic, { root: dist, prefix: '/', index: false, wildcard: true })
  }
  const page = (): string => readFileSync(indexFile, 'utf8')
  // `/` is a directory to the static plugin (403 without an index), so it
  // gets the app explicitly.
  if (built) app.get('/', async (_req, reply) => reply.type('text/html').send(page()))

  app.setNotFoundHandler((req, reply) => {
    const path = req.url.split('?')[0] ?? '/'
    if (path.startsWith('/api/')) return reply.code(404).send({ error: 'not found' })
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply.code(404).send({ error: 'not found' })
    if (!built) {
      return reply.code(503).type('text/html').send(
        '<!doctype html><meta charset="utf-8"><title>PointZero is not built</title>'
        + '<body style="font-family:sans-serif;max-width:40rem;margin:4rem auto;line-height:1.6">'
        + '<h1>PointZero is not built yet</h1><p>From the project root, run:</p>'
        + '<pre style="font-family:sans-serif;background:#F3F2F4;padding:1rem">npm run build:pointzero</pre><p>Then reload this page.</p>',
      )
    }
    // Every path gets the app, so the client can render its own not-found
    // page; only real PointZero routes get a 200.
    return reply.code(isAppRoute(path) ? 200 : 404).type('text/html').send(page())
  })

  app.addHook('onClose', async () => { ideaScout.stop(); backups.stopSchedule(); await backups.idle(); svc.close() })

  return { app, port, token, legacyImport, research, tailnet, pairingCode }
}

// Run directly: `tsx src/pointzero/server.ts`
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { app, port, legacyImport, research, tailnet, pairingCode } = await createPointZeroServer()
  if (legacyImport?.state === 'imported') {
    console.info(`[PointZero] imported ${legacyImport.imported} project(s) from ${legacyImport.source}; backup at ${legacyImport.backup}`)
  }
  if (legacyImport?.kitsPickedUp) {
    console.info(`[PointZero] picked up ${legacyImport.kitsPickedUp} Launch Kit(s) saved since the import`)
  }
  // Loopback only, unless Tailscale access was asked for: then only the Tailscale address.
  await app.listen({ port, host: tailnet ?? '127.0.0.1' })
  // Startup health check (RS-4): logged, and kept for /api/research/health. Not awaited:
  // the app works without web research.
  research.checkHealth().then((h) => console.info(`[PointZero] web research: ${h.ok ? 'ready' : 'unavailable'}${h.message ? ` — ${h.message}` : ''}`))
  if (tailnet) {
    console.info(`[PointZero] Tailscale only: http://${tailnet}:${port}`)
    console.info(`[PointZero] pair a device by opening, once: http://${tailnet}:${port}/?pair=${pairingCode}`)
  } else {
    console.info(`[PointZero] http://localhost:${port}`)
  }
  const stop = () => { app.close().finally(() => process.exit(0)) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
