// src/pointzero/core/decision.js — the Decision view's facts (PRD §6.2):
// per-pillar evidence picture and the "Why not BUILD?" list. Pure; it reads
// the same rules computeVerdict applies (composite ≥ 70, no pillar below 4,
// qualifying evidence on ≥ 60% of pillars) and never decides anything itself.

import { computeCompositeScore } from './shared.js'
import { PILLAR_WEIGHTS, mapPillars } from './pillars.js'
import { PILLAR_NAMES, scoredPillars, evidenceCoverage, toScore, outsideEvidence } from './coverage.js'
import { DEFAULT_FRESHNESS, evidenceQualifies, blockedReason, summariseEvidence } from './freshness.js'
import { pillarLift } from './evidenceLift.js'

/**
 * One row per pillar: the five first (FR-11 mapping), then any name the
 * scorecard used that is not one of them (left out of the score). `name` is
 * what to show, `key` is where the entry is stored in stage5.pillars (what
 * evidence actions address).
 */
export function pillarRows(item, now = new Date()) {
  const pillars = item?.stage5?.pillars ?? {}
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const { byPillar, unmapped } = mapPillars(pillars)
  const row = (name, key, mapped) => {
    const p = pillars[key]
    const ev = (Array.isArray(p?.evidence) ? p.evidence : []).filter((e) => e && !e.rejectedAt)
    const model = toScore(p?.score)
    // The score with checked evidence (evidenceLift.js); the model's own stays beside it.
    const lift = mapped ? pillarLift(p, now, th) : null
    return {
      name, key, mapped,
      reason: mapped ? null : (unmapped.find((u) => u.name === key)?.reason ?? 'unknown'),
      score: lift ? lift.score : Number.isFinite(model) ? model : null,
      modelScore: Number.isFinite(model) ? model : null,
      lift: lift && { floor: lift.floor, ceiling: lift.ceiling, mixed: lift.mixed, count: lift.items.length },
      weight: mapped ? PILLAR_WEIGHTS[name] : null,
      counts: {
        discovery: ev.filter((e) => e.source === 'user_discovery').length,
        web: ev.filter((e) => e.source === 'web' && e.confirmedAt).length,
        drafts: ev.filter((e) => e.source === 'llm' || (e.source === 'web' && !e.confirmedAt)).length,
      },
      qualifying: mapped && ev.some((e) => evidenceQualifies(e, now, th)),
      freshness: summariseEvidence(ev, now, th),
    }
  }
  return [
    ...PILLAR_NAMES.map((p) => row(p, byPillar[p]?.name ?? p, true)),
    ...unmapped.map((u) => row(u.name, u.name, false)),
  ]
}

/** Freshness over every pillar (Decision view: oldest source and breakdown, RS-13). */
export function overallFreshness(item, now = new Date()) {
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const all = Object.values(item?.stage5?.pillars ?? {}).flatMap((p) => (Array.isArray(p?.evidence) ? p.evidence : []))
  return summariseEvidence(all, now, th)
}

/**
 * Why the verdict is not BUILD, as plain sentences, or [] when it is BUILD or
 * there is no scorecard. Each entry: { kind, text } with kind 'score' |
 * 'pillar' | 'evidence' | 'age' | 'coverage'.
 */
