import Fastify, { FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOrCreateConfig, saveActualPort, CONFIG_DIR } from './config.js'
import { uiMode, portConflictMessage, portToBind, isPinnedPortConflict } from './ui/uiConfig.js'
import { FlowTradeModule } from './flow-trade/index.js'
import { verifyAuthHeader } from './auth.js'
import { buildRegistry, ToolRegistry } from './tools/registry.js'
import { JobQueue } from './queue/jobQueue.js'
import { JobStore } from './queue/jobStore.js'
import { EventLog } from './logging/eventLog.js'
import { ServerManager } from './mcp/serverManager.js'
import { WorkspaceRoots } from './workspace/workspaceRoots.js'
import type { Job, JobEvent, ErrorCode } from './types.js'
import { NotificationService } from './notifications/notificationService.js'
import { registerNotificationRoutes } from './notifications/routes.js'
import { TaskService } from './flowtask/taskService.js'
import { TaskScheduler } from './flowtask/taskScheduler.js'
import { registerFlowTaskRoutes } from './flowtask/routes.js'
import { MemoryService } from './flow-memory/memoryService.js'
import { registerFlowMemoryRoutes } from './flow-memory/routes.js'
import { createBuildService, registerFlowCodeBuild } from './flow-code-build/service.js'
import { VentureIntelService } from './venture-intel/intelService.js'
import { registerVentureIntelRoutes } from './venture-intel/routes.js'
import { LearningGraphService } from './learning-graph/graphService.js'
import { registerLearningGraphRoutes } from './learning-graph/routes.js'
import { createFlowOs } from './core/bootstrap.js'
import { createPoschiClient, PoschiError } from './integrations/poschi/client.js'
import { PoschiConfigError } from './integrations/poschi/config.js'
import { registerCoreRoutes } from './core/routes.js'
import { autoFile } from './integrations/poschi/reports/autoFile.js'
import { maySendCopy, sendReportCopy, AUTO_SEND_ACTOR } from './integrations/poschi/reports/autoSend.js'
import { loadDeliveryConfig } from './integrations/poschi/reports/driveDestination.js'
import { DurableScheduler } from './producers/schedule.js'
import { runFeedPull, scheduledPullEnabled } from './integrations/poschi/errors/runFeedPull.js'
import { ProducerService } from './producers/producerService.js'
import { ResearchService } from './producers/research.js'
import { SearxngClient } from './producers/searxng.js'
import { fetchArticle, isAllowedSource, judgeArticle } from './producers/extract.js'
import { buildResearchPlan } from './producers/researchGoals.js'
import { MediaService } from './media/mediaService.js'
import { registerMediaRoutes } from './media/routes.js'
import { WorkflowService } from './workflows/workflowService.js'
import { WorkflowScheduler } from './workflows/workflowScheduler.js'
import { WorkflowExecutor } from './workflows/workflowExecutor.js'
import { registerWorkflowRoutes } from './workflows/routes.js'
import { SYSTEM_WORKFLOWS } from './workflows/systemWorkflows.js'
import { ollamaClient } from './ai/ollamaClient.js'
import { OllamaWatchdog } from './ai/ollamaWatchdog.js'
import { IdeaScout } from './venture-flow/ideaScout.js'
import { getEnv } from './envConfig.js'
import { VentureFlowService } from './venture-flow/ventureFlowService.js'
import { registerVentureFlowRoutes } from './venture-flow/routes.js'
import { registerFlowAcademyRoutes } from './flow-academy/routes.js'
import { KnowledgeService } from './knowledge/knowledgeService.js'
import { registerKnowledgeRoutes } from './knowledge/routes.js'
import { createGoogleDriveAdapter } from './adapters/googleDriveOAuthAdapter.js'
import { createGmailAdapter } from './adapters/gmailAdapter.js'
import { registerGoogleOAuthRoutes } from './adapters/googleOAuthRoutes.js'
import { GlobeService } from './globe/service.js'
import { registerGlobeRoutes } from './globe/routes.js'
import { connectionStatuses, resetConnectionStatusCache } from './core/connectionStatus.js'
import { registerGmailImapRoutes } from './integrations/gmailImapRoutes.js'
import { LiveSkyService } from './live-sky/service.js'
import { registerLiveSkyRoutes } from './live-sky/routes.js'
import { registerBackupRoutes } from './backup/routes.js'
import { startBackupSchedule } from './backup/schedule.js'
import { AIRPORT_COORDS } from './live-sky/airportCoords.js'
import { openFlowReportStore } from './flow-reports/store.js'
import { AnalysisJobManager } from './flow-reports/jobManager.js'
import { registerFlowReportRoutes } from './flow-reports/routes.js'
import { openDataFlowStore } from './data-flow/store.js'
import { registerDataFlowRoutes } from './data-flow/routes.js'

// The daemon lives at <repo>/daemon/src/server.ts, so the built app is two
// directories up.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

export interface ServerOptions {
  token: string
  workspaceRootsPath?: string
  defaultRoots: string[]
  commandAllowlist: string[]
  screenshotsDir: string
  documentsDir: string
  configDir: string
  dbPath: string
  memoryDbPath: string
  mcpRegistryPath?: string
}

