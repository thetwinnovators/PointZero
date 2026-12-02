// src/pointzero/core/whatif.js — what-if verdicts (PRD CP-10). Pure.
//
// "What if Viability scored 7?" The answer comes from the same code that
// computes the real score and verdict, run on a copy of the sprint with the
// pillar scores you try. Nothing is saved: the sprint's own score, verdict
// and history are untouched. Evidence is not simulated, so a Build verdict
// still needs backed evidence on 60% of the pillars, and the answer says so.

import { computeCompositeScore } from './shared.js'
import { itemVerdict } from './sprintFlow.js'
import { canonicalPillar } from './pillars.js'

const clamp = (n) => Math.max(0, Math.min(10, Math.round(Number(n))))

/** The scorecard key for a pillar name (the scorecard may spell it differently). */
export function pillarKey(item, name) {
  const pillars = item?.stage5?.pillars ?? {}
  const want = canonicalPillar(name) ?? name
  return Object.keys(pillars).find((k) => k === name || canonicalPillar(k) === want) ?? null
}

/**
 * The score and verdict with some pillar scores changed.
 * overrides: { [pillar name or key]: 0–10 }
 * @returns {{ before, after, changed: Array<{ key, from, to }> } | null}
 */
export function simulate(item, overrides = {}, now = new Date()) {
  const pillars = item?.stage5?.pillars
  if (!pillars || typeof pillars !== 'object') return null
  const next = { ...pillars }
  const changed = []
  for (const [name, score] of Object.entries(overrides)) {
    const key = pillarKey(item, name)
    if (!key || score == null || !Number.isFinite(Number(score))) continue
    const from = pillars[key]?.score ?? null
    const to = clamp(score)
    if (from === to) continue
    next[key] = { ...pillars[key], score: to }
    changed.push({ key, from, to })
  }
  const sim = { ...item, stage5: { ...item.stage5, pillars: next } }
  const before = { score: computeCompositeScore(pillars), verdict: itemVerdict(item, now) }
  const after = { score: computeCompositeScore(next), verdict: itemVerdict(sim, now) }
  return { before, after, changed }
}

/** One sentence for Copilot and the panel. */
export function describeWhatIf(r) {
  if (!r) return 'There is no scorecard yet, so there is nothing to simulate.'
  if (!r.changed.length) return 'Those scores are what the project already has, so nothing changes.'
  const what = r.changed.map((c) => `${c.key} ${c.from ?? '—'} → ${c.to}`).join(', ')
  const v0 = r.before.verdict?.verdict ?? 'none', v1 = r.after.verdict?.verdict ?? 'none'
  return `If ${what}: the score would be ${r.after.score ?? '—'} (now ${r.before.score ?? '—'}) and the verdict ${v1}${v1 === v0 ? ', unchanged' : ` (now ${v0})`}. PointZero's reason would be: ${r.after.verdict?.rationale ?? '—'} This is a simulation: nothing is saved.`
}
