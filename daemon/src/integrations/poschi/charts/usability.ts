// daemon/src/integrations/poschi/charts/usability.ts
//
// The usability data, prepared for drawing.
//
// ── Why this file exists ─────────────────────────────────────────────────────
//
// Stages and pages were ingested, validated, scanned for personal fields and
// then read by nothing. The funnel reader used the stages for decisions; the
// pages were read by no one at all. So the two questions an owner actually asks
// — where do people stop, and which screens are they stuck on — were answered
// nowhere in a report about their product.
//
// ── The rule that shapes every number below ──────────────────────────────────
//
// A stage nobody instrumented arrives as `reached: null`, and it has to leave
// here as null too. The moment it becomes a zero it draws an empty bar, and an
// empty bar is read as "everybody dropped out here" — the opposite of "nobody
// looked". The same applies to every rate: a rate whose denominator is missing
// is not a rate, and `null` is the honest answer. Nothing here substitutes a
// zero for an absence, and the renderer draws the two differently.
//
// ── Rates are derived, never accepted ────────────────────────────────────────
//
// Exit rate and stall rate are computed from counts held here. A sender that
// supplies its own rate has already chosen a denominator, and which denominator
// is the whole question — exits over visits and exits over sessions differ by
// however many people came back.

import type { PoschiMetricInput, PoschiReportInput } from '../ingest/schema.js'
import { readFunnel, type FunnelReading } from '../decisions/funnel.js'

/** One step of the funnel, with what can and cannot be said about it. */
export interface FunnelStep {
  id: string
  name: string
  /** How many reached it. Null when the step emits no event — never zero. */
  reached: number | null
  instrumented: boolean
  event: string | null
  note: string
  /** Share of the first instrumented step. Null when either end is blind. */
  shareOfEntry: number | null
  /** Lost since the previous step. Null unless BOTH steps are instrumented,
   *  because a drop measured across a blind step is a claim about the
   *  instrumentation dressed as a claim about the users. */
  dropFromPrevious: { lost: number; rate: number } | null
  /** True when the step before this one emits nothing, so no drop is available
   *  here and the reader needs to know why rather than see a blank. */
  afterBlind: boolean
}

/** One surface. Never one visitor's path through it. */
export interface SurfaceRow {
  path: string
  name: string
  visits: number | null
  exits: number | null
  /** exits ÷ visits. Null when either is missing. */
  exitRate: number | null
  stalls: number | null
  stallRate: number | null
  medianDwellMs: number | null
  clickThroughRate: number | null
  note: string
}

export interface UsabilityReading {
  metricId: string
  title: string
  steps: FunnelStep[]
  /** Drops and blind segments, from the same reader the decisions use, so the
   *  picture and the prose cannot disagree. */
  reading: FunnelReading
  surfaces: SurfaceRow[]
  /** What the sender counts as a stall. Null when they never said — in which
   *  case the stall column is withheld rather than shown against a threshold
   *  the reader would have to invent. */
  stallDefinition: string | null
  /** True when at least one step emits nothing. Everything drawn from this
   *  funnel is capped by it. */
  hasBlindSpot: boolean
}

export const USABILITY_FOOTNOTE =
  'Totals, never individual people. A step that sends back no data is shaded rather than drawn as an '
  + 'empty bar — "nobody got here" and "nobody is counting" look identical otherwise.'

const rate = (top: number | null, bottom: number | null): number | null =>
  top === null || bottom === null || bottom <= 0 ? null : top / bottom

function stepsOf(metric: PoschiMetricInput): FunnelStep[] {
  const stages = metric.stages ?? []
  // The entry is the first step anyone can see. Sharing against an
  // uninstrumented first step would divide by a number nobody measured.
  const entry = stages.find((s) => s.instrumented && s.reached !== null)?.reached ?? null

  return stages.map((s, i) => {
    const prev = i > 0 ? stages[i - 1]! : null
    const measurable = !!prev && prev.instrumented && s.instrumented
      && prev.reached !== null && s.reached !== null && prev.reached > 0
    const lost = measurable ? Math.max(0, prev!.reached! - s.reached!) : 0

    return {
      id: s.id,
      name: s.name || s.id,
      reached: s.instrumented ? s.reached : null,
      instrumented: s.instrumented,
      event: s.event,
      note: s.note,
      shareOfEntry: s.instrumented ? rate(s.reached, entry) : null,
      dropFromPrevious: measurable ? { lost, rate: lost / prev!.reached! } : null,
      afterBlind: !!prev && !prev.instrumented,
    }
  })
}

function surfacesOf(metric: PoschiMetricInput): SurfaceRow[] {
  return (metric.pages ?? []).map((p) => ({
    path: p.path,
    name: p.name || p.path,
    visits: p.visits,
    exits: p.exits,
    exitRate: rate(p.exits, p.visits),
    // Withheld entirely without a threshold. A stall rate against an unstated
    // definition means whatever the reader assumes it means.
    stalls: metric.stallDefinition ? p.stalls : null,
    stallRate: metric.stallDefinition ? rate(p.stalls, p.visits) : null,
    medianDwellMs: p.medianDwellMs,
    clickThroughRate: p.clickThroughRate,
    note: p.note,
  }))
}

/**
 * Every metric that carries a funnel or a set of surfaces.
 *
 * Metrics with neither are skipped rather than returned empty, so a report
 * without usability data produces no usability section at all — and the section
 * that does appear is never an empty frame implying there was nothing to see.
 */
export function usabilityFor(report: PoschiReportInput): UsabilityReading[] {
  return (report.metrics ?? [])
    .filter((m) => (m.stages?.length ?? 0) > 0 || (m.pages?.length ?? 0) > 0)
    .map((m) => {
      const reading = readFunnel(m)
      return {
        metricId: m.resource,
        title: m.metricDefinition || m.resource,
        steps: stepsOf(m),
        reading,
        surfaces: surfacesOf(m),
        stallDefinition: m.stallDefinition,
        hasBlindSpot: reading.hasBlindSpot,
      }
    })
}
