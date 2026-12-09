// src/pointzero/core/conflicts.js — conflicting data is flagged (user,
// 2026-12-08: "If client documents have different data or facts then it needs
// to be flagged. If validated information is different from a client document
// then it needs to be flagged. This helps prevent contaminated data.").
// Mockup approved: docs/pointzero/mockups/conflicts-and-reused-sources.html.
//
// A conflict keeps both sides word for word, with where each came from. While
// it is open the thing it is about stops counting: a fact is left out of what
// the model is told, a disputed hypothesis is left out of the evidence. A
// conflict never picks a side or changes a status for you; resolving it is a
// choice you make, and it is recorded.
//
// Kinds:
//  - fact: two client documents give different values for one intake fact
//    (found by code when the figures differ).
//  - hypothesis: a client document says otherwise about a validated or
//    sourced hypothesis (found by Agent .0, kept only when both quotes are
//    found word for word).
//  - source: a source offered from another project differs from a fact here.
// Pure; no React.

import { addQuestion } from './questions.js'
import { intakeField } from './clientDiscovery.js'
import { register, refOf, setStatus, STATUS, disputedIds } from './hypotheses.js'

const iso = () => new Date().toISOString()
const newId = () => `cf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
const str = (v, n) => String(v ?? '').trim().slice(0, n)

export const conflictsOf = (item) => (Array.isArray(item?.conflicts) ? item.conflicts : [])
export const openConflicts = (item) => conflictsOf(item).filter((c) => c.state === 'open')

/** The open conflict about an intake fact, or null. */
export const factConflict = (item, key) => openConflicts(item).find((c) => c.kind === 'fact' && c.key === key) ?? null
/** The open conflict disputing a hypothesis, or null. */
export const hypothesisConflict = (item, id) => openConflicts(item).find((c) => c.kind === 'hypothesis' && c.key === id) ?? null
/** The open conflict about a source offered from another project, or null. */
export const sourceConflict = (item, id) => openConflicts(item).find((c) => c.kind === 'source' && c.key === id) ?? null

/** Intake facts with an open conflict: left out of what the model is told. */
export const conflictedFacts = (item) => new Set(openConflicts(item).filter((c) => c.kind === 'fact').map((c) => c.key))
/** Hypotheses disputed by a document: left out of the evidence until reviewed. */
export const disputedHypotheses = disputedIds

// ── Figures ──

/**
 * The figures in a text, as numbers, with ranges kept as [low, high]:
 * "about 1,900" is [[1900, 1900]], "1,000 to 1,100" is [[1000, 1100]].
 * Percentages and plain numbers alike; words like "twelve" are not read.
 */
export function figuresOf(text) {
  const s = String(text ?? '').replace(/(\d),(?=\d{3}\b)/g, '$1')
  const out = []
  const re = /(\d+(?:\.\d+)?)\s*(k|m)?\b(?:\s*(?:to|-|–|and)\s*(\d+(?:\.\d+)?)\s*(k|m)?\b)?/gi
  const scale = (n, u) => n * (u?.toLowerCase() === 'k' ? 1e3 : u?.toLowerCase() === 'm' ? 1e6 : 1)
  let m
  while ((m = re.exec(s))) {
    const a = scale(Number(m[1]), m[2] ?? m[4])
    const b = m[3] ? scale(Number(m[3]), m[4] ?? m[2]) : a
    out.push([Math.min(a, b), Math.max(a, b)])
  }
  return out
}

const near = ([a0, a1], [b0, b1], tol) => {
  if (a0 <= b1 && b0 <= a1) return true                      // the ranges overlap
  const gap = a1 < b0 ? b0 - a1 : a0 - b1
  return gap / Math.max(a1, b1, 1) <= tol
}

/**
 * True when two values give figures that cannot both be right: each has
 * figures, and none of one is within `tol` (10%) of any of the other. Text
 * without figures is never called a clash by code.
 */
export function figuresClash(a, b, tol = 0.1) {
  const fa = figuresOf(a), fb = figuresOf(b)
  if (!fa.length || !fb.length) return false
  return !fa.some((x) => fb.some((y) => near(x, y, tol)))
}

/** How far apart the main figures are, as a whole percentage of the larger. */
export function apart(a, b) {
  const x = figuresOf(a)[0], y = figuresOf(b)[0]
  if (!x || !y) return null
  const mid = (r) => (r[0] + r[1]) / 2
  const hi = Math.max(mid(x), mid(y))
  return hi ? Math.round((Math.abs(mid(x) - mid(y)) / hi) * 100) : null
}

const norm = (t) => String(t ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()

/** True when the quote is found word for word in the text (case, spacing and curly quotes aside). At least 12 characters. */
export function quoteIn(text, quote) {
  const q = norm(quote).replace(/^["']|["']$/g, '')
  return q.length >= 12 && norm(text).includes(q)
}

// ── Adding and resolving ──

const sideOf = (s) => ({ label: str(s.label, 120), value: str(s.value, 400), quote: str(s.quote, 400) || null, file: str(s.file, 200) || null, fileId: s.fileId ?? null, at: s.at ?? null, ref: s.ref ?? null })
const sig = (c) => `${c.kind}:${c.key}:${c.sides.map((s) => norm(s.value)).sort().join('|')}`

/**
 * The project with a conflict added. The same conflict (same thing, same two
 * values) is not added twice, and one you resolved does not come back.
 * Returns { item, conflict, added }.
 */
export function addConflict(item, { kind, key, about, sides, found = 'code', note = '' }, { at = iso() } = {}) {
  const c = { id: newId(), kind, key, about: str(about, 200), sides: (sides ?? []).slice(0, 2).map(sideOf), found, note: str(note, 300), state: 'open', asked: null, resolution: null, createdAt: at }
  if (c.sides.length < 2) return { item, conflict: null, added: false }
  const same = conflictsOf(item).find((x) => sig(x) === sig(c))
  if (same) return { item, conflict: same, added: false }
  return { item: { ...item, conflicts: [...conflictsOf(item), c], updatedAt: at }, conflict: c, added: true }
}

const closeIt = (item, id, resolution, at) => ({
  ...item,
  conflicts: conflictsOf(item).map((c) => (c.id === id ? { ...c, state: 'resolved', resolution: { ...resolution, by: 'you', at } } : c)),
  updatedAt: at,
})

/** Resolution needs a reason: these choices ask you to say why. */
export const NEEDS_NOTE = new Set(['both', 'keep'])

/**
 * Resolve a conflict with your choice:
 *  - fact: 'side-0' or 'side-1' uses that value (From client, its file as the
 *    source); 'both' keeps both, labelled, with your note on how they differ.
 *  - hypothesis: 'keep' keeps its status, with your reason in its history;
 *    a status key ('invalidated', 'assumed', ...) changes it, with the
 *    document's quote as the note.
 *  - source: 'side-0' keeps this project's fact, 'side-1' notes the other
 *    project's figure as checked, 'both' keeps both with your note.
 * Returns { item, error }.
 */
export function resolveConflict(item, id, choice, { note = '', at = iso() } = {}) {
  const c = conflictsOf(item).find((x) => x.id === id)
  if (!c || c.state !== 'open') return { item, error: 'This conflict is already resolved.' }
  const why = str(note, 400)
  if (NEEDS_NOTE.has(choice) && !why) return { item, error: choice === 'both' ? 'Say how the two differ, for example the dates or what each one counts.' : 'Say why it stays validated.' }
  const unknown = { item, error: 'Choose how to resolve it.' }
  let next = item
  if (c.kind === 'fact') {
    if (/^side-[01]$/.test(choice)) {
      const s = c.sides[Number(choice.slice(5))]
      next = setFact(next, c.key, s.value, s.file ? `From "${s.file}", chosen over a conflicting figure (${at.slice(0, 10)})` : null)
    } else if (choice === 'both') {
      next = setFact(next, c.key, `${c.sides.map((s) => `${s.value}${s.file ? ` (${s.file})` : ''}`).join('; ')}. ${why}`, `From ${c.sides.map((s) => `"${s.file ?? s.label}"`).join(' and ')}, both kept (${at.slice(0, 10)})`)
    } else return unknown
  } else if (c.kind === 'hypothesis') {
    if (choice === 'keep') {
      next = withHistory(next, c.key, at, `Kept ${STATUS[hypothesisOf(next, c.key)?.status]?.label ?? 'as it was'} despite a conflicting document: ${why}`)
    } else if (STATUS[choice]) {
      const doc = c.sides.find((s) => s.file)
      next = setStatus(next, c.key, choice, { by: 'you', at, note: why || (doc ? `A client document says otherwise: "${doc.quote ?? doc.value}" (${doc.file})` : 'A conflicting document') })
    } else return unknown
  } else if (!['side-0', 'side-1', 'both'].includes(choice)) return unknown
  return { item: closeIt(next, id, { choice, note: why }, at), error: null }
}

/**
 * "Ask the client": a clarification in Questions to ask, with both quotes,
 * linked to the fact or hypothesis. The conflict stays open (and the thing it
 * is about keeps not counting) until you resolve it. Returns { item, question }.
 */
export function askAboutConflict(item, id, { at = iso() } = {}) {
  const c = conflictsOf(item).find((x) => x.id === id)
  if (!c) return { item, question: null }
  const said = c.sides.map((s) => `${s.file ?? s.label}: "${cut(s.quote ?? s.value, 110)}"`).join('; ')
  const link = c.kind === 'hypothesis' ? { kind: 'hypothesis', id: c.key } : { kind: 'fact', key: c.key }
  const what = c.kind === 'hypothesis' ? `${refOf(item, c.key) ?? 'this hypothesis'}` : (intakeField(c.key)?.label ?? c.about).toLowerCase()
  const r = addQuestion(item, {
    text: c.kind === 'hypothesis' ? `Which is right about ${what}: what we found, or what your document says?` : `Which figure is right for ${what}?`,
    type: 'clarification', audience: 'business', supportsIds: [link], method: 'meeting',
    why: `Two sources disagree. ${said}`,
    answerEffect: 'Resolves the conflict, so the answer can count again.',
  }, { at })
  if (!r.question) return { item, question: null }
  return { item: { ...r.item, conflicts: conflictsOf(r.item).map((x) => (x.id === id ? { ...x, asked: { questionId: r.question.id, at } } : x)) }, question: r.question }
}

const cut = (t, n) => { const s = String(t ?? ''); return s.length > n ? `${s.slice(0, n - 1)}…` : s }
const hypothesisOf = (item, id) => register(item).find((h) => h.id === id)

function setFact(item, key, value, source) {
  const ku = { ...(item.knownUnknown ?? {}) }
  const prev = { ...(ku[key] ?? {}) }
  delete prev.by
  delete prev.at
  ku[key] = { ...prev, state: 'known-client', ...(source ? { source } : {}) }
  return { ...item, clientProfile: { ...(item.clientProfile ?? {}), [key]: value }, knownUnknown: ku }
}

function withHistory(item, id, at, change) {
  return { ...item, hypotheses: register(item).map((h) => (h.id === id ? { ...h, history: [...(h.history ?? []), { at, by: 'you', change }] } : h)) }
}

/** What a conflict is called in a list. */
export function conflictTitle(item, c) {
  if (c.kind === 'fact') return `${intakeField(c.key)?.label ?? c.about}: ${c.sides.map((s) => s.file ?? s.label).join(' and ')} differ`
  if (c.kind === 'hypothesis') return `${refOf(item, c.key) ?? 'A hypothesis'} is disputed by ${c.sides.find((s) => s.file)?.file ?? 'a client document'}`
  return `${c.about}: differs from ${c.sides[0]?.file ?? c.sides[0]?.label ?? 'this project'}`
}
