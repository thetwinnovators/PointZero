// daemon/src/integrations/poschi/decisions/explanations.ts
//
// What could explain a movement, and which of those the data leaves open.
//
// ── Why these five and not a list of business causes ────────────────────────
//
// For any observational movement the candidate explanations are structural:
// the population changed, the thing changed, the measurement changed, nothing
// changed and this is ordinary variation, or something outside the system
// changed. Which are live follows from how the figures were gathered, so it is
// computable here without knowing anything about the business.
//
// ── Only noise can be ruled out ─────────────────────────────────────────────
//
// Noise has an arithmetic basis for exclusion: a movement large relative to
// what the sample could produce is not ordinary variation. Nothing else here
// has one. An explanation nobody can assess is `undetermined` and says so — it
// is never dropped, because a reader must be able to tell a branch that was
// checked and excluded from one that was never checkable.

import { numericValue, headlineValues } from '../analysis.js'
import type { PoschiMetricInput } from '../ingest/schema.js'

/** Closed list. An unrecognised key yields no comparison rather than a guess:
 *  reading a same-population comparison as cross-cohort would put a false
 *  default explanation at the top of the section. */
export const DISCRIMINATOR_KEYS: readonly string[] = ['cohort', 'period', 'window', 'segment'] as const

export interface CohortComparison {
  key: string
  currentLabel: string
  previousLabel: string
  /** Null when the segment states no size. Not zero. */
  currentN: number | null
  previousN: number | null
}

function segmentN(seg: Record<string, unknown>): number | null {
  const n = seg.n ?? seg.sampleSize ?? seg.sample_size
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/**
 * Whether this metric's comparison is between two different cohorts.
 *
 * The pattern: two segments carry different values under a recognised
 * discriminator key, and the metric's `overall` and `comparison` figures each
 * equal one of them. That means the "previous" figure describes a different
 * population, not the same one earlier.
 */
export function cohortComparisonOf(metric: PoschiMetricInput): CohortComparison | null {
  const segments = metric.segments ?? []
  if (segments.length < 2) return null

  const { current, previous } = headlineValues(metric)
  if (current === null || previous === null) return null

  for (const key of DISCRIMINATOR_KEYS) {
    const labelled = segments.filter((s) => typeof s[key] === 'string')
    if (labelled.length < 2) continue

    const here = labelled.find((s) => numericValue(s) === current)
    const there = labelled.find((s) => numericValue(s) === previous)
    if (!here || !there || here === there) continue
    if (String(here[key]) === String(there[key])) continue

    return {
      key,
      currentLabel: String(here[key]),
      previousLabel: String(there[key]),
      currentN: segmentN(here),
      previousN: segmentN(there),
    }
  }
  return null
}

export type Liveness = 'live' | 'ruled_out' | 'undetermined'

/** Standard error of the difference of two proportions. Null when either side
 *  is not a proportion or carries no usable sample size — an answer that does
 *  not apply is worse than no answer. */
export function standardErrorOfDifference(
  p1: number | null, n1: number | null, p2: number | null, n2: number | null,
): number | null {
  if (p1 === null || p2 === null || n1 === null || n2 === null) return null
  if (!Number.isFinite(p1) || !Number.isFinite(p2)) return null
  if (p1 < 0 || p1 > 1 || p2 < 0 || p2 > 1) return null
  if (!(n1 > 0) || !(n2 > 0)) return null
  return Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2)
}

/** How many multiples of ordinary variation a move has to be before noise stops
 *  being a live explanation. A magnitude threshold, deliberately not a
 *  significance test — see the reporting note in `render.ts`. */
export const NOISE_MULTIPLE = 2

export interface NoiseCheck {
  liveness: Liveness
  /** The movement as a multiple of ordinary variation. Null when unassessable. */
  multiple: number | null
  reason: string
}

