// daemon/src/core/contracts/goals.ts
//
// Why work matters.
//
// Goals existed before this as a free-text `goal` column on a task — a
// sentence nothing could aggregate, compare or measure against. A first-class
// record is what lets the system answer "which of my goals is this actually
// serving?" and, later, "did it move?".

export type GoalArea =
  | 'wealth' | 'income' | 'savings' | 'financial_stability'
  | 'trading' | 'venture' | 'career' | 'product'
  | 'research' | 'operations' | 'personal'

export type GoalStatus = 'active' | 'paused' | 'completed' | 'archived'

export type GoalPriority = 'low' | 'medium' | 'high' | 'critical'

export interface FlowGoal {
  id: string

  title: string
  description?: string

  area: GoalArea
  status: GoalStatus

  /** What "progress" means for this goal, in the user's own terms. Optional:
   *  plenty of real goals are not numeric, and inventing a metric for them
   *  would make the progress bar a lie. */
  targetMetric?: string
  targetValue?: number
  currentValue?: number
  unit?: string

  priority: GoalPriority

  /** Graph entities, ventures, strategies and projects this goal concerns. */
  linkedEntityIds: string[]

  createdAt: string
  updatedAt: string
  dueAt?: string
}

export const GOAL_AREAS: readonly GoalArea[] = [
  'wealth', 'income', 'savings', 'financial_stability',
  'trading', 'venture', 'career', 'product',
  'research', 'operations', 'personal',
] as const

export const GOAL_STATUSES: readonly GoalStatus[] = ['active', 'paused', 'completed', 'archived'] as const

export const GOAL_PRIORITIES: readonly GoalPriority[] = ['low', 'medium', 'high', 'critical'] as const

/**
 * Progress as a 0-1 fraction, or null when the goal has no measurable target.
 *
 * Null and zero are different answers and must not collapse: zero is "measured,
 * no movement", null is "there is nothing here to measure". A progress bar that
 * renders an unmeasurable goal as 0% reports failure where there is only
 * absence.
 */
export function goalProgress(goal: Pick<FlowGoal, 'targetValue' | 'currentValue'>): number | null {
  const target = Number(goal.targetValue)
  const current = Number(goal.currentValue)
  if (!Number.isFinite(target) || target === 0) return null
  if (!Number.isFinite(current)) return null
  return Math.max(0, Math.min(1, current / target))
}
