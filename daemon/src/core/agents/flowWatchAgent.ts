// daemon/src/core/agents/flowWatchAgent.ts
//
// Notices things and proposes work. Executes nothing.
//
// ── Why this one came last ───────────────────────────────────────────────────
//
// §29 Phase 11 holds Flow Watch until events, tasks, permissions, Agent Watch
// and attention-budget logic all exist. That ordering is not bureaucratic: a
// proactive agent built before those is a thing that generates work nobody
// asked for, with no way to see what it did, no boundary on what it may do, and
// no limit on how often it interrupts. All five now exist, so it can be built.
//
// ── The attention budget is the feature ──────────────────────────────────────
//
// §24.4: "Flow Watch must optimize for signal quality over notification
// volume." A monitor that surfaces everything it notices is worse than no
// monitor, because the user learns to ignore it and then misses the one that
// mattered. So the filtering here — relevance floor, confidence floor,
// deduplication window, daily cap — is not a nicety bolted on afterwards; it is
// most of what this file is.
//
// Everything it produces is a PROPOSAL. It never executes, never spends, never
// contacts anyone, and holds no writable scope at all.

import type {
  AgentContext, AgentResult, FlowAgentCapability, AgentDefinition, AgentTask,
} from '../contracts/index.js'
import type { FlowOsStore } from '../store/flowOsStore.js'

export interface WatchPolicy {
  maxNotificationsPerDay: number
  minimumRelevanceScore: number
  minimumConfidenceScore: number
  deduplicationWindowHours: number
  quietHours?: { start: string; end: string }
  allowUrgentOverrides: boolean
  dailyDigestEnabled: boolean
  weeklyDigestEnabled: boolean
}

/**
 * Deliberately tight.
 *
 * A default that surfaces a lot is a default nobody changes and everybody
 * learns to ignore. Three a day is roughly "worth looking up from what you
 * were doing"; anything below the bars becomes a candidate signal that waits
 * for the digest instead.
 */
export const DEFAULT_WATCH_POLICY: WatchPolicy = {
  maxNotificationsPerDay: 3,
  minimumRelevanceScore: 0.5,
  minimumConfidenceScore: 0.6,
  deduplicationWindowHours: 24,
  allowUrgentOverrides: true,
  dailyDigestEnabled: true,
  weeklyDigestEnabled: false,
}

export interface WatchSignal {
  key: string
  title: string
  detail: string
  relevance: number
  confidence: number
  urgent: boolean
  /** What the user could do about it. A signal with no action is noise with a
   *  timestamp. */
  proposedAction?: string
}

export type SignalVerdict =
  | { surface: true; reason: string }
  | { surface: false; reason: string; keepAsCandidate: boolean }

/**
 * Whether a signal has earned an interruption.
 *
 * Order matters and is chosen so the rejection reason is the most useful one:
 * a duplicate is reported as a duplicate even if it would also have failed the
 * relevance bar, because "you already know" and "this is not important enough"
 * lead to different fixes.
 */
export function judgeSignal(
  signal: WatchSignal,
  policy: WatchPolicy,
  context: { recentKeys: Set<string>; surfacedToday: number; now?: Date },
): SignalVerdict {
  if (context.recentKeys.has(signal.key)) {
    return {
      surface: false,
      reason: `already raised within ${policy.deduplicationWindowHours}h`,
      keepAsCandidate: false,
    }
  }

  if (signal.relevance < policy.minimumRelevanceScore) {
    return { surface: false, reason: `relevance ${signal.relevance.toFixed(2)} is below the bar`, keepAsCandidate: true }
  }
  if (signal.confidence < policy.minimumConfidenceScore) {
    return { surface: false, reason: `confidence ${signal.confidence.toFixed(2)} is below the bar`, keepAsCandidate: true }
  }

  // The budget. An urgent signal may exceed it when the policy allows, because
  // a hard cap that silences something genuinely time-critical is the failure
  // mode on the other side.
  if (context.surfacedToday >= policy.maxNotificationsPerDay) {
    if (signal.urgent && policy.allowUrgentOverrides) {
      return { surface: true, reason: 'urgent, overriding the daily cap' }
    }
    return {
      surface: false,
      reason: `daily cap of ${policy.maxNotificationsPerDay} already reached`,
      keepAsCandidate: true,
    }
  }

  return { surface: true, reason: 'cleared the relevance, confidence and volume bars' }
}

/**
 * What the system can honestly notice about itself right now.
 *
 * Every one of these is a fact already in the store. Flow Watch does not
 * monitor the outside world yet, and pretending otherwise would be the
 * fabricated activity the guardrails forbid — so it watches the thing it can
 * actually see: its own health.
 */
