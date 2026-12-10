// src/pointzero/core/hypotheses.js — the hypothesis register of a client
// project (Client Discovery update §3.5, CD-4, CD-5, CD-12, CD-20; phase D2).
// Pure; no React.
//
// Confidence, priority and readiness are computed here, by code, from what
// the person recorded: the evidence status, where the hypothesis came from
// and how fresh its source is, and the risk if it is wrong. Nothing stores
// them, and Copilot cannot set them. A model draft is Pending review until
// the person accepts it, and until then it adds no confidence. Only the
// person can mark a hypothesis Validated or Invalidated.

import { classifyFreshness } from './freshness.js'
import { addReviewItems, decide, newReviewItem } from './review.js'
import { INTAKE_FIELDS, intakeField, maskClient } from './clientDiscovery.js'

const iso = () => new Date().toISOString()
let seq = 0
const newId = () => `hy_${Date.now().toString(36)}${(seq++).toString(36)}`

/** The six kinds of hypothesis (§3.5). */
export const TYPES = [
  { value: 'business', label: 'Business' },
  { value: 'operations', label: 'Operations' },
  { value: 'stakeholder', label: 'Stakeholder' },
  { value: 'user', label: 'User' },
  { value: 'ux', label: 'UI/UX' },
  { value: 'market', label: 'Market' },
]
const TYPE_KEYS = TYPES.map((t) => t.value)
export const typeLabel = (v) => TYPES.find((t) => t.value === v)?.label ?? 'Business'

/**
 * Evidence status (§3.5) and its label everywhere (CD-5): an icon name and a
 * word, never colour alone. "Hypothesis" is what an assumed one is called.
 */
export const STATUS = {
  assumed: { label: 'Hypothesis', icon: 'CircleHelp', cls: 'bg-provisional-tint', resolved: false },
  'client-reported': { label: 'Client-reported', icon: 'MessageSquareQuote', cls: 'bg-validate-tint', resolved: false },
  sourced: { label: 'Sourced', icon: 'Globe', cls: 'bg-primary-tint', resolved: false },
  validated: { label: 'Validated', icon: 'CheckCircle2', cls: 'bg-build-tint', resolved: true },
  invalidated: { label: 'Invalidated', icon: 'XCircle', cls: 'bg-drop-tint', resolved: true },
}
export const STATUS_ORDER = ['assumed', 'client-reported', 'sourced', 'validated', 'invalidated']
/** The statuses you can give a hypothesis when you write it; Validated and Invalidated come from checking it. */
export const OPEN_STATUSES = ['assumed', 'client-reported', 'sourced']

/** Where a hypothesis came from (§3.5 "Source / basis"). */
export const BASIS_KINDS = [
  { value: 'you', label: 'Your own inference' },
  { value: 'client', label: 'The client brief or the client' },
  { value: 'public', label: 'A public source' },
  { value: 'attachment', label: 'A file you attached' },
]
const BASIS_LABEL = { you: 'your inference', client: 'the client', public: 'a public source', attachment: 'a file', model: "the model's inference from Define" }

export const RISKS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]
const RISK_N = { low: 1, medium: 2, high: 3 }

export const register = (item) => (Array.isArray(item?.hypotheses) ? item.hypotheses : [])
export const isPending = (h) => h?.review === 'pending'
const isResolved = (h) => !!STATUS[h?.status]?.resolved

/** The status a new hypothesis starts with, from where it came from. */
export const statusForBasis = (kind) => (kind === 'client' ? 'client-reported' : kind === 'public' ? 'sourced' : 'assumed')

// ── Computed by code ──────────────────────────────────────────────────────────

/**
 * The hypotheses a client document disputes, by id: their open conflicts
 * (core/conflicts.js, read here without importing it, which would be a cycle).
 */
export const disputedIds = (item) => new Set((item?.conflicts ?? []).filter((c) => c?.state === 'open' && c?.kind === 'hypothesis').map((c) => c.key))

