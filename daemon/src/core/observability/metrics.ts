// daemon/src/core/observability/metrics.ts
//
// §21.3 runtime metrics, and §21.3's last line: "Translate these into simple,
// understandable user-facing language."
//
// ── Rates need denominators ──────────────────────────────────────────────────
//
// Every rate here is returned with the count it was computed from, and every
// one is `null` rather than 0 when there is nothing to divide by. A success
// rate of 0% from zero runs and a success rate of 0% from forty runs are
// opposite facts, and a dashboard that renders them identically is worse than
// one showing nothing — the first is "no data", the second is "everything is
// broken", and only one of them should ruin someone's morning.
//
// ── Blocked is not failed, again ─────────────────────────────────────────────
//
// The same distinction the rest of the system draws. A run blocked by a dead
// tool does not count against an agent's success rate, because the agent did
// nothing wrong. Folding them together would make a healthy agent look
// unreliable every time the web was down.

import type { FlowOsStore } from '../store/flowOsStore.js'

export interface Rate {
  /** 0-1, or null when there was nothing to measure. */
  value: number | null
  /** What the rate was computed from, so a small sample is visible as one. */
  sample: number
  /** The same fact in words, for the UI. */
  label: string
}

export interface AgentMetrics {
  agentId: string
  runs: number
  completed: number
  failed: number
  blocked: number
  successRate: Rate
  medianDurationMs: number | null
}

export interface RuntimeMetrics {
  agents: AgentMetrics[]
  tasks: {
    total: number
    blocked: number
    failed: number
    medianDurationMs: number | null
    retriedCount: number
    completionRate: Rate
  }
  approvals: {
    pending: number
    answered: number
    denialRate: Rate
    medianResponseMs: number | null
    oldestPendingAgeMs: number | null
  }
  learning: {
    evidence: number
    outcomes: number
    lessons: number
    memoryProposed: number
    memoryApproved: number
    memoryRejected: number
    promotionRate: Rate
  }
  tools: {
    failures: number
  }
}

const median = (xs: number[]): number | null => {
  if (xs.length === 0) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2)
}

/**
 * A rate that refuses to divide by zero and says so in words.
 *
 * `emptyLabel` is required rather than defaulted, because the honest thing to
 * say when there is no data is specific to what was being measured — "no runs
 * yet" and "nothing has been asked" are both better than a generic blank.
 */
export function rate(numerator: number, denominator: number, emptyLabel: string, unit = ''): Rate {
  if (denominator <= 0) return { value: null, sample: 0, label: emptyLabel }
  const value = numerator / denominator
  return {
    value,
    sample: denominator,
    label: `${Math.round(value * 100)}%${unit} of ${denominator}`,
  }
}

