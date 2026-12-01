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

export const PILLAR_NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']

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

/** Scored pillars as [{ name, score, evidence }]; entries without a numeric score are left out. */
export function scoredPillars(pillars) {
  if (!pillars || typeof pillars !== 'object') return []
  return Object.entries(pillars)
    .map(([name, v]) => ({ name, score: toScore(v?.score), evidence: Array.isArray(v?.evidence) ? v.evidence : null }))
    .filter((p) => Number.isFinite(p.score))
}

/** { backed, total, fraction, none } for scored pillar entries. `none`: no evidence recorded at all. */
export function evidenceCoverage(entries, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const total = entries.length
  const none = entries.every((p) => !p.evidence || p.evidence.length === 0)
  const backed = none ? 0 : entries.filter((p) => (p.evidence ?? []).some((e) => evidenceQualifies(e, now, thresholds))).length
  return { backed, total, fraction: total ? backed / total : 0, none }
}

/** { scored, total: 5, unmapped: string[] } */
export function pillarCoverage(pillars) {
  const entries = scoredPillars(pillars)
  const names = new Set(entries.map((p) => p.name))
  return {
    scored: PILLAR_NAMES.filter((n) => names.has(n)).length,
    total: PILLAR_NAMES.length,
    unmapped: entries.map((p) => p.name).filter((n) => !PILLAR_NAMES.includes(n)),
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
