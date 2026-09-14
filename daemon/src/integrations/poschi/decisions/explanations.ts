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

import { numericValue } from '../analysis.js'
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

  const current = numericValue(metric.overall)
  const previous = numericValue(metric.comparison)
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