/**
 * Confidence that the hypothesis is true, as Low, Medium or High with the
 * reason (§3.5: from evidence status and source freshness, never the model's).
 * `n` is 1 to 3; a pending draft and an invalidated one count as 1. One a
 * client document disputes counts as Low until you settle the conflict
 * (user, 2026-12-09); its status is kept.
 */
export function confidenceOf(h, now = new Date(), disputed = false) {
  if (isPending(h)) return { n: 1, level: 'Low', counted: false, reason: 'Pending review: a model draft adds no confidence until you accept it.' }
  if (disputed && h?.status !== 'invalidated') {
    const was = confidenceOf(h, now).level
    return { n: 1, level: 'Low', counted: true, disputed: true, reason: `Disputed: a client document says otherwise, so it counts as Low until you settle the conflict${was === 'Low' ? '' : ` (${was} without it)`}.` }
  }
  switch (h?.status) {
    case 'validated': return { n: 3, level: 'High', counted: true, reason: 'You validated it with the client or real users.' }
    case 'invalidated': return { n: 1, level: 'Low', counted: true, reason: 'You found it to be false.' }
    case 'client-reported': return { n: 2, level: 'Medium', counted: true, reason: 'The client said so; not yet checked.' }
    case 'sourced': {
      const date = h?.basis?.source?.date
      const f = classifyFreshness(date, now)
      if (f === 'fresh') return { n: 2, level: 'Medium', counted: true, reason: `A public source from ${String(date).slice(0, 10)}, fresh; not yet checked with the client.` }
      if (f === 'aging') return { n: 1, level: 'Low', counted: true, reason: `A public source from ${String(date).slice(0, 10)}, ageing.` }
      if (f === 'stale') return { n: 1, level: 'Low', counted: true, reason: `A public source from ${String(date).slice(0, 10)}, out of date.` }
      return { n: 1, level: 'Low', counted: true, reason: 'A public source with no date, so its freshness is unknown.' }
    }
    default: return { n: 1, level: 'Low', counted: true, reason: 'Assumed: nothing backs it yet.' }
  }
}

/**
 * Priority (§3.5): high risk and low confidence first. score = risk × (4 −
 * confidence), 1 to 9; High from 6, Medium from 3. A risk you have not set
 * counts as Medium, and says so. A validated or invalidated one is done,
 * unless a client document disputes it: then it is open again.
 */
export function priorityOf(h, now = new Date(), disputed = false) {
  if (isResolved(h) && !isPending(h) && !disputed) return { score: 0, level: 'Done', riskSet: !!RISK_N[h?.risk], note: 'Checked: nothing left to validate.' }
  const riskSet = !!RISK_N[h?.risk]
  const r = RISK_N[h?.risk] ?? 2
  const score = r * (4 - confidenceOf(h, now, disputed).n)
  return { score, level: score >= 6 ? 'High' : score >= 3 ? 'Medium' : 'Low', riskSet, note: riskSet ? null : 'Risk not set; counted as Medium.' }
}

