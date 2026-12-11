// src/pointzero/core/protect.js — what a redraft, a regenerate, a re-run, a
// fill or a guess may never touch (user, 2026-12-09: PointZero "NEVER"
// overrides, deletes or edits any validated, client-reported, human-inputted
// or sourced information when the system redrafts or regenerates). Pure.
//
// Protected:
//   - a field you wrote or edited: provenance by 'you' or 'ai-edited'
//     (core/provenance.js);
//   - an entry with an evidence status a person gave it or that names its
//     source: Validated, Invalidated, Client-reported, Sourced;
//   - an entry you accepted (no longer a pending draft), wrote, or edited.
// Only a model draft nobody has accepted or changed may be replaced.
// The person can still change or delete their own content themselves.

/** Evidence statuses that only a person, or a named source, can give. */
export const PROTECTED_STATUSES = new Set(['validated', 'invalidated', 'client-reported', 'sourced'])

const has = (v) => (typeof v === 'string' ? v.trim().length > 0 : v != null && !(Array.isArray(v) && !v.length))

/** A provenance record of content a person wrote or changed. */
export const isHumanOrigin = (o) => o?.by === 'you' || o?.by === 'ai-edited'

/** A content field (a stage, the PRD, the questions…) that holds what you wrote or edited. */
export const protectedField = (item, key) => has(item?.[key]) && isHumanOrigin(item?.provenance?.[key])

/** Of `keys`, the ones that are protected. */
export const protectedFields = (item, keys) => [].concat(keys).filter((k) => protectedField(item, k))

/**
 * An entry in a list (a hypothesis, a canvas card, a persona, a journey cell,
 * a question…) that no redraft may replace, remove or change.
 */
export function isProtectedEntry(e) {
  if (!e || typeof e !== 'object') return false
  if (PROTECTED_STATUSES.has(e.status) || PROTECTED_STATUSES.has(e.label)) return true
  if (e.editedByYou || e.origin === 'you' || e.createdBy === 'you' || e.by === 'you') return true
  // Accepted: anything that is not a pending model draft.
  const pending = e.review === 'pending' || e.state === 'pending' || e.draft === true
  return !pending
}

/** Words for a field kept from a regenerate: "You edited this…". */
export const keptText = (label) => `${label} has your writing or edits, so PointZero kept it as it is. Change it yourself, or clear it to draft it again.`
