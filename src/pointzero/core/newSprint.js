// src/pointzero/core/newSprint.js — rules for starting a sprint (FR-3). Pure.
//
// The Start button stays disabled until these pass, and the first failing
// rule is shown beside it as the reason.
//
// Only an empty statement blocks (usability test, 2026-12-03: a one-sentence
// idea was refused as too short). Below STATEMENT_MIN characters, about one
// specific sentence, the start says what happens next instead: the questions
// that follow fill in the rest. A statement a model wrote must still reach it.

export const TITLE_MIN = 3
export const TITLE_MAX = 120
export const STATEMENT_MIN = 40

export const SHORT_HINT = "Good start. We'll ask a few questions to fill in the rest."

/** True when a statement says enough on its own (about one specific sentence). */
export const isDetailed = (statement) => String(statement ?? '').trim().length >= STATEMENT_MIN

/** Problems with a new sprint's fields, in the order a person would fix them; `hint` is advice, never a block. */
export function validateNewSprint({ title = '', statement = '' }) {
  const t = String(title).trim()
  const s = String(statement).trim()
  const errors = {}
  if (!s) errors.statement = 'Describe the problem to start.'
  if (!t) errors.title = 'Add a title to start.'
  else if (t.length < TITLE_MIN) errors.title = `Make the title at least ${TITLE_MIN} characters.`
  else if (t.length > TITLE_MAX) errors.title = `Shorten the title to ${TITLE_MAX} characters or fewer.`
  const reason = errors.statement ?? errors.title ?? null
  return { ok: !reason, errors, reason, ...(s && !isDetailed(s) ? { hint: SHORT_HINT } : {}) }
}

const LEAD_INS = /^(?:i\s+(?:want|would like|need)\s+to\s+(?:solve|fix|address)\s+|the\s+problem\s+is\s+(?:that\s+)?|problem:\s*|how\s+(?:can|do|might)\s+(?:i|we)\s+)/i

/**
 * A short title from a problem statement: its first sentence, without common
 * lead-ins, cut to eight words. Deterministic and local; the person edits it.
 */
export function proposeTitle(statement, maxWords = 8) {
  const first = String(statement ?? '').trim().split(/(?<=[.!?])\s+|\n/)[0] ?? ''
  // Skip a start chip's lead-in ("I want to validate an idea or a concept: …"), then the usual ones.
  const words = first.replace(/^\s*(?:i|we)\b[^:\n]{0,90}:\s*/i, '').replace(LEAD_INS, '').replace(/[.!?,;:]+$/, '').split(/\s+/).filter(Boolean)
  if (!words.length) return ''
  const cut = words.slice(0, maxWords).join(' ').replace(/[,;:]$/, '')
  const title = cut.charAt(0).toUpperCase() + cut.slice(1)
  return words.length > maxWords ? `${title}…` : title
}

/**
 * The problem statement's length against what the local model reads well
 * (UX review F2, 2026-12-07). A whole pasted document crowded the analysis
 * prompt to three times the model's context, and the stages failed.
 */
export const PROBLEM_WORDS = 600
export function problemLength(text) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length
  return { words, limit: PROBLEM_WORDS, tooLong: words > PROBLEM_WORDS }
}
