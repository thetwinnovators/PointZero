// src/pointzero/core/pillars.js — the five pillars and their names (FR-11).
//
// The scorecard is written by the model, and the model does not always use
// the five names. This maps what it writes onto them, conservatively:
// spelling variants ("desirability", "DESIRABILITY", "Technical-Feasibility")
// and compounds that name a pillar ("Business Viability", "Ethical
// Responsibility") map; a different concept does not, however related it
// sounds. "Willingness to pay" is evidence about viability, not viability
// itself, so guessing would put a number the model gave one question onto
// another. Unknown names are reported as unmapped and left out of the score.
// Measured on 2026-12-01 across 20 real scorecards: the five names 18–20
// times each; WillingnessToPay, CompetitivePressure, ProblemSeverity and
// Impact once each.
//
// The weights are the PRD's (Desirability 25, Feasibility 25, Viability 20,
// Defensibility 15, Responsibility 15). A weight the model writes is ignored:
// the score is computed by code, from scores the model gives, with weights it
// does not choose.

export const PILLAR_NAMES = ['Desirability', 'Feasibility', 'Viability', 'Defensibility', 'Responsibility']

export const PILLAR_WEIGHTS = {
  Desirability: 25,
  Feasibility: 25,
  Viability: 20,
  Defensibility: 15,
  Responsibility: 15,
}

// Qualifiers that may stand before a pillar name without changing which
// pillar it is.
const QUALIFIERS = {
  Desirability: ['customer', 'user', 'market', 'product'],
  Feasibility: ['technical', 'technology', 'operational', 'execution', 'implementation', 'delivery'],
  Viability: ['business', 'commercial', 'economic', 'financial', 'market'],
  Defensibility: ['competitive', 'strategic', 'market'],
  Responsibility: ['ethical', 'social', 'societal', 'environmental', 'regulatory'],
}

/** "WillingnessToPay" / "willingness_to_pay" → "willingness to pay". */
export function nameKey(name) {
  return String(name ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
}

/** The pillar a name stands for, or null when it is not one of the five. */
export function canonicalPillar(name) {
  const key = nameKey(name)
  if (!key) return null
  for (const p of PILLAR_NAMES) {
    const base = p.toLowerCase()
    if (key === base) return p
    for (const q of QUALIFIERS[p]) if (key === `${q} ${base}`) return p
  }
  return null
}

/**
 * Map a scorecard's pillars onto the five. Returns, per pillar, the entry the
 * model wrote (the first one when two names map to the same pillar), plus
 * every name that does not map (or was a duplicate), with why.
 * @returns {{ byPillar: Record<string, { name: string, entry: object }>, unmapped: Array<{ name: string, reason: 'unknown' | 'duplicate' }> }}
 */
export function mapPillars(pillars) {
  const byPillar = {}
  const unmapped = []
  if (!pillars || typeof pillars !== 'object') return { byPillar, unmapped }
  // Exact names first, so "Desirability" wins over "Customer Desirability".
  const entries = Object.entries(pillars).sort(([a], [b]) => Number(!PILLAR_NAMES.includes(a)) - Number(!PILLAR_NAMES.includes(b)))
  for (const [name, entry] of entries) {
    const p = canonicalPillar(name)
    if (!p) { unmapped.push({ name, reason: 'unknown' }); continue }
    if (byPillar[p]) { unmapped.push({ name, reason: 'duplicate' }); continue }
    byPillar[p] = { name, entry }
  }
  return { byPillar, unmapped }
}

/**
 * The scorecard's pillars renamed to the five (used when a scorecard is
 * parsed, so stored sprints carry canonical names). Unmapped entries are kept
 * under their own names so nothing the model wrote is lost; scoring ignores
 * them.
 */
export function normalisePillarNames(pillars) {
  if (!pillars || typeof pillars !== 'object') return pillars
  const { byPillar, unmapped } = mapPillars(pillars)
  const out = {}
  for (const p of PILLAR_NAMES) if (byPillar[p]) out[p] = byPillar[p].entry
  for (const u of unmapped) out[u.name] = pillars[u.name]
  return out
}
