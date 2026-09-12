// daemon/src/core/orchestrator/blockage.ts
//
// Why a task actually stopped, as opposed to which agent was holding it.
//
// ── The thing this fixes ─────────────────────────────────────────────────────
//
// A blocked task names the agent that gave up. That agent is almost never the
// problem. A real chain from this machine:
//
//   flow-research  completed   1 evidence record from 13 sources · 24 rejected
//   venture-flow   completed   No testable hypothesis — the evidence never
//                              names a group who has this problem
//   flow-critic    completed   research more — 2 of 6 checks failed
//   flow-lab       BLOCKED     The hypothesis is not testable
//
// Flow Lab is the one marked blocked and the only one that did nothing wrong.
// Reading its message tells you a hypothesis was untestable; it does not tell
// you that the single surviving source was a British Council IELTS booking page
// and the search had gone hunting in the travel industry. The useful fact is
// four rows up, recorded on a run that says `completed`.
//
// ── Why this is a pure function ──────────────────────────────────────────────
//
// It takes records and returns a report. No store, no clock, no registry — so
// the awkward cases (a retried run, a chain with no shortfall anywhere, a
// single-run task) are all testable directly rather than through a fixture that
// has to drive a whole task to get there.
//
// ── Retries collapse by keeping the latest run per agent ─────────────────────
//
// Runs accumulate: a task retried three times has three Flow Lab runs and one
// of everything else. Walking them all would report the same agent repeatedly
// and lose the shape. Keeping the most recent run per agent and ordering by
// when it happened reconstructs the chain as it currently stands, which is the
// chain someone is asking about.

import type { AgentRun, AgentRunStatus, AgentShortfall } from '../contracts/index.js'

export interface BlockageChainLink {
  agentId: string
  agentName: string
  status: AgentRunStatus
  summary: string
  shortfall?: AgentShortfall
  at: string
}

export interface BlockageReport {
  taskId: string
  taskTitle: string

  /** Where work stopped — the run that reported blocked. */
  stoppedAt: BlockageChainLink | null

  /**
   * Where it broke: the earliest run that recorded a shortfall.
   *
   * Equal to `stoppedAt` when nothing upstream said anything, which is the
   * honest answer rather than a guess at a culprit.
   */
  origin: BlockageChainLink | null

  /** Every agent that touched the task, oldest first, retries collapsed. */
  chain: BlockageChainLink[]

  /**
   * Whether waiting could clear this.
   *
   * Null when no run said either way. Null is not false: a task nobody
   * annotated may well recover, and reporting "this will never clear" on
   * missing information would be the same fabrication this module exists to
   * remove.
   */
  selfClearing: boolean | null

  /** One sentence, origin first. What goes in the event and the rail. */
  headline: string

  /** What would move it. Empty when nothing recorded a route out. */
  nextAction: string
}

/**
 * Most recent run per agent, oldest first. See the retry note above.
 *
 * `runs` must arrive OLDEST FIRST, and that requirement is load-bearing rather
 * than tidiness. `startedAt` is an ISO string with millisecond resolution, so
 * two runs started back-to-back routinely share one — the store breaks that tie
 * on rowid and this has no rowid to break it with. Sorting on the timestamp
 * alone would then order same-millisecond runs arbitrarily, and "arbitrarily"
 * here means naming the wrong agent as the origin, which is the one thing this
 * module must never do.
 *
 * So the sort below is stable and the caller's order survives every tie. The
 * real caller reverses `listRuns`, whose ordering already accounts for this.
 */
export function chainOf(runs: AgentRun[], nameOf: (id: string) => string = (id) => id): BlockageChainLink[] {
  const latest = new Map<string, AgentRun>()
  // Last writer wins on equal timestamps, so a retry replaces the run it
  // repeats rather than being discarded as "not newer".
  for (const run of runs) {
    const seen = latest.get(run.agentId)
    if (!seen || Date.parse(run.startedAt) >= Date.parse(seen.startedAt)) latest.set(run.agentId, run)
  }
  // Array.prototype.sort is stable per spec, which is what preserves the
  // caller's order for same-millisecond runs.
  return [...latest.values()]
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    .map((run) => ({
      agentId: run.agentId,
      agentName: nameOf(run.agentId),
      status: run.status,
      summary: run.outputSummary ?? run.error ?? '',
      shortfall: run.shortfall,
      at: run.startedAt,
    }))
}

/** Trim a sentence for a headline without cutting mid-word. */
function clip(text: string, max = 150): string {
  const t = String(text ?? '').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.,;:\s]+$/, '')}…`
}

/**
 * Build the report.
 *
 * `task` is deliberately the minimum — an id, a title and a status — so this
 * can be called with a record from anywhere without dragging the whole task
 * shape into the signature.
 */
export function explainBlockage(
  task: { id: string; title: string; status: string; statusMessage?: string },
  runs: AgentRun[],
  nameOf: (id: string) => string = (id) => id,
): BlockageReport {
  const chain = chainOf(runs, nameOf)

  // The last run that reported blocked. Falling back to the final link covers
  // the case where the task is blocked but no run is — a tool refusal, say,
  // which blocks before any agent executes.
  const stoppedAt = [...chain].reverse().find((l) => l.status === 'blocked') ?? chain[chain.length - 1] ?? null

  // Earliest, not strongest. A chain degrades forwards: the first agent to run
  // short is why every later one did, and picking the worst-sounding shortfall
  // would usually land on the last link, which is the one already named.
  const origin = chain.find((l) => l.shortfall) ?? stoppedAt

  const selfClearing = origin?.shortfall ? origin.shortfall.selfClearing : null

  const headline = (() => {
    if (!stoppedAt) {
      return task.statusMessage
        ? `${task.title} is blocked: ${clip(task.statusMessage)}`
        : `${task.title} is blocked, and no agent run recorded why.`
    }
    const stopped = `${stoppedAt.agentName} stopped: ${clip(stoppedAt.summary || task.statusMessage || 'no reason recorded')}`
    if (!origin || origin.agentId === stoppedAt.agentId || !origin.shortfall) return stopped
    // The whole point of the report: name the earlier agent, and say what it
    // had rather than repeating that a later one was unhappy about it.
    return `${stopped} — but the chain broke earlier, at ${origin.agentName}: ${clip(origin.shortfall.had, 110)}`
  })()

  const nextAction = origin?.shortfall?.needed ?? ''

  return {
    taskId: task.id,
    taskTitle: task.title,
    stoppedAt,
    origin,
    chain,
    selfClearing,
    headline,
    nextAction,
  }
}

/**
 * The report as lines, for a drawer or a terminal.
 *
 * Separate from the structure on purpose — the event carries `headline`, the
 * UI renders `chain` its own way, and this is for the places that want
 * something already readable. Marks the origin so the eye lands on it, since
 * the point of the whole exercise is that it is not the last row.
 */
export function renderBlockage(report: BlockageReport): string {
  const lines = [report.headline, '']
  for (const link of report.chain) {
    const mark = link.agentId === report.origin?.agentId && link.shortfall ? '▸' : ' '
    lines.push(`${mark} ${link.agentName.padEnd(16)} ${link.status.padEnd(10)} ${clip(link.summary, 90)}`)
    if (link.shortfall) {
      lines.push(`${' '.repeat(30)}needed: ${link.shortfall.needed}`)
      lines.push(`${' '.repeat(30)}had:    ${link.shortfall.had}`)
    }
  }
  if (report.nextAction) lines.push('', `Next: ${report.nextAction}`)
  if (report.selfClearing === false) {
    lines.push('This will not clear on its own — retrying it changes nothing.')
  }
  return lines.join('\n')
}
