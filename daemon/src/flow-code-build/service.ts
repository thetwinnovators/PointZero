/**
 * Everything Build needs, assembled once.
 *
 * The daemon gets one object and one line in `server.ts`. Wiring lives here
 * rather than there because the pieces have real dependencies on each other —
 * approvals must reach the event stream, the process manager must be torn down
 * with the daemon — and spreading that across a 900-line server file is how a
 * teardown gets forgotten.
 *
 * Its own database file, following the daemon's convention of one per domain.
 * Build state is bulky and disposable in a way agent memory is not; keeping it
 * apart means clearing a project can never take anything else with it.
 */

import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { migrateFlowCodeBuild } from './db.js'
import { createRunStore, type RunStore } from './orchestrator/store.js'
import { createEngine, type Engine } from './orchestrator/engine.js'
import { createEventBus, type EventBus } from './events.js'
import { createModelRouter, DEFAULT_ROLES, type ModelRouter } from './models/router.js'
import { runPreflight, type PreflightReport } from './preflight/index.js'
import { createOllamaProvider } from './models/ollamaProvider.js'
import { createApprovalService, type ApprovalService } from './execution/approvals.js'
import { createProcessManager, cleanUpOnExit, type ProcessManager } from './execution/processManager.js'
import { createCommandLog } from './execution/commandLog.js'
import { createCompletionContract } from './verification/contract.js'
import { createTaskStore } from './orchestrator/tasks.js'
import { createFileService } from './reliability/fileService.js'
import { ensureWorkspace, projectsRoot } from './execution/workspace.js'
import { gate0Phase } from './phases/gate0.js'
import { createResearchPhase } from './phases/research.js'
import { architecturePhase } from './phases/architecture.js'
import { designPhase } from './phases/design.js'
import { createImplementationPhase } from './phases/implementation.js'
import { createCritiquePhase } from './phases/critique.js'
import { createHardeningPhase } from './phases/hardening.js'
import { createDonePhase } from './phases/done.js'
import { createToolkit } from './execution/tools.js'
import { createLimiter } from './execution/limits.js'
import { registerBuildRoutes } from './routes.js'
import { createChatService, type ChatService } from './chat.js'
import { SearxngClient } from '../producers/searxng.js'

export interface BuildServiceOptions {
  /** The daemon's data directory; workspaces and the database live under it. */
  configDir: string
  /** Shared with the rest of the daemon so research uses the configured instance. */
  searx?: SearxngClient | null
}

export interface BuildService {
  /** Opens a project's workspace — used by the artifact, upload and chat routes. */
  workspaceFor: (projectId: string) => ReturnType<typeof ensureWorkspace> | null
  chat: ChatService
  toolkit: ReturnType<typeof createToolkit>
  limiter: ReturnType<typeof createLimiter>
  store: RunStore
  engine: Engine
  events: EventBus
  router: ModelRouter
  approvals: ApprovalService
  processes: ProcessManager
  /** The build database, for the routes that read the command and block records. */
  db: Database.Database
  /**
   * What this machine can actually do right now.
   *
   * Independent of the pipeline on purpose: it talks to Ollama's HTTP API
   * directly rather than through the provider, so it can tell "the model is
   * wedged" apart from "our client is wrong about the model".
   */
  preflight: () => Promise<PreflightReport>
  /** Continue any run the daemon was in the middle of when it stopped. */
  resumeInterrupted(): Promise<number>
  close(): void
}

