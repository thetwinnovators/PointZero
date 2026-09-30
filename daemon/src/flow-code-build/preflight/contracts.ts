/**
 * What Build checks before it starts, and what the answers mean.
 *
 * ── Why this exists ──────────────────────────────────────────────────────
 *
 * On 2026-09-30 a run spent the best part of an hour failing in four different
 * places — 120s, then 300s, then 420s — while three real bugs were found and
 * fixed underneath it. None of them was the reason it failed. Ollama had
 * stopped generating, and a twelve-token prompt sent straight to it, with no
 * FlowAgent code in the path at all, timed out after 120 seconds.
 *
 * A ten-second check at the start would have said so. Instead the failure
 * arrived dressed as a timeout, which looks like a setting, so settings were
 * what got changed.
 *
 * ── The shape of an answer ───────────────────────────────────────────────
 *
 * Every check reports four things, and they are deliberately separate:
 *
 *  · `status` — what happened, for a person.
 *  · `measured` — numbers, for anything that wants to compare two machines or
 *    two days. This is the part that makes "is it slower than last week" a
 *    question with an answer.
 *  · `required` — whether Build can run at all without it. The critique loop
 *    needs a browser; nothing else does. Research is better with SearXNG and
 *    survives without it. Saying which is which here stops "degraded" and
 *    "broken" being the same word.
 *  · `detail` — what to do about it, when there is something to do.
 *
 * ── `slow` is a status, not a failure ────────────────────────────────────
 *
 * A model that answers a twelve-token prompt in nine seconds is working. It is
 * also telling you that an eight-phase build will take all afternoon, and that
 * is worth knowing *before* the afternoon rather than after. A check that could
 * only say pass or fail would have to call that a pass and say nothing.
 */

export type CheckStatus =
  /** Works, and fast enough not to comment on. */
  | 'ok'
  /** Works, but slowly enough that it will shape what Build can finish. */
  | 'slow'
  /** Does not work. */
  | 'failed'
  /** Not attempted — usually because something it depends on already failed. */
  | 'skipped'

export interface CheckResult {
  /** Stable identifier, for anything reading this rather than looking at it. */
  id: string
  /** What was checked, in the words a person would use. */
  label: string
  status: CheckStatus
  /** Whether Build can start a run without this. */
  required: boolean
  /** Wall-clock for the check itself. */
  ms: number
  /**
   * What to do about it. Present for anything that is not `ok`, and written as
   * an instruction rather than a diagnosis — "start Ollama" beats "Ollama is
   * not running", which the status already said.
   */
  detail?: string
  /** Numbers worth keeping: latencies, token counts, versions. */
  measured?: Record<string, number | string | boolean>
}

export interface PreflightReport {
  /** True when every *required* check passed. Optional ones may be anything. */
  ok: boolean
  /** ISO. */
  startedAt: string
  /** Wall-clock for the whole report. */
  ms: number
  checks: CheckResult[]
  /** The ids of required checks that failed — what to fix, in order. */
  blocking: string[]
  /** Optional checks that failed: things Build can start without, and worse for. */
  degraded: string[]
  /** One line, for the top of a screen or a log. */
  summary: string
}

/**
 * How long each check may take before it is called a failure.
 *
 * Short on purpose. The whole value of this is finding out quickly — a
 * preflight that can itself hang for seven minutes is just the problem again
 * with a different name. The generation budget is the one that matters: a
 * healthy 7B on this hardware answers a twelve-token prompt in well under ten
 * seconds, so thirty is generous rather than tight.
 */
export const PREFLIGHT_TIMEOUTS = {
  reachable: 5_000,
  models: 5_000,
  generate: 30_000,
  toolCall: 60_000,
  workspace: 5_000,
  command: 20_000,
  searxng: 10_000,
  browser: 30_000,
} as const

/**
 * Above this, a working capability is reported as `slow`.
 *
 * Not arbitrary: the tool-call figure is what was actually measured on this
 * machine while it was healthy, where calls returned between 0.4s and 19s and a
 * good minute produced 29 of them. A tool call taking longer than half a minute
 * is not the machine this was tuned for.
 */
export const SLOW_THRESHOLDS = {
  generateMs: 10_000,
  toolCallMs: 30_000,
  searxngMs: 5_000,
} as const
