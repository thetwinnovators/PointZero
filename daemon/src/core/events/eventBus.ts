// daemon/src/core/events/eventBus.ts
//
// The backbone (§6.4). Modules react to each other through this rather than by
// reaching into each other's state.
//
// A local typed emitter over the append-only event table — no broker, no queue
// service, per §6.3. Three things it does that a bare EventEmitter does not,
// each of which is a bug this architecture would otherwise have:
//
//   Persist first, then notify. A subscriber that fires before the row is
//   written can read a world that does not yet contain the event it is
//   reacting to.
//
//   Isolate subscribers. One throwing handler must not prevent the others from
//   running, and must not fail the action that emitted the event — the work
//   already happened; the notification failing does not undo it.
//
//   Refuse re-entrant storms. A handler that emits synchronously into its own
//   subscription is a loop, and the depth guard turns an unbounded recursion
//   into a reported error.

import type { FlowEvent, FlowEventInput, FlowEventType } from '../contracts/index.js'
import type { FlowOsStore } from '../store/flowOsStore.js'

export type EventHandler = (event: FlowEvent) => void | Promise<void>

export interface Subscription {
  /** Event types to receive. Omit for every type. */
  types?: FlowEventType[]
  handler: EventHandler
  /** Names the subscriber in warnings. A silent throwing handler is impossible
   *  to find otherwise. */
  label: string
}

/** How deep a chain of handler-emitted events may go before it is treated as a
 *  loop. Legitimate cascades are shallow: an event triggers a reaction, which
 *  may record one consequence. Five is generous. */
export const MAX_EMIT_DEPTH = 5

export class EventLoopError extends Error {}

export class FlowEventBus {
  private subs: Array<Subscription & { id: number }> = []
  private nextId = 1
  private depth = 0

  constructor(
    private readonly store: FlowOsStore,
    private readonly onHandlerError: (label: string, err: unknown, event: FlowEvent) => void =
      (label, err, event) => console.warn(`[events] subscriber "${label}" threw on ${event.type}:`, err),
  ) {}

  subscribe(sub: Subscription): () => void {
    const id = this.nextId++
    this.subs.push({ ...sub, id })
    return () => { this.subs = this.subs.filter((s) => s.id !== id) }
  }

  /**
   * Record an event and notify whoever is listening.
   *
   * Returns the persisted event so a caller can reference its id. Handler
   * failures are reported, never rethrown: the state change that produced this
   * event has already happened, and failing the emit would misreport it as
   * having not happened.
   */
  async emit(input: FlowEventInput): Promise<FlowEvent> {
    if (this.depth >= MAX_EMIT_DEPTH) {
      // Reported rather than thrown into the caller: the emitting work is still
      // valid, and an event storm is a wiring fault to fix, not a reason to
      // fail the task that noticed it.
      const err = new EventLoopError(
        `event depth ${this.depth} exceeded while emitting ${input.type} — a subscriber is probably emitting into its own subscription`,
      )
      this.onHandlerError('event-bus', err, { ...input, id: '', entityIds: [], createdAt: '' } as FlowEvent)
      return this.store.appendEvent(input)
    }

    // Persisted before anything is notified.
    const event = this.store.appendEvent(input)

    const listeners = this.subs.filter((s) => !s.types || s.types.includes(event.type))
    this.depth++
    try {
      // Sequential on purpose. These handlers write to the same SQLite file,
      // and interleaving them buys nothing while making ordering
      // unreproducible when something goes wrong.
      for (const sub of listeners) {
        try {
          await sub.handler(event)
        } catch (err) {
          this.onHandlerError(sub.label, err, event)
        }
      }
    } finally {
      this.depth--
    }
    return event
  }

  /** Subscriber labels, for the diagnostics endpoint. */
  subscriberLabels(): string[] {
    return this.subs.map((s) => s.label)
  }
}