export function detectSignals(store: FlowOsStore, now: Date = new Date()): WatchSignal[] {
  const signals: WatchSignal[] = []

  const blocked = store.listTasks({ status: ['blocked'], limit: 50 })
  if (blocked.length > 0) {
    signals.push({
      key: `blocked:${blocked.length}`,
      title: `${blocked.length} task(s) cannot proceed`,
      detail: blocked.map((t) => `"${t.title}": ${t.statusMessage ?? 'blocked'}`).slice(0, 3).join(' · '),
      relevance: Math.min(1, 0.5 + blocked.length * 0.15),
      confidence: 1,           // it is a stored fact, not an inference
      urgent: false,
      proposedAction: 'Review what is blocking them.',
    })
  }

  const pending = store.listApprovals({ status: 'pending', limit: 50 })
  // Only the ones actually holding work up. A memory promotion waiting is not
  // a reason to interrupt anyone.
  const stale = pending.filter((a) => {
    const age = now.getTime() - Date.parse(a.requestedAt)
    return Number.isFinite(age) && age > 24 * 3600_000
  })
  if (stale.length > 0) {
    signals.push({
      key: `stale-approvals:${stale.length}`,
      title: `${stale.length} approval(s) unanswered for over a day`,
      detail: stale.map((a) => a.title).slice(0, 3).join(' · '),
      relevance: 0.8,
      confidence: 1,
      urgent: false,
      proposedAction: 'Answer or decline them so the work can continue.',
    })
  }

  const failed = store.listTasks({ status: ['failed'], limit: 50 })
    .filter((t) => t.error?.recoverable)
  if (failed.length >= 2) {
    signals.push({
      key: `retryable-failures:${failed.length}`,
      title: `${failed.length} task(s) failed and could be retried`,
      detail: failed.map((t) => t.title).slice(0, 3).join(' · '),
      relevance: 0.6,
      confidence: 0.9,
      urgent: false,
      proposedAction: 'Retry them, or look at why they keep failing.',
    })
  }

  // Lessons that have gathered enough support to stop being anecdotes.
  const ripe = store.listLessons(200).filter((l) => l.status === 'candidate' && l.supportingOutcomeCount >= 3)
  if (ripe.length > 0) {
    signals.push({
      key: `ripe-lessons:${ripe.length}`,
      title: `${ripe.length} lesson(s) now have enough outcomes behind them`,
      detail: ripe.map((l) => l.statement).slice(0, 2).join(' · '),
      relevance: 0.7,
      confidence: 0.7,
      urgent: false,
      proposedAction: 'Review them — they may be worth keeping as rules.',
    })
  }

  return signals
}

export const FLOW_WATCH_DEFINITION: AgentDefinition = {
  id: 'flow-watch',
  name: 'Flow Watch',
  shortName: 'Watch',
  category: 'proactive',
  maturity: 'prototype',
  description: 'Notices what needs attention and proposes work. Executes nothing, and respects an attention budget.',
  capabilities: ['signal detection', 'deduplication', 'attention budgeting', 'proactive proposals'],
  readableScopes: ['goals', 'signals', 'events', 'tasks', 'approvals'],
  // Nothing. It proposes; the orchestrator and the user decide.
  writableScopes: [],
  requiredPermissionLevel: 'recommendation',
  supportsBackgroundExecution: true,
  canCreateChildTasks: false,
  canCreateMemoryCandidates: false,
  canRequestApproval: false,
  toolIds: [],
  status: 'available',
  statusMessage: 'Watches the system\'s own health. It does not monitor external sources yet, and says so rather than implying it does.',
}

export function createFlowWatchAgent(
  store: FlowOsStore,
  policy: WatchPolicy = DEFAULT_WATCH_POLICY,
): FlowAgentCapability {
  return {
    definition: FLOW_WATCH_DEFINITION,

    canHandle(task: AgentTask): boolean {
      return /watch|monitor|check.*health|what needs attention/i.test(`${task.type} ${task.objective}`)
    },

    async execute(context: AgentContext): Promise<AgentResult> {
      const now = new Date()
      const signals = detectSignals(store, now)

      // Deduplication and the daily count both come from the event log, so the
      // budget survives a restart — a cap that resets when the process does is
      // not a cap.
      const since = new Date(now.getTime() - policy.deduplicationWindowHours * 3600_000).toISOString()
      const recent = store.listEvents({ types: ['watch_signal_created'], since, limit: 200 })
      const recentKeys = new Set(recent.map((e) => String((e.metadata as any)?.key ?? '')))

      const startOfDay = new Date(now); startOfDay.setHours(0, 0, 0, 0)
      const surfacedToday = store
        .listEvents({ types: ['watch_signal_created'], since: startOfDay.toISOString(), limit: 200 })
        .filter((e) => (e.metadata as any)?.surfaced === true).length

      const surfaced: WatchSignal[] = []
      const held: Array<{ signal: WatchSignal; reason: string }> = []
      let budget = surfacedToday

      for (const signal of signals) {
        const verdict = judgeSignal(signal, policy, { recentKeys, surfacedToday: budget, now })
        if (verdict.surface) {
          surfaced.push(signal)
          budget++
        } else if (verdict.keepAsCandidate) {
          held.push({ signal, reason: verdict.reason })
        }
      }

      return {
        status: 'completed',
        summary: signals.length === 0
          ? 'Nothing needs attention.'
          : `${surfaced.length} signal(s) worth raising, ${held.length} held below the bar.`,
        outputs: {
          surfaced: surfaced.map((s) => ({ ...s })),
          // Reported rather than dropped, so "quiet" can be told apart from
          // "filtered" — the same distinction this system draws everywhere.
          heldBack: held.map((h) => ({ title: h.signal.title, reason: h.reason })),
          policy,
        },
        emittedEvents: surfaced.map((s) => ({
          type: 'watch_signal_created' as const,
          actorType: 'agent' as const,
          actorId: FLOW_WATCH_DEFINITION.id,
          title: s.title,
          summary: s.detail,
          metadata: { key: s.key, surfaced: true, relevance: s.relevance, confidence: s.confidence },
        })),
        confidence: 1,
        nextRecommendedAction: surfaced[0]?.proposedAction ?? 'Nothing needs doing.',
      }
    },
  }
}
