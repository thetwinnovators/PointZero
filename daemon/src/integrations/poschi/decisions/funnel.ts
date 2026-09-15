// daemon/src/integrations/poschi/decisions/funnel.ts
//
// Where people stop, and where nobody can see whether they stopped.
//
// ── Drop-off is derived here, never sent ─────────────────────────────────────
//
// A sender that computes its own drop-off has already decided what the gap
// between two stages means, and the one decision that matters is whether the
// two stages are adjacent in the data as well as in the flow. They are not,
// whenever something between them emits no event — and a drop-off computed
// straight across that hole silently attributes a whole uninstrumented segment
// to the last step anyone could see.
//
// So this reads the stage list and refuses to subtract across a blind stage. A
// funnel with a hole in the middle yields drop-off for the parts either side of
// it and a named blind segment, rather than one confident number covering all
// three.
//
// ── The blind segment is the finding ─────────────────────────────────────────
//
// On a product with no instrumentation, the largest measured drop is almost
// never the largest real one — it is the largest one that happens to sit
// between two events that exist. Saying "the biggest drop is at checkout" when
// three steps before checkout are invisible is a claim about the instrumentation
// wearing the clothes of a claim about the users.

import type { PoschiMetricInput, PoschiStageInput } from '../ingest/schema.js'

export interface StageDrop {
  fromId: string
  fromName: string
  toId: string
  toName: string
  fromReached: number
  toReached: number
  /** Lost between the two, as a share of those who reached the first. */
  dropRate: number
  lost: number
}

export interface BlindSegment {
  /** The last stage anyone can see before the hole. Null when the funnel opens
   *  with an uninstrumented stage. */
  afterId: string | null
  afterName: string | null
  /** The stages nobody can see. */
  stageIds: string[]
  stageNames: string[]
  /** The next stage anyone can see. Null when the hole runs to the end. */
  beforeId: string | null
  beforeName: string | null
}

export interface FunnelReading {
  /** Drops between stages that are adjacent in the data, not merely in the
   *  flow. Empty when fewer than two consecutive stages are instrumented. */
  drops: StageDrop[]
  /** The largest measured drop, or null when none could be measured. */
  largestDrop: StageDrop | null
  blindSegments: BlindSegment[]
  instrumentedCount: number
  stageCount: number
  /** True when at least one stage emits nothing, which caps what any drop here
   *  can be said to mean. */
  hasBlindSpot: boolean
}

/** Whether this metric describes an ordered flow at all. */
export function isFunnel(metric: Pick<PoschiMetricInput, 'stages'>): boolean {
  return (metric.stages?.length ?? 0) >= 2
}

function named(stage: PoschiStageInput): string {
  return stage.name || stage.id
}

export function readFunnel(metric: Pick<PoschiMetricInput, 'stages'>): FunnelReading {
  const stages = metric.stages ?? []
  const drops: StageDrop[] = []
  const blindSegments: BlindSegment[] = []

  for (let i = 0; i < stages.length - 1; i++) {
    const from = stages[i]!
    const to = stages[i + 1]!
    // Adjacent in the data: both instrumented, both with a count.
    if (from.instrumented && to.instrumented && from.reached !== null && to.reached !== null) {
      if (from.reached <= 0) continue
      const lost = Math.max(0, from.reached - to.reached)
      drops.push({
        fromId: from.id, fromName: named(from),
        toId: to.id, toName: named(to),
        fromReached: from.reached, toReached: to.reached,
        lost, dropRate: lost / from.reached,
      })
    }
  }

  // Runs of uninstrumented stages, with the visible stages either side.
  let run: PoschiStageInput[] = []
  const flush = (endIndex: number) => {
    if (run.length === 0) return
    const startIndex = endIndex - run.length
    const after = startIndex - 1 >= 0 ? stages[startIndex - 1]! : null
    const before = endIndex < stages.length ? stages[endIndex]! : null
    blindSegments.push({
      afterId: after?.id ?? null,
      afterName: after ? named(after) : null,
      stageIds: run.map((s) => s.id),
      stageNames: run.map(named),
      beforeId: before?.id ?? null,
      beforeName: before ? named(before) : null,
    })
    run = []
  }
  for (const [i, s] of stages.entries()) {
    if (s.instrumented) flush(i)
    else run.push(s)
  }
  flush(stages.length)

  const largestDrop = drops.length
    ? drops.reduce((a, b) => (b.dropRate > a.dropRate ? b : a))
    : null

  return {
    drops,
    largestDrop,
    blindSegments,
    instrumentedCount: stages.filter((s) => s.instrumented).length,
    stageCount: stages.length,
    hasBlindSpot: blindSegments.length > 0,
  }
}

const pct = (v: number) => `${Math.round(v * 1000) / 10}%`

/**
 * What the funnel supports saying, in order of what a reader needs first.
 *
 * The blind segments lead. A largest-drop sentence read before them invites the
 * conclusion that the drop is the problem, and on a funnel with holes the only
 * honest reading is "this is the largest drop we can see".
 */
export function funnelLines(reading: FunnelReading): string[] {
  const out: string[] = []
  if (reading.stageCount === 0) return out

  out.push(
    `${reading.instrumentedCount} of ${reading.stageCount} stage(s) emit an event.`,
  )

  for (const b of reading.blindSegments) {
    const stages = b.stageNames.length === 1
      ? `"${b.stageNames[0]}"`
      : `${b.stageNames.length} stages (${b.stageNames.map((n) => `"${n}"`).join(', ')})`
    const where = b.afterName && b.beforeName
      ? `between "${b.afterName}" and "${b.beforeName}"`
      : b.afterName ? `after "${b.afterName}"`
        : b.beforeName ? `before "${b.beforeName}"` : 'across the whole flow'
    out.push(
      `Nobody can see ${stages} ${where} — those stages emit nothing, so anyone lost there is `
      + 'counted against the last step that does emit.',
    )
  }

  if (!reading.largestDrop) {
    out.push('No two consecutive stages both emit events, so no drop-off can be measured at all.')
    return out
  }

  const d = reading.largestDrop
  out.push(
    `Largest measured drop: ${pct(d.dropRate)} between "${d.fromName}" and "${d.toName}" `
    + `(${d.lost} of ${d.fromReached}).`,
  )
  if (reading.hasBlindSpot) {
    out.push(
      'That is the largest drop that CAN be seen, not necessarily the largest one. A stage that emits '
      + 'nothing cannot produce a drop however many people leave there.',
    )
  }
  return out
}
