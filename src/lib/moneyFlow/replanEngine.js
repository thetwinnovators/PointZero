// src/lib/moneyFlow/replanEngine.js
// Pure computation module — NO React, NO UI imports.
//
// Implements the Replanning Engine per §R of the FlowMap Money Flow
// Agentic Advisor spec.  All three exported functions are pure
// (given inputs → output, no side effects).

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Normalise a label for comparison: lowercase + trimmed.
 * @param {string} label
 * @returns {string}
 */
function normLabel(label) {
  return (label ?? '').toLowerCase().trim()
}

/**
 * Parse an ISO date string (or Date) to a timestamp in ms.
 * Returns null if the input is falsy or invalid.
 * @param {string|Date|null} v
 * @returns {number|null}
 */
function toMs(v) {
  if (!v) return null
  const ms = new Date(v).getTime()
  return isNaN(ms) ? null : ms
}

const DAY_MS = 1000 * 60 * 60 * 24
const DOLLARS_THRESHOLD = 5    // $5 change triggers "modified"
const DATE_THRESHOLD_DAYS = 7  // 7-day change triggers "modified"

// ── computeReplanDiff ─────────────────────────────────────────────────────────

/**
 * Compute a diff between an old plan and a new plan.
 * Returns a ReplanDiff object that the UI uses to show the user what changed.
 *
 * ReplanDiff shape:
 *   {
 *     itemsAdded:    [{ id, label, dollars, kind }]
 *     itemsRemoved:  [{ id, label, dollars, kind }]
 *     itemsModified: [{ id, label, before: { dollars, dueDate }, after: { dollars, dueDate } }]
 *     goalImpacts:   [{ goalId, label, oldMonthly, newMonthly, oldDate, newDate }]
 *     summary:       string
 *     hasChanges:    boolean
 *   }
 *
 * Match semantics: items are matched by label (normalised: lowercase + trimmed).
 * Done/replanned items in the old plan are excluded from the "removed" list.
 *
 * @param {object} oldPlan — existing moneyFlowAdvisorPlan (may be null)
 * @param {object} newPlan — freshly generated plan from generatePlan()
 * @returns {object}       — ReplanDiff
 */
