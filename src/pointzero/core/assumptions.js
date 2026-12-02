// src/pointzero/core/assumptions.js — the assumptions ledger and the
// Provisional verdict (clarify-first CF-4, unattended update UA-4). Pure.
//
// What Copilot assumed (a "Let Copilot assume" answer, a skipped question,
// discovery answers it drafted) is kept on the sprint in copilotAssumptions.
// While any entry that affects the analysis is unreviewed, the verdict is
// shown as Provisional, with the reason. The score and the verdict are still
// computed by code, unchanged: Provisional is how they are shown, never a
// different verdict, and nothing here writes them.

const list = (item) => (Array.isArray(item?.copilotAssumptions) ? item.copilotAssumptions : [])

/** Entries the person has not reviewed yet, and that affect the analysis. */
export function unreviewedAssumptions(item) {
  return list(item).filter((a) => a && !a.reviewedAt && a.affects !== 'none')
}

/**
 * Is the verdict provisional? null when not; otherwise { count, reason }.
 * The reason names what is unreviewed (UA-4: "with a reason").
 */
export function provisional(item) {
  const open = unreviewedAssumptions(item)
  if (!open.length) return null
  const first = open.slice(0, 2).map((a) => a.text.replace(/\s*\(.*\)$/, '')).join('; ')
  return {
    count: open.length,
    reason: `${open.length} ${open.length === 1 ? 'assumption' : 'assumptions'} Copilot made ${open.length === 1 ? 'has' : 'have'} not been reviewed (${first}${open.length > 2 ? '; …' : ''}). Review ${open.length === 1 ? 'it' : 'them'} under Assumptions to make the verdict final.`,
  }
}

/** "VALIDATE (provisional)" while assumptions are unreviewed: for exports and prompts. */
export function verdictText(verdict, item) {
  return provisional(item) ? `${verdict} (provisional: rests on assumptions not yet reviewed)` : verdict
}

/** Add entries, replacing any with the same id (an answer given again). */
export function addAssumptions(item, entries) {
  const ids = new Set(entries.map((e) => e.id))
  return { ...item, copilotAssumptions: [...list(item).filter((a) => !ids.has(a.id)), ...entries] }
}

/** The person reviewed an entry (optionally correcting its text). */
export function reviewAssumption(item, id, { text, at = new Date().toISOString() } = {}) {
  return {
    ...item,
    copilotAssumptions: list(item).map((a) => (a.id === id ? { ...a, ...(text != null && text.trim() ? { text: text.trim() } : {}), reviewedAt: at, reviewedBy: 'you' } : a)),
  }
}

/** Undo a review. */
export function reopenAssumption(item, id) {
  return { ...item, copilotAssumptions: list(item).map((a) => (a.id === id ? { ...a, reviewedAt: null, reviewedBy: null } : a)) }
}