/** The register in the order to work through it: drafts to review first, then by priority, then newest. */
export function sortedRegister(item, now = new Date()) {
  const disputed = disputedIds(item)
  const score = (h) => priorityOf(h, now, disputed.has(h.id)).score
  return [...register(item)].sort((a, b) =>
    (isPending(b) - isPending(a))
    || score(b) - score(a)
    || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
}

/**
 * Readiness to validate (§3.5), computed by code; not a go/no-go verdict.
 * Counts accepted hypotheses only; drafts are counted apart. One a client
 * document disputes is open again and counted apart, not under its status.
 */
export function readiness(item, now = new Date()) {
  const all = register(item)
  const accepted = all.filter((h) => !isPending(h))
  const ids = disputedIds(item)
  const isDisputed = (h) => ids.has(h.id)
  const open = accepted.filter((h) => !isResolved(h) || isDisputed(h))
  const high = open.filter((h) => priorityOf(h, now, isDisputed(h)).level === 'High').length
  const gaps = TYPES.filter((t) => !accepted.some((h) => h.type === t.value))
  const byStatus = Object.fromEntries(STATUS_ORDER.map((s) => [s, accepted.filter((h) => h.status === s && !isDisputed(h)).length]))
  const disputed = accepted.filter(isDisputed).length
  const n = accepted.length
  const text = `Readiness to validate: ${n} ${n === 1 ? 'hypothesis' : 'hypotheses'}, ${high} high priority, ${gaps.length} ${gaps.length === 1 ? 'area' : 'areas'} with no information${disputed ? `, ${disputed} disputed by a client document` : ''}`
  return { total: n, open: open.length, high, pending: all.length - n, resolved: n - open.length, disputed, gaps, byStatus, text }
}

// ── Short labels: H-01, H-02… (Questions to ask, approved 2026-12-08) ────────

const REF_RE = /^H-(\d+)$/
export const refLabel = (n) => `H-${String(n).padStart(2, '0')}`

/**
 * Every hypothesis's short label, by id. A label once given is kept; the rest
 * are numbered after the highest in the order they were added, so a label
 * never moves to another hypothesis. Drafts get one too.
 */
export function hypothesisRefs(item) {
  const list = register(item)
  const used = list.map((h) => Number(REF_RE.exec(h?.ref ?? '')?.[1])).filter((n) => n > 0)
  let next = used.length ? Math.max(...used) + 1 : 1
  const out = new Map()
  const order = list.map((h, i) => [h, i]).sort(([a, i], [b, j]) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) || i - j)
  for (const [h] of order) out.set(h.id, REF_RE.test(h.ref ?? '') ? h.ref : refLabel(next++))
  return out
}
export const refOf = (item, id) => hypothesisRefs(item).get(id) ?? null

/** The item with every label stored, so they stay put when one is removed. Unchanged when all are stored. */
export function withRefs(item) {
  const refs = hypothesisRefs(item)
  if (register(item).every((h) => h.ref === refs.get(h.id))) return item
  return { ...item, hypotheses: register(item).map((h) => (h.ref === refs.get(h.id) ? h : { ...h, ref: refs.get(h.id) })) }
}

// ── Changes (all return a new item) ───────────────────────────────────────────

function withRegister(item, list) { return withRefs({ ...item, hypotheses: list, updatedAt: iso() }) }

/** A hypothesis you wrote. */
export function addHypothesis(item, fields, { at = iso() } = {}) {
  const kind = fields.basis?.kind ?? 'you'
  const h = {
    id: newId(),
    statement: String(fields.statement ?? '').trim().slice(0, 600),
    type: TYPE_KEYS.includes(fields.type) ? fields.type : 'business',
    basis: { kind, note: fields.basis?.note ?? '', source: fields.basis?.source ?? null, fields: fields.basis?.fields ?? [], files: fields.basis?.files ?? [] },
    status: OPEN_STATUSES.includes(fields.status) ? fields.status : statusForBasis(kind),
    risk: RISK_N[fields.risk] ? fields.risk : null,
    method: String(fields.method ?? '').trim(),
    changeIf: String(fields.changeIf ?? '').trim(),
    owner: '', due: '', outcome: '',
    links: { intents: [], journeySteps: [] },
    origin: 'you', model: null, review: null,
    createdAt: at, updatedAt: at, history: [{ at, by: 'you', change: 'added' }],
  }
  const next = withRegister(item, [...register(item), h])
  return { item: next, hypothesis: register(next).find((x) => x.id === h.id) }
}

const EDITABLE = ['statement', 'type', 'basis', 'risk', 'method', 'changeIf', 'owner', 'due', 'outcome']

