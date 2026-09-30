/**
 * The run's event stream (spec §8).
 *
 * Per run rather than global, because the UI watches one run and a global bus
 * would make every subscriber filter. Events are fire-and-forget: a slow or
 * disconnected listener must never be able to stall a phase, so emit does not
 * await and a throwing listener is contained rather than propagated.
 *
 * A late subscriber misses what it missed. That is deliberate — the run record
 * is the source of truth for state, and the stream is only for watching it
 * change. Anything that needs the current picture reads the run.
 */

import type { Phase, PhaseStatus, RunStatus } from './contracts.js'

export type BuildEvent =
  | { type: 'phase.started'; runId: string; phase: Phase; model: string | null; at: string }
  | { type: 'phase.completed'; runId: string; phase: Phase; evidence: string[]; outputs: string[]; at: string }
  | { type: 'phase.blocked'; runId: string; phase: Phase; reason: string; at: string }
  | { type: 'phase.status'; runId: string; phase: Phase; status: PhaseStatus; at: string }
  | { type: 'gate.halted'; runId: string; total: number; reason: string; at: string }
  | { type: 'approval.requested'; runId: string; id: string; action: string; reason: string; at: string }
  | { type: 'tool.called'; runId: string; phase: Phase; tool: string; at: string }
  | { type: 'tool.result'; runId: string; phase: Phase; tool: string; ok: boolean; ms: number; at: string }
  | { type: 'log.line'; runId: string; line: string; at: string }
  | { type: 'run.status'; runId: string; status: RunStatus; at: string }
  | { type: 'run.done'; runId: string; status: RunStatus; at: string }

export type EventListener = (event: BuildEvent) => void

/**
 * `BuildEvent` with `at` optional — the bus stamps it.
 *
 * Written as a conditional over a naked type parameter so it *distributes*
 * across the union. A plain `Omit<BuildEvent, 'at'>` collapses the union to its
 * common keys, which silently rejects every event that carries a `phase`.
 */
type WithoutAt<T> = T extends { at: string } ? Omit<T, 'at'> & { at?: string } : T
export type EmittableEvent = WithoutAt<BuildEvent>

export interface EventBus {
  emit(event: EmittableEvent): void
  subscribe(runId: string, listener: EventListener): () => void
  /** Number of live listeners — used by tests and by the SSE route's logging. */
  listenerCount(runId: string): number
}

export function createEventBus(): EventBus {
  const byRun = new Map<string, Set<EventListener>>()

  return {
    emit(partial) {
      const event = { ...partial, at: partial.at ?? new Date().toISOString() } as BuildEvent
      const listeners = byRun.get(event.runId)
      if (!listeners) return
      for (const listener of listeners) {
        try {
          listener(event)
        } catch {
          // A listener that throws is a broken consumer, not a broken run. The
          // phase that emitted this is mid-flight and must not unwind because
          // something downstream could not cope with a notification.
        }
      }
    },

    subscribe(runId, listener) {
      let set = byRun.get(runId)
      if (!set) { set = new Set(); byRun.set(runId, set) }
      set.add(listener)
      return () => {
        set?.delete(listener)
        if (set && set.size === 0) byRun.delete(runId)
      }
    },

    listenerCount: (runId) => byRun.get(runId)?.size ?? 0,
  }
}
