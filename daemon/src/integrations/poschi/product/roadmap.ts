// daemon/src/integrations/poschi/product/roadmap.ts
//
// What to do first, and why that order.
//
// ── The sequence is the content ──────────────────────────────────────────────
//
// A roadmap that lists the same items in a different order is a different
// roadmap, so the ordering rule has to be stated and has to be checkable. It is
// this: an item goes above everything that cannot begin until it is done.
// Nothing here is ordered by size, by how impressive it sounds, or by a score
// somebody assigned — a number like "impact 8, effort 3" is an opinion wearing
// arithmetic, and this has no data that would support one.
//
// ── What each phase means ────────────────────────────────────────────────────
//
// NOW      nothing blocks it, and something else waits on it.
// NEXT     it waits on something in NOW, and is ready the moment that lands.
// LATER    it waits on a decision or a feature nobody has committed to, so a
//          date would be fiction.
//
// A phase is therefore a statement about dependency, not about enthusiasm.

import type { Opportunity } from './opportunities.js'

export type Phase = 'now' | 'next' | 'later'

export interface RoadmapItem {
  phase: Phase
  opportunity: Opportunity
  /** Why it sits in this phase, in terms of what blocks it and what it blocks. */
  placement: string
}

export interface Roadmap {
  items: RoadmapItem[]
  /** The rule, printed, so a reader who disagrees can see what produced the
   *  order rather than arguing with a mood. */
  rule: string
}

const PHASE_LABEL: Record<Phase, string> = {
  now: 'Now',
  next: 'Next',
  later: 'Later',
}

export function phaseLabel(p: Phase): string {
  return PHASE_LABEL[p]
}

/**
 * The roadmap.
 *
 * Built from the dependency text each opportunity already carries, rather than
 * from a separate judgement — two places deciding what blocks what is how a
 * roadmap ends up disagreeing with its own briefs.
 */
export function buildRoadmap(opportunities: Opportunity[]): Roadmap {
  // What is depended upon, so an item can be told it is holding others up.
  const blocking = new Map<string, number>()
  for (const o of opportunities) {
    for (const d of o.dependencies) {
      const key = d.toLowerCase()
      blocking.set(key, (blocking.get(key) ?? 0) + 1)
    }
  }
  const pipelineWaiters = opportunities.filter(
    (o) => (o.blockedBy ?? []).includes('event-pipeline'),
  ).length

  const items: RoadmapItem[] = opportunities.map((o) => {
    // The flag, not the wording. Reading the dependency prose put the event
    // pipeline last because one of its dependencies contained the word
    // "decision" — and the five funnels that require it sat above it.
    const waitsOnDecision = o.awaitingDecision === true
    const waitsOnWork = !waitsOnDecision && (o.blockedBy ?? []).length > 0

    if (waitsOnDecision) {
      return {
        phase: 'later',
        opportunity: o,
        placement: 'Waits on a decision nobody has made yet, so any date for it would be invented. '
          + 'It moves the moment the question in its validation step is answered — which could be '
          + 'this week, and would cost a conversation rather than a sprint.',
      }
    }

    if (waitsOnWork) {
      return {
        phase: 'next',
        opportunity: o,
        placement: `Waits on ${(o.blockedBy ?? []).join(' and ')}. Starting it earlier would mean `
          + 'writing calls to something that is not there yet.',
      }
    }

    const blocks = o.id === 'event-pipeline' && pipelineWaiters > 0
      ? `${pipelineWaiters} other items cannot begin until this exists, which is the only reason it `
        + 'is first — it is not the most interesting thing on the list.'
      : 'Nothing blocks it, and it needs no decision first.'

    return { phase: 'now', opportunity: o, placement: blocks }
  })

  const order: Record<Phase, number> = { now: 0, next: 1, later: 2 }
  const grade: Record<Opportunity['status'], number> = {
    verified: 0, indicated: 1, hypothesis: 2,
  }

  items.sort((a, b) => (
    order[a.phase] - order[b.phase]
    // Inside a phase, the thing others wait on comes first, then the
    // best-evidenced.
    || Number(b.opportunity.id === 'event-pipeline') - Number(a.opportunity.id === 'event-pipeline')
    || grade[a.opportunity.status] - grade[b.opportunity.status]
  ))

  return {
    items,
    rule: 'Ordered by dependency, not by size or by score. An item sits above everything that cannot '
      + 'begin until it is done; an item waiting on a decision sits last, because a date for it '
      + 'would be fiction rather than a plan.',
  }
}

/** The one-line reason a phase exists, printed above its items. */
export function phaseRationale(phase: Phase, items: RoadmapItem[]): string {
  const n = items.length
  switch (phase) {
    case 'now':
      return `${n} item${n === 1 ? '' : 's'} nothing blocks. Everything else on this roadmap is `
        + 'waiting on one of them, on a decision, or on both.'
    case 'next':
      return `${n} item${n === 1 ? '' : 's'} ready the moment the work above lands. Each is a `
        + 'known shape of work rather than a question — the uncertainty was resolved by the phase '
        + 'before it.'
    case 'later':
      return `${n} item${n === 1 ? '' : 's'} waiting on a decision, not on engineering time. They `
        + 'are last because nobody can schedule them honestly, not because they matter least — one '
        + 'of them may be the most important thing here once the question is answered.'
  }
}