export function noiseCheck(metric: PoschiMetricInput): NoiseCheck {
  const { current, previous } = headlineValues(metric)

  if (current === null || previous === null) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'No comparable previous figure was supplied, so no variation estimate is available.',
    }
  }
  if (current < 0 || current > 1 || previous < 0 || previous > 1) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'This is not a rate, so no variation estimate is available from the figures supplied.',
    }
  }

  const cc = cohortComparisonOf(metric)
  const n1 = cc?.currentN ?? (typeof metric.sampleSize === 'number' ? metric.sampleSize : null)
  const n2 = cc?.previousN ?? (typeof metric.sampleSize === 'number' ? metric.sampleSize : null)

  const se = standardErrorOfDifference(current, n1, previous, n2)
  if (se === null) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'No sample size was supplied, so no variation estimate is available.',
    }
  }
  if (se === 0) {
    return {
      liveness: 'undetermined',
      multiple: null,
      reason: 'The figures leave no variation to estimate.',
    }
  }

  const multiple = Math.abs(current - previous) / se
  return multiple < NOISE_MULTIPLE
    ? {
        liveness: 'live',
        multiple,
        reason: `The movement is about ${multiple.toFixed(1)}x the variation ordinarily seen at this sample `
          + 'size, which is within what chance alone produces.',
      }
    : {
        liveness: 'ruled_out',
        multiple,
        reason: `The movement is about ${multiple.toFixed(1)}x the variation ordinarily seen at this sample size.`,
      }
}

export type ExplanationKind = 'composition' | 'mechanism' | 'measurement' | 'noise' | 'external'

/** Fixed order, so the section reads the same way every week. */
export const EXPLANATION_ORDER: readonly ExplanationKind[] = [
  'composition', 'mechanism', 'measurement', 'noise', 'external',
] as const

export const EXPLANATION_LABEL: Record<ExplanationKind, string> = {
  composition: 'The population changed, not the thing',
  mechanism: 'The thing genuinely got better or worse',
  measurement: 'The instrumentation changed',
  noise: 'Ordinary variation',
  external: 'Something outside Poschi changed',
}

export interface Explanation {
  kind: ExplanationKind
  liveness: Liveness
  /** Why it landed there, in a sentence somebody can argue with. */
  reason: string
  /** True only for an explanation the measurement design makes the leading one. */
  isDefault: boolean
}

/**
 * Base liveness, from the report alone.
 *
 * The context file may later sharpen one of these or add liveness to one. It
 * may never remove it — see `sharpen` in decide.ts and the superset test.
 */
// ── What a data-quality note is actually saying ──────────────────────────────
//
// `tracking_notes` is one field carrying four different kinds of statement, and
// treating the whole field as "the sender reported a tracking change" made
// `measurement` live on every metric in every report. That put "confirm the
// event definition did not change" at the top of all five sections — the report
// answering every question with the same sentence — and it did so on the
// strength of notes like "profile views are a superset of visitors who intended
// to book", which says nothing whatever about tracking having changed.
//
// Worse than noisy: it was a false claim. A standing limitation is a property
// the metric has always had. An instrumentation change is an event inside the
// comparison window, and only the second one is a candidate explanation for a
// movement. Reading the first as the second invents a cause.
//
// So each note is classified, and only an asserted change makes the branch live.
// The bar is deliberately high — a change verb, an instrumentation noun, and no
// hedging. "Activation event added 2026-07-01" clears it. "A change in
// client-side instrumentation CAN affect error-rate comparisons" does not: that
// is a caution about what might matter, not a report of something that happened.

export type NoteKind =
  | 'comparison_design'
  | 'instrumentation_changed'
  | 'measurement_limitation'
  | 'data_unavailable'

const COMPARISON_DESIGN =
  /\bseparate\s+\w*\s*cohorts?\b|\bdifferent\s+(cohorts?|populations?|groups?|segments?|windows?)\b|\bcross[-\s]cohort\b|\brather than repeated measurement\b|\bnot the same\s+(group|population|providers|clients|people)\b|\bsignup cohort\b|\bby cohort\b/i

// `started` and `began` are deliberately absent. Funnel stages are named
// "booking started" and "availability viewed", so a note explaining that
// booking started is not instrumented contains the word "started" next to the
// word "event" and looked exactly like a report of a change being made.
const CHANGE_VERB =
  /\b(added|introduced|removed|renamed|replaced|changed|standardi[sz]ed|migrated|deployed|stopped|switched|backfilled|enabled|disabled)\b/i
const INSTRUMENTATION_NOUN =
  /\b(events?|tracking|instrumentation|telemetry|logging|analytics|sdk|metric definition|definition)\b/i
/** Hedged language describes a possibility, not something that happened. */
const HEDGED = /\b(can|could|may|might|would|should|if|whether|possible|potentially)\b/i

