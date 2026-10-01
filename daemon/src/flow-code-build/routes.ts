/**
 * The Build API (spec §8).
 *
 * Thin on purpose: every route resolves a run, calls one orchestrator method
 * and returns the run. Nothing about the phase lifecycle is decided here — a
 * second place that knows when a phase may start is a second place to get it
 * wrong, and the engine already resumes from the database rather than from
 * whatever the HTTP layer remembers.
 *
 * `advance` is deliberately not awaited on the routes that start work. A build
 * takes minutes; holding the request open would give the UI a timeout instead
 * of a run, and the event stream is how progress is meant to be watched.
 */

import { readFileSync, rmSync } from 'node:fs'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { Workspace } from './execution/workspace.js'
import type { ChatService } from './chat.js'
import type { ProcessManager } from './execution/processManager.js'
import { UploadRequest, storeUploads, toBuildInputFiles, MAX_TOTAL_BYTES } from './upload.js'
import { z } from 'zod'
import type { Engine } from './orchestrator/engine.js'
import type { RunStore } from './orchestrator/store.js'
import type { EventBus } from './events.js'
import type { ModelRouter } from './models/router.js'
import type { ApprovalService } from './execution/approvals.js'
import { BuildInput, PHASES } from './contracts.js'
import { isValidSlug } from './execution/workspace.js'
import type { PreflightReport } from './preflight/index.js'
import type Database from 'better-sqlite3'
import { createCommandLog } from './execution/commandLog.js'
import { createNoProgressGuard } from './execution/noProgress.js'
import { createCompletionContract } from './verification/contract.js'

export interface BuildRoutesDeps {
  /** Measured runtime health; a run is refused when a required part is down. */
  preflight: () => Promise<PreflightReport>
  /** Opens the workspace a run builds into, so its files can be served. */
  workspaceFor: (projectId: string) => Workspace | null
  chat: ChatService
  processes: ProcessManager
  store: RunStore
  engine: Engine
  events: EventBus
  router: ModelRouter
  approvals: ApprovalService
  /** For the command record and the blocked report, which are read straight. */
  db: Database.Database
  /** The daemon's own auth check, so Build is no more open than anything else. */
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => boolean
}

const CreateProject = z.object({
  slug: z.string().min(1),
  name: z.string().min(1).optional(),
})

const StartRun = z.object({
  projectId: z.string().min(1),
  input: BuildInput.partial().optional(),
})

const GateDecision = z.discriminatedUnion('choice', [
  z.object({ choice: z.literal('proceed') }),
  z.object({ choice: z.literal('upgrades'), upgrades: z.array(z.string().min(1)).min(1) }),
  z.object({ choice: z.literal('redirect'), text: z.string().min(1) }),
])

const DirectionDecision = z.discriminatedUnion('choice', [
  z.object({ choice: z.literal('pick'), directionId: z.string().min(1) }),
  z.object({ choice: z.literal('regenerate') }),
])

const CritiqueDecision = z.discriminatedUnion('choice', [
  z.object({ choice: z.literal('continue') }),
  z.object({ choice: z.literal('accept') }),
  z.object({ choice: z.literal('direction'), text: z.string().min(1) }),
])

const ApprovalDecision = z.object({
  decision: z.enum(['allowed_once', 'allowed_project', 'denied']),
})

