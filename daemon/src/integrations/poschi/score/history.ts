// daemon/src/integrations/poschi/score/history.ts
//
// How the readings have moved, run over run.
//
// ── Why this file exists at all ──────────────────────────────────────────────
//
// The analysis is written to one file and the next run overwrites it, so until
// now the only historical signal was `changes` — a diff against whichever run
// happened to come immediately before. That answers "what moved" and never
// "is this getting better". A score with nothing to compare it against is a
// number somebody can stare at; the same score beside the last ten is a
// direction.
//
// ── Appended, bounded, and never rewritten ───────────────────────────────────
//
// One record per completed run, appended. Earlier records are never edited: if
// a later version of an analyser changes how something is counted, the old
// points stay as they were measured rather than being silently restated, and
// the `analysisVersion` on each point is how a reader can tell that a step in
// the line might be a change in the ruler rather than in the product.
//
// ── A missing score is null, and stays null ──────────────────────────────────
//
// Two sections are deliberately unscored — Monetization and the Marketing
// opportunity scan both report opportunity rather than damage. A section that
// could not be assessed is null too. None of them is zero, and none of them
// contributes to the overall figure, because averaging an absence as a failure
// is the one mistake this codebase spends most of its care avoiding.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'poschi-health.json'

/** Enough to see a trend without the file becoming something nobody opens. */
const KEEP = 100

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info'

export interface HealthPoint {
  /** ISO, from the analysis it describes. */
  at: string
  /** `filesScanned` of `filesTotal`, kept so a drop in findings caused by a
   *  smaller scan is distinguishable from a drop caused by fixing something. */
  filesScanned: number
  filesTotal: number
  /** Null when too little was assessed to support one. Never 0. */
  overall: number | null
  /** Per reading. Null where the reading is unscored or was not assessed. */
  sections: Record<string, number | null>
  /** Findings by severity across every scored reading. */
  counts: Partial<Record<Severity, number>>
  /** Files added, changed or removed since the previous run; null on a first
   *  run, where nothing to compare against is not the same as no change. */
  changed: number | null
  /** Bumped when a change to an analyser would move a score on its own. A step
   *  in the line with a new version beside it is a change in the ruler. */
  analysisVersion: number
}

/**
 * The scoring rule.
 *
 * Deliberately the same hyperbolic decay Flow Reports uses, and duplicated
 * here rather than imported: `flow-reports` already depends on this directory,
 * and importing back the other way would make the two modules mutually
 * dependent for eleven lines of arithmetic. If one changes, change both — the
 * test pins them to the same numbers.
 */
const WEIGHT: Record<Severity, number> = {
  critical: 30, high: 16, medium: 6, low: 2, info: 0,
}
const DECAY = 55

/** A reading's score, or null when it has established nothing to score. */
export function scoreOf(findings: Array<{ severity?: string }>): number | null {
  const damaging = findings.filter((f) => f.severity && f.severity !== 'info')
  if (damaging.length === 0) return null
  const damage = damaging.reduce(
    (n, f) => n + (WEIGHT[f.severity as Severity] ?? 0), 0)
  return Math.max(0, Math.min(100, Math.round((100 * DECAY) / (DECAY + damage))))
}

/** Readings whose problems weigh more in the overall figure. */
const HEAVY = new Set(['security', 'compliance'])
const HEAVY_WEIGHT = 2

/**
 * The overall figure, or null.
 *
 * Withheld rather than computed when fewer than a third of the scorable
 * readings produced a score: an average of two readings out of ten is not a
 * view of a product, and printing one invites a conclusion the evidence
 * cannot carry.
 */
export function overallOf(sections: Record<string, number | null>): number | null {
  const scored = Object.entries(sections).filter(
    (e): e is [string, number] => typeof e[1] === 'number')
  const scorable = Object.keys(sections).length
  if (scored.length < Math.max(2, Math.ceil(scorable / 3))) return null

  const weight = (k: string) => (HEAVY.has(k) ? HEAVY_WEIGHT : 1)
  const total = scored.reduce((n, [k]) => n + weight(k), 0)
  if (total === 0) return null
  return Math.round(scored.reduce((n, [k, v]) => n + v * weight(k), 0) / total)
}

export function readHealth(configDir: string): HealthPoint[] {
  const p = join(configDir, FILE)
  if (!existsSync(p)) return []
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    return Array.isArray(parsed) ? parsed as HealthPoint[] : []
  } catch {
    // A corrupt history is not a reason to fail a run. An empty history reads
    // as "no history yet", which is the honest thing to show.
    return []
  }
}

/**
 * Append one point, replacing any point with the same timestamp.
 *
 * Same-timestamp replacement matters because a re-run of an unchanged checkout
 * produces the same `analysedAt` only if the clock did not move; in practice it
 * guards against a double-submitted run putting two identical dots on the line.
 */
export function appendHealth(configDir: string, point: HealthPoint): HealthPoint[] {
  const existing = readHealth(configDir).filter((p) => p.at !== point.at)
  const next = [...existing, point]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-KEEP)

  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(next), 'utf8')
  renameSync(tmp, target)
  return next
}