const DATA_UNAVAILABLE =
  /\bnot instrumented\b|\bno event\b|\bneither (stage|step) (emits|fires)\b|\bdoes not emit\b|\b(is|are|was|were)\s+absent\b|\babsent rather than zero\b|\b(is|are|was|were)\s+unavailable\b|\bnot available\b|\bhas no source\b|\bdoes not exist\b|\bnot yet unified\b|\bcarries no\b|\bare not counted\b/i

/**
 * Which of the four things a data-quality note is saying.
 *
 * Defaults to `measurement_limitation`, which is the reading that claims least:
 * it records the caveat without asserting that anything changed or that the
 * populations differ. Being wrong in that direction costs a sharper report;
 * being wrong in the other direction invents a cause for a movement.
 */
export function classifyNote(text: string): NoteKind {
  const s = String(text ?? '')
  if (COMPARISON_DESIGN.test(s)) return 'comparison_design'
  // Absence is checked before change, and the order is load-bearing: a note
  // explaining that a stage emits no event is about something that was never
  // there, not about something that was altered.
  if (DATA_UNAVAILABLE.test(s)) return 'data_unavailable'
  if (!HEDGED.test(s) && CHANGE_VERB.test(s) && INSTRUMENTATION_NOUN.test(s)) {
    return 'instrumentation_changed'
  }
  return 'measurement_limitation'
}

export interface ClassifiedNote { text: string; kind: NoteKind }

/** Every note the sender attached to a metric, with what each one is saying. */
export function classifyNotes(metric: PoschiMetricInput): ClassifiedNote[] {
  return [
    ...(metric.dataQuality?.trackingNotes ?? []),
    ...(metric.dataQuality?.missingDataNotes ?? []),
  ].map((text) => ({ text, kind: classifyNote(text) }))
}

export function baseExplanations(metric: PoschiMetricInput): Explanation[] {
  const cc = cohortComparisonOf(metric)
  const noise = noiseCheck(metric)
  const notes = classifyNotes(metric)
  const changed = notes.find((n) => n.kind === 'instrumentation_changed')
  const design = notes.find((n) => n.kind === 'comparison_design')
  const standing = notes.find(
    (n) => n.kind === 'measurement_limitation' || n.kind === 'data_unavailable',
  )

  return [
    cc
      ? {
          kind: 'composition' as const,
          liveness: 'live' as const,
          reason: `The comparison is between "${cc.currentLabel}" and "${cc.previousLabel}" — two different `
            + 'groups, not the same one measured twice. A change in who arrived is on its own enough to '
            + 'produce this difference.',
          isDefault: true,
        }
      : design
        ? {
            // The segments did not show it, but the sender said it in words.
            kind: 'composition' as const,
            liveness: 'live' as const,
            reason: `The sender described the comparison itself: ${design.text} That is a difference in who `
              + 'was measured, not in what they did.',
            isDefault: true,
          }
        : {
            kind: 'composition' as const,
            liveness: 'undetermined' as const,
            reason: 'The report does not say whether the comparison is against the same population, so a change '
              + 'in who was measured cannot be ruled out.',
            isDefault: false,
          },
    {
      kind: 'mechanism',
      liveness: 'live',
      reason: 'Something about the product or the process may have changed.',
      isDefault: false,
    },
    changed
      ? {
          kind: 'measurement' as const,
          liveness: 'live' as const,
          reason: `The sender reported an instrumentation change: ${changed.text}`,
          isDefault: false,
        }
      : standing
        ? {
            // Recorded, but not live. A standing limitation was always true of
            // this metric, so it cannot be what moved it during this window.
            kind: 'measurement' as const,
            liveness: 'undetermined' as const,
            reason: 'No instrumentation change was reported. The sender described a standing limitation of '
              + `this measurement — ${standing.text} — which is a property the metric always had rather than `
              + 'something that happened during this window.',
            isDefault: false,
          }
        : {
            kind: 'measurement' as const,
            liveness: 'undetermined' as const,
            reason: 'No instrumentation change was reported, which is not the same as none having happened.',
            isDefault: false,
          },
    { kind: 'noise', liveness: noise.liveness, reason: noise.reason, isDefault: false },
    {
      kind: 'external',
      liveness: 'live',
      reason: 'Seasonality, a competitor or a channel could produce this, and product data cannot see outside '
        + 'itself to check.',
      isDefault: false,
    },
  ]
}
