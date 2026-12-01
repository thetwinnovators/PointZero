// src/pointzero/core/decision.js — the Decision view's facts (PRD §6.2):
// per-pillar evidence picture and the "Why not BUILD?" list. Pure; it reads
// the same rules computeVerdict applies (composite ≥ 70, no pillar below 4,
// qualifying evidence on ≥ 60% of pillars) and never decides anything itself.

import { computeCompositeScore, PILLAR_WEIGHTS } from './shared.js'
import { PILLAR_NAMES, scoredPillars, evidenceCoverage, toScore } from './coverage.js'
import { DEFAULT_FRESHNESS, evidenceQualifies, blockedReason, summariseEvidence } from './freshness.js'

/** One row per pillar: score, weight, evidence counts by source, freshness picture. */
export function pillarRows(item, now = new Date()) {
  const pillars = item?.stage5?.pillars ?? {}
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const names = [...PILLAR_NAMES, ...Object.keys(pillars).filter((n) => !PILLAR_NAMES.includes(n))]
  return names.map((name) => {
    const p = pillars[name]
    const ev = (Array.isArray(p?.evidence) ? p.evidence : []).filter((e) => e && !e.rejectedAt)
    const score = toScore(p?.score)
    return {
      name,
      mapped: PILLAR_NAMES.includes(name),
      score: Number.isFinite(score) ? score : null,
      weight: PILLAR_WEIGHTS[name] ?? null,
      counts: {
        discovery: ev.filter((e) => e.source === 'user_discovery').length,
        web: ev.filter((e) => e.source === 'web' && e.confirmedAt).length,
        drafts: ev.filter((e) => e.source === 'llm' || (e.source === 'web' && !e.confirmedAt)).length,
      },
      qualifying: ev.some((e) => evidenceQualifies(e, now, th)),
      freshness: summariseEvidence(ev, now, th),
    }
  }).filter((r) => r.mapped || r.score != null || r.counts.discovery + r.counts.web + r.counts.drafts > 0)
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
  const entries = scoredPillars(item?.stage5?.pillars)
  if (!entries.length) return []
  const th = item?.researchSettings ?? DEFAULT_FRESHNESS
  const composite = computeCompositeScore(item.stage5.pillars) ?? Number(item?.compositeScore)
  const out = []
  if (composite < 70) out.push({ kind: 'score', text: `The score is ${composite}; BUILD needs 70 or more.` })
  for (const p of entries.filter((x) => x.score < 4)) out.push({ kind: 'pillar', text: `${p.name} scores ${p.score}/10; BUILD needs every pillar at 4 or more.` })
  const cov = evidenceCoverage(entries, now, th)
  if (cov.fraction < 0.6) {
    const need = Math.ceil(0.6 * cov.total) - cov.backed
    const lacking = entries.filter((p) => !(p.evidence ?? []).some((e) => evidenceQualifies(e, now, th))).map((p) => p.name)
    out.push({ kind: 'evidence', text: `${cov.backed} of ${cov.total} pillars have evidence that is not the model's own; BUILD needs 60%, so ${need} more. Missing on: ${lacking.join(', ')}.` })
  }
  const blocked = { stale: 0, undated: 0 }
  for (const p of entries) for (const e of p.evidence ?? []) { const b = blockedReason(e, now, th); if (b) blocked[b]++ }
  if (blocked.stale || blocked.undated) {
    out.push({ kind: 'age', text: `Confirmed sources not counted because of their age: ${[blocked.stale && `${blocked.stale} stale`, blocked.undated && `${blocked.undated} undated`].filter(Boolean).join(', ')}. Add a recent source, or record why the old one still holds.` })
  }
  const mapped = entries.filter((p) => PILLAR_NAMES.includes(p.name)).length
  if (mapped < PILLAR_NAMES.length) out.push({ kind: 'coverage', text: `Only ${mapped} of 5 pillars have a score, so this score is not comparable with other sprints. Re-run the scorecard (stage 5).` })
  return out
}