export function computeReplanDiff(oldPlan, newPlan) {
  const oldItems = (oldPlan?.items ?? [])
  const newItems = (newPlan?.items ?? [])

  // Build lookup maps by normalised label
  const oldByLabel = new Map()
  for (const item of oldItems) {
    oldByLabel.set(normLabel(item.label), item)
  }
  const newByLabel = new Map()
  for (const item of newItems) {
    newByLabel.set(normLabel(item.label), item)
  }

  // ── Items Added ──────────────────────────────────────────────────────────────
  const itemsAdded = []
  for (const item of newItems) {
    if (!oldByLabel.has(normLabel(item.label))) {
      itemsAdded.push({
        id:     item.id,
        label:  item.label,
        dollars: Number(item.dollars) || 0,
        kind:   item.kind,
      })
    }
  }

  // ── Items Removed ────────────────────────────────────────────────────────────
  // Exclude items that are already 'done' or 'replanned' — they are historical.
  const itemsRemoved = []
  for (const item of oldItems) {
    if (item.status === 'done' || item.status === 'replanned') continue
    if (!newByLabel.has(normLabel(item.label))) {
      itemsRemoved.push({
        id:     item.id,
        label:  item.label,
        dollars: Number(item.dollars) || 0,
        kind:   item.kind,
      })
    }
  }

  // ── Items Modified ───────────────────────────────────────────────────────────
  const itemsModified = []
  for (const newItem of newItems) {
    const oldItem = oldByLabel.get(normLabel(newItem.label))
    if (!oldItem) continue  // added, not modified

    const oldDollars = Number(oldItem.dollars) || 0
    const newDollars = Number(newItem.dollars) || 0
    const dollarsDiff = Math.abs(oldDollars - newDollars)

    const oldDateMs = toMs(oldItem.dueDate)
    const newDateMs = toMs(newItem.dueDate)
    const dateDiffDays = (oldDateMs !== null && newDateMs !== null)
      ? Math.abs(oldDateMs - newDateMs) / DAY_MS
      : 0

    if (dollarsDiff > DOLLARS_THRESHOLD || dateDiffDays > DATE_THRESHOLD_DAYS) {
      itemsModified.push({
        id:    newItem.id,
        label: newItem.label,
        before: { dollars: oldDollars, dueDate: oldItem.dueDate ?? null },
        after:  { dollars: newDollars, dueDate: newItem.dueDate ?? null },
      })
    }
  }

  // ── Goal Impacts ─────────────────────────────────────────────────────────────
  // For each goal item present in BOTH plans (matched by goalId), record if
  // monthly contribution or projected completion date shifted.
  const goalImpacts = []

  // Build goalId → item maps
  const oldGoalItems = new Map()
  for (const item of oldItems) {
    if (item.goalId) oldGoalItems.set(item.goalId, item)
  }
  for (const item of newItems) {
    if (!item.goalId) continue
    const old = oldGoalItems.get(item.goalId)
    if (!old) continue

    const oldMonthly = Number(old.dollars)  || 0
    const newMonthly = Number(item.dollars) || 0
    const oldDate    = old.dueDate  ?? null
    const newDate    = item.dueDate ?? null

    if (oldMonthly !== newMonthly || oldDate !== newDate) {
      goalImpacts.push({
        goalId:     item.goalId,
        label:      item.label,
        oldMonthly,
        newMonthly,
        oldDate,
        newDate,
      })
    }
  }

  // ── Summary ───────────────────────────────────────────────────────────────────
  const parts = []
  if (itemsAdded.length > 0)    parts.push(`${itemsAdded.length} added`)
  if (itemsRemoved.length > 0)  parts.push(`${itemsRemoved.length} removed`)
  if (itemsModified.length > 0) parts.push(`${itemsModified.length} updated`)
  if (goalImpacts.length > 0)   parts.push(`${goalImpacts.length} goal${goalImpacts.length > 1 ? 's' : ''} impacted`)

  const hasChanges = itemsAdded.length > 0
    || itemsRemoved.length > 0
    || itemsModified.length > 0
    || goalImpacts.length > 0

  const summary = parts.length > 0
    ? parts.join(', ')
    : 'No changes'

  return { itemsAdded, itemsRemoved, itemsModified, goalImpacts, summary, hasChanges }
}

// ── evaluateCheckIn ───────────────────────────────────────────────────────────

/**
 * Determine whether a replan should be triggered based on check-in data
 * vs plan targets.
 *
 * Anti-pattern #130: require >10% deviation before replanning.
 *
 * Returns { shouldReplan: true, reason, scope } or { shouldReplan: false }.
 *
 * @param {object} checkIn — most recent check-in object
 *   { savedThisMonth, paidToDebtThisMonth, ... }
 * @param {object} plan    — current moneyFlowAdvisorPlan
 * @param {Array}  goals   — current moneyFlowGoals array (unused in current
 *   algorithm but available for future scope-narrowing logic)
 * @returns {{ shouldReplan: boolean, reason?: string, scope?: string }}
 */
export function evaluateCheckIn(checkIn, plan, goals) {
  if (!checkIn || !plan) return { shouldReplan: false }

  // Sum monthly target from goal + invest items
  const planMonthlyGoals = (plan.items || [])
    .filter(i => i.kind === 'goal' || i.kind === 'invest')
    .reduce((s, i) => s + (Number(i.dollars) || 0), 0)

  const actualSaved =
    (Number(checkIn.savedThisMonth) || 0) +
    (Number(checkIn.paidToDebtThisMonth) || 0)

  const deviationPct = planMonthlyGoals > 0
    ? Math.abs(planMonthlyGoals - actualSaved) / planMonthlyGoals
    : 0

  if (deviationPct > 0.10) {
    return {
      shouldReplan: true,
      reason: `Off track by ${Math.round(deviationPct * 100)}% this month`,
      scope: deviationPct > 0.30 ? 'full' : 'partial',
    }
  }

  return { shouldReplan: false }
}

