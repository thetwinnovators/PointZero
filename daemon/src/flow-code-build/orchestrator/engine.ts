/**
 * The phase engine.
 *
 * A run is a walk down a DAG of eight nodes, and the engine's only real job is
 * to make that walk restartable. Everything it needs is in the database before
 * it starts: the plan, the status of each node, and what each produced. Nothing
 * is held in memory between phases, so "resume after the daemon restarted" and
 * "run the next phase" are the same code path rather than two that must agree.
 *
 * ── Stopping ────────────────────────────────────────────────────────────
 *
 * Three ways a walk ends, and they are deliberately different:
 *
 *  · `awaiting_user` — the run is fine and wants an answer. Gate 0 halting is
 *    this, and so is reaching a phase nobody has implemented yet: both are
 *    "nothing more can happen without a person", and neither is a failure.
 *  · `blocked` — a phase could not meet its exit criterion. The reason is
 *    recorded on the node and surfaced; the run does not limp on to the next
 *    phase with a hole behind it.
 *  · `done` — the last node completed.
 *
 * A phase that throws is blocked, not crashed: the error lands on its node
 * where the next resume can see it.
 */

import type { Phase, BuildRun, BuildProject } from '../contracts.js'
import { PHASES } from '../contracts.js'
import type { RunStore } from './store.js'
import type { EventBus } from '../events.js'
import type { ModelRouter } from '../models/router.js'
import type { Workspace } from '../execution/workspace.js'
import type { Limiter } from '../execution/limits.js'

export interface PhaseContext {
  run: BuildRun
  project: BuildProject
  workspace: Workspace
  store: RunStore
  router: ModelRouter
  events: EventBus
  log(line: string): void
  /**
   * Aborted when the run is cancelled. Pass it to every model call and check
   * it between units of work.
   *
   * Before this existed, cancel set a status and nothing else. Measured on a
   * stub engine: a run cancelled during Gate 0 went on to run research,
   * architecture, design, implementation, critique and hardening to
   * completion, and finished `awaiting_user`. The label changed; the work did
   * not stop, the model kept being called and the workspace kept being
   * written to.
   */
  signal: AbortSignal
}

export type PhaseOutcome =
  | { status: 'done'; outputs?: string[]; evidence?: string[]; decisions?: string[]; model?: string | null }
  | { status: 'awaiting_user'; reason: string; model?: string | null }
  | { status: 'blocked'; reason: string; model?: string | null }

export interface PhaseHandler {
  phase: Phase
  run(ctx: PhaseContext): Promise<PhaseOutcome>
}

/**
 * The three answers to a Gate 0 halt (spec §5.3).
 *
 * "Proceed as-is" is a first-class answer, not a fallback: the gate exists to
 * give the user a chance to aim higher, not to overrule them. Taking it records
 * the decision and the gate is not raised again for this run.
 */
export type GateDecision =
  | { choice: 'proceed' }
  | { choice: 'upgrades'; upgrades: string[] }
  | { choice: 'redirect'; text: string }

/** Answering the direction picker (spec §4.2, §8). */
export type DirectionDecision =
  | { choice: 'pick'; directionId: string }
  | { choice: 'regenerate' }

/** Answering the screenshot review checkpoint (spec §4.6). */
export type CritiqueDecision =
  | { choice: 'continue' }
  | { choice: 'accept' }
  | { choice: 'direction'; text: string }

export interface EngineOptions {
  store: RunStore
  router: ModelRouter
  events: EventBus
  handlers: PhaseHandler[]
  /** Opens (creating if needed) the workspace a project builds into. */
  workspaceFor: (project: BuildProject) => Workspace
  /**
   * The same limiter the phases spend against, so a re-run can hand a phase
   * its budget back. Optional only so an engine built for a test that does not
   * care about budgets need not supply one.
   */
  limiter?: Pick<Limiter, 'reset'>
}

export interface Engine {
  /** Run from wherever the run currently is. Safe to call on a fresh or resumed run. */
  advance(runId: string): Promise<BuildRun>
  /** Re-run one phase and invalidate everything downstream (spec §5). */
  rerun(runId: string, phase: Phase): Promise<BuildRun>
  /** Answer a Gate 0 halt and carry on (spec §5.3, §8). */
  gateDecision(runId: string, decision: GateDecision): Promise<BuildRun>
  /** Answer the direction picker and carry on. */
  directionDecision(runId: string, decision: DirectionDecision): Promise<BuildRun>
  /** Answer the screenshot review checkpoint and carry on. */
  critiqueDecision(runId: string, decision: CritiqueDecision): Promise<BuildRun>
  cancel(runId: string): void
  /** Runs left mid-flight by a restart — what `advance` should be called on. */
  resumable(): BuildRun[]
}