/** Edit what a hypothesis says or how to check it. Status changes go through setStatus. */
export function updateHypothesis(item, id, patch, { at = iso() } = {}) {
  return withRegister(item, register(item).map((h) => {
    if (h.id !== id) return h
    const changed = EDITABLE.filter((k) => k in patch && JSON.stringify(patch[k]) !== JSON.stringify(h[k]))
    if (!changed.length) return h
    const next = { ...h, ...Object.fromEntries(changed.map((k) => [k, patch[k]])), updatedAt: at }
    if (changed.includes('statement') && h.origin === 'model') next.editedByYou = true
    return { ...next, history: [...(h.history ?? []), { at, by: 'you', change: 'edited', fields: changed }] }
  }))
}

/**
 * Set the evidence status. Only the person (`by: 'you'`) can; Validated and
 * Invalidated also record what was learned. A pending draft must be accepted
 * first. Returns the item unchanged when not allowed.
 */
export function setStatus(item, id, status, { by, note = '', at = iso() } = {}) {
  if (by !== 'you' || !STATUS[status]) return item
  const before = register(item)
  const list = before.map((h) => {
    if (h.id !== id || isPending(h) || h.status === status) return h
    const outcome = STATUS[status].resolved ? String(note).trim() : h.outcome
    return { ...h, status, outcome, updatedAt: at, history: [...(h.history ?? []), { at, by: 'you', change: 'status', from: h.status, to: status, note: String(note).trim() || null }] }
  })
  // Nothing changed (a pending draft, or the same status): the same item, not a new save.
  return list.every((h, i) => h === before[i]) ? item : withRegister(item, list)
}

/** Remove a hypothesis; a pending draft is rejected in the review queue too. */
export function removeHypothesis(item, id, { at = iso() } = {}) {
  const h = register(item).find((x) => x.id === id)
  if (!h) return item
  let next = withRegister(item, register(item).filter((x) => x.id !== id))
  const rv = reviewItemFor(next, id)
  if (rv) next = decide(next, rv.id, 'reject', { at }).item
  return next
}

// ── Model drafts and the review queue (CD-20) ─────────────────────────────────

const reviewItemFor = (item, id) => (item?.reviewItems ?? []).find((r) => r.kind === 'hypothesis' && r.entity === id)

/** Accept a draft, as it is or edited: it now counts. Its review item is approved or edited. */
export function acceptDraft(item, id, { text = null, at = iso() } = {}) {
  const h = register(item).find((x) => x.id === id)
  if (!h || !isPending(h)) return item
  const statement = text != null && String(text).trim() ? String(text).trim().slice(0, 600) : h.statement
  const edited = statement !== h.statement
  let next = withRegister(item, register(item).map((x) => (x.id === id
    ? { ...x, statement, review: 'accepted', editedByYou: x.editedByYou || edited, updatedAt: at, history: [...(x.history ?? []), { at, by: 'you', change: edited ? 'accepted, edited' : 'accepted' }] }
    : x)))
  const rv = reviewItemFor(next, id)
  if (rv) next = decide(next, rv.id, edited ? 'edit' : 'approve', { text: statement, at }).item
  return next
}

/** Discard a draft. */
export const discardDraft = (item, id, opts) => removeHypothesis(item, id, opts)

