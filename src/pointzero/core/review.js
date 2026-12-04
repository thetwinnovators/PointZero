// src/pointzero/core/review.js — the review queue (unattended update §2.5,
// §2.6). Pure.
//
// What needs the person: decisions an unattended run queued, provisional
// choices it made, generated content to verify, errors and details flagged as
// incorrect, and the assumptions Copilot made (core/assumptions.js). The
// review queue is the only way an item leaves "pending review".
//
// States (§2.6): pending → approved | edited | replaced | rejected, and
// skipped ("Skip for now", still pending). When an item's content changes
// (edited, replaced, rejected), everything downstream of it becomes stale:
// "re-run recommended" (RV-5). The score and the verdict are recomputed by
// code from whatever the sprint now holds; nothing here writes them.

import { STAGE_KEYS, STAGE_LABELS } from './stageMeta.js'
import { unreviewedAssumptions } from './assumptions.js'

export const GROUPS = [
  { id: 'decision', label: 'Decisions waiting' },
  { id: 'provisional', label: 'Provisional choices' },
  { id: 'content', label: 'Generated content to verify' },
  { id: 'error', label: 'Errors and gaps' },
]

export const OPEN = new Set(['pending', 'skipped', 'stale'])
export const DONE = new Set(['approved', 'edited', 'replaced', 'rejected'])

const iso = () => new Date().toISOString()
const list = (item) => (Array.isArray(item?.reviewItems) ? item.reviewItems : [])

/** What reads what: a change to a key makes these stale (RV-5). */
export function downstreamOf(target) {
  if (!target) return []
  if (target === 'problemStatement') return ['followUpQuestions', 'problemDiscovery', ...STAGE_KEYS]
  if (target === 'followUpQuestions') return ['problemDiscovery', ...STAGE_KEYS]
  if (target === 'problemDiscovery') return [...STAGE_KEYS]
  const i = STAGE_KEYS.indexOf(target)
  return i === -1 ? [] : STAGE_KEYS.slice(i + 1)
}

/** "Stages 4, 5 and 6" — the stages a change would make stale. */
export function impactText(target) {
  const down = downstreamOf(target)
  const stages = down.filter((k) => STAGE_KEYS.includes(k)).map((k) => STAGE_KEYS.indexOf(k) + 1)
  if (!stages.length) return target === 'stage5' ? 'Nothing else reads this, but the score and the verdict come from it.' : 'Nothing else reads this.'
  const score = down.includes('stage5') ? ', so the score and the verdict may change' : ''
  const last = stages.pop()
  return `${stages.length ? `Stages ${stages.join(', ')} and ${last} read` : `Stage ${last} reads`} this${score}.`
}

export const targetLabel = (t) => ({ problemStatement: 'Problem statement', followUpQuestions: 'Discovery questions', problemDiscovery: 'Discovery answers' }[t]
  ?? (STAGE_KEYS.includes(t) ? `Stage ${STAGE_KEYS.indexOf(t) + 1}: ${STAGE_LABELS[t]}` : t ?? ''))

let seq = 0
/** A new review item. */
export function newReviewItem(fields) {
  return {
    id: fields.id ?? `rv_${Date.now().toString(36)}${(seq++).toString(36)}`,
    group: fields.group, kind: fields.kind ?? fields.group, target: fields.target ?? null,
    title: fields.title, what: fields.what ?? '', why: fields.why ?? '', alternatives: fields.alternatives ?? '',
    sources: fields.sources ?? [], anchor: fields.anchor ?? null, entity: fields.entity ?? null,
    text: fields.text ?? null, quote: fields.quote ?? null, correction: fields.correction ?? null,
    sessionId: fields.sessionId ?? null, stepId: fields.stepId ?? null, risk: fields.risk ?? 'medium',
    state: 'pending', createdAt: iso(), history: [], ...(fields.extra ?? {}),
  }
}

/** Add items, replacing any with the same id. A new pending item withdraws an earlier sign-off. */
export function addReviewItems(item, items) {
  const ids = new Set(items.map((x) => x.id))
  return { ...item, reviewItems: [...list(item).filter((x) => !ids.has(x.id)), ...items] }
}

/** Pending review items (not assumptions). */
export const openItems = (item) => list(item).filter((x) => OPEN.has(x.state))

/**
 * The whole queue as the Review screen shows it: review items plus the
 * unreviewed assumptions (as provisional choices), grouped.
 */
export function queue(item) {
  const assumptions = unreviewedAssumptions(item).map((a) => ({
    id: a.id, source: 'assumption', group: 'provisional', kind: 'assumption', title: a.text.replace(/\s*\((Agent .0|You) [^)]*\)$/, ''),
    what: a.origin === 'copilot-draft' ? 'Agent .0 drafted this; it is not from interviews.' : a.origin === 'skipped' ? 'You skipped this question, so it is not specified.' : 'Agent .0 assumed this when you chose “Let Agent .0 assume”.',
    why: 'It is an input to the analysis.', alternatives: 'Correct it, or confirm it as it is.', text: a.text,
    target: a.inputId === 'problemDiscovery' ? 'problemDiscovery' : null, anchor: a.inputId === 'problemDiscovery' ? 'sprint.generated.text' : 'decide.assumptions.review',
    entity: a.inputId === 'problemDiscovery' ? 'define.interview.generate' : a.id, state: 'pending', risk: 'medium', history: [],
  }))
  return [...openItems(item).map((x) => ({ ...x, source: 'item' })), ...assumptions]
}

