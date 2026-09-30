/**
 * The two ways a build run is stopped from going round forever.
 *
 *  · A budget of tool calls per phase, so a model that loops on `list_files`
 *    costs a bounded amount rather than an unbounded one.
 *  · A repeat-failure cap: three attempts at *the same* error and the node is
 *    blocked (spec §6). The point is the word "same" — a model that fixes one
 *    error and uncovers the next is making progress and should not be cut off,
 *    while one retrying the identical failure with cosmetic edits should be.
 *
 * Which means the interesting part here is `signatureOf`. Comparing raw error
 * strings would never match: they carry absolute paths, line numbers, ports and
 * timings that shift between attempts. Comparing too loosely is worse — every
 * error collapses to "error" and the first two unrelated failures block the
 * run. So it normalises the parts that legitimately vary and keeps the rest.
 */

export interface LimiterOptions {
  /** Tool calls one phase may make before it is cut off. */
  maxToolCallsPerPhase?: number
  /** Attempts at the same error before the node is blocked. */
  maxRepeats?: number
}

export interface Verdict {
  ok: boolean
  reason?: string
}

export interface FailureVerdict {
  /** How many times this signature has now been seen in this phase. */
  repeats: number
  blocked: boolean
  signature: string
  reason?: string
}

const DEFAULTS = { maxToolCallsPerPhase: 120, maxRepeats: 3 }

/**
 * Reduce an error message to what identifies it across attempts.
 *
 * Everything replaced here is something that changes between two runs of the
 * same failure; everything kept is something that would differ between two
 * different failures.
 */
export function signatureOf(message: string): string {
  return String(message ?? '')
    .toLowerCase()
    // Windows and POSIX absolute paths — the same error reported from a
    // different workspace is the same error.
    .replace(/[a-z]:\\[^\s:]+/g, '<path>')
    .replace(/\/[^\s:]{2,}/g, '<path>')
    // Positions and identifiers that move as the file is edited.
    .replace(/\b(line|col|column)\s*\d+/g, '$1 <n>')
    .replace(/:\d+:\d+/g, ':<n>:<n>')
    .replace(/\b[0-9a-f]{7,40}\b/g, '<hash>')
    .replace(/\b\d+(\.\d+)?(ms|s|kb|mb)\b/g, '<measure>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)
}

interface PhaseState {
  toolCalls: number
  failures: Map<string, number>
}

export interface Limiter {
  /** Charge one tool call to a phase. */
  tool(phase: string): Verdict
  /** Record a failed attempt; tells you whether this phase is now blocked. */
  failure(phase: string, message: string): FailureVerdict
  /**
   * Clear a phase's counters, and those of every unit charged under it.
   *
   * Budget keys are namespaced — `implementation:scaffold` sits under
   * `implementation` — so clearing a phase has to clear its children or a
   * re-run inherits the spent purse that stopped the last attempt.
   */
  reset(phase: string): void
  /** For the run record: what each phase has spent. */
  snapshot(): Record<string, { toolCalls: number; distinctFailures: number; worstRepeat: number }>
}

export function createLimiter(opts: LimiterOptions = {}): Limiter {
  const maxToolCalls = opts.maxToolCallsPerPhase ?? DEFAULTS.maxToolCallsPerPhase
  const maxRepeats = opts.maxRepeats ?? DEFAULTS.maxRepeats
  const phases = new Map<string, PhaseState>()

  const state = (phase: string): PhaseState => {
    let s = phases.get(phase)
    if (!s) { s = { toolCalls: 0, failures: new Map() }; phases.set(phase, s) }
    return s
  }

  return {
    tool(phase) {
      const s = state(phase)
      if (s.toolCalls >= maxToolCalls) {
        return { ok: false, reason: `phase '${phase}' has used its budget of ${maxToolCalls} tool calls` }
      }
      s.toolCalls++
      return { ok: true }
    },

    failure(phase, message) {
      const s = state(phase)
      const signature = signatureOf(message)
      const repeats = (s.failures.get(signature) ?? 0) + 1
      s.failures.set(signature, repeats)
      if (repeats >= maxRepeats) {
        return {
          repeats,
          blocked: true,
          signature,
          reason: `the same failure has survived ${repeats} attempts in phase '${phase}'`,
        }
      }
      return { repeats, blocked: false, signature }
    },

    reset(phase) {
      phases.delete(phase)
      const prefix = `${phase}:`
      for (const key of [...phases.keys()]) {
        if (key.startsWith(prefix)) phases.delete(key)
      }
    },

    snapshot() {
      const out: Record<string, { toolCalls: number; distinctFailures: number; worstRepeat: number }> = {}
      for (const [phase, s] of phases) {
        out[phase] = {
          toolCalls: s.toolCalls,
          distinctFailures: s.failures.size,
          worstRepeat: s.failures.size ? Math.max(...s.failures.values()) : 0,
        }
      }
      return out
    },
  }
}