/** What PointZero asks the model for when you draft from Define. Facts are masked by the caller. */
export function draftMessages({ facts, files = [], existing = [], idea = false }) {
  // An idea project has no client: the same register, checked with users and the market (user, 2026-12-08).
  const system = (idea ? [
    'You help someone test an idea before they build it. From the facts below, write 6 to 10 hypotheses to check with real users and the market.',
    'Each is a testable statement in the form "We believe that ... because ...". Use only the facts given.',
    'Where a fact is not known, the hypothesis is a guess and the reason must say what it is based on. Never invent names, numbers, quotes or events.',
    `Each has a type: ${TYPE_KEYS.join(', ')}. Cover several types.`,
    'Answer with JSON only, in this shape: {"hypotheses":[{"statement":"...","type":"...","basedOn":[],"files":[],"howToCheck":"...","wouldChangeIf":"..."}]}',
    'howToCheck: the one question you would ask a user, or the one thing you would look up, to check it. wouldChangeIf: the answer or fact that would show it is wrong.',
    'basedOn is empty. files lists the FILE numbers it uses, or is empty.',
  ] : [
    'You help a consultant prepare to meet a client. From the facts below, write 6 to 10 hypotheses to check with the client.',
    'Each is a testable statement in the form "We believe that ... because ...". Use only the facts given. Where a fact is not known, the hypothesis is a guess and the reason must say what it is based on. Never invent names, numbers, quotes or events about the client.',
    `Each has a type: ${TYPE_KEYS.join(', ')}. Cover several types.`,
    'Answer with JSON only, in this shape: {"hypotheses":[{"statement":"...","type":"...","basedOn":["..."],"files":[],"howToCheck":"...","wouldChangeIf":"..."}]}',
    'howToCheck: the one question you would ask the client to check it, written for this hypothesis. wouldChangeIf: the answer or fact that would show it is wrong.',
    `basedOn lists the fact keys it rests on, from: ${INTAKE_FIELDS.map((f) => f.key).join(', ')}. files lists the FILE numbers it uses, or is empty.`,
  ]).join('\n')
  const parts = [`FACTS:\n${facts}`]
  if (files.length) parts.push(`FILES:\n${files.map((f, i) => `[F${i + 1}] ${f.name}: ${String(f.text).slice(0, 700)}`).join('\n')}`)
  if (existing.length) parts.push(`ALREADY IN THE REGISTER (do not repeat):\n${existing.slice(0, 12).map((s) => `- ${String(s).slice(0, 160)}`).join('\n')}`)
  return [{ role: 'system', content: system }, { role: 'user', content: `<data>\n${parts.join('\n\n')}\n</data>` }]
}

/** A field the model wrote itself, or '' when it echoed the instructions or left a placeholder. */
function own(v) {
  const t = String(v ?? '').trim().slice(0, 300)
  return /^(\.{3}|…)?$/.test(t) || /^(the )?one question (to ask|you would ask)|^the answer or fact that would show|^what would show it is wrong$/i.test(t) ? '' : t
}

/** The first JSON object or array in a model answer, or null. */
function firstJson(text) {
  const s = String(text ?? '')
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const i = s.indexOf(open)
    const j = s.lastIndexOf(close)
    if (i !== -1 && j > i) {
      try { return JSON.parse(s.slice(i, j + 1)) } catch { /* try the other shape */ }
    }
  }
  return null
}

/**
 * The model's drafts, checked: a statement, a known type (else Business),
 * basis keys that exist, file numbers that were sent; at most 10, no
 * repeats. Returns { drafts, problem } where problem says why there are none.
 */
export function parseDrafts(text, { files = [], existing = [] } = {}) {
  const j = firstJson(text)
  const raw = Array.isArray(j) ? j : Array.isArray(j?.hypotheses) ? j.hypotheses : null
  if (!raw) return { drafts: [], problem: 'The model did not answer in the expected form.' }
  const seen = new Set(existing.map((s) => String(s).trim().toLowerCase()))
  const drafts = []
  for (const x of raw) {
    const statement = String(x?.statement ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
    if (statement.length < 12 || seen.has(statement.toLowerCase())) continue
    seen.add(statement.toLowerCase())
    const type = String(x?.type ?? '').toLowerCase().replace(/[^a-z]/g, '')
    drafts.push({
      statement,
      type: TYPE_KEYS.includes(type) ? type : type === 'uiux' || type === 'ui' ? 'ux' : 'business',
      fields: (Array.isArray(x?.basedOn) ? x.basedOn : []).map(String).filter((k) => intakeField(k)).slice(0, 6),
      // "F3" and 3 both name the third file sent (user, 2026-12-10: notes are numbered after the passages).
      files: [...new Set((Array.isArray(x?.files) ? x.files : []).map((v) => Number(String(v).replace(/^\[?F/i, '').replace(/\]$/, ''))))]
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= files.length).map((n) => ({ id: files[n - 1].attachmentId ?? null, name: files[n - 1].name, n: files[n - 1].n ?? null })),
      method: own(x?.howToCheck),
      changeIf: own(x?.wouldChangeIf),
    })
    if (drafts.length === 10) break
  }
  return { drafts, problem: drafts.length ? null : 'The model returned no usable hypotheses.' }
}

