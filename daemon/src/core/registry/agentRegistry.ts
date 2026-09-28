// daemon/src/core/registry/agentRegistry.ts
//
// Which capabilities exist, what they may do, and what they are actually doing.
//
// The registry is the single place that decides an agent can take a task. That
// matters because routing is where honesty is either enforced or lost: if a
// capability can be routed work by any module that happens to know its name,
// then "maturity" is decoration. Here it is a gate.
//
// `status` is derived, never stored. An agent is "working" because a task says
// so, not because something remembered to set a flag — a stored status drifts
// the moment a run crashes between setting it and clearing it, and then Agent
// Watch shows an agent busy on work that ended hours ago.

import {
  assertRegistrable, acceptsNewWork, FAILED_RUN_STATUSES,
  type AgentDefinition, type AgentStatus, type AgentMaturity,
  type FlowAgentCapability, type AgentTask,
} from '../contracts/index.js'
import type { FlowOsStore } from '../store/flowOsStore.js'

export class AgentNotFoundError extends Error {}

export interface RegisteredAgent {
  definition: AgentDefinition
  /** Absent for a `planned` agent — that is what planned means. */
  capability?: FlowAgentCapability
}

export interface AgentSnapshot extends AgentDefinition {
  /** Derived from live task state. */
  status: AgentStatus
  currentTaskId?: string
  currentTaskTitle?: string
  /** 0-1 on the task in hand. Undefined means the task is running but not
   *  reporting progress, which is a different fact from 0 and must stay
   *  distinguishable — a bar sitting at zero claims no progress has been made,
   *  when the truth is that nobody is counting. */
  currentTaskProgress?: number
  /** Which plan step is in hand, when the task has a plan. */
  currentStep?: { order: number; total: number; objective: string }
  completedTaskCount: number
  /** The most recent of this agent's run starts and the events it emitted.
   *  Undefined when it has done neither, which is how a caller tells an
   *  agent that has never run from one that ran a long time ago. */
  lastActivityAt?: string
  lastError?: string
  hasImplementation: boolean
}

/** Extra facts the registry cannot work out for itself. */
export interface SnapshotOptions {
  /** Blocked tasks that no retry can move, so an agent holding one is free
   *  rather than stuck. Decided by the orchestrator, supplied by the caller. */
  setAsideTaskIds?: ReadonlySet<string>
}

export class AgentRegistry {
  private agents = new Map<string, RegisteredAgent>()

  constructor(private readonly store: FlowOsStore) {}

  /**
   * Register a capability.
   *
   * `capability` is optional, and whether it was supplied is what
   * `assertRegistrable` checks the declared maturity against — not anything
   * the definition says about itself.
   */
  register(definition: AgentDefinition, capability?: FlowAgentCapability): void {
    assertRegistrable(definition, Boolean(capability))
    if (this.agents.has(definition.id)) {
      throw new Error(`agent ${definition.id} is already registered`)
    }
    this.agents.set(definition.id, { definition, capability })
  }

  get(id: string): RegisteredAgent | undefined {
    return this.agents.get(id)
  }

  require(id: string): RegisteredAgent {
    const found = this.agents.get(id)
    if (!found) throw new AgentNotFoundError(`no agent registered as "${id}"`)
    return found
  }

  list(): RegisteredAgent[] {
    return [...this.agents.values()]
  }

  /**
   * Agents that could take this task, best first.
   *
   * Three gates, in order: the agent must be able to take new work at all, it
   * must have something to execute with, and it must say it can handle this
   * particular task. A `planned` agent fails the first — which is the point of
   * the maturity field having teeth.
   */
  selectEligible(task: AgentTask): RegisteredAgent[] {
    const matches = (a: RegisteredAgent, t: AgentTask): boolean => {
      try {
        return Boolean(a.capability?.canHandle(t))
      } catch {
        // A capability whose own matcher throws is not fit to be handed work.
        return false
      }
    }

    const eligible = this.list().filter((a) => {
      if (!acceptsNewWork(a.definition.maturity)) return false
      if (!a.capability) return false
      if (a.definition.status === 'disabled') return false
      return matches(a, task)
    })

    // Prefer the more proven capability when several match, so a prototype does
    // not take work a validated agent could do.
    const rank: Record<AgentMaturity, number> = {
      validated: 0, active: 1, restricted: 2, prototype: 3, deprecated: 4, planned: 5,
    }

    /**
     * Did this agent match what was *asked*, or only how the task was *filed*?
     *
     * ── Why this is asked at all ─────────────────────────────────────────────
     *
     * Every matcher tests `${task.type} ${task.objective}`, and the type is a
     * machine name like `research_question` — which contains the word
     * "research". So Flow Research matched every task filed under that type
     * whatever it was actually about, and it was first in the register, so it
     * won. Four mail questions sat blocked on it for twelve days while Flow
     * Inbox, which owns the mailbox tool, sat available.
     *
     * The probe is the matcher run again with the type removed. An agent that
     * still says yes matched the objective — the thing the user wrote. One that
     * now says no matched only the filing.
     *
     * ── What this deliberately does not do ───────────────────────────────────
     *
     * It does not override a preferred agent. The orchestrator picks
     * `preferredAgentId` out of this list first and only falls back to the head
     * of it, so a plan template's choice still stands whenever that agent is
     * eligible. This orders the fallback, and the fallback was previously
     * whatever happened to be registered earliest.
     *
     * That restraint is the point. These matchers are keyword regexes, and
     * keywords collide: "What do scheduling platforms charge providers" matches
     * Operations on `schedul`. Letting a subject match outrank a plan's stated
     * choice would hand that research question to Operations. Ranking only the
     * fallback keeps the gain without that.
     */
    const matchedSubject = new Map<string, boolean>()
    for (const a of eligible) {
      matchedSubject.set(a.definition.id, matches(a, { ...task, type: '' }))
    }
    const fit = (a: RegisteredAgent): number => (matchedSubject.get(a.definition.id) ? 0 : 1)

    return eligible.sort((a, b) =>
      fit(a) - fit(b)
      || rank[a.definition.maturity] - rank[b.definition.maturity])
  }