// ── applyReplanDiff ───────────────────────────────────────────────────────────

/**
 * Apply a replan diff to produce a new plan (merging old item statuses into
 * new items).  Rules:
 *
 *   1. Start with newPlan.
 *   2. For each new item, find a matching old item (debtId/goalId first, then
 *      label fallback):
 *        - old status === 'done'        → preserve status + completedAt
 *        - old status === 'in_progress' → preserve status
 *   3. Old items with no match in newPlan AND status not 'done'/'replanned'
 *      → set status to 'replanned', append to end of items list for history.
 *
 * @param {object} oldPlan — existing moneyFlowAdvisorPlan (may be null)
 * @param {object} newPlan — freshly generated plan from generatePlan()
 * @returns {object}       — merged plan object ready to persist
 */
export function applyReplanDiff(oldPlan, newPlan) {
  const oldItems = (oldPlan?.items ?? [])
  const newItems = (newPlan?.items ?? []).map(i => ({ ...i }))  // shallow clone each

  // ── Build old-item lookup helpers ────────────────────────────────────────────
  const oldByDebtId  = new Map()
  const oldByGoalId  = new Map()
  const oldByLabel   = new Map()

  for (const item of oldItems) {
    if (item.debtId) oldByDebtId.set(item.debtId, item)
    if (item.goalId) oldByGoalId.set(item.goalId, item)
    oldByLabel.set(normLabel(item.label), item)
  }

  // Track which old item ids were matched (so we can detect orphans)
  const matchedOldIds = new Set()

  // ── Merge statuses into new items ────────────────────────────────────────────
  for (const newItem of newItems) {
    let oldItem = null

    // Primary match: typed id (debtId or goalId)
    if (newItem.debtId && oldByDebtId.has(newItem.debtId)) {
      oldItem = oldByDebtId.get(newItem.debtId)
    } else if (newItem.goalId && oldByGoalId.has(newItem.goalId)) {
      oldItem = oldByGoalId.get(newItem.goalId)
    } else {
      // Label fallback
      const key = normLabel(newItem.label)
      if (oldByLabel.has(key)) {
        oldItem = oldByLabel.get(key)
      }
    }

    if (oldItem) {
      matchedOldIds.add(oldItem.id)
      if (oldItem.status === 'done') {
        newItem.status      = 'done'
        newItem.completedAt = oldItem.completedAt ?? null
      } else if (oldItem.status === 'in_progress') {
        newItem.status = 'in_progress'
      }
      // All other statuses (pending, etc.) → keep newPlan's default 'pending'
    }
  }

  // ── Append orphaned old items as 'replanned' ─────────────────────────────────
  const orphans = oldItems.filter(item =>
    !matchedOldIds.has(item.id) &&
    item.status !== 'done' &&
    item.status !== 'replanned'
  )

  const orphanItems = orphans.map(item => ({
    ...item,
    status: 'replanned',
  }))

  // ── Assemble final plan ───────────────────────────────────────────────────────
  const mergedItems = [...newItems, ...orphanItems]

  const doneCount  = mergedItems.filter(i => i.status === 'done').length
  const totalCount = mergedItems.filter(i => i.status !== 'replanned').length
  const pending    = mergedItems.filter(
    i => (i.status === 'pending' || i.status === 'in_progress') && i.status !== 'replanned'
  )
  const nextDueAt = pending.length > 0
    ? pending.reduce((earliest, i) =>
        !earliest || new Date(i.dueDate) < new Date(earliest) ? i.dueDate : earliest
      , null)
    : null

  return {
    ...newPlan,
    items: mergedItems,
    progress: {
      totalItems:     totalCount,
      doneItems:      doneCount,
      nextDueAt,
      onTrackPercent: totalCount > 0 ? Math.round(doneCount / totalCount * 100) : 0,
    },
  }
}
