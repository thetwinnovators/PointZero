// src/pointzero/core/claudeReview.js — everything Claude does waits for a
// person (user, 2026-12-04: "Anything that Claude does should still get
// reviewed by a human. The human can either approve or dismiss the
// change/edit or additions"). Claude, through an invited account, never
// changes the project: it proposes an edit, a comment or an addition, and the
// proposal waits here until you approve or dismiss it. Per project, in this
// browser, newest 100. Simulated, like the rest of the team.

const key = (projectId) => `pz_claude_review_${projectId}`
const listeners = new Set()
const cache = new Map()
const MAX = 100

export const KIND_LABEL = { edit: 'Edit', comment: 'Comment', addition: 'Addition' }

export function loadProposals(projectId) {
  if (!projectId) return []
  if (cache.has(projectId)) return cache.get(projectId)
  let list = []
  try {
    const raw = JSON.parse(globalThis.localStorage?.getItem(key(projectId)) ?? '[]')
    if (Array.isArray(raw)) list = raw.filter((p) => p && p.id && KIND_LABEL[p.kind])
  } catch { /* unreadable: start empty */ }
  cache.set(projectId, list)
  return list
}

function save(projectId, list) {
  cache.set(projectId, list)
  try { globalThis.localStorage?.setItem(key(projectId), JSON.stringify(list)) } catch { /* private mode: this visit only */ }
  for (const fn of listeners) fn(projectId)
}

export function onProposals(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

let seq = 0
/** Adds a proposal, pending: { kind, who, memberId, colour, photo?, where, target, summary, text }. */
export function propose(projectId, p) {
  if (!projectId || !KIND_LABEL[p?.kind]) return null
  const entry = { id: `cp_${Date.now().toString(36)}_${(seq++).toString(36)}`, at: new Date().toISOString(), ...p, status: 'pending' }
  save(projectId, [entry, ...loadProposals(projectId)].slice(0, MAX))
  return entry
}

/** Approves or dismisses a pending proposal. Returns it, decided, or null. */
export function decide(projectId, id, status) {
  if (status !== 'approved' && status !== 'dismissed') return null
  let decided = null
  const list = loadProposals(projectId).map((p) => {
    if (p.id !== id || p.status !== 'pending') return p
    decided = { ...p, status, decidedAt: new Date().toISOString() }
    return decided
  })
  if (decided) save(projectId, list)
  return decided
}

export const pendingOf = (list) => list.filter((p) => p.status === 'pending')
/** Claude's proposals waiting in this project, for the Review page and its header count. */
export const waitingFor = (projectId) => pendingOf(loadProposals(projectId))

// What Claude proposes (simulated): advice about the card, not new facts.
const EDITS = [
  'Shorten this to one sentence and name who is affected.',
  'Lead with the outcome, then the evidence behind it.',
  'Replace vague words like "often" with a number or a source.',
  'Split this into two points: the problem, then what it costs.',
]
const COMMENTS = [
  'Is this backed by an interview answer yet?',
  'Which person said this? Link the answer it came from.',
  'This overlaps with the card above. Merge them?',
  'Worth checking with a second user before you rely on it.',
]
const ADDITIONS = [
  'Open question: how often does this happen each week?',
  'Risk: people may already have a workaround they like.',
  'Assumption to test: people would change how they work for this.',
]
const pick = (list, rand) => list[Math.floor(rand() * list.length)]

/** A proposal's summary and text for this card. */
export function draftFor(kind, target, rand = Math.random) {
  const t = String(target ?? '').replace(/…$/, '').trim()
  const on = t ? `"${t.length > 40 ? `${t.slice(0, 39).trimEnd()}…` : t}"` : 'this card'
  if (kind === 'comment') return { summary: `Comment on ${on}`, text: pick(COMMENTS, rand) }
  if (kind === 'addition') return { summary: `Add a note under ${on}`, text: pick(ADDITIONS, rand) }
  return { summary: `Reword ${on}`, text: pick(EDITS, rand) }
}