export const pendingCount = (item) => queue(item).length

/**
 * Decide on an item (RV-3). action: approve | edit | replace | reject | skip.
 * edit/replace carry `text`. Returns { item, stale: string[] } — the
 * downstream targets now stale (RV-5).
 */
export function decide(item, id, action, { text = null, at = iso(), by = 'you', note = null } = {}) {
  const x = list(item).find((r) => r.id === id)
  if (!x) return { item, stale: [] }
  const to = { approve: 'approved', edit: 'edited', replace: 'replaced', reject: 'rejected', skip: 'skipped' }[action]
  if (!to) return { item, stale: [] }
  const changes = ['edited', 'replaced', 'rejected'].includes(to)
  const stale = changes ? downstreamOf(x.target) : []
  const history = [...(x.history ?? []), { at, by, from: x.state, to, before: x.text, after: text ?? x.text, note }]
  let items = list(item).map((r) => (r.id === id ? { ...r, state: to, text: text ?? r.text, decidedAt: at, history } : r))
  if (stale.length) {
    items = items.map((r) => (r.id !== id && stale.includes(r.target) && !OPEN.has(r.state)
      ? { ...r, state: 'stale', history: [...(r.history ?? []), { at, by: 'PointZero', from: r.state, to: 'stale', note: `${targetLabel(x.target)} changed` }] }
      : r))
    // A stale stage with no item yet gets one, so it shows in the queue.
    for (const t of stale.filter((t) => STAGE_KEYS.includes(t) && item?.[t] != null && !items.some((r) => r.target === t && OPEN.has(r.state)))) {
      items.push({ ...newReviewItem({ group: 'content', kind: 'stale', target: t, title: `${targetLabel(t)}: re-run recommended`, what: `${targetLabel(x.target)} changed after this stage ran.`, why: 'This stage read the old version.', alternatives: 'Re-run it, or approve it as it is.', anchor: 'analyse.run.retry-stage', entity: t }), state: 'stale' })
    }
  }
  return { item: { ...item, reviewItems: items }, stale }
}

/** Stages marked stale (re-run recommended). */
export const staleStages = (item) => [...new Set(list(item).filter((r) => r.state === 'stale' && STAGE_KEYS.includes(r.target)).map((r) => r.target))]

/** After the person re-ran stages: their stale items are resolved as approved-by-re-run. */
export function resolveRerun(item, stages, at = iso()) {
  return { ...item, reviewItems: list(item).map((r) => (r.state === 'stale' && stages.includes(r.target) ? { ...r, state: 'approved', decidedAt: at, history: [...(r.history ?? []), { at, by: 'you', from: 'stale', to: 'approved', note: 're-run' }] } : r)) }
}

/** Flag an incorrect detail inside generated content (RV-4). */
export function flagDetail(item, { target, quote, correction = null, anchor = null, entity = null }) {
  const it = newReviewItem({
    group: 'error', kind: 'flag', target, quote: String(quote ?? '').slice(0, 600), correction: correction ? String(correction).slice(0, 1000) : null,
    title: `Incorrect in ${targetLabel(target) || 'generated content'}`,
    what: `You marked “${String(quote ?? '').slice(0, 120)}${String(quote ?? '').length > 120 ? '…' : ''}” as incorrect${correction ? `; correction: ${correction}` : ''}.`,
    why: impactText(target), alternatives: 'Ask Agent .0 to fix it, edit it yourself, or re-run the stages it affects.',
    anchor: anchor ?? (STAGE_KEYS.includes(target) ? 'analyse.run.retry-stage' : 'sprint.generated.text'), entity: entity ?? target, risk: 'high',
  })
  return { item: addReviewItems(item, [it]), reviewItem: it }
}

/** Sign-off (RV-7): only when nothing is pending. */
export const canSignOff = (item) => pendingCount(item) === 0 && (list(item).length > 0 || (item?.copilotAssumptions ?? []).length > 0)
export function signOff(item, at = iso()) {
  if (!canSignOff(item)) return item
  return { ...item, reviewSignoff: { by: 'you', at } }
}
/** "Reviewed on {date} by you", or null while anything is pending or nothing was signed. */
export function signedOff(item) {
  const s = item?.reviewSignoff
  if (!s?.at || pendingCount(item) > 0) return null
  const later = list(item).some((r) => (r.decidedAt ?? r.createdAt) > s.at)
  return later ? null : `Reviewed on ${String(s.at).slice(0, 10)} by ${s.by === 'you' ? 'you' : s.by}`
}

/** RV-8: the label every export carries while anything is unreviewed. */
export function unreviewedLabel(item) {
  const n = pendingCount(item)
  return n ? `Contains unreviewed content (${n} ${n === 1 ? 'item' : 'items'} to review)` : null
}

/** Pending items about one target (for Pending review badges, UA-3). */
export const pendingFor = (item, target) => queue(item).filter((r) => r.target === target)
