// src/pointzero/core/coverage.js — pillar coverage and evidence coverage.
//
// One definition, used by the verdict (shared.js computeVerdict) and by every
// screen that shows a score beside its coverage (FR-8). Pure.
//
//   pillar coverage    how many of the five defined pillars carry a score;
//                      names outside the five are listed as unmapped (FR-11's
//                      alias map arrives in Phase 4c);
//   evidence coverage  the share of scored pillars with at least one item of
//                      qualifying non-LLM evidence (freshness.js decides which).

import { evidenceQualifies, DEFAULT_FRESHNESS } from './freshness.js'

import { PILLAR_NAMES, mapPillars } from './pillars.js'
import { pillarLift } from './evidenceLift.js'

export { PILLAR_NAMES }

/**
 * Evidence coverage in words, said one way everywhere (usability test,
 * 2026-12-03: the old count-of-pillars sentence
 * was hard to parse). Outside evidence: anything that is not the model's
 * own, such as your notes, interviews and confirmed sources.
 */
export function outsideEvidence(backed, total) {
  if (!backed) return `No outside evidence yet for any of the ${total} pillars`
  if (backed >= total) return `Outside evidence for all ${total} pillars`
  return `Outside evidence for ${backed} of ${total} pillars`
}

/**
 * A pillar's score as a number, or NaN when it has none. null, '' and
 * whitespace are "no score", not 0: Number(null) is 0, and a missing pillar
 * scored 0 would drag the composite down and trip the "pillar at 2 or
 * below" DROP rule (found in Phase 4b).
 */
export function toScore(v) {
  if (typeof v === 'number') return v
  if (typeof v === 'string' && v.trim() !== '') return Number(v)
  return NaN
}

/**
 * The scored pillars among the five, as [{ name, key, score, modelScore, evidence }]:
 * `name` is the pillar (FR-11 mapping), `key` the name the scorecard used.
 * Names that are not one of the five, and entries without a numeric score,
 * are left out: they take no part in the score, the verdict or coverage.
 */
export function scoredPillars(pillars, { now = new Date(), thresholds = DEFAULT_FRESHNESS } = {}) {
  const { byPillar } = mapPillars(pillars)
  return PILLAR_NAMES.filter((p) => byPillar[p])
    .map((p) => {
      const entry = byPillar[p].entry
      // `score` is the pillar with checked evidence (evidenceLift.js); `modelScore` the model's own.
      const lift = pillarLift(entry, now, thresholds)
      return { name: p, key: byPillar[p].name, score: lift.score ?? NaN, modelScore: toScore(entry?.score), evidence: Array.isArray(entry?.evidence) ? entry.evidence : null }
    })
    .filter((p) => Number.isFinite(p.score))
}

/** { backed, total, fraction, none } for scored pillar entries. `none`: no evidence recorded at all. */
export function evidenceCoverage(entries, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const total = entries.length
  const none = entries.every((p) => !p.evidence || p.evidence.length === 0)
  const backed = none ? 0 : entries.filter((p) => (p.evidence ?? []).some((e) => evidenceQualifies(e, now, thresholds))).length
  return { backed, total, fraction: total ? backed / total : 0, none }
}

/** { scored, total: 5, unmapped: string[] } — unmapped: names left out of the score (FR-11, FR-12). */
export function pillarCoverage(pillars) {
  const { unmapped } = mapPillars(pillars)
  return {
    scored: scoredPillars(pillars).length,
    total: PILLAR_NAMES.length,
    unmapped: unmapped.map((u) => u.name),
  }
}

/** Both coverages for an item, or null when it has no scored pillars. */
export function coverageSummary(item, { now = new Date() } = {}) {
  const pillars = item?.stage5?.pillars
  const entries = scoredPillars(pillars)
  if (!entries.length) return null
  return {
    pillars: pillarCoverage(pillars),
    evidence: evidenceCoverage(entries, now, item?.researchSettings ?? DEFAULT_FRESHNESS),
  }
}
