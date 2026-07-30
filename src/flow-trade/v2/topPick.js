// Top-pick ranking: evidence outranks looks.
//
// The old ranking was confirmation × R/R alone, which could crown a signal
// from a strategy the scorecard has DISABLED after a losing record — the card
// then wore "★ Top pick" and "Disabled" at once. Validation tier now sorts
// first; chart quality only breaks ties within a tier.
//
// The star is an ENDORSEMENT, not a ranking artifact: it only appears when
// the engine itself would put capital on the signal (Limited/Full tier).
// "If Flow Trade wouldn't buy it, it's not a top pick." The best-ranked
// signal from an unproven (shadow) lane gets an honest "Best setup ·
// unproven" label; from a disabled lane, "best chart, disabled strategy".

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
 * - topPick: best signal from a lane that EARNED capital (Limited/Full) —
 *   wears "★ Top pick". With nothing promoted, no star shows at all.
 * - shadowLeader: otherwise, the best signal from an unproven lane — wears
 *   "Best setup · unproven" (neutral, no endorsement glow).
 * - disabledLeader: only when EVERY actionable signal is from a disabled
 *   bucket — wears "best chart, disabled strategy". Never more than one of
 *   the three at once.
 */
export function pickTop(actionable) {
  const list = Array.isArray(actionable) ? actionable : []
  // Signals the engine has already acted on (filled / rejected / unknown) are
  // no longer takeable — they never wear a badge, so badges only ever mark a
  // genuinely open opportunity.
  const fresh = list.filter((s) => !s?.attemptStatus)
  const topPick = fresh.find((s) => tierRank(s) >= TIER_RANK.limited) ?? null
  if (topPick) return { topPick, shadowLeader: null, disabledLeader: null }
  const leader = fresh[0] ?? null
  if (!leader) return { topPick: null, shadowLeader: null, disabledLeader: null }
  return leader.autopilotTier === 'disabled'
    ? { topPick: null, shadowLeader: null,   disabledLeader: leader }
    : { topPick: null, shadowLeader: leader, disabledLeader: null }
}