export function whyNotBuild(item, now = new Date()) {
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const entries = scoredPillars(item?.stage5?.pillars, { now, thresholds: th })
  if (!entries.length) return []
  const composite = computeCompositeScore(item.stage5.pillars, { now, thresholds: th }) ?? Number(item?.compositeScore)
  const out = []
  if (composite < 70) out.push({ kind: 'score', text: `The score is ${composite} out of 100; Build needs a score of 70 or more.` })
  for (const p of entries.filter((x) => x.score < 4)) out.push({ kind: 'pillar', text: `${p.name} scores ${p.score}/10; BUILD needs every pillar at 4 or more.` })
  const cov = evidenceCoverage(entries, now, th)
  if (cov.fraction < 0.6) {
    const need = Math.ceil(0.6 * cov.total) - cov.backed
    const lacking = entries.filter((p) => !(p.evidence ?? []).some((e) => evidenceQualifies(e, now, th))).map((p) => p.name)
    out.push({ kind: 'evidence', text: `${outsideEvidence(cov.backed, cov.total)}. Build also needs outside evidence on at least ${Math.ceil(0.6 * cov.total)} of the ${cov.total} pillars, so ${need} more. Missing on: ${lacking.join(', ')}.` })
  }
  const blocked = { stale: 0, undated: 0 }
  for (const p of entries) for (const e of p.evidence ?? []) { const b = blockedReason(e, now, th); if (b) blocked[b]++ }
  if (blocked.stale || blocked.undated) {
    out.push({ kind: 'age', text: `Confirmed sources not counted because of their age: ${[blocked.stale && `${blocked.stale} stale`, blocked.undated && `${blocked.undated} undated`].filter(Boolean).join(', ')}. Add a recent source, or record why the old one still holds.` })
  }
  if (entries.length < PILLAR_NAMES.length) {
    const { unmapped } = mapPillars(item.stage5.pillars)
    const extra = unmapped.length ? ` The scorecard also used ${unmapped.map((u) => `"${u.name}"`).join(', ')}, which ${unmapped.length === 1 ? 'is' : 'are'} not one of the five and ${unmapped.length === 1 ? 'is' : 'are'} left out.` : ''
    out.push({ kind: 'coverage', text: `Only ${entries.length} of 5 pillars have a score, so this score is not comparable with other projects.${extra} Re-run the scorecard (stage 5).` })
  }
  return out
}

/**
 * What web research being down means for this project's verdict, worked out
 * from the pillars by the same rule the verdict uses (BUILD needs evidence that
 * is not the model's own on 60% of the scored pillars).
 */
export function researchDownEffect(item, now = new Date()) {
  const entries = scoredPillars(item?.stage5?.pillars)
  if (!entries.length) return "Until it works, evidence comes only from the model and from what you add yourself. BUILD needs outside evidence (not the model's own) on 60% of the pillars."
  const cov = evidenceCoverage(entries, now, item?.researchSettings ?? DEFAULT_FRESHNESS)
  if (cov.fraction >= 0.6) return `Your own evidence already backs ${cov.backed} of ${cov.total} pillars, so the verdict does not depend on web research.`
  const need = Math.ceil(0.6 * cov.total) - cov.backed
  return cov.backed === 0
    ? `Evidence is the model's own on every pillar, so the verdict cannot be BUILD. Adding your own evidence to ${need} ${need === 1 ? 'pillar' : 'pillars'} would lift that limit.`
    : `${outsideEvidence(cov.backed, cov.total)} only, so the verdict cannot be BUILD. Adding your own evidence to ${need} more would lift that limit.`
}

/**
 * What the pillars are compared with on Decide (user, 2026-12-08). Code-defined,
 * never invented market data:
 *  - 'build': the Build line, 7 on every pillar, which is a score of exactly 70.
 *  - 'average': the average of your other scored projects on this computer, per
 *    pillar, from projects with all five pillars scored; null under 2 of them.
 * @returns {{ kind, scores: { [pillar]: number }, score: number|null, count?: number } | null}
 */
export const BUILD_LINE = 7
export const AVERAGE_MIN = 2
const scoreOf = (scores) => computeCompositeScore(Object.fromEntries(Object.entries(scores).map(([p, s]) => [p, { score: s }])))
export function pillarBenchmark(kind, { items = [], excludeId = null } = {}) {
  if (kind === 'build') {
    const scores = Object.fromEntries(PILLAR_NAMES.map((p) => [p, BUILD_LINE]))
    return { kind, scores, score: scoreOf(scores) }
  }
  if (kind !== 'average') return null
  const full = (Array.isArray(items) ? items : [])
    .filter((it) => it && it.id !== excludeId && it.stage5?.pillars)
    .map((it) => mapPillars(it.stage5.pillars).byPillar)
    .filter((by) => PILLAR_NAMES.every((p) => Number.isFinite(toScore(by[p]?.entry?.score))))
  if (full.length < AVERAGE_MIN) return null
  const scores = Object.fromEntries(PILLAR_NAMES.map((p) => {
    const sum = full.reduce((t, by) => t + Math.max(0, Math.min(10, toScore(by[p].entry.score))), 0)
    return [p, Math.round((sum / full.length) * 10) / 10]
  }))
  return { kind, scores, score: scoreOf(scores), count: full.length }
}