export async function buildServer(opts: ServerOptions): Promise<FastifyInstance> {
  // bodyLimit raised to 50 MB so that base64-encoded source images (sent as
  // DataURLs in the generate-video payload) don't hit Fastify's 1 MB default
  // and cause an ECONNRESET that manifests as "Failed to fetch" in the browser.
  const app = Fastify({ logger: false, bodyLimit: 50 * 1024 * 1024 })

  // Allow cross-origin from the dev server (Vite, port varies) and any other
  // local origin. The daemon is bound to 127.0.0.1 and gates everything except
  // /health behind a bearer token, so reflecting origin is safe.
  await app.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['authorization', 'content-type'],
    exposedHeaders: ['X-Query-Time'],
  })

  const workspaceRoots = new WorkspaceRoots({
    filePath: opts.workspaceRootsPath ?? '',
    defaults: opts.defaultRoots,
  })

  const mcpManager = new ServerManager(opts.mcpRegistryPath)
  // Sync eagerly but don't block server startup — Docker may be slow
  mcpManager.sync().catch((err) => {
    console.warn('docker-mcp initial sync failed:', err?.message ?? err)
  })

  // ── Notifications (created first so it can be passed to other services) ───
  const notifSvc = new NotificationService(opts.dbPath)

  // ── Media gateway ──────────────────────────────────────────────────────────
  const mediaSvc = new MediaService(opts.dbPath, notifSvc)
  const gdriveAdapt = createGoogleDriveAdapter(opts.configDir)

  // Lazy reference — flowTrade is instantiated below; the watchlist facade
  // captures it by closure so the registry can call it once it's ready.
  let _flowTrade: import('./flow-trade/index.js').FlowTradeModule | null = null
  const registry: ToolRegistry = buildRegistry({
    getAllowedRoots: () => workspaceRoots.list(),
    commandAllowlist: opts.commandAllowlist,
    screenshotsDir: opts.screenshotsDir,
    documentsDir: opts.documentsDir,
    configDir: opts.configDir,
    memoryDbPath: opts.memoryDbPath,
    mcpManager,
    mediaService: mediaSvc,
    watchlist: {
      add:    (sym) => _flowTrade!.watchlistAdd(sym),
      remove: (sym) => _flowTrade!.watchlistRemove(sym),
      list:   ()    => _flowTrade!.watchlistList(),
    },
  })
  const queue = new JobQueue({ concurrency: 4 })
  const store = new JobStore(opts.dbPath)
  const eventLog = new EventLog()
  const cancellers = new Map<string, AbortController>()

  // Hook into EventLog to emit notifications on job completion/failure.
  // EventLog.emit is the single outbound path for all job state changes.
  const _origEmit = eventLog.emit.bind(eventLog)
  eventLog.emit = (event: any) => {
    _origEmit(event)
    if (event.type === 'done') {
      notifSvc.emit({
        eventType: 'task_completed',
        severity: 'success',
        title: `Task completed`,
        sourceLabel: 'Scheduler',
        sourceType: 'scheduler',
        sourceId: event.jobId ?? undefined,
        deepLink: event.jobId ? `/tasks/${event.jobId}` : undefined,
      }).catch(() => {})
    } else if (event.type === 'failed') {
      notifSvc.emit({
        eventType: 'task_failed',
        severity: 'warning',
        title: `Task failed`,
        sourceLabel: 'Scheduler',
        sourceType: 'scheduler',
        sourceId: event.jobId ?? undefined,
        body: event.error?.message ?? event.error ?? undefined,
        deepLink: event.jobId ? `/tasks/${event.jobId}` : undefined,
      }).catch(() => {})
    }
  }

  const flowTrade = new FlowTradeModule(join(CONFIG_DIR, 'flow-trade.db'))
  _flowTrade = flowTrade
  // Daily 4:05 pm ET recap (and any future flow-trade alerts) land in the
  // in-app notification center.
  flowTrade.setNotifier((n) => { notifSvc.emit(n).catch(() => {}) })
  flowTrade.start().catch((err) => {
    console.warn('flow-trade init:', err?.message ?? err)
  })

  // (Temporal position monitor removed — caused browser freeze via webpack/Rust
  //  NAPI CPU spike. Research now runs as a plain async background task.)

  function requireAuth(req: any, reply: any): boolean {
    if (!verifyAuthHeader(req.headers.authorization, opts.token)) {
      reply.code(401).send({ error: 'unauthorized' })
      return false
    }
    return true
  }

  flowTrade.registerRoutes(app, requireAuth)

  registerBackupRoutes(app, requireAuth)
  registerNotificationRoutes(app, notifSvc, requireAuth)

  // ── FlowTask ──────────────────────────────────────────────────────────────
  const flowTaskSvc = new TaskService(opts.dbPath)
  const flowTaskScheduler = new TaskScheduler(flowTaskSvc, notifSvc)
  flowTaskScheduler.start()
  registerFlowTaskRoutes(app, flowTaskSvc, requireAuth)

  // ── FlowAI permissioned memory ────────────────────────────────────────────
  // Durable user memory sits in its own database, apart from job state, so
  // "delete all my memory" can never take scheduler or workflow rows with it.
  const flowMemorySvc = new MemoryService(join(CONFIG_DIR, 'flow-memory.db'))
  registerFlowMemoryRoutes(app, flowMemorySvc, requireAuth)

  // ── Venture Flow intelligence loop ────────────────────────────────────────
  const ventureIntelSvc = new VentureIntelService(join(CONFIG_DIR, 'venture-intel.db'))
  registerVentureIntelRoutes(app, ventureIntelSvc, requireAuth)

  // ── Persistent learning graph ─────────────────────────────────────────────
  const learningGraphSvc = new LearningGraphService(join(CONFIG_DIR, 'learning-graph.db'))
  registerLearningGraphRoutes(app, learningGraphSvc, requireAuth)

  // ── Workflows ─────────────────────────────────────────────────────────────
  const workflowSvc = new WorkflowService(opts.dbPath)
  // Seed before starting scheduler so first tick sees correct nextRunAt values
  for (const wf of SYSTEM_WORKFLOWS) {
    try { workflowSvc.upsertSystemWorkflow(wf) }
    catch (err: any) { console.warn(`Failed to seed workflow ${wf.id}:`, err?.message ?? err) }
  }
  const workflowScheduler = new WorkflowScheduler(workflowSvc, notifSvc)
  workflowScheduler.start()
  // Executor consumes the 'pending' runs the scheduler creates: claims them
  // atomically, executes steps (ai via the daemon LLM bridge, notify via
  // NotificationService, daemon-native tools via the registry) and records
  // per-step results in workflow_step_runs.
  const workflowExecutor = new WorkflowExecutor(workflowSvc, notifSvc, {
    ollama: ollamaClient,
    registry,
  })
  workflowExecutor.start()
  registerWorkflowRoutes(app, workflowSvc, requireAuth, notifSvc)

  // ── AI bridge (daemon-side Ollama, cross-app platform spec §2.1) ──────────
  app.post('/ai/generate', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (typeof body?.prompt !== 'string' || !body.prompt.trim()) {
      return reply.code(400).send({ error: 'prompt (non-empty string) is required' })
    }
    try {
      const result = await ollamaClient.generate(body.prompt, {
        model: typeof body.model === 'string' && body.model.trim() ? body.model.trim() : undefined,
      })
      return { text: result.text, model: result.model, ms: result.ms }
    } catch (err: any) {
      return reply.code(502).send({ error: err?.message ?? 'Ollama request failed' })
    }
  })

  app.get('/ai/health', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return ollamaClient.probe()
  })

  registerMediaRoutes(app, mediaSvc, requireAuth)
  registerGoogleOAuthRoutes(app, gdriveAdapt, () => (app.server.address() as any)?.port ?? 0, requireAuth)

  // GET /daemon/info — public, no auth, returns port + version for renderer
  app.get('/daemon/info', async (_req, reply) => {
    return reply.send({
      port: (app.server.address() as any)?.port ?? 0,
      version: process.env['npm_package_version'] ?? '1.0.0',
    })
  })

  // ── Venture Flow ──────────────────────────────────────────────────────────
  const ventureFlowSvc = new VentureFlowService(opts.dbPath)
  registerVentureFlowRoutes(app, ventureFlowSvc, requireAuth)

  // ── Flow Academy ──────────────────────────────────────────────────────────
  // No service and no table: courses live in the browser, so the one route
  // here renders a lesson posted to it and stores nothing.
  registerFlowAcademyRoutes(app, requireAuth)

  // ── Knowledge (documents + folders — SQLite persistence Phase 1) ──────────
  // Own DB file like flow-trade; rolling backups land in CONFIG_DIR/backups.
  const knowledgeSvc = new KnowledgeService(join(CONFIG_DIR, 'knowledge.db'), {
    backupsDir: join(CONFIG_DIR, 'backups'),
  })
  knowledgeSvc.startBackups()
  registerKnowledgeRoutes(app, knowledgeSvc, requireAuth)

  // ── Globe (My Places, Saved Routes, Price Watches) ────────────────────────
  const globeSvc = new GlobeService(opts.dbPath)
  registerGlobeRoutes(app, globeSvc, requireAuth)

  // ── Live Sky Traffic ───────────────────────────────────────────────────────
  const liveSkyService = new LiveSkyService(opts.dbPath, AIRPORT_COORDS)
  registerLiveSkyRoutes(app, liveSkyService, globeSvc, requireAuth)

  // ── Flow Reports ──────────────────────────────────────────────────────────
  // Own DB file, like knowledge and flow-trade. It holds a chosen repository
  // path per project, which is the one piece of local filesystem knowledge in
  // this daemon that no endpoint returns.
  const flowReportStore = openFlowReportStore(join(CONFIG_DIR, 'flow-reports.db'))
  const flowReportManager = new AnalysisJobManager(flowReportStore)
  registerFlowReportRoutes(app, flowReportStore, flowReportManager, requireAuth)

  // Data Flow projects — a saved dataset plus the charts made from it. Its own
  // DB file, and the only daemon feature that never touches the filesystem: the
  // browser reads the spreadsheet and posts the rows here.
  const dataFlowStore = openDataFlowStore(join(CONFIG_DIR, 'data-flow.db'))
  registerDataFlowRoutes(app, dataFlowStore, requireAuth)

  // ── Gmail IMAP / SMTP (App Password) ──────────────────────────────────────
  registerGmailImapRoutes(app, opts.configDir, requireAuth)

  app.get('/health', async () => ({ ok: true, version: '0.0.1' }))

  app.get('/tools', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const native = registry.list()
    const dockerTools = mcpManager.listServers()
      .filter((s) => s.status === 'connected')
      .flatMap((s) => s.tools.map((t) => ({
        id: `docker_mcp::${s.config.id}::${t.name}`,
        displayName: `${t.name} (${s.config.name})`,
        description: t.description ?? '',
        risk: 'write' as const,
        group: 'docker_mcp' as const,
        paramsSchema: t.inputSchema ?? null,
      })))
    return { tools: [...native, ...dockerTools] }
  })

  // ── What is actually connected ─────────────────────────────────────────────
  //
  // Asked, not remembered. The app used to keep this in the browser, so a new
  // port or a cleared site cache reset every card to "disconnected" while the
  // credentials sat here untouched — and the only response available was to
  // reconnect, which rewrote the string that had just been discarded.
  //
  // Three of the four states matter as much as `connected`. `unconfigured` is
  // not a fault. `unknown` means the check could not run — which is what the
  // Google TLS failure was, and reporting it as "disconnected" sent the user to
  // reconnect an account that had never stopped working.
  //
  // `?fresh=1` drops the cached checks first. Saving a new credential and then
  // reading a verdict computed from the old one is the same lie in miniature —
  // the caches exist so that opening the page does not spend a token refresh
  // per render, not so that a rotation takes half a minute to show up.
  app.get<{ Querystring: { fresh?: string } }>('/os/connections/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    if (req.query?.fresh) resetConnectionStatusCache()
    return connectionStatuses({
      configDir: opts.configDir,
      dockerServers: () => mcpManager.listServers(),
    })
  })

  app.get('/docker-mcp/servers', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { servers: mcpManager.listServers() }
  })

  app.post('/docker-mcp/sync', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    try {
      await mcpManager.sync()
      return { servers: mcpManager.listServers() }
    } catch (err: any) {
      reply.code(500)
      return { error: err?.message ?? String(err) }
    }
  })

  app.post('/docker-mcp/servers', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    if (!body?.id || !body?.name) {
      reply.code(400)
      return { error: 'id and name are required' }
    }
    // Remote servers need a url; Docker image servers need an image
    if (!body.image && !body.url) {
      reply.code(400)
      return { error: 'either image (Docker) or url (remote HTTP) is required' }
    }
    try {
      await mcpManager.addServer({
        id: body.id,
        name: body.name,
        image: body.image ?? '',
        enabled: body.enabled ?? true,
        url: body.url,
        transport: body.transport,
        args: body.args,
        env: body.env,
      })
      return { servers: mcpManager.listServers() }
    } catch (err: any) {
      reply.code(400)
      return { error: err?.message ?? String(err) }
    }
  })

  app.post('/docker-mcp/import-from-desktop', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as any
    const profileId = body?.profileId ?? 'flowagent'
    try {
      const { added, updated } = await mcpManager.importFromDockerDesktop(profileId)
      return { servers: mcpManager.listServers(), added, updated }
    } catch (err: any) {
      reply.code(500)
      return { error: err?.message ?? String(err) }
    }
  })

  app.patch('/docker-mcp/servers/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const body = req.body as any
    try {
      await mcpManager.patchServer(id, body)
      return { servers: mcpManager.listServers() }
    } catch (err: any) {
      reply.code(400)
      return { error: err?.message ?? String(err) }
    }
  })

  app.delete('/docker-mcp/servers/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    try {
      await mcpManager.removeServer(id)
      return { servers: mcpManager.listServers() }
    } catch (err: any) {
      reply.code(400)
      return { error: err?.message ?? String(err) }
    }
  })

  app.get('/workspace-roots', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { roots: workspaceRoots.list() }
  })

  app.post('/workspace-roots', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as { path?: string }
    if (!body?.path || typeof body.path !== 'string') {
      reply.code(400)
      return { error: 'path required' }
    }
    await workspaceRoots.add(body.path)
    return { roots: workspaceRoots.list() }
  })

  app.delete('/workspace-roots', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as { path?: string }
    if (!body?.path || typeof body.path !== 'string') {
      reply.code(400)
      return { error: 'path required' }
    }
    await workspaceRoots.remove(body.path)
    return { roots: workspaceRoots.list() }
  })

  app.post('/jobs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = req.body as { toolId?: string; params?: unknown }
    if (!body?.toolId) {
      reply.code(400)
      return { error: 'toolId required' }
    }
    const isDockerMcpTool = body.toolId.startsWith('docker_mcp::')
    const known = isDockerMcpTool || registry.list().find((t) => t.id === body.toolId)
    if (!known) {
      reply.code(400)
      return { error: `unknown tool: ${body.toolId}` }
    }

    const jobId = randomBytes(8).toString('hex')
    const toolId = body.toolId
    const params = body.params
    const job: Job = {
      id: jobId, toolId, params,
      status: 'queued', createdAt: new Date().toISOString(),
    }
    store.insert(job)
    eventLog.emit({ type: 'queued', jobId })

    const ctrl = new AbortController()
    cancellers.set(jobId, ctrl)

    queue.submit(async () => {
      store.updateStatus(jobId, 'running', { startedAt: new Date().toISOString() })
      eventLog.emit({ type: 'running', jobId })
      try {
        const result = await registry.run(toolId, params, {
          jobId,
          emit: (e: JobEvent) => eventLog.emit(e),
          signal: ctrl.signal,
        })
        store.complete(jobId, result)
        eventLog.emit({ type: 'done', jobId, result })
      } catch (err: any) {
        const msg = err?.message ?? String(err)
        const codeMatch = msg.match(/^(\w+):/)
        const code = (codeMatch?.[1] as ErrorCode) ?? 'adapter_failure'
        const error = { code, message: msg }
        store.fail(jobId, error)
        eventLog.emit({ type: 'failed', jobId, error })
      } finally {
        cancellers.delete(jobId)
      }
    }).catch(() => { /* errors already captured to event log */ })

    return { jobId }
  })

  app.post('/jobs/:id/cancel', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id
    const ctrl = cancellers.get(id)
    if (!ctrl) {
      reply.code(404)
      return { error: 'job not found or already finished' }
    }
    ctrl.abort()
    store.cancel(id)
    eventLog.emit({ type: 'cancelled', jobId: id })
    return { ok: true }
  })

  app.get('/jobs/:id', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const id = (req.params as any).id

    // reply.raw.writeHead() bypasses Fastify's reply pipeline, so @fastify/cors
    // never fires for SSE responses. Manually reflect the Origin header here —
    // safe because the daemon is bound to 127.0.0.1 and gated by bearer auth.
    const origin = (req.headers.origin as string | undefined) ?? '*'
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
    })

    const send = (event: JobEvent) => {
      reply.raw.write(`data: ${JSON.stringify(event)}\n\n`)
    }

    const unsub = eventLog.subscribe(id, send)
    req.raw.on('close', () => { unsub() })
    await new Promise<void>(() => {})
  })

  // ── /system/* — health, control, and shutdown endpoints ──────────────────────

  app.get('/system/health', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const recentErrors = 0 // in-memory only for v1
    return {
      status:           recentErrors > 0 ? 'degraded' : 'online',
      version:          '0.0.1',
      uptimeSec:        Math.floor(process.uptime()),
      lastHeartbeatAt:  Date.now(),
      scheduler:        { status: queue.isPaused ? 'paused' : 'running', queueDepth: queue.pendingCount },
      execution:        { status: 'online', activeRuns: queue.activeCount, paused: queue.isPaused },
      database:         { status: 'online', engine: 'sqlite' },
      recentErrors,
    }
  })

  app.get('/system/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return {
      status:     queue.isPaused ? 'paused' : 'online',
      uptimeSec:  Math.floor(process.uptime()),
      activeRuns: queue.activeCount,
      queueDepth: queue.pendingCount,
    }
  })

  app.post('/system/pause-scheduler', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    queue.pause()
    flowTrade.pause()
    return { ok: true, paused: true }
  })

  app.post('/system/resume-scheduler', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    queue.resume()
    flowTrade.resume()
    return { ok: true, paused: false }
  })

  app.get('/system/logs', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { logs: eventLog.listAll(100) }
  })

  app.post('/system/shutdown', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    reply.send({ ok: true })
    setTimeout(() => process.exit(0), 500)
  })

  // ── Ollama Docker helpers ─────────────────────────────────────────────────
  // These are narrow, targeted helpers — they only control the single `ollama`
  // container and do not expose arbitrary Docker access.

  function spawnDockerCmd(args: string[]): Promise<{ ok: boolean; stderr: string }> {
    return new Promise((resolve) => {
      const { spawn } = require('node:child_process') as typeof import('node:child_process')
      let stderr = ''
      const child = spawn('docker', args, { shell: false, windowsHide: true })
      child.stderr?.on('data', (d: Buffer) => { stderr += d.toString('utf8') })
      child.on('error', () => resolve({ ok: false, stderr }))
      child.on('close', (code: number | null) => resolve({ ok: code === 0, stderr }))
    })
  }

  // Start the Ollama container if it's stopped (idempotent — safe to call if running).
  app.post('/system/ollama/start', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const result = await spawnDockerCmd(['start', 'ollama'])
    if (!result.ok) {
      reply.code(500)
      return { error: result.stderr || 'docker start ollama failed' }
    }
    return { ok: true }
  })

  // Set Docker restart policy to always so the container auto-starts with Docker.
  // Only needs to be called once — persists in Docker's container config.
  app.post('/system/ollama/enable-autorestart', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const result = await spawnDockerCmd(['update', '--restart=always', 'ollama'])
    if (!result.ok) {
      reply.code(500)
      return { error: result.stderr || 'docker update failed' }
    }
    return { ok: true }
  })

  // ── Ollama wedge watchdog ─────────────────────────────────────────────────
  // Docker's restart policy covers container-DOWN; this covers the wedged
  // runner (API healthy, every generation hangs forever — seen live
  // 2026-07-19). Probes real inference every 8 min; two consecutive failures
  // with a healthy control plane → docker restart ollama + a notification.
  // Disable with OLLAMA_WATCHDOG=off in env.json.
  const ollamaWatchdog = new OllamaWatchdog({
    probeControl: async () => (await ollamaClient.probe()).ok,
    probeInference: async () => {
      try {
        await ollamaClient.generate('Reply with exactly: OK', { temperature: 0, timeoutMs: 60_000 })
        return true
      } catch { return false }
    },
    restart: async () => (await spawnDockerCmd(['restart', 'ollama'])).ok,
    notify: (n) => { notifSvc.emit(n).catch(() => {}) },
  })
  getEnv('OLLAMA_WATCHDOG')
    .then((v) => { if (v !== 'off') ollamaWatchdog.start() })
    .catch(() => ollamaWatchdog.start())

  // ── Idea Scout — cross-app agent: research in, venture drafts out ─────────
  // Mines the synced knowledge state (topics/searches/saves/memory), the
  // knowledge.db documents, and radar signals passed by the frontend, then
  // proposes CITED venture drafts via the LLM bridge. Weekly + on demand.
  // Disable the schedule with IDEA_SCOUT=off (manual trigger still works).
  const ideaScout = new IdeaScout({
    loadState: async () => {
      try {
        const { readFile } = await import('node:fs/promises')
        const raw = JSON.parse(await readFile(join(CONFIG_DIR, 'state.json'), 'utf8'))
        return raw?.state ?? raw
      } catch { return null }
    },
    listDocuments: () => knowledgeSvc.listDocuments({ light: true }) as any[],
    listVentureItems: () => ventureFlowSvc.listItems({ limit: 200 }) as any[],
    generate: async (prompt) =>
      (await ollamaClient.generate(prompt, { temperature: 0.7, timeoutMs: 180_000 })).text,
    saveItem: (item) => { ventureFlowSvc.upsertItem(item as any) },
    notify: (n) => { notifSvc.emit(n).catch(() => {}) },
  })
  // ── The ingest loop ───────────────────────────────────────────────────────
  // Everything above this line could learn but was never asked to. The
  // producer reads what the daemon already holds and writes it through the
  // same guarded entrances a human action uses; the scheduler makes both it
  // and Idea Scout run on a clock that survives a restart.
  /** The user's own searches. A query repeated is a need the answer did not
   *  meet the first time — observed, not reported. */
  const recentSearches = () => {
    try {
      const raw = JSON.parse(readFileSync(join(CONFIG_DIR, 'state.json'), 'utf8'))
      const st = raw?.state ?? raw ?? {}
      const searches = st.searches && typeof st.searches === 'object' ? st.searches : {}
      return Object.entries(searches as Record<string, any>)
        .map(([query, d]) => ({ query, count: Number(d?.count ?? 1), lastAt: d?.lastAt }))
    } catch { return [] }
  }

  const producers = new ProducerService(join(CONFIG_DIR, 'producers.db'), {
    listDocuments:    () => knowledgeSvc.listDocuments({ light: true }) as any[],
    listVentureItems: () => ventureFlowSvc.listItems({ limit: 500 }) as any[],
    listScorecard:    () => flowTrade.getScorecardEntries() as any[],
    listSearches:     recentSearches,
    learn:  (input) => learningGraphSvc.learn(input),
    ingest: (input) => ventureIntelSvc.ingest(input),
    // suggest() throws on a memory that fails its own floor (too few samples,
    // muted category). That is the gate doing its job, so it is logged and
    // skipped rather than failing the run.
    suggestMemory: (input) => {
      try { return flowMemorySvc.suggest(input) }
      catch (e: any) { console.log(`[producers] memory declined: ${e?.message ?? e}`); return null }
    },
  })

  // Research — the only job that brings in material FlowAgent did not already
  // have. Everything else re-reads the user's own library.
  const searxUrl = (await getEnv('SEARXNG_URL').catch(() => null)) || 'http://127.0.0.1:8888'
  const searx = new SearxngClient(searxUrl)

  // Flow Code › Build. Registered here rather than with the other route modules
  // above because it wants the same SearXNG instance, and that is only resolved
  // at this point. Any run the daemon was in the middle of when it last stopped
  // is picked up in the background — a build survives a restart or it is not
  // resumable in any sense the user would recognise.
  const flowCodeBuild = createBuildService({ configDir: CONFIG_DIR, searx })
  registerFlowCodeBuild(app, flowCodeBuild, requireAuth)
  app.addHook('onClose', async () => { flowCodeBuild.close() })
  void flowCodeBuild.resumeInterrupted()
    .then((n) => { if (n > 0) console.log(`[flow-code-build] resumed ${n} interrupted run(s)`) })
    .catch((e) => console.warn('[flow-code-build] resume failed:', e?.message ?? e))

  /** Followed topics from the synced state blob — the same source Idea Scout
   *  reads. FlowAgent researches the user's declared interests; it does not
   *  pick its own subjects. Read fresh each run so following a new topic takes
   *  effect without a restart. */
  const followedTopics = (): string[] => {
    try {
      const raw = JSON.parse(readFileSync(join(CONFIG_DIR, 'state.json'), 'utf8'))
      const st = raw?.state ?? raw ?? {}
      // userTopics is an object keyed by topic id, not an array. Reading it
      // with Array.isArray silently yields nothing, which is exactly how the
      // research job reported "no followed topics" against 22 of them.
      const raw_topics = st.userTopics
      const topics: any[] = Array.isArray(raw_topics)
        ? raw_topics
        : (raw_topics && typeof raw_topics === 'object' ? Object.values(raw_topics) : [])
      return topics
        .filter((t) => t?.followed !== false)
        .map((t) => String(t?.query ?? t?.name ?? t?.slug ?? '').trim())
        .filter(Boolean)
    } catch { return [] }
  }

  const research = new ResearchService(join(CONFIG_DIR, 'research.db'), {
    // Built fresh each run from live numbers, so the reading list follows the
    // gap rather than a list written once at boot.
    listPlan: () => buildResearchPlan({
      scorecard: flowTrade.getScorecardEntries() as any[],
      ventureItems: ventureFlowSvc.listItems({ limit: 500 }) as any[],
      // The library is a research target in its own right, not just the
      // already-seen list: subjects it holds thinly, or has not added to in
      // weeks, are gaps the same way a losing strategy is.
      documents: knowledgeSvc.listDocuments({ light: true }) as any[],
      topics: followedTopics(),
    }),
    listDocuments: () => knowledgeSvc.listDocuments({ light: true }) as any[],
    ensureFolder: (name) => {
      const found = knowledgeSvc.listFolders().find((f) => f.name === name)
      if (found) return found.id
      const id = `folder_flowagent_research`
      knowledgeSvc.upsertFolder({ id, name })
      return id
    },
    saveDocument: (doc) => { knowledgeSvc.upsertDocument(doc as any) },
    // English results only. Filtering at the source is cheaper than fetching a
    // page to discover it is in Chinese, though the body is checked too —
    // search language hints are advisory.
    search: (q) => searx.search(q, { language: 'en' }),
    // Fetches and extracts locally. Anonymous Jina Reader is refused from
    // this network, and local-first is the point — set JINA_API_KEY only if
    // you want their extraction instead.
    reportPain: (input) => {
      try { return ventureIntelSvc.ingest(input as any) }
      catch (e: any) { console.log(`[research] pain signal declined: ${e?.message ?? e}`); return null }
    },
    readArticle: async (url) => fetchArticle(url, {
      jinaKey: (await getEnv('JINA_API_KEY').catch(() => null)) || undefined,
    }),
  })

  // ── FlowAgent OS runtime ──────────────────────────────────────────────────
  // Additive: it owns its own database and its own /os/* routes, and no
  // existing module routes through it, so everything that worked before still
  // works unchanged. Placed after the search client and the domain services
  // exist, because the capabilities reach them.
  // The user's own Poschi backend, when one is configured. A broken config is
  // logged and treated as absent rather than thrown: a typo in poschi.json must
  // not stop the whole daemon booting, and `not_configured` already reads
  // correctly in Agent Watch.
  let poschi = null
  try {
    poschi = createPoschiClient({
      // Every read of business data lands in the event log. A connector that
      // can reach provider and booking records must never do so invisibly,
      // and the entry carries what was asked for and what came back — never
      // the credential, and never the rows.
      onRead: (e) => {
        console.log(
          `[poschi] ${e.ok ? 'read' : 'FAILED'} ${e.resource} ${e.path} `
          + `${e.ok ? `${e.records ?? '?'} record(s), ${e.redactedValues} value(s) redacted` : e.errorCode} `
          + `(${e.durationMs}ms)`,
        )
      },
    })
    if (poschi) console.log(`[poschi] connected config with ${poschi.resources().length} resource(s)`)
  } catch (e: any) {
    console.log(`[poschi] ignoring poschi.json: ${e instanceof PoschiConfigError ? e.message : String(e?.message ?? e)}`)
  }

  const flowOs = createFlowOs(CONFIG_DIR, {
    searxngUrl: searxUrl,
    poschi,
    agentDeps: {
      search: async (q) => {
        const r = await searx.search(q, { language: 'en' })
        return {
          results: r.results,
          unresponsive: r.unresponsive,
          allEnginesFailed: r.allEnginesFailed,
          // Carried through deliberately: it is the only positive evidence that
          // a search ran at all, and dropping it here left the agent unable to
          // tell a silent engine from an empty web.
          enginesAnswered: r.enginesAnswered,
        }
      },
      readArticle: (url) => fetchArticle(url),
      isAllowedSource: (url) => isAllowedSource(url),
      judgeArticle: (a, subject) => judgeArticle(a as any, subject),
      // Read-only, and absent entirely when Poschi is not configured — so an
      // agent asked about providers reports a missing connection rather than
      // reasoning from nothing.
      ...(poschi ? {
        readPoschi: (resource: string, params?: Record<string, string | number>) =>
          poschi!.read(resource, params),
        poschiResources: () => poschi!.resources(),
      } : {}),
      listDocuments: () => knowledgeSvc.listDocuments({ light: true }) as any[],
      listVentureItems: () => ventureFlowSvc.listItems({ limit: 200 }) as any[],
      // The mailbox, read-only and metadata-only.
      //
      // `searchThreads` is the only Gmail verb passed to any agent. The adapter
      // beside it has sendEmail and draftEmail, and neither is here — the same
      // enforcement-by-omission the trading surface uses. The approval gate on
      // the tool governs whether a read happens; this governs what a read could
      // possibly be.
      searchMailbox: (params) => createGmailAdapter(opts.configDir).searchThreads(params) as any,
      // Opening a message is a separate verb from listing what matched, so a
      // build can have the list without the bodies. Both are reads; neither has
      // a write counterpart anywhere in these deps.
      readMailText: (params) => createGmailAdapter(opts.configDir).readThreadText(params),
      // The local model, on this machine. A summary of the user's mail must not
      // leave it, so this is deliberately Ollama and not a hosted API — and
      // when no model is reachable the agent reports the summary as missing
      // rather than sending the mail somewhere that would answer.
      summarise: async (prompt) => {
        const r = await ollamaClient.generate(prompt, { temperature: 0.2, timeoutMs: 45_000 })
        return { text: r.text, model: r.model }
      },
      // The existing task system, read-only. §22.4: Operations uses the shared
      // task system rather than a database of its own.
      listScheduledTasks: () => flowTaskSvc.listTasks({ limit: 200 }).map((t: any) => ({
        id: t.id,
        title: t.title,
        enabled: Boolean(t.enabled),
        scheduleType: t.scheduleType,
        nextRunAt: t.nextRunAt ?? null,
        runCount: t.runCount ?? 0,
        latestRun: t.latestRun
          ? {
              status: t.latestRun.status,
              completedAt: t.latestRun.completedAt ?? null,
              errorMessage: t.latestRun.errorMessage ?? null,
            }
          : null,
      })),
      // The whole of Flow Trade's agent-facing surface. No order placement, no
      // risk setter, no stop or target mutator is passed here or anywhere —
      // §22.2's restrictions are all writes, so withholding every write is the
      // enforcement.
      listScorecard: () => flowTrade.getScorecardEntries() as any[],
    },
    // Proposals go through the graph's own review gate, which decides whether
    // a relationship lands or waits. Reusing it beats adding a second gate
    // that could disagree with the first.
    graph: (input) => {
      const out = learningGraphSvc.learn(input as any)
      return {
        nodeId: (out as any)?.node?.id,
        edgeId: (out as any)?.edge?.id,
        pending: (out as any)?.pending ?? false,
      }
    },
  })
  // The two transports Poschi delivery uses, and nothing more of either
  // adapter. `upload` and `sendEmail` are the only verbs handed over, so the
  // delivery path cannot list a Drive, read a mailbox or delete anything even
  // if a future edit asked it to.
  registerCoreRoutes(app, {
    os: flowOs,
    requireAuth,
    drive: { upload: (p) => gdriveAdapt.upload(p) },
    mail: { sendEmail: (p) => createGmailAdapter(opts.configDir).sendEmail(p) },
    // Three verbs, not the whole service: file a report into a folder, and
    // nothing that could read or delete the user's other documents.
    documents: {
      listFolders: () => knowledgeSvc.listFolders(),
      upsertFolder: (f) => knowledgeSvc.upsertFolder(f as any),
      upsertDocument: (d) => knowledgeSvc.upsertDocument(d as any),
    },
    configDir: opts.configDir,
  })

  // ── Filing a reviewed Poschi report ────────────────────────────────────────
  //
  // The analysis plan drafts and reviews, then stops. Without this the report
  // sat in the task outputs and the owner saw nothing — every step reported
  // success and the outcome was invisible.
  //
  // A subscriber rather than a plan step, because writing documents is not
  // analysis authority: the Intelligence agent declares no tools and must not
  // gain one. The daemon files on the report's behalf once the Critic has
  // qualified it.
  const poschiDocuments = {
    listFolders: () => knowledgeSvc.listFolders(),
    upsertFolder: (f: any) => knowledgeSvc.upsertFolder(f),
    upsertDocument: (d: any) => knowledgeSvc.upsertDocument(d),
  }
  flowOs.bus.subscribe({
    label: 'poschi-report-filing',
    handler: async (event) => {
      const outcome = await autoFile(event, {
        getTask: (id) => flowOs.store.getTask(id) as any,
        documents: poschiDocuments,
        configDir: opts.configDir,
        emit: (e) => flowOs.bus.emit(e as any),
      })
      if (outcome.action !== 'filed') {
        if (outcome.action !== 'skipped') {
          console.warn(`[poschi] could not file a reviewed report: ${JSON.stringify(outcome)}`)
        }
        return
      }
      console.log(`[poschi] filed ${outcome.documentId} to My Documents`)

      // ── The copy to the owner's mailbox ──
      //
      // Sent from the filed bytes rather than a fresh render, so the attachment
      // is the file the document links to. A send that fails is recorded and
      // announced; a report that silently does not arrive is the failure this
      // whole area keeps producing.
      const deliveryConfig = loadDeliveryConfig()
      if (!deliveryConfig) return
      const gate = maySendCopy({
        report: outcome.report, config: deliveryConfig, autoSend: deliveryConfig.autoSend,
      })
      if (!gate.ok) {
        if (gate.code !== 'disabled') {
          console.warn(`[poschi] not copying ${outcome.report.id} by email: ${gate.reason}`)
        }
        return
      }

      const result = await sendReportCopy({
        report: outcome.report,
        bytes: readFileSync(outcome.pdfPath),
        expectedSha256: outcome.pdfSha256,
        filename: outcome.deliveredFilename,
        documentId: outcome.documentId,
        recipient: gate.recipient,
        configDir: opts.configDir,
        mail: createGmailAdapter(opts.configDir),
      })
      await flowOs.bus.emit({
        type: result.sent ? 'task_completed' : 'task_blocked',
        actorType: 'system',
        actorId: AUTO_SEND_ACTOR,
        taskId: event.taskId,
        title: result.sent
          ? `Emailed ${outcome.report.title} to ${gate.recipient.email}`
          : `Could not email ${outcome.report.id} to ${gate.recipient.email}`,
        summary: result.outcome.error ?? `Delivery ${result.outcome.id}`,
        metadata: { outcome: result.outcome },
      })
      console.log(result.sent
        ? `[poschi] emailed ${outcome.report.id} to ${gate.recipient.email}`
        : `[poschi] email failed for ${outcome.report.id}: ${result.outcome.error}`)
    },
  })

  // A task left running by a process that no longer exists is not running.
  void flowOs.orchestrator.recoverStrandedTasks().then((n) => {
    if (n > 0) console.log(`[os] recovered ${n} task(s) stranded by a restart`)
  })
  // Pending approvals that nobody answered before their deadline.
  const expiredApprovals = flowOs.store.expireStaleApprovals()
  if (expiredApprovals > 0) console.log(`[os] expired ${expiredApprovals} stale approval request(s)`)

  // The crank. Started here rather than inside createFlowOs, so that
  // constructing the OS in a test or a script does not silently begin running
  // work. Stopped on shutdown alongside everything else.
  flowOs.driver.start()
  console.log('[os] background driver started')

  const scheduler = new DurableScheduler(join(CONFIG_DIR, 'schedules.json'))
  scheduler.register({
    id: 'ingest',
    intervalMs: 30 * 60_000,
    // Long enough for Flow Trade to connect and the DBs to settle.
    bootDelayMs: 90_000,
    run: async () => { producers.runOnce() },
  })
  scheduler.register({
    id: 'research',
    // Slower than ingest on purpose: this one leaves the machine, and a
    // handful of good findings a day beats a firehose of near-duplicates.
    intervalMs: 6 * 3600_000,
    bootDelayMs: 3 * 60_000,
    run: async () => { await research.runOnce() },
  })

  // ── The Poschi error feed, every half hour ─────────────────────────────────
  //
  // Read only, and silent when it is not configured. It never claims or
  // resolves: those write to POSCHI's database and appear in their admin panel,
  // which is a thing a person decides rather than a timer.
  //
  // Thirty minutes against a feed whose claims expire in an hour: often enough
  // that the list is not stale when somebody looks, rare enough that it is not
  // leaning on somebody else's service. Each pull replaces the last rather than
  // stacking, so this does not become forty-eight tasks a day.
  scheduler.register({
    id: 'poschi-error-feed',
    intervalMs: 30 * 60_000,
    // After the rest has settled, and late enough that a machine waking up does
    // not fire this before its network is up.
    bootDelayMs: 2 * 60_000,
    run: async () => {
      if (!scheduledPullEnabled(CONFIG_DIR)) return
      const result = await runFeedPull({
        store: flowOs.store,
        configDir: CONFIG_DIR,
        requestedBy: 'schedule',
      })
      if (!result.ok) {
        // Not thrown. An unreachable feed is a normal condition for a laptop,
        // and a scheduler that treated it as a failure would fill the log with
        // something nobody needs to act on.
        if (result.code === 'unreachable') {
          console.warn('[poschi] scheduled feed pull could not read the feed:', result.detail)
        }
        return
      }
      if (result.groups > 0) {
        console.log(`[poschi] feed: ${result.groups} open, ${result.p0} at P0`)
      }
    },
  })

  // Flow Watch, on the durable scheduler rather than the fast driver tick: it
  // looks at the whole system, and its own attention budget is a daily one, so
  // asking hourly is already generous.
  scheduler.register({
    id: 'flow-watch',
    intervalMs: 60 * 60_000,
    bootDelayMs: 4 * 60_000,
    run: async () => {
      const task = await flowOs.orchestrator.submitRequest({
        title: 'Check what needs attention',
        objective: 'watch the system for anything that needs attention',
        type: 'watch_sweep',
        requestedBy: 'schedule',
      })
      await flowOs.orchestrator.advance(task.id)
    },
  })

  getEnv('IDEA_SCOUT')
    .then((v) => v !== 'off')
    .catch(() => true)
    .then((scoutEnabled) => {
      if (scoutEnabled) {
        scheduler.register({
          id: 'idea-scout',
          intervalMs: 7 * 24 * 3600_000,
          bootDelayMs: 5 * 60_000,
          run: async () => { await ideaScout.runOnce() },
        })
      }
      scheduler.start()
    })

  /** What runs on its own, when it last ran, and what it found. The honest
   *  answer to "is FlowAgent actually doing anything?". */
  app.get('/producers/status', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return {
      jobs: scheduler.status(),
      lastIngest: producers.lastResult(),
      lastResearch: research.lastResult(),
      // Surfaced so a misconfigured or blocked search instance is diagnosable
      // as a setup problem rather than looking like an empty internet.
      search: { url: searxUrl },
    }
  })

  /** Manual sweep — same path as the scheduled run, so what you see on demand
   *  is what the clock does. */
  app.post('/producers/run', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return producers.runOnce()
  })

  // Manual trigger — the frontend passes radar signals/clusters (localStorage-
  // only data the daemon can't reach) in the body.
  app.post('/venture-flow/scout', async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const body = (req.body ?? {}) as { signals?: any[]; clusters?: any[] }
    const extras = {
      signals: Array.isArray(body.signals) ? body.signals.slice(0, 30) : undefined,
      clusters: Array.isArray(body.clusters) ? body.clusters.slice(0, 10) : undefined,
    }
    return ideaScout.runOnce(extras)
  })

  app.addHook('onClose', async () => {
    flowOs.driver.stop()
    scheduler.stop()
    producers.close()
    research.close()
    ideaScout.stop()
    ollamaWatchdog.stop()
    flowTaskScheduler.stop()
    flowTaskSvc.close()
    flowMemorySvc.close()
    ventureIntelSvc.close()
    learningGraphSvc.close()
    workflowScheduler.stop()
    workflowExecutor.stop()
    workflowSvc.close()
    notifSvc.close()
    mediaSvc.shutdown()
    ventureFlowSvc.close()
    knowledgeSvc.close()
    globeSvc.close()
    await registry.shutdown()
    await mcpManager.shutdown()
  })

  return app
}