export function registerBuildRoutes(app: FastifyInstance, deps: BuildRoutesDeps): void {
  const { store, engine, events, router, approvals, requireAuth } = deps
  const base = '/api/flow-code/build'

  app.get(`${base}/projects`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    return { projects: store.listProjects() }
  })

  app.post(`${base}/projects`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const parsed = CreateProject.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    if (!isValidSlug(parsed.data.slug)) {
      return reply.code(400).send({ error: 'slug must be lowercase letters, digits and single hyphens' })
    }
    const existing = store.getProjectBySlug(parsed.data.slug)
    if (existing) return reply.code(409).send({ error: `project '${parsed.data.slug}' already exists`, project: existing })

    return {
      project: store.createProject({
        slug: parsed.data.slug,
        name: parsed.data.name ?? parsed.data.slug,
        workspacePath: parsed.data.slug,
      }),
    }
  })

  // The name is the user's, not the concept's first sentence. A build that is
  // called "a booking tool." because that is how the request began is a build
  // nobody can find later.
  app.patch(`${base}/projects/:id`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getProject(id)) return reply.code(404).send({ error: 'no such project' })
    const parsed = z.object({ name: z.string().min(1).max(120) }).safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    return { project: store.renameProject(id, parsed.data.name) }
  })

  /**
   * What this machine can do right now, measured rather than assumed.
   *
   * Takes a few seconds when everything works and about thirty when the model
   * is wedged, which is the case it exists for: on 2026-09-30 a run spent the
   * better part of an hour failing at four different timeouts while Ollama sat
   * there not generating, and a twelve-token prompt would have said so.
   */
  app.get(`${base}/preflight`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    return await deps.preflight()
  })

  app.get(`${base}/models`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const reports = await router.check()
    return { roles: reports, warning: router.warning(reports) }
  })

  app.post(`${base}/runs`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const parsed = StartRun.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    const project = store.getProject(parsed.data.projectId)
    if (!project) return reply.code(404).send({ error: 'no such project' })

    /*
     * ── Nothing starts on a runtime that cannot do the work ───────────────
     *
     * A refusal here costs the few seconds the checks take. Starting anyway
     * costs an hour of phases timing out one after another, a workspace half
     * written, and a person reading timeout numbers as though they were the
     * problem. The report says which capability is missing and what to do
     * about it, so this is a redirection rather than a wall.
     *
     * Only *required* capabilities block. A missing browser makes Critique
     * impossible and the rest of a build perfectly possible, so it is reported
     * and not enforced.
     */
    const health = await deps.preflight()
    if (!health.ok) {
      return reply.code(503).send({
        error: 'runtime_unhealthy',
        message: health.summary,
        preflight: health,
      })
    }

    const run = store.createRun(project.id, BuildInput.parse(parsed.data.input ?? {}))

    /*
     * The preflight that just gated this run, recorded as the run's own.
     *
     * It is written here rather than inferred later because this is the only
     * moment it is true of: preflight measured the runtime a second ago, and
     * nothing afterwards can establish what it was at the start. The run was
     * refused above if it failed, so reaching this line is the evidence —
     * which is why the artifact pointed at is the report itself.
     */
    createCompletionContract(deps.db).record({
      runId: run.id,
      kind: 'preflight',
      state: health.checks.some((c) => c.status === 'slow') ? 'passed_with_warnings' : 'passed',
      evidenceKind: 'artifact',
      evidenceId: 'preflight',
      detail: health.summary,
      measured: Object.fromEntries(health.checks.map((c) => [c.id, c.status])),
    })

    // Not awaited: the run outlives the request. Failures land on the run's
    // nodes, which is where anything looking for them will look.
    void engine.advance(run.id).catch(() => { /* recorded on the node */ })
    return { run }
  })

  /**
   * Delete a project: its runs, its records and its workspace.
   *
   * ── The order matters ────────────────────────────────────────────────
   *
   * Cancel first, then kill the processes, then remove the rows, then remove
   * the directory. A dev server this project started holds its port and holds
   * the folder open — on Windows the removal simply fails — and a run still
   * walking would carry on writing into a workspace that is being deleted
   * underneath it.
   *
   * The directory goes with the records on purpose. A project whose files
   * remain is a folder nobody can find from the interface and nobody will ever
   * open again.
   */
  app.delete(`${base}/projects/:id`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const project = store.getProject(id)
    if (!project) return reply.code(404).send({ error: 'no such project' })

    const runs = store.listRuns(id)
    let processesStopped = 0
    for (const run of runs) {
      engine.cancel(run.id)
      approvals.cancelAll(run.id)
      processesStopped += await deps.processes.stopRun(run.id)
    }

    const workspace = deps.workspaceFor(id)
    const removed = store.deleteProject(id)

    let workspaceRemoved = false
    let workspaceError: string | null = null
    if (workspace) {
      try {
        rmSync(workspace.root, { recursive: true, force: true })
        workspaceRemoved = true
      } catch (e) {
        // Said, not swallowed. A half-deleted project is worth knowing about,
        // and the rows are already gone — so the folder is now an orphan and
        // the only chance to mention it is now.
        workspaceError = e instanceof Error ? e.message : String(e)
      }
    }

    return {
      deleted: true,
      project: { id: project.id, name: project.name },
      runs: removed?.runs ?? 0,
      rows: removed?.rows ?? {},
      processesStopped,
      workspaceRemoved,
      workspaceError,
    }
  })

  app.get(`${base}/runs`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const projectId = (req.query as { projectId?: string } | undefined)?.projectId
    return { runs: store.listRuns(projectId) }
  })

  app.get(`${base}/runs/:id`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'no such run' })
    return {
      run,
      // The run carries a concept; the project carries the name the user gave
      // it. Without this the run view went on showing the concept after a
      // rename while the gallery beside it showed the new name.
      projectName: store.getProject(run.projectId)?.name ?? null,
      // Where the work is, so the header can say it the way every other
      // project page in FlowAgent does. Local and absolute on purpose: this
      // never leaves the machine, and "which folder is this" is the first
      // question anybody asks of a workspace.
      workspacePath: deps.workspaceFor(run.projectId)?.root ?? null,
      nodes: store.nodes(id),
      artifacts: store.artifacts(id),
      approvals: approvals.pending(id),
      /*
       * Why a run stopped, when it stopped because trying again would not
       * help.
       *
       * Sent with the run rather than behind another request: a blocked build
       * is exactly when somebody is looking, and the two questions they have —
       * what happened, and is the workspace safe to resume — should not need a
       * second round trip to answer.
       */
      blocks: createNoProgressGuard(deps.db, createCommandLog(deps.db)).open(id),
    }
  })

  /**
   * Every command this run has run.
   *
   * The output is already redacted, which is why this can exist at all: the
   * raw bytes are never stored, so there is nothing here to leak by serving
   * it.
   */
  app.get(`${base}/runs/:id/commands`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    return { commands: createCommandLog(deps.db).forRun(id) }
  })

  /**
   * One artifact from a run's workspace.
   *
   * The checkpoints need the files their phases wrote — the Gate 0 scores, the
   * three directions, the critique — and those live on disk rather than in the
   * run record because they are what a person reads afterwards. Served through
   * the same jail every tool goes through: a path outside the workspace, or on
   * the secrets denylist, is refused here exactly as it would be there.
   */
  app.get(`${base}/runs/:id/artifact`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const { path } = (req.query ?? {}) as { path?: string }
    if (!path) return reply.code(400).send({ error: 'path is required' })

    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'no such run' })

    const workspace = deps.workspaceFor(run.projectId)
    if (!workspace) return reply.code(404).send({ error: 'that run has no workspace' })

    let abs: string
    try {
      abs = workspace.resolve(path)
    } catch (e) {
      return reply.code(403).send({ error: e instanceof Error ? e.message : 'refused' })
    }

    try {
      const content = readFileSync(abs, 'utf8')
      return { path, content }
    } catch {
      // Absent is an ordinary answer here: a checkpoint asks for a file the
      // phase may not have reached yet.
      return reply.code(404).send({ error: `${path} has not been written` })
    }
  })

  // ── Supplied files ────────────────────────────────────────────────────
  //
  // Text over JSON rather than multipart, to avoid a dependency for one route.
  // The body limit is raised here and only here.
  app.post(`${base}/projects/:id/files`, { bodyLimit: MAX_TOTAL_BYTES + 1024 * 1024 }, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getProject(id)) return reply.code(404).send({ error: 'no such project' })

    const parsed = UploadRequest.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })

    const workspace = deps.workspaceFor(id)
    if (!workspace) return reply.code(404).send({ error: 'that project has no workspace' })

    const result = storeUploads(workspace, parsed.data)
    return { ...result, input: toBuildInputFiles(result.stored) }
  })

  // ── Iterating with the model ──────────────────────────────────────────
  app.get(`${base}/runs/:id/chat`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    return { messages: deps.chat.history(id) }
  })

  app.post(`${base}/runs/:id/chat`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    const parsed = z.object({ message: z.string().min(1).max(8000) }).safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })

    try {
      // Awaited: the caller wants the reply, and the agent's own progress is on
      // the event stream meanwhile.
      return { message: await deps.chat.send(id, parsed.data.message) }
    } catch (e) {
      return reply.code(500).send({ error: e instanceof Error ? e.message : 'the model could not be reached' })
    }
  })

  app.delete(`${base}/runs/:id/chat`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    deps.chat.clear(id)
    return { cleared: true }
  })

  // ── Preview ───────────────────────────────────────────────────────────
  //
  // The dev server is started on demand rather than with the run: a build that
  // silently held a port open for every project ever opened would be a bad
  // neighbour on a personal machine.
  app.get(`${base}/runs/:id/preview`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const running = deps.processes.list(id).filter((p) => p.status === 'running')
    return { server: running[running.length - 1] ?? null }
  })

  app.post(`${base}/runs/:id/preview/start`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'no such run' })

    const existing = deps.processes.list(id).filter((p) => p.status === 'running')
    if (existing.length > 0) return { server: existing[existing.length - 1] }

    const workspace = deps.workspaceFor(run.projectId)
    if (!workspace) return reply.code(404).send({ error: 'that run has no workspace' })

    try {
      const server = await deps.processes.start({
        runId: id, cwd: workspace.root, command: 'npm', args: ['run', 'dev'],
      })
      return { server }
    } catch (e) {
      // The logs say more than the exception does — a dev server that exits
      // usually printed why before it went.
      return reply.code(409).send({
        error: e instanceof Error ? e.message : 'the dev server would not start',
        logs: deps.processes.list(id).flatMap((p) => deps.processes.logs(p.id, 12)),
      })
    }
  })

  app.post(`${base}/runs/:id/preview/stop`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    return { stopped: await deps.processes.stopRun(id) }
  })

  app.get(`${base}/runs/:id/preview/logs`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const procs = deps.processes.list(id)
    const last = procs[procs.length - 1]
    return { lines: last ? deps.processes.logs(last.id, 200) : [], status: last?.status ?? null }
  })

  app.post(`${base}/runs/:id/gate-decision`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    const parsed = GateDecision.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })

    void engine.gateDecision(id, parsed.data).catch(() => { /* recorded on the node */ })
    return { accepted: true }
  })

  app.post(`${base}/runs/:id/direction`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    const parsed = DirectionDecision.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })

    void engine.directionDecision(id, parsed.data).catch(() => { /* recorded on the node */ })
    return { accepted: true }
  })

  app.post(`${base}/runs/:id/critique-decision`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    const parsed = CritiqueDecision.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })

    void engine.critiqueDecision(id, parsed.data).catch(() => { /* recorded on the node */ })
    return { accepted: true }
  })

  app.post(`${base}/runs/:id/phases/:phase/rerun`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id, phase } = req.params as { id: string; phase: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })
    if (!(PHASES as readonly string[]).includes(phase)) return reply.code(400).send({ error: `no such phase: ${phase}` })

    void engine.rerun(id, phase as never).catch(() => { /* recorded on the node */ })
    return { accepted: true }
  })

  app.post(`${base}/runs/:id/cancel`, async (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    if (!store.getRun(id)) return reply.code(404).send({ error: 'no such run' })

    /*
     * ── Three things, and it used to do two ──────────────────────────────
     *
     * The engine stops the walk and settles the approvals nobody will answer.
     * Neither touches the processes this run started, so a dev server it
     * launched went on serving after the run that owned it had been cancelled
     * — holding its port, so the next run failed to bind for a reason that
     * looked like a bug in the code it was building.
     */
    engine.cancel(id)
    approvals.cancelAll(id)
    const stopped = await deps.processes.stopRun(id)

    return { run: store.getRun(id), processesStopped: stopped }
  })

  app.post(`${base}/approvals/:id`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const parsed = ApprovalDecision.safeParse(req.body ?? {})
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues[0]?.message })
    const settled = approvals.decide(id, parsed.data.decision)
    if (!settled) return reply.code(409).send({ error: 'that request is not pending' })
    return { settled: true }
  })

  // ── The event stream ────────────────────────────────────────────────────
  app.get(`${base}/runs/:id/events`, (req, reply) => {
    if (!requireAuth(req, reply)) return
    const { id } = req.params as { id: string }
    const run = store.getRun(id)
    if (!run) return reply.code(404).send({ error: 'no such run' })

    // `reply.raw.writeHead` bypasses Fastify's reply pipeline, so @fastify/cors
    // never fires here and the headers are set by hand. They deliberately match
    // the daemon's own policy — `origin: true`, and no credentials.
    //
    // Reflecting the origin is safe here only because there is nothing ambient
    // for a browser to attach: `requireAuth` accepts a bearer header and
    // nothing else, no cookie and no query token, and cross-origin JavaScript
    // cannot obtain that header. Allowing credentials, which an earlier version
    // of this route did, would have been both meaningless and wrong — it grants
    // more than the rest of the daemon does. If cookie auth is ever introduced,
    // this reflection becomes a data-exfiltration hole and must be replaced
    // with an allowlist before that lands.
    const origin = (req.headers.origin as string | undefined) ?? '*'
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': origin,
    })

    const send = (payload: unknown): void => {
      reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`)
    }

    // The current picture first, so a client that connects after a phase has
    // already finished is not left staring at nothing until the next event.
    send({ type: 'snapshot', run, nodes: store.nodes(id), approvals: approvals.pending(id) })

    const unsubscribe = events.subscribe(id, send)
    const keepAlive = setInterval(() => reply.raw.write(': keep-alive\n\n'), 25_000)

    req.raw.on('close', () => {
      clearInterval(keepAlive)
      unsubscribe()
    })
  })
}