export function createBuildService(opts: BuildServiceOptions): BuildService {
  const db = new Database(join(opts.configDir, 'flow-code-build.db'))
  db.pragma('journal_mode = WAL')
  migrateFlowCodeBuild(db)

  const events = createEventBus()
  const store = createRunStore(db)

  const approvals = createApprovalService({
    db,
    // Straight onto the run's stream: an approval card should appear because
    // the run asked for one, not because the UI happened to poll.
    onRequested: (record) => events.emit({
      type: 'approval.requested',
      runId: record.runId,
      id: record.id,
      action: record.action,
      reason: record.reason,
    }),
  })

  const processes = createProcessManager({
    onLog: (_id, line) => { void line },
  })
  const detach = cleanUpOnExit(processes)

  const router = createModelRouter({
    providers: { ollama: createOllamaProvider() },
    defaults: DEFAULT_ROLES,
  })

  // One limiter and one toolkit for the service: the limiter's budgets are
  // per-phase, and a fresh one per run would make "this phase has spent its
  // budget" mean nothing across a resume.
  const limiter = createLimiter()
  // Every file change is snapshotted, recorded against the run and reversible;
  // every command is recorded with the decision that let it through, and the
  // events go to the terminal and the activity timeline.
  const toolkit = createToolkit({ approvals, processes, limiter, db, events })

  /*
   * The record the completion gate reads.
   *
   * Built here rather than inside the phase so that one run's checks, one
   * run's commands and one run's tasks are the same rows the routes serve —
   * a second contract over the same database would work and would be a
   * second thing to keep in step.
   */
  const commands = createCommandLog(db)
  const checks = createCompletionContract(db)
  const tasks = createTaskStore(db)
  const lastMutationId = (runId: string): string | null => {
    const row = db.prepare(
      'SELECT id FROM fcb_mutations WHERE run_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    ).get(runId) as { id?: string } | undefined
    return row?.id ?? null
  }

  const engine = createEngine({
    store, router, events, limiter,
    handlers: [
      gate0Phase,
      createResearchPhase({ searx: opts.searx ?? null }),
      architecturePhase,
      designPhase,
      createImplementationPhase({
        toolkit, limiter, tasks, lastMutationId,
        // The scaffold goes through the same governed service as every other
        // change: snapshotted, recorded and reversible. A deterministic
        // template is still a set of changes somebody may want to undo.
        writeFile: (runId, relPath, contents) => {
          const project = store.getRun(runId)?.projectId
          const ws = project ? workspaceFor(project) : null
          if (!ws) throw new Error(`no_workspace: run ${runId}`)
          createFileService(db, ws).create(relPath, contents, { runId, phase: 'implementation' })
        },
      }),
      createCritiquePhase({ toolkit, limiter, processes }),
      createHardeningPhase({ processes }),
      createDonePhase({ toolkit, commands, checks }),
    ],
    workspaceFor: (project) => ensureWorkspace(opts.configDir, project.slug),
  })

  const workspaceFor = (projectId: string): ReturnType<typeof ensureWorkspace> | null => {
    const project = store.getProject(projectId)
    if (!project) return null
    try { return ensureWorkspace(opts.configDir, project.slug) } catch { return null }
  }

  const chat = createChatService({
    db, store, events, toolkit, limiter,
    provider: createOllamaProvider(),
    model: DEFAULT_ROLES.coder.model,
    workspaceFor,
  })

  return {
    store, engine, events, router, approvals, processes, toolkit, limiter, chat, workspaceFor, db,

    preflight: () => runPreflight({
      router,
      searx: opts.searx ?? null,
      projectsRoot: projectsRoot(opts.configDir),
    }),


    async resumeInterrupted() {
      const interrupted = engine.resumable()
      for (const run of interrupted) {
        // Sequential on purpose: these each drive a local model, and starting
        // four at once on one Ollama makes all four slow rather than any fast.
        await engine.advance(run.id).catch(() => { /* recorded on the node */ })
      }
      return interrupted.length
    },

    close() {
      detach()
      void processes.stopAll()
      db.close()
    },
  }
}

/** One line in `server.ts`. */
export function registerFlowCodeBuild(
  app: FastifyInstance,
  service: BuildService,
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => boolean,
): void {
  registerBuildRoutes(app, {
    preflight: service.preflight,
    workspaceFor: service.workspaceFor,
    chat: service.chat,
    processes: service.processes,
    store: service.store,
    engine: service.engine,
    events: service.events,
    router: service.router,
    approvals: service.approvals,
    db: service.db,
    requireAuth,
  })
}
