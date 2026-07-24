// Top-pick ranking: evidence outranks looks.
//
// The old ranking was confirmation × R/R alone, which could crown a signal
// from a strategy the scorecard has DISABLED after a losing record — the card
// then wore "★ Top pick" and "Disabled" at once. Validation tier now sorts
// first; chart quality only breaks ties within a tier, and a disabled-bucket
// signal can never take the star.

const TIER_RANK = { full: 3, limited: 2, shadow: 1, disabled: 0 }

/** Missing tier ranks like shadow: unproven, not condemned. */
export const tierRank = (s) => TIER_RANK[s?.autopilotTier] ?? 1

/** Chart-quality score: confirmation (0–5) × risk/reward. */
export const quality = (s) => (s?.conviction ?? 0) * (s?.rr ?? 1)

/** Sort comparator, best first: validation tier, then quality. */
export const bySignalRank = (a, b) => (tierRank(b) - tierRank(a)) || (quality(b) - quality(a))

/**
 * Award the badges for a ranked actionable list (already sorted best-first).
 *
 * - topPick: best signal whose strategy isn't disabled — wears "★ Top pick".
 * - disabledLeader: only when EVERY actionable signal is from a disabled
 *   bucket, the quality leader gets an honest "best chart, disabled strategy"
 *   label instead of the star (never both at once).
 */
export function pickTop(actionable) {
  const list = Array.isArray(actionable) ? actionable : []
  // Signals the engine has already acted on (filled / rejected / unknown) are
  // no longer takeable — they never wear the star or the disabled-leader
  // label, so the badge only ever marks a genuinely open opportunity.
  const fresh = list.filter((s) => !s?.attemptStatus)
  const topPick = fresh.find((s) => s?.autopilotTier !== 'disabled') ?? null
  return { topPick, disabledLeader: topPick ? null : (fresh[0] ?? null) }
}
