/**
 * The critique rubric (spec §4.6).
 *
 * Nine criteria, each 1–5, each with a floor. Shipping needs both a total of 34
 * or more *and* every floor met — the two together, because an average hides
 * the thing that matters. A build that scores 5 on colour and 2 on
 * distinctiveness sums to a respectable number and is exactly the failure this
 * whole system exists to prevent.
 *
 * The floors are not uniform. Distinctiveness, hierarchy, typography, spacing,
 * direction fidelity and responsiveness are 4, because those are what separate
 * designed from generated. Colour, copy and state design are 3, because they
 * are more often merely adequate than actively wrong.
 */

import { z } from 'zod'

export const CRITERIA = [
  { key: 'distinctiveness', floor: 4, what: 'Could not be mistaken for a template; clearly derived from the brief' },
  { key: 'hierarchy', floor: 4, what: 'The eye lands on the primary job immediately; clear reading order' },
  { key: 'typography', floor: 4, what: 'Scale, weights, measure and rhythm are deliberate; type carries personality' },
  { key: 'color', floor: 3, what: 'Restrained, role-consistent, accessible' },
  { key: 'spacing', floor: 4, what: 'Consistent rhythm; everything on a grid; nothing cramped or floating' },
  { key: 'directionFidelity', floor: 4, what: 'Matches the chosen direction and its signature element' },
  { key: 'copy', floor: 3, what: 'Specific, useful, no filler' },
  { key: 'responsiveness', floor: 4, what: 'Each breakpoint composed, not just reflowed' },
  { key: 'stateDesign', floor: 3, what: 'Empty, loading and error are designed, not default' },
] as const

export type CriterionKey = (typeof CRITERIA)[number]['key']

export const SHIP_TOTAL = 34
export const MAX_TOTAL = CRITERIA.length * 5

const score = z.number().int().min(1).max(5)

export const CritiqueVerdict = z.object({
  scores: z.object({
    distinctiveness: score,
    hierarchy: score,
    typography: score,
    color: score,
    spacing: score,
    directionFidelity: score,
    copy: score,
    responsiveness: score,
    stateDesign: score,
  }),
  issues: z.array(z.object({
    route: z.string().default('/'),
    breakpoint: z.number().int().optional(),
    region: z.string().min(1),
    problem: z.string().min(1),
    /** Concrete enough for the coder to act on without asking a question. */
    fix: z.string().min(1),
    impact: z.enum(['high', 'medium', 'low']).default('medium'),
  })).default([]),
  summary: z.string().min(1),
})
export type CritiqueVerdict = z.infer<typeof CritiqueVerdict>

export interface CritiqueOutcome {
  total: number
  passed: boolean
  belowFloor: Array<{ key: CriterionKey; score: number; floor: number }>
  reason: string
}

export function judge(verdict: CritiqueVerdict): CritiqueOutcome {
  const total = CRITERIA.reduce((sum, c) => sum + verdict.scores[c.key], 0)
  const belowFloor = CRITERIA
    .filter((c) => verdict.scores[c.key] < c.floor)
    .map((c) => ({ key: c.key, score: verdict.scores[c.key], floor: c.floor }))

  if (belowFloor.length > 0) {
    return {
      total, passed: false, belowFloor,
      reason: `${total}/${MAX_TOTAL}, but ${belowFloor.map((b) => `${b.key} ${b.score} (floor ${b.floor})`).join(', ')}`,
    }
  }
  if (total < SHIP_TOTAL) {
    return { total, passed: false, belowFloor: [], reason: `${total}/${MAX_TOTAL} is below the ship threshold of ${SHIP_TOTAL}` }
  }
  return { total, passed: true, belowFloor: [], reason: `${total}/${MAX_TOTAL}, every floor met` }
}

/**
 * The few issues the coder is given this round.
 *
 * Spec §4.6 caps it at three to five, and the cap is the point: handed fifteen,
 * a model makes fifteen shallow edits and the next render is different rather
 * than better. Ordered by impact, then by whether the criterion they belong to
 * is below its floor.
 */
export function topIssues(verdict: CritiqueVerdict, outcome: CritiqueOutcome, limit = 5): CritiqueVerdict['issues'] {
  const weight = { high: 0, medium: 1, low: 2 } as const
  const failing = new Set(outcome.belowFloor.map((b) => b.key as string))
  return [...verdict.issues]
    .sort((a, b) => {
      const byImpact = weight[a.impact] - weight[b.impact]
      if (byImpact !== 0) return byImpact
      // A fix in a region tied to a criterion below its floor comes first.
      const aFails = failing.has(a.region.toLowerCase()) ? 0 : 1
      const bFails = failing.has(b.region.toLowerCase()) ? 0 : 1
      return aFails - bFails
    })
    .slice(0, limit)
}

export function formatIssues(issues: CritiqueVerdict['issues']): string {
  return issues.map((i, n) =>
    `${n + 1}. ${i.route}${i.breakpoint ? ` at ${i.breakpoint}px` : ''} — ${i.region}\n`
    + `   Problem: ${i.problem}\n`
    + `   Fix: ${i.fix}`,
  ).join('\n\n')
}
