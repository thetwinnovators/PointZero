// src/pointzero/core/evidenceLift.js — checked evidence moves a pillar's score
// (mockup decide-evidence-moves-score.html, approved by the user 2026-12-10).
// Pure; no stored state.
//
// The model's own pillar scores are never changed. A pillar's score with
// evidence is worked out on read from the evidence a person has checked:
//
//   - Supporting evidence sets a floor, from the scale the model scores
//     against (SCORE_ANCHORS): interview, survey or waitlist at least 7;
//     trial, signed commitment, approved budget or pre-sale at least 8; two of
//     those from different sources at least 9. Never 10. It never adds on top:
//     a pillar already above its floor stays where it is.
//   - Weakening evidence sets a ceiling instead: 5, 4 or 3 by the same kinds.
//   - Evidence both ways on one pillar keeps the model's score and asks for
//     review (`mixed`).
//   - A note changes nothing.
//
// Only evidence a person has checked counts: their name (`checkedBy`), a
// source (a project file or a link), and a date inside the freshness window.
// Unticked (`excludedAt`) or rejected items never count.

import { DEFAULT_FRESHNESS, classifyFreshness, evidenceQualifies } from './freshness.js'

/** The kinds a person can record, in the order the form offers them. */
export const EVIDENCE_KINDS = ['note', 'interview', 'survey', 'waitlist', 'trial', 'commitment', 'budget', 'pre-sale']

export const KIND_LABEL = {
  note: 'Note', interview: 'Interview', survey: 'Survey', waitlist: 'Waitlist sign-ups',
  trial: 'Trial or pilot result', commitment: 'Signed commitment', budget: 'Approved budget', 'pre-sale': 'Pre-sale',
}

// Strength: 1 concrete evidence, 2 direct evidence.
const STRENGTH = { interview: 1, survey: 1, waitlist: 1, trial: 2, commitment: 2, budget: 2, 'pre-sale': 2 }

/** The table "How evidence moves a score" shows, and the rule below reads. */
export const LIFT_RULES = [
  { id: 'note', kinds: 'Note', floor: null, ceiling: null },
  { id: 'concrete', kinds: 'Interview, survey, waitlist sign-ups', floor: 7, ceiling: 5 },
  { id: 'direct', kinds: 'Trial or pilot result, signed commitment or approved budget, pre-sale', floor: 8, ceiling: 4 },
  { id: 'two', kinds: 'Two direct items from different sources', floor: 9, ceiling: 3 },
]
const FLOOR = { 1: 7, 2: 8, 3: 9 }
const CEILING = { 1: 5, 2: 4, 3: 3 }

export const strengthOf = (e) => STRENGTH[e?.kind] ?? 0
const sourceKey = (e) => String(e?.sourceFile || e?.url || '').trim().toLowerCase()
export const isChecked = (e) => Boolean(e?.checkedBy && String(e.checkedBy.name ?? '').trim())
export const directionOf = (e) => (e?.direction === 'weakens' ? 'weakens' : 'supports')

/** The date the evidence is from: the person's own date, or a web source's publication date. */
const dateOf = (e) => e?.date || e?.publishedDate || null

/**
 * Whether one item may move its pillar's score: it counts toward Build, has
 * not been unticked, a person checked it, it has a source and a date inside
 * the freshness window, and its kind carries a strength.
 */
export function liftsScore(e, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  if (!e || typeof e !== 'object' || e.excludedAt) return false
  if (!evidenceQualifies(e, now, thresholds)) return false
  if (!isChecked(e) || !strengthOf(e) || !sourceKey(e)) return false
  const f = classifyFreshness(dateOf(e), now, thresholds)
  return f === 'fresh' || f === 'aging'
}

/** Why an item does not move the score, in words, or null when it does (or never could: a note). */
export function whyNoLift(e, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  if (!e || e.rejectedAt || e.excludedAt || !strengthOf(e) || liftsScore(e, now, thresholds)) return null
  if (!evidenceQualifies(e, now, thresholds)) return null
  if (!isChecked(e)) return 'Not checked by a named person yet, so it does not move the score.'
  if (!sourceKey(e)) return 'No source file or link, so it does not move the score.'
  const f = classifyFreshness(dateOf(e), now, thresholds)
  return f === 'undated' ? 'No date, so it does not move the score.' : 'Older than the freshness window, so it does not move the score.'
}

// The strongest level the items reach: two direct items from different sources is 3.
function level(items) {
  if (!items.length) return 0
  const direct = new Set(items.filter((e) => strengthOf(e) === 2).map(sourceKey))
  if (direct.size >= 2) return 3
  return Math.max(...items.map(strengthOf))
}

const toNumber = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN)

/**
 * One pillar's score with evidence.
 * @returns {{ model: number|null, score: number|null, floor: number|null, ceiling: number|null, mixed: boolean, items: object[] }}
 */
export function pillarLift(entry, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const n = toNumber(entry?.score)
  const model = Number.isFinite(n) ? n : null
  const items = (Array.isArray(entry?.evidence) ? entry.evidence : []).filter((e) => liftsScore(e, now, thresholds))
  const up = items.filter((e) => directionOf(e) === 'supports')
  const down = items.filter((e) => directionOf(e) === 'weakens')
  const floor = level(up) ? FLOOR[level(up)] : null
  const ceiling = level(down) ? CEILING[level(down)] : null
  const mixed = floor != null && ceiling != null
  let score = model
  if (model != null && !mixed) {
    if (floor != null) score = Math.max(model, floor)
    if (ceiling != null) score = Math.min(model, ceiling)
  }
  return { model, score, floor, ceiling, mixed, items }
}

/** What a new item would do to a pillar now, for the form's live line. */
export function previewLift(entry, draft, now = new Date(), thresholds = DEFAULT_FRESHNESS) {
  const before = pillarLift(entry, now, thresholds)
  const after = pillarLift({ ...entry, evidence: [...(Array.isArray(entry?.evidence) ? entry.evidence : []), draft] }, now, thresholds)
  return { before: before.score, after: after.score, counts: liftsScore(draft, now, thresholds), mixed: after.mixed }
}
