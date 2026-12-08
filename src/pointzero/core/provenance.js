// src/pointzero/core/provenance.js — who wrote what: the AI or you. Pure.
//
// Every content field of a sprint (the problem statement, the discovery
// questions and answers, the six analysis stages, the PRD and the other
// documents) carries an origin record in `provenance`:
//   { by: 'ai' | 'you' | 'ai-edited', model?, via?, at, editedAt? }
//   - 'ai'         written by the model (Generate, the analysis, Copilot)
//   - 'ai-edited'  written by the model, then changed by you
//   - 'you'        written by you
// It is set where the content is written (the runner, Generate, your typing,
// Copilot's Apply, the composer), never guessed later — except for sprints
// from before it existed: their analysis stages are inferred as AI (only the
// model writes them); other fields say their origin was not recorded.
// The score and the verdict are neither: PointZero's code computes them.

import { STAGE_KEYS } from './stageMeta.js'

export const ORIGIN_FIELDS = [
  'title', 'problemStatement', 'followUpQuestions', 'problemDiscovery', 'intentDiscovery', 'competitiveResearch',
  'aiConcept', 'userTestingNotes', 'prdNotes', 'techSpecNotes', ...STAGE_KEYS,
]

const iso = () => new Date().toISOString()
const map = (item) => (item?.provenance && typeof item.provenance === 'object' ? item.provenance : {})
const has = (v) => (typeof v === 'string' ? v.trim().length > 0 : v != null && !(Array.isArray(v) && !v.length))

/** The AI wrote these fields. */
export function markAI(item, keys, { model = null, via = null, at = iso(), prompt = null } = {}) {
  const p = { ...map(item) }
  // `prompt`: the version of the prompt that wrote it, where one is kept (agent-quality).
  for (const k of [].concat(keys)) p[k] = { by: 'ai', model, via, at, ...(prompt ? { prompt } : {}) }
  return { ...item, provenance: p }
}

/** You changed these fields: AI content becomes "AI, edited by you"; anything else is yours. */
export function markEdited(item, keys, at = iso()) {
  const p = { ...map(item) }
  for (const k of [].concat(keys)) {
    const o = p[k] ?? inferred(item, k)
    p[k] = o && (o.by === 'ai' || o.by === 'ai-edited') ? { ...o, by: 'ai-edited', editedAt: at } : { by: 'you', at }
  }
  return { ...item, provenance: p }
}

/** You wrote these fields from scratch (or replaced them). */
export function markYou(item, keys, at = iso()) {
  const p = { ...map(item) }
  for (const k of [].concat(keys)) p[k] = { by: 'you', at }
  return { ...item, provenance: p }
}

/** Put a field's record back as it was (undo). */
export function restoreOrigin(item, key, record) {
  const p = { ...map(item) }
  if (record) p[key] = record
  else delete p[key]
  return { ...item, provenance: p }
}

/**
 * The origin for a write that came through a page's updateField:
 * meta { by: 'ai' | 'ai-edited' | 'you', via, model } or { restore: record|null } (undo).
 */
export function applyOrigin(item, key, meta = {}, model = null) {
  if ('restore' in meta) return restoreOrigin(item, key, meta.restore)
  if (meta.by === 'ai') return markAI(item, key, { model: meta.model ?? model, via: meta.via ?? 'copilot' })
  if (meta.by === 'ai-edited') {
    const ai = markAI(item, key, { model: meta.model ?? model, via: meta.via ?? 'copilot' })
    return { ...ai, provenance: { ...ai.provenance, [key]: { ...ai.provenance[key], by: 'ai-edited', editedAt: iso() } } }
  }
  return markYou(item, key)
}

function inferred(item, key) {
  if (STAGE_KEYS.includes(key) && has(item?.[key])) return { by: 'ai', via: 'analysis', inferred: true }
  return null
}

/**
 * A field's origin, or null when it is empty. `by: 'unknown'` when the
 * field has content but no record (an older sprint).
 */
export function originOf(item, key) {
  if (!has(item?.[key])) return null
  return map(item)[key] ?? inferred(item, key) ?? { by: 'unknown' }
}

/** Several fields shown together (stage 2 and 3 on one tab): the most AI-ish wins. */
export function combinedOrigin(item, keys) {
  const all = keys.map((k) => originOf(item, k)).filter(Boolean)
  if (!all.length) return null
  return all.find((o) => o.by === 'ai') ?? all.find((o) => o.by === 'ai-edited') ?? all.find((o) => o.by === 'unknown') ?? all[0]
}

const VIA = { analysis: 'the analysis', generate: 'Generate', copilot: 'Agent .0', 'do-it-for-me': 'Do it for me', research: 'web research' }

/** Words for a record: { label, detail }. */
export function originText(o) {
  if (!o) return null
  if (o.by === 'ai') return { label: 'AI', detail: `Written by the AI${o.model ? ` (${o.model})` : ''}${o.via && VIA[o.via] ? `, through ${VIA[o.via]}` : ''}${o.inferred ? '; inferred, from before PointZero recorded this' : ''}. Check it before you rely on it.` }
  if (o.by === 'ai-edited') return { label: 'AI, edited by you', detail: `Written by the AI${o.model ? ` (${o.model})` : ''}, then changed by you${o.editedAt ? ` on ${String(o.editedAt).slice(0, 10)}` : ''}.` }
  if (o.by === 'you') return { label: 'You', detail: 'Written by you.' }
  return { label: 'Origin not recorded', detail: 'This project is from before PointZero recorded who wrote what.' }
}

/** True when the content should carry the AI highlight. */
export const isAI = (o) => o?.by === 'ai' || o?.by === 'ai-edited'

/** For exports: " (AI)" / " (AI, edited by you)" after a heading, or ''. */
export function originSuffix(item, keys) {
  const o = combinedOrigin(item, [].concat(keys))
  if (!o || !isAI(o)) return ''
  return o.by === 'ai' ? ' (AI)' : ' (AI, edited by you)'
}
