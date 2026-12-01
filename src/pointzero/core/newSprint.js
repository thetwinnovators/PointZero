// src/pointzero/core/newSprint.js — rules for starting a sprint (FR-3). Pure.
//
// The Start button stays disabled until these pass, and the first failing
// rule is shown beside it as the reason. The statement minimum is a decision
// made in Phase 4a (the PRD asks for "a minimum length" without a number):
// 40 characters, about one specific sentence.

export const TITLE_MIN = 3
export const TITLE_MAX = 120
export const STATEMENT_MIN = 40

/** Problems with a new sprint's fields, in the order a person would fix them. */
export function validateNewSprint({ title = '', statement = '' }) {
  const t = String(title).trim()
  const s = String(statement).trim()
  const errors = {}
  if (!s) errors.statement = 'Describe the problem to start.'
  else if (s.length < STATEMENT_MIN) errors.statement = `Add a little more detail: at least ${STATEMENT_MIN} characters (${s.length} so far).`
  if (!t) errors.title = 'Add a title to start.'
  else if (t.length < TITLE_MIN) errors.title = `Make the title at least ${TITLE_MIN} characters.`
  else if (t.length > TITLE_MAX) errors.title = `Shorten the title to ${TITLE_MAX} characters or fewer.`
  const reason = errors.statement ?? errors.title ?? null
  return { ok: !reason, errors, reason }
}

const LEAD_INS = /^(?:i\s+(?:want|would like|need)\s+to\s+(?:solve|fix|address)\s+|the\s+problem\s+is\s+(?:that\s+)?|problem:\s*|how\s+(?:can|do|might)\s+(?:i|we)\s+)/i

/**
 * A short title from a problem statement: its first sentence, without common
 * lead-ins, cut to eight words. Deterministic and local; the person edits it.
 */
export function proposeTitle(statement, maxWords = 8) {
  const first = String(statement ?? '').trim().split(/(?<=[.!?])\s+|\n/)[0] ?? ''
  const words = first.replace(LEAD_INS, '').replace(/[.!?,;:]+$/, '').split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const cut = words.slice(0, maxWords).join(' ').replace(/[,;:]$/, '')
  const title = cut.charAt(0).toUpperCase() + cut.slice(1)
  return words.length > maxWords ? `${title}…` : title
}