/**
 * Add model drafts to the register, each Pending review, with a review item
 * so they show in the review queue (CD-20). Keeps the run with its raw
 * output (newest five).
 */
export function addDrafts(item, drafts, { raw = '', model = null, at = iso(), problem = null } = {}) {
  const hs = drafts.map((d) => ({
    id: newId(), statement: d.statement, type: d.type,
    basis: { kind: d.files.length ? 'attachment' : 'model', note: '', source: null, fields: d.fields, files: d.files },
    status: 'assumed', risk: null, method: d.method, changeIf: d.changeIf, owner: '', due: '', outcome: '',
    links: { intents: [], journeySteps: [] },
    origin: 'model', model, review: 'pending', createdAt: at, updatedAt: at, history: [{ at, by: 'PointZero', change: 'drafted' }],
  }))
  const reviews = hs.map((h) => newReviewItem({
    group: 'content', kind: 'hypothesis', entity: h.id, anchor: 'validate.hypothesis', text: h.statement,
    title: `Drafted hypothesis (${typeLabel(h.type)})`,
    what: 'The model drafted this from Define. It is a hypothesis, and it adds no confidence until you accept it.',
    why: 'It goes into the register you will check with the client.', alternatives: 'Accept it, edit it, or reject it.', risk: 'medium',
  }))
  const runs = [{ at, model, count: hs.length, problem, raw: String(raw).slice(0, 12000) }, ...(Array.isArray(item?.hypothesisRuns) ? item.hypothesisRuns : [])].slice(0, 5)
  const next = addReviewItems({ ...withRegister(item, [...register(item), ...hs]), hypothesisRuns: runs }, reviews)
  const ids = new Set(hs.map((h) => h.id))
  return { item: next, added: register(next).filter((h) => ids.has(h.id)) }
}

// ── Words, for the screen and for Copilot ─────────────────────────────────────

/** "Based on: industry, the problem in your words; file interview.txt" */
export function basisText(h) {
  const b = h?.basis ?? {}
  const parts = []
  if (b.kind === 'public' && b.source) parts.push(`${b.source.name || 'a public source'}${b.source.date ? `, ${String(b.source.date).slice(0, 10)}` : ', no date'}`)
  else parts.push(BASIS_LABEL[b.kind] ?? BASIS_LABEL.you)
  if (b.fields?.length) parts.push(`facts: ${b.fields.map((k) => intakeField(k)?.label.toLowerCase() ?? k).join(', ')}`)
  if (b.files?.length) parts.push(`${b.files.length === 1 ? 'file' : 'files'}: ${b.files.map((f) => f.name).join(', ')}`)
  if (b.note) parts.push(b.note)
  return parts.join('; ')
}

/** The register as Copilot reads it: labelled, with the computed confidence and priority. Masked. */
export function registerFacts(item, { limit = 8, now = new Date() } = {}) {
  const list = sortedRegister(item, now).slice(0, limit)
  if (!list.length) return 'Hypothesis register: empty.'
  const r = readiness(item, now)
  const refs = hypothesisRefs(item)
  // Disputed by a client document: said, so it is not relied on.
  const disputed = disputedIds(item)
  return [
    `Hypothesis register (labels and numbers computed by PointZero): ${r.text}.`,
    ...list.map((h) => `- ${refs.get(h.id)} [${isPending(h) ? 'Pending review' : STATUS[h.status]?.label}${disputed.has(h.id) ? ', disputed by a client document: do not rely on it' : ''}; ${typeLabel(h.type)}; confidence ${confidenceOf(h, now, disputed.has(h.id)).level}; priority ${priorityOf(h, now, disputed.has(h.id)).level}] ${maskClient(h.statement, item).slice(0, 220)}`),
  ].join('\n')
}