export function createEngine(opts: EngineOptions): Engine {
  const { store, router, events, handlers, limiter } = opts
  const byPhase = new Map(handlers.map((h) => [h.phase, h]))
  /** Guards against two advances of one run interleaving. */
  const running = new Set<string>()

  /**
   * One per run in flight, aborted by `cancel`.
   *
   * Kept here rather than on the run record because it is a live object, not
   * state: a daemon restart leaves no controller behind, and a run resumed
   * after one gets a new one. The database already remembers that a run was
   * cancelled; this is only how the work in this process is told.
   */
  const controllers = new Map<string, AbortController>()
  const controllerFor = (runId: string): AbortController => {
    const existing = controllers.get(runId)
    if (existing && !existing.signal.aborted) return existing
    const fresh = new AbortController()
    controllers.set(runId, fresh)
    return fresh
  }

  const log = (runId: string, line: string): void =>
    events.emit({ type: 'log.line', runId, line })

  function finish(runId: string, status: BuildRun['status'], currentPhase: Phase | null, error?: string | null): BuildRun {
    store.setRunStatus(runId, status, { currentPhase, error: error ?? null })
    events.emit({ type: 'run.status', runId, status })
    if (status === 'done' || status === 'cancelled') events.emit({ type: 'run.done', runId, status })
    return store.getRun(runId)!
  }

  async function walk(runId: string): Promise<BuildRun> {
    const run = store.getRun(runId)
    if (!run) throw new Error(`no_such_run: ${runId}`)
    if (run.status === 'cancelled') return run

    const project = store.getProject(run.projectId)
    if (!project) throw new Error(`no_such_project: ${run.projectId}`)
    const workspace = opts.workspaceFor(project)
    const { signal } = controllerFor(runId)
    /*
     * `done` can never be skipped: it is where the run's own conclusion is
     * drawn, and a run that skipped its own ending would have no verdict at
     * all. Everything else is the person's to leave out.
     */
    const skipped = new Set<string>((run.input.skipPhases ?? []).filter((p) => p !== 'done'))

    /**
     * Stop here, and say the run was cancelled rather than finishing it.
     *
     * The old `return run` at the top of the walk was the only check there
     * was, so it caught a run cancelled before it started and nothing else.
     * Cancelling one that was already going left every remaining phase to run
     * out, and the status the walk wrote afterwards overwrote 'cancelled'.
     */
    const stopped = (): BuildRun | null => {
      if (!signal.aborted && store.getRun(runId)?.status !== 'cancelled') return null
      const at = store.getRun(runId)?.currentPhase ?? null
      log(runId, 'Cancelled.')
      return finish(runId, 'cancelled', at)
    }

    for (const phase of PHASES) {
      const haltedBefore = stopped()
      if (haltedBefore) return haltedBefore

      const node = store.node(runId, phase)
      if (!node) throw new Error(`missing_node: ${phase}`)
      if (node.status === 'done' || node.status === 'skipped') continue

      /*
       * ── A phase the person asked to leave out ────────────────────────────
       *
       * Marked `skipped` rather than `done`, and the difference is the whole
       * point: a run must never claim work it did not do. Everything that
       * reads the run afterwards — the completion checks, the report, the
       * phase rail — sees that this did not happen and says so.
       *
       * The eight phases were a conveyor belt; this is the first piece of
       * making them things you choose.
       */
      if (skipped.has(phase)) {
        store.updateNode(runId, phase, {
          status: 'skipped',
          completedAt: new Date().toISOString(),
          error: null,
        })
        events.emit({ type: 'phase.status', runId, phase, status: 'skipped' })
        log(runId, `${phase}: skipped, because this run asked for it to be left out.`)
        continue
      }

      const handler = byPhase.get(phase)
      if (!handler) {
        // Not an error. The phases after Architecture arrive in later
        // milestones, and a run that has done everything available has not
        // failed — it is waiting for the part that does not exist yet.
        log(runId, `${phase} has no handler in this build of FlowAgent; the run stops here.`)
        return finish(runId, 'awaiting_user', phase)
      }

      /*
       * A skipped dependency satisfies the dependency.
       *
       * Otherwise skipping Research would block Architecture for ever, and
       * the opt-out would amount to a way of breaking your own run.
       * Downstream phases already tolerate a missing upstream artifact — they
       * read it through a helper that returns an empty string — so the
       * question is whether the phase ran, not whether it produced something.
       */
      const satisfied = new Set(['done', 'skipped'])
      const blockingDeps = node.dependsOn.filter((d) => !satisfied.has(store.node(runId, d)?.status ?? ''))
      if (blockingDeps.length > 0) {
        const reason = `${phase} depends on ${blockingDeps.join(', ')}, which ${blockingDeps.length === 1 ? 'is' : 'are'} not done`
        store.updateNode(runId, phase, { status: 'blocked', error: reason })
        events.emit({ type: 'phase.blocked', runId, phase, reason })
        return finish(runId, 'blocked', phase, reason)
      }

      const model = router.configFor(phase === 'design' ? 'designer' : 'planner').model
      store.updateNode(runId, phase, { status: 'running', startedAt: new Date().toISOString(), error: null, model })
      store.setRunStatus(runId, 'running', { currentPhase: phase })
      events.emit({ type: 'phase.started', runId, phase, model })

      let outcome: PhaseOutcome
      try {
        outcome = await handler.run({
          run: store.getRun(runId)!,
          project, workspace, store, router, events, signal,
          log: (line) => log(runId, line),
        })
      } catch (err) {
        /*
         * A phase that stopped because it was cancelled did not fail, and
         * recording it as blocked would put a cancellation in the place
         * reserved for things that went wrong.
         */
        const haltedByCancel = stopped()
        if (haltedByCancel) {
          store.updateNode(runId, phase, { status: 'pending', completedAt: null })
          return haltedByCancel
        }
        const reason = err instanceof Error ? err.message : String(err)
        store.updateNode(runId, phase, { status: 'blocked', error: reason, completedAt: new Date().toISOString() })
        events.emit({ type: 'phase.blocked', runId, phase, reason })
        return finish(runId, 'blocked', phase, reason)
      }

      // Cancelled while this phase was running, and it finished anyway —
      // recording it as done would be the run carrying on past the stop.
      const haltedAfter = stopped()
      if (haltedAfter) {
        store.updateNode(runId, phase, { status: 'pending', completedAt: null })
        return haltedAfter
      }

      if (outcome.status === 'blocked') {
        store.updateNode(runId, phase, {
          status: 'blocked', error: outcome.reason, completedAt: new Date().toISOString(),
          model: outcome.model ?? model,
        })
        events.emit({ type: 'phase.blocked', runId, phase, reason: outcome.reason })
        return finish(runId, 'blocked', phase, outcome.reason)
      }

      if (outcome.status === 'awaiting_user') {
        store.updateNode(runId, phase, { status: 'awaiting_user', model: outcome.model ?? model })
        events.emit({ type: 'phase.status', runId, phase, status: 'awaiting_user' })
        return finish(runId, 'awaiting_user', phase)
      }

      store.updateNode(runId, phase, {
        status: 'done',
        outputs: outcome.outputs ?? [],
        evidence: outcome.evidence ?? [],
        decisions: outcome.decisions ?? [],
        model: outcome.model ?? model,
        completedAt: new Date().toISOString(),
      })
      events.emit({
        type: 'phase.completed', runId, phase,
        evidence: outcome.evidence ?? [], outputs: outcome.outputs ?? [],
      })
    }

    return finish(runId, 'done', 'done')
  }

  return {
    async advance(runId) {
      if (running.has(runId)) return store.getRun(runId)!
      running.add(runId)
      try {
        return await walk(runId)
      } finally {
        running.delete(runId)
      }
    },

    async rerun(runId, phase) {
      const invalidated = store.invalidateFrom(runId, phase)
      store.updateNode(runId, phase, {
        status: 'pending', outputs: [], evidence: [], completedAt: null, error: null,
      })

      /*
       * ── Give the phase its budget back ───────────────────────────────────
       *
       * Without this, re-running a phase that was stopped *by* the budget could
       * not possibly do anything: the counter was still at its limit, so the
       * first tool call of the new attempt was refused and the phase blocked
       * again having done nothing. The terminal said
       *
       *     scaffold: blocked after 1 turn(s), 60 tool call(s)
       *     ── scaffold ──
       *     scaffold: blocked after 1 turn(s), 0 tool call(s)
       *
       * and the second line is the whole bug: a turn spent, a model call paid
       * for, zero work possible. `limiter.reset` existed for this from the
       * start, documented as "used when a phase is re-run", and nothing ever
       * called it.
       *
       * The invalidated phases downstream are reset too. They are going to run
       * again from scratch, so they should not inherit a spent purse from the
       * attempt that has just been thrown away.
       */
      limiter?.reset(phase)
      for (const stale of invalidated) limiter?.reset(stale)
      if (invalidated.length) {
        log(runId, `re-running ${phase} invalidated ${invalidated.join(', ')}`)
      }
      store.setRunStatus(runId, 'running', { currentPhase: phase, error: null })
      return this.advance(runId)
    },

    async gateDecision(runId, decision) {
      const run = store.getRun(runId)
      if (!run) throw new Error(`no_such_run: ${runId}`)

      if (decision.choice === 'proceed') {
        // Recorded on the input so a resumed run — which re-reads everything
        // from the database — does not put the same question again.
        store.updateRunInput(runId, { gateApproved: true })
        store.updateNode(runId, 'gate0', { decisions: ['proceed as-is'] })
        log(runId, 'Gate 0: proceeding as-is at the user\'s direction.')
      } else if (decision.choice === 'upgrades') {
        const chosen = decision.upgrades.filter(Boolean)
        store.updateRunInput(runId, {
          concept: `${run.input.concept}\n\nThe user asked for these upgrades: ${chosen.join('; ')}.`,
          gateApproved: true,
        })
        store.updateNode(runId, 'gate0', { decisions: chosen.map((u) => `upgrade: ${u}`) })
        log(runId, `Gate 0: taking ${chosen.length} upgrade(s) — ${chosen.join('; ')}`)
      } else {
        store.updateRunInput(runId, { concept: decision.text })
        store.updateNode(runId, 'gate0', { decisions: ['redirected by the user'] })
        log(runId, 'Gate 0: redirected; scoring the new direction.')
      }

      return this.rerun(runId, 'gate0')
    },

    async directionDecision(runId, decision) {
      if (!store.getRun(runId)) throw new Error(`no_such_run: ${runId}`)

      if (decision.choice === 'regenerate') {
        // Clear the pick so Design takes its first path again, and re-run it.
        store.updateRunInput(runId, { chosenDirectionId: undefined })
        log(runId, 'Design: asked for three more directions.')
        return this.rerun(runId, 'design')
      }

      store.updateRunInput(runId, { chosenDirectionId: decision.directionId })
      store.updateNode(runId, 'design', { decisions: [`direction: ${decision.directionId}`] })
      log(runId, `Design: direction ${decision.directionId} chosen.`)
      return this.rerun(runId, 'design')
    },

    async critiqueDecision(runId, decision) {
      const run = store.getRun(runId)
      if (!run) throw new Error(`no_such_run: ${runId}`)

      if (decision.choice === 'accept') {
        // The user has looked at the screenshots and said it is good enough.
        // Recorded as their decision rather than as a passing score, so the
        // Done report can tell the difference.
        store.updateNode(runId, 'critique', {
          status: 'done',
          decisions: ['accepted by the user below the ship threshold'],
          evidence: ['accepted by the user after reviewing the screenshots'],
          completedAt: new Date().toISOString(),
        })
        log(runId, 'Critique: accepted by the user.')
        store.setRunStatus(runId, 'running', { currentPhase: 'hardening', error: null })
        return this.advance(runId)
      }

      if (decision.choice === 'direction') {
        store.updateNode(runId, 'critique', { decisions: [`user direction: ${decision.text}`] })
        store.updateRunInput(runId, {
          concept: `${run.input.concept}

Design direction from the user after review: ${decision.text}`,
        })
        log(runId, 'Critique: given a direction by the user; iterating again.')
      } else {
        log(runId, "Critique: iterating again at the user's request.")
      }
      return this.rerun(runId, 'critique')
    },

    cancel(runId) {
      // The abort is the part that stops anything. The status is what a person
      // sees, and it used to be all this did.
      controllers.get(runId)?.abort()
      finish(runId, 'cancelled', store.getRun(runId)?.currentPhase ?? null)
    },

    resumable() {
      return store.listRuns().filter((r) => r.status === 'running')
    },
  }
}