  /**
   * What to show the user, computed from live records.
   *
   * `error` beats `working`: an agent whose last run failed and which is now
   * also mid-task should surface the failure, because that is the thing needing
   * attention.
   */
  snapshot(id: string, o: SnapshotOptions = {}): AgentSnapshot {
    const { definition, capability } = this.require(id)

    const active = this.store.listTasks({ agentId: id, status: ['running', 'planning'], limit: 1 })[0]
    const waiting = this.store.listTasks({ agentId: id, status: ['waiting_for_approval'], limit: 1 })[0]
    // ── Set-aside work does not make an agent blocked ──
    //
    // An agent reads "blocked" because it owns a blocked task. But a task
    // nobody can unblock by retrying is a question waiting on a person, and the
    // agent holding it is not stuck — it is free, and it will take the next
    // thing it is handed.
    //
    // Three agents sat red on the board over tasks in exactly that state, one
    // of them on its fiftieth attempt against a hypothesis that is not testable.
    // Nothing was wrong with any of them.
    //
    // Which tasks those are is the orchestrator's judgement, and this registry
    // does not have the orchestrator — so the caller that does supplies the set.
    // Left out, every blocked task counts, which is what it did before the two
    // were distinguishable.
    const setAside = o.setAsideTaskIds
    const blocked = this.store
      .listTasks({ agentId: id, status: ['blocked'], limit: 50 })
      .find((t) => !setAside?.has(t.id))
    const runs = this.store.listRuns({ agentId: id, limit: 50 })
    const completed = this.store.listTasks({ agentId: id, status: ['completed'], limit: 500 }).length
    const lastFailed = runs.find((r) => FAILED_RUN_STATUSES.includes(r.status))

    // ── When this agent last did anything ──
    //
    // The most recent of its runs and the events it emitted, because a run
    // alone misses a whole class of agent. The orchestrator plans, routes and
    // records outcomes without ever opening an agent_run for itself: it had 140
    // events and zero runs, so the board reported the busiest actor on it as
    // having never run while it was emitting events every few minutes.
    //
    // An agent with neither still gets `undefined`, which is what lets a card
    // say "never run" rather than inventing an age. That distinction is the
    // point — it separates an unbuilt agent from a quiet one.
    const lastEventAt = this.store.listEvents({ actorId: id, limit: 1 })[0]?.createdAt
    const lastActivity = [runs[0]?.startedAt, lastEventAt]
      .filter((t): t is string => Boolean(t))
      .sort()
      .at(-1)

    let status: AgentStatus
    if (definition.status === 'disabled') status = 'disabled'
    else if (lastFailed && runs[0]?.id === lastFailed.id) status = 'error'
    else if (active) status = 'working'
    else if (waiting) status = 'waiting_for_approval'
    else if (blocked) status = 'blocked'
    else status = 'available'

    const current = active ?? waiting
    // Step position comes from the plan rather than from a counter on the task,
    // so it cannot disagree with the plan the user is reading.
    const plan = current?.planId ? this.store.getPlan(current.planId) : null
    const step = plan && current?.currentStepId
      ? plan.steps.find((s) => s.id === current.currentStepId)
      : undefined

    return {
      ...definition,
      status,
      currentTaskId: current?.id,
      currentTaskTitle: current?.title,
      currentTaskProgress: current?.progress,
      currentStep: step ? { order: step.order, total: plan!.steps.length, objective: step.objective } : undefined,
      completedTaskCount: completed,
      lastActivityAt: lastActivity,
      lastError: lastFailed?.error,
      hasImplementation: Boolean(capability),
    }
  }

  snapshotAll(o: SnapshotOptions = {}): AgentSnapshot[] {
    return this.list().map((a) => this.snapshot(a.definition.id, o))
  }
}