const durationOf = (startedAt?: string, completedAt?: string): number | null => {
  if (!startedAt || !completedAt) return null
  const ms = Date.parse(completedAt) - Date.parse(startedAt)
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

export function computeMetrics(store: FlowOsStore, agentIds: string[], now: Date = new Date()): RuntimeMetrics {
  const allRuns = store.listRuns({ limit: 1000 })
  const allTasks = store.listTasks({ limit: 1000 })
  const approvals = store.listApprovals({ limit: 500 })
  const candidates = store.listMemoryCandidates({ limit: 500 })

  const agents: AgentMetrics[] = agentIds.map((agentId) => {
    const runs = allRuns.filter((r) => r.agentId === agentId)
    const completed = runs.filter((r) => r.status === 'completed').length
    const failed = runs.filter((r) => r.status === 'failed').length
    const blocked = runs.filter((r) => r.status === 'blocked').length
    // Blocked runs are excluded from the denominator, not counted as failures —
    // the agent was never given the chance to succeed or fail.
    const attempted = completed + failed
    return {
      agentId,
      runs: runs.length,
      completed,
      failed,
      blocked,
      successRate: rate(completed, attempted, runs.length ? 'only blocked runs so far' : 'has not run yet'),
      medianDurationMs: median(
        runs.map((r) => durationOf(r.startedAt, r.completedAt)).filter((x): x is number => x != null),
      ),
    }
  })

  const finishedTasks = allTasks.filter((t) => t.completedAt)
  const settled = allTasks.filter((t) => ['completed', 'failed', 'cancelled'].includes(t.status))

  const answered = approvals.filter((a) => a.status === 'approved' || a.status === 'denied')
  const pending = approvals.filter((a) => a.status === 'pending')
  const oldestPending = pending
    .map((a) => now.getTime() - Date.parse(a.requestedAt))
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => b - a)[0]

  const approved = candidates.filter((c) => c.lifecycle === 'approved').length
  const rejected = candidates.filter((c) => c.lifecycle === 'rejected').length

  return {
    agents,
    tasks: {
      total: allTasks.length,
      blocked: allTasks.filter((t) => t.status === 'blocked').length,
      failed: allTasks.filter((t) => t.status === 'failed').length,
      medianDurationMs: median(
        finishedTasks.map((t) => durationOf(t.startedAt, t.completedAt)).filter((x): x is number => x != null),
      ),
      retriedCount: allTasks.filter((t) => t.attempts > 1).length,
      completionRate: rate(
        allTasks.filter((t) => t.status === 'completed').length,
        settled.length,
        'nothing has finished yet',
      ),
    },
    approvals: {
      pending: pending.length,
      answered: answered.length,
      denialRate: rate(
        answered.filter((a) => a.status === 'denied').length,
        answered.length,
        'nothing has been answered yet',
      ),
      medianResponseMs: median(
        answered
          .map((a) => durationOf(a.requestedAt, a.resolvedAt))
          .filter((x): x is number => x != null),
      ),
      oldestPendingAgeMs: oldestPending ?? null,
    },
    learning: {
      evidence: store.listEvidence({ limit: 1000 }).length,
      outcomes: store.listOutcomes(1000).length,
      lessons: store.listLessons(1000).length,
      memoryProposed: candidates.length,
      memoryApproved: approved,
      memoryRejected: rejected,
      promotionRate: rate(approved, approved + rejected, 'nothing has been decided yet'),
    },
    tools: {
      failures: store.listEvents({ types: ['tool_failed'], limit: 500 }).length,
    },
  }
}

/**
 * The one-line summary for the top of Agent Watch.
 *
 * Deliberately refuses to say "healthy" on no evidence. A system that has never
 * run anything is not healthy, it is untested, and those read very differently
 * to someone deciding whether to trust it.
 */
/**
 * @param o Counts the caller has already split. `blocked` is the number still
 *   waiting on something that could change; `setAside` the number that cannot
 *   clear by waiting and are held for a person to decide. Left out, this reads
 *   every blocked task as the first kind, which is what it did before the two
 *   were distinguishable.
 */
export function healthSummary(
  m: RuntimeMetrics,
  o: { blocked?: number; setAside?: number } = {},
): string {
  if (m.tasks.total === 0) return 'Nothing has run yet.'

  const blocked = o.blocked ?? m.tasks.blocked
  const setAside = o.setAside ?? 0

  const parts: string[] = []
  if (m.approvals.pending > 0) parts.push(`${m.approvals.pending} waiting on you`)
  if (blocked > 0) parts.push(`${blocked} blocked`)
  // Named separately because the two ask different things of the reader. A
  // blocked task might clear on its own; this one is a question addressed to
  // them, and calling it "blocked" alongside the other kind made the board read
  // as degraded for as long as the question went unanswered.
  if (setAside > 0) parts.push(`${setAside} need${setAside === 1 ? 's' : ''} a decision`)
  if (m.tasks.failed > 0) parts.push(`${m.tasks.failed} failed`)

  if (parts.length === 0) {
    return m.tasks.completionRate.value === null
      ? 'Work is under way; nothing has finished yet.'
      : `Nothing needs attention — ${m.tasks.completionRate.label} of settled work completed.`
  }
  return parts.join(' · ')
}