export async function startServer(): Promise<void> {
  const cfg = loadOrCreateConfig()
  const screenshotsDir = join(CONFIG_DIR, 'workspace', 'screenshots')
  const documentsDir = join(CONFIG_DIR, 'workspace', 'documents')
  const workspace = join(CONFIG_DIR, 'workspace')
  await mkdir(workspace, { recursive: true })
  await mkdir(screenshotsDir, { recursive: true })
  await mkdir(documentsDir, { recursive: true })

  const app = await buildServer({
    token: cfg.token,
    workspaceRootsPath: join(CONFIG_DIR, 'workspace-roots.json'),
    defaultRoots: [workspace],
    commandAllowlist: ['python', 'python3', 'node', 'npm', 'git', 'curl'],
    screenshotsDir,
    documentsDir,
    configDir: CONFIG_DIR,
    dbPath: join(CONFIG_DIR, 'jobs.db'),
    memoryDbPath: join(CONFIG_DIR, 'agent-memory.db'),
    mcpRegistryPath: join(CONFIG_DIR, 'docker-mcp-servers.json'),
  })

  // In UI mode the port is the address of the user's data and must not move;
  // see daemon/src/ui/uiConfig.ts. Otherwise the daemon keeps its sticky port
  // from daemon.json exactly as before.
  const mode = uiMode(process.env)

  // Only in UI mode. In development Vite serves the app and this must not
  // register, or the two disagree about what `/` means.
  if (mode.serveUi) {
    const { registerUi } = await import('./ui/serveUi.js')
    await registerUi(app, { dist: join(REPO_ROOT, 'dist') })
  }

  let address: string
  try {
    address = await app.listen({ port: portToBind(mode, cfg.port), host: '127.0.0.1' })
  } catch (err) {
    if (isPinnedPortConflict(mode, err)) {
      console.error(portConflictMessage(portToBind(mode, cfg.port)))
      // buildServer() already started live resources — Docker MCP containers,
      // schedulers, the flow-trade module — and the onClose hook above is the
      // only thing that stops them. Exiting without closing first would leak
      // `docker run --rm -i` containers instead of stopping them.
      await app.close().catch(() => {})
      process.exit(1)
    }
    throw err
  }
  const port = (app.server.address() as any).port
  saveActualPort(CONFIG_DIR, port)
  console.log(`flowagent-operator daemon listening on ${address}`)

  // The floor backup: the databases get copied whether or not a tab is open.
  // The complete snapshot — the one that includes localStorage, where the
  // documents and courses live — can only come from the browser, so the app
  // pushes that on its own schedule.
  startBackupSchedule((msg) => console.log(msg))
}

// Normalize both sides to absolute OS-native paths. The previous string-equality
// check failed on Windows (forward slashes in import.meta.url vs backslashes in
// process.argv[1]) so the daemon would import cleanly and then exit with code 0
// without ever calling startServer.
async function isEntryPoint(): Promise<boolean> {
  if (!process.argv[1]) return false
  try {
    const { fileURLToPath } = await import('node:url')
    const { resolve } = await import('node:path')
    const here = resolve(fileURLToPath(import.meta.url))
    const argv1 = resolve(process.argv[1])
    return here === argv1
  } catch {
    return false
  }
}

if (await isEntryPoint()) {
  startServer().catch((err) => {
    console.error('daemon failed to start:', err)
    process.exit(1)
  })
}
