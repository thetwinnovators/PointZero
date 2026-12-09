// src/pointzero/core/questions.js — "Questions to ask" on the Hypotheses &
// validation plan tab (questions-to-ask/PLAN.md, approved 2026-12-08). Pure;
// no React.
//
// Code finds the gaps in the project (unknown facts, untested hypotheses,
// conflicts, research gaps, answers that need a follow-up, workflow steps with
// no owner or tool). The model only words a question for a gap it was given,
// and code checks every question it writes. Priority and evidence status are
// computed here from what the person recorded; the model never sets them.
// An answer moves a linked hypothesis only through the register's own rules.

import { INTAKE_FIELDS, intakeField, basisOf, BASIS } from './clientDiscovery.js'
import { register, isPending, STATUS, setStatus, hypothesisRefs, typeLabel } from './hypotheses.js'
import { SECTION_KEYS, accepted, entries, findEntry, sectionOfEntry, entryTitle, intentMap, labelOf, laneLabel, sameText, statedFigure } from './discovery.js'

const iso = () => new Date().toISOString()
let seq = 0
const newId = () => `q_${Date.now().toString(36)}${(seq++).toString(36)}`
const str = (v, max = 600) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const words = (t) => str(t).split(' ').filter(Boolean)
const cut = (t, n = 80) => { const s = str(t); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s }

// ── The fixed lists ───────────────────────────────────────────────────────────

/** Who a question is for. `role` is who to ask when the project names nobody. */
export const AUDIENCES = [
  { value: 'business', label: 'Business', who: 'Owners, sponsors and whoever holds the budget.', role: 'The project sponsor' },
  { value: 'users', label: 'Users', who: "The client's customers or end users.", role: 'A recent customer' },
  { value: 'team', label: 'Team', who: 'The staff who do the work day to day.', role: 'A front-line team lead' },
  { value: 'ux', label: 'UX and brand', who: 'Whoever owns the brand, the website or the app.', role: 'The digital or marketing lead' },
  { value: 'technical', label: 'Technical', who: 'Whoever runs the systems and the data.', role: 'The systems owner' },
  { value: 'workflow', label: 'Workflow', who: 'Whoever runs the process: the current state, handoffs and approvals, waste, exceptions, triggers, checks, the future state and adoption.', role: 'The operations lead' },
]
export const AUDIENCE_KEYS = AUDIENCES.map((a) => a.value)
export const audienceLabel = (v) => AUDIENCES.find((a) => a.value === v)?.label ?? 'Business'

/** The three kinds of question (the spec's definitions, word for word in meaning). */
export const Q_TYPES = [
  { value: 'clarification', label: 'Clarification', text: 'Resolves something unclear or missing in what we were told.' },
  { value: 'verification', label: 'Verification', text: 'Tests whether a claim, assumption or hypothesis is true.' },
  { value: 'follow-up', label: 'Follow-up', text: 'Goes deeper after an answer or a finding.' },
]
const TYPE_KEYS = Q_TYPES.map((t) => t.value)
export const qTypeLabel = (v) => Q_TYPES.find((t) => t.value === v)?.label ?? 'Clarification'

export const METHODS = [
  { value: 'meeting', label: 'In the meeting' },
  { value: 'interview', label: 'Interview' },
  { value: 'survey', label: 'Survey' },
  { value: 'data', label: 'Data pull' },
  { value: 'usability', label: 'Usability test' },
  { value: 'documents', label: 'Documents' },
  { value: 'spike', label: 'Technical spike' },
]
const METHOD_KEYS = METHODS.map((m) => m.value)
export const methodLabel = (v) => METHODS.find((m) => m.value === v)?.label ?? 'In the meeting'
const DEFAULT_METHOD = { business: 'meeting', users: 'interview', team: 'interview', ux: 'usability', technical: 'documents', workflow: 'meeting' }

export const Q_STATUS = [
  { value: 'open', label: 'Open' },
  { value: 'asked', label: 'Asked' },
  { value: 'answered', label: 'Answered' },
  { value: 'not-needed', label: 'Not needed' },
]
const STATUS_KEYS = Q_STATUS.map((s) => s.value)
export const qStatusLabel = (v) => Q_STATUS.find((s) => s.value === v)?.label ?? 'Open'
export const isOpen = (q) => q?.status === 'open' || q?.status === 'asked'

/** Where an answer came from: the provenance labels the brief already uses. */
export const ANSWER_SOURCES = [
  { value: 'from-client', label: 'From client' },
  { value: 'public', label: 'Public source' },
  { value: 'assumed', label: 'Assumed' },
]
export const sourceLabel = (v) => ANSWER_SOURCES.find((s) => s.value === v)?.label ?? 'From client'

/** What an answer does to a linked hypothesis. */
export const EFFECTS = [
  { value: 'confirms', label: 'Confirms' },
  { value: 'contradicts', label: 'Contradicts' },
  { value: 'changes', label: 'Changes it' },
  { value: 'none', label: 'No effect' },
]

/** First run: 5 per audience, 24 in all. "Draft more" for one audience: 5 more. */
export const PER_AUDIENCE = 5
export const TOTAL_CAP = 24
export const MAX_WORDS = 25
export const MAX_WHY_WORDS = 40
export const MAX_EFFECT_CHARS = 140

export const questionsOf = (item) => (Array.isArray(item?.questionsToAsk) ? item.questionsToAsk : [])
export const isDraft = (q) => q?.review === 'pending'

// ── Links ("What it supports") ───────────────────────────────────────────────

const RISK_N = { low: 1, medium: 2, high: 3 }
const RISK_OF_N = [null, 'low', 'medium', 'high']
const maxRisk = (rs) => RISK_OF_N[Math.max(0, ...rs.map((r) => RISK_N[r] ?? 0))]
const FACT_RISK = (f) => (f.required ? 'high' : f.optional ? 'low' : f.weight >= 3 ? 'medium' : 'low')

/** Evidence, weakest first. */
export const EVIDENCE = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'ai-assumed', label: 'AI assumed' },
  { value: 'assumed', label: 'Assumed' },
  { value: 'public', label: 'Public source' },
  { value: 'client', label: 'From client' },
  { value: 'checked', label: 'Checked by you' },
]
const EV_RANK = Object.fromEntries(EVIDENCE.map((e, i) => [e.value, i]))
export const evidenceLabel = (v) => EVIDENCE.find((e) => e.value === v)?.label ?? 'Unknown'

const fromStatus = (status, modelMade) => (status === 'validated' || status === 'invalidated' ? 'checked'
  : status === 'client-reported' ? 'client' : status === 'sourced' ? 'public' : modelMade ? 'ai-assumed' : 'assumed')

const ENTRY_NOUN = { canvas: 'Canvas card', operations: 'Operations step', stakeholders: 'Stakeholder', valueProp: 'Value proposition', personas: 'Persona', heuristics: 'Heuristic finding', questions: 'Research question' }
function entryNoun(section, e) {
  if (section === 'journeys') return e.kind === 'stage' ? 'Journey stage' : e.kind === 'lane' ? 'Journey lane' : e.lane === 'pain' ? 'Pain point' : laneLabel(e.lane)
  return ENTRY_NOUN[section] ?? 'Entry'
}

const linkedRisk = (item, e) => maxRisk((e?.hypothesisIds ?? []).map((id) => register(item).find((h) => h.id === id)).filter((h) => h && !isPending(h)).map((h) => h.risk))
const linkedCount = (item, e) => (e?.hypothesisIds ?? []).filter((id) => register(item).some((h) => h.id === id && !isPending(h))).length

/**
 * One "supports" link as shown: { kind, id|key, label, risk, evidence,
 * dependents, why } or null when it points at nothing (a link that does not
 * resolve is never shown, and a drafted question without one is refused).
 */
export function resolveLink(item, link, refs = hypothesisRefs(item)) {
  if (!link || typeof link !== 'object') return null
  if (link.kind === 'hypothesis') {
    const h = register(item).find((x) => x.id === link.id)
    if (!h || isPending(h)) return null
    const dependents = SECTION_KEYS.reduce((n, s) => n + accepted(item, s).filter((e) => (e.hypothesisIds ?? []).includes(h.id)).length, 0)
    return { kind: 'hypothesis', id: h.id, ref: refs.get(h.id), label: `${refs.get(h.id)}: ${cut(h.statement, 70)}`, short: refs.get(h.id), risk: h.risk ?? null, evidence: fromStatus(h.status, h.origin === 'model' && !h.editedByYou), dependents, riskFrom: `${refs.get(h.id)} risk ${h.risk ? h.risk.charAt(0).toUpperCase() + h.risk.slice(1) : 'not set'}` }
  }
  if (link.kind === 'fact') {
    const f = intakeField(link.key)
    if (!f) return null
    const state = basisOf(item, f.key)
    const evidence = state === 'known-client' ? 'client' : state === 'known-public' ? 'public' : state === 'unknown' || state === 'unavailable' ? 'unknown' : item?.knownUnknown?.[f.key]?.by === 'model' ? 'ai-assumed' : 'assumed'
    const dependents = register(item).filter((h) => !isPending(h) && (h.basis?.fields ?? []).includes(f.key)).length
    return { kind: 'fact', key: f.key, label: `Fact: ${f.label} (${BASIS[state].short})`, short: f.label, risk: FACT_RISK(f), evidence, dependents, riskFrom: `${f.label} ${f.required ? 'is required' : f.optional ? 'is optional' : 'matters for the hypotheses'}` }
  }
  if (link.kind === 'intent') {
    const e = findEntry(item, 'intents', link.id)
    if (!e || isPending(e)) return null
    if (e.kind === 'conflict') {
      const a = findEntry(item, 'intents', e.a), b = findEntry(item, 'intents', e.b)
      const risk = maxRisk([linkedRisk(item, a), linkedRisk(item, b)])
      return { kind: 'intent', id: e.id, label: `Conflict: ${cut(entryTitle(item, e), 70)}`, short: 'Conflict', risk, evidence: 'unknown', dependents: 2, riskFrom: risk ? 'the conflicting intents' : null }
    }
    const servers = accepted(item, 'intents').filter((x) => (x.serves ?? []).includes(e.id)).length
    const risk = linkedRisk(item, e)
    return { kind: 'intent', id: e.id, label: `Intent: ${cut(entryTitle(item, e), 70)}`, short: 'Intent', risk, evidence: fromStatus(labelOf(item, e).status, e.origin === 'model' && !e.editedByYou), dependents: servers + linkedCount(item, e), riskFrom: risk ? 'the hypotheses that test it' : null }
  }
  if (link.kind === 'entry') {
    const section = sectionOfEntry(item, link.id)
    const e = section ? findEntry(item, section, link.id) : null
    if (!e || isPending(e)) return null
    const risk = linkedRisk(item, e)
    const cells = section === 'journeys' && e.kind === 'stage' ? accepted(item, 'journeys').filter((c) => c.stageId === e.id).length : 0
    return { kind: 'entry', id: e.id, section, label: `${entryNoun(section, e)}: ${cut(entryTitle(item, e), 70)}`, short: entryNoun(section, e), risk, evidence: fromStatus(labelOf(item, e).status, e.origin === 'model' && !e.editedByYou), dependents: linkedCount(item, e) + cells, riskFrom: risk ? 'the hypotheses linked to it' : null }
  }
  if (link.kind === 'question') {
    const q = questionsOf(item).find((x) => x.id === link.id)
    if (!q) return null
    const evidence = q.status === 'answered' ? (q.source === 'public' ? 'public' : q.source === 'assumed' ? 'assumed' : 'client') : 'unknown'
    return { kind: 'question', id: q.id, label: `Answer to: ${cut(q.text, 70)}`, short: 'Answer', risk: null, evidence, dependents: 0, riskFrom: null }
  }
  return null
}

const linkKey = (l) => `${l.kind}:${l.id ?? l.key}`
/** The links of a question that still resolve, de-duplicated. */
export function linksOf(item, q, refs = hypothesisRefs(item)) {
  const seen = new Set()
  return (q?.supportsIds ?? []).map((l) => resolveLink(item, l, refs)).filter((l) => l && !seen.has(linkKey(l)) && seen.add(linkKey(l)))
}

/** Everything a question can be linked to, for the form's picker. */
export function linkOptions(item) {
  const refs = hypothesisRefs(item)
  const out = []
  for (const h of register(item)) if (!isPending(h)) out.push(resolveLink(item, { kind: 'hypothesis', id: h.id }, refs))
  for (const f of INTAKE_FIELDS) out.push(resolveLink(item, { kind: 'fact', key: f.key }, refs))
  for (const e of accepted(item, 'intents')) out.push(resolveLink(item, { kind: 'intent', id: e.id }, refs))
  for (const s of SECTION_KEYS.filter((k) => k !== 'intents')) for (const e of accepted(item, s)) out.push(resolveLink(item, { kind: 'entry', id: e.id }, refs))
  return out.filter(Boolean).map((l) => ({ value: linkKey(l), label: l.label, link: l.kind === 'fact' ? { kind: 'fact', key: l.key } : { kind: l.kind, id: l.id } }))
}

// ── Computed: priority and evidence ───────────────────────────────────────────

export const PRIORITY_ORDER = ['High', 'Medium', 'Low', 'Not ranked']
const P_SCORE = { High: 3, Medium: 2, Low: 1, 'Not ranked': 0 }

/**
 * Priority, computed. Risk is the highest of the linked items' risks (a fact
 * by how much it matters, an intent by the hypotheses that test it).
 * Dependents are the hypotheses, intents and entries resting on the links;
 * 3 or more lift one level. With no risk anywhere it is Not ranked.
 */
export function priorityOfLinks(links) {
  const risk = maxRisk(links.map((l) => l.risk))
  const dependents = links.reduce((n, l) => n + (l.dependents ?? 0), 0)
  if (!risk) return { level: 'Not ranked', risk: null, dependents, score: 0, from: 'No linked item has a risk set yet.' }
  const many = dependents >= 3
  const level = risk === 'high' || (risk === 'medium' && many) ? 'High' : risk === 'medium' || many ? 'Medium' : 'Low'
  const top = links.find((l) => l.risk === risk)
  return { level, risk, dependents, score: P_SCORE[level] * 100 + dependents, from: `${top?.riskFrom ?? `risk ${risk}`}; ${dependents} ${dependents === 1 ? 'item depends' : 'items depend'} on it` }
}
export const priorityOf = (item, q, refs) => priorityOfLinks(linksOf(item, q, refs))

/** Evidence now: the weakest of the links. */
export function evidenceOf(item, q, refs) {
  const links = linksOf(item, q, refs)
  if (!links.length) return 'unknown'
  return links.map((l) => l.evidence).sort((a, b) => EV_RANK[a] - EV_RANK[b])[0]
}

// ── Gaps: where questions come from (code finds them; PLAN.md sources 1–8) ────

const FACT_AUDIENCE = { clientName: 'business', industry: 'business', size: 'business', geography: 'business', problemYours: 'business', problemClient: 'business', asked: 'business', success: 'business', deadlines: 'business', stakeholders: 'business', channels: 'technical', links: 'ux' }
const FACT_NEED = { size: 'number', success: 'number', deadlines: 'date' }
const HYP_AUDIENCE = { business: 'business', operations: 'workflow', stakeholder: 'team', user: 'users', ux: 'ux', market: 'business' }
const INTENT_AUDIENCE = { business: 'business', user: 'users', ui: 'ux' }
// A handoff or an approval in what was written about a pain point or a bottleneck.
const HANDOFF_RE = /\b(hand ?-?offs?|handovers?|hands? (?:it )?over|passe[sd]? (?:it |them )?(?:on |back )?to|approv\w*|sign[- ]?offs?|signs? off|wait(?:s|ing)? for|re-?enters?|chas(?:e|es|ing)|escalat\w*)\b/i

/**
 * Every gap in the project, each once: { key, source, type, audience, about,
 * supports, need }. `need` is 'number', 'date' or 'reason' when a yes-or-no
 * question would not close the gap.
 */
export function findGaps(item) {
  const refs = hypothesisRefs(item)
  const gaps = []
  const add = (g) => { const supports = g.supports.filter((l) => resolveLink(item, l, refs)); if (supports.length) gaps.push({ need: null, ...g, supports }) }

  // 1, 2. Brief facts: unknown or "Not specified" → clarification; assumed or AI assumed → verification.
  for (const f of INTAKE_FIELDS) {
    if (f.key === 'clientName' || f.key === 'links') continue
    const state = basisOf(item, f.key)
    if (state !== 'unknown' && state !== 'assumed') continue
    const ai = item?.knownUnknown?.[f.key]?.by === 'model'
    const value = str(item?.clientProfile?.[f.key], 200)
    add(state === 'unknown'
      ? { key: `fact:${f.key}`, source: 1, type: 'clarification', audience: FACT_AUDIENCE[f.key], about: `The brief does not say: ${f.ask}`, supports: [{ kind: 'fact', key: f.key }], need: FACT_NEED[f.key] ?? null }
      : { key: `fact:${f.key}`, source: 2, type: 'verification', audience: FACT_AUDIENCE[f.key], about: `${f.label} is ${ai ? 'a guess by Agent .0' : 'assumed'}, not confirmed: "${value}"`, supports: [{ kind: 'fact', key: f.key }], need: FACT_NEED[f.key] ?? null })
  }

  // 2, 4. Open hypotheses with no evidence, no way to check them or no risk set.
  for (const h of register(item)) {
    if (isPending(h) || STATUS[h.status]?.resolved) continue
    const missing = [h.status === 'assumed' && 'nothing backs it yet', !str(h.method) && 'no way to check it is recorded', !h.risk && 'no risk is set'].filter(Boolean)
    if (!missing.length) continue
    add({ key: `hyp:${h.id}`, source: h.status === 'assumed' ? 2 : 4, type: 'verification', audience: HYP_AUDIENCE[h.type] ?? 'business', about: `${refs.get(h.id)} (${typeLabel(h.type)}) "${cut(h.statement, 200)}": ${missing.join(', ')}.`, supports: [{ kind: 'hypothesis', id: h.id }] })
  }

  // 3. Conflicts between intents, and intents nothing tests or links up.
  const map = intentMap(item)
  for (const c of map.conflicts) {
    add({ key: `conflict:${c.id}`, source: 3, type: 'clarification', audience: 'business', about: `Two intents conflict: ${cut(entryTitle(item, c), 220)}${c.note ? ` (${cut(c.note, 120)})` : ''}`, supports: [{ kind: 'intent', id: c.id }, { kind: 'intent', id: c.a }, { kind: 'intent', id: c.b }], need: 'reason' })
  }
  const byIntent = new Map()
  for (const g of map.gaps) byIntent.set(g.intentId, [...(byIntent.get(g.intentId) ?? []), g.text])
  for (const [id, texts] of byIntent) {
    const e = findEntry(item, 'intents', id)
    add({ key: `intent:${id}`, source: 3, type: 'clarification', audience: INTENT_AUDIENCE[e?.kind] ?? 'business', about: `Intent "${cut(entryTitle(item, e), 160)}": ${texts.join(' ').toLowerCase()}`, supports: [{ kind: 'intent', id }] })
  }

  // 5. Research gaps: personas with no journey, stages with nothing in them, segments no persona covers, no systems recorded.
  const personas = accepted(item, 'personas')
  const stages = accepted(item, 'journeys').filter((e) => e.kind === 'stage')
  for (const p of personas) {
    if (!stages.some((s) => s.personaId === p.id)) add({ key: `persona:${p.id}`, source: 5, type: 'clarification', audience: 'users', about: `Persona "${cut(p.text, 120)}" has no journey map: how they go through it is not known.`, supports: [{ kind: 'entry', id: p.id }], need: 'reason' })
  }
  for (const s of stages) {
    if (!accepted(item, 'journeys').some((c) => c.kind === 'cell' && c.stageId === s.id)) add({ key: `stage:${s.id}`, source: 5, type: 'clarification', audience: 'users', about: `Journey stage "${cut(s.text, 100)}" has nothing recorded in it.`, supports: [{ kind: 'entry', id: s.id }] })
  }
  if (!personas.length) {
    for (const seg of accepted(item, 'canvas').filter((e) => e.block === 'segments').slice(0, 2)) {
      add({ key: `segment:${seg.id}`, source: 5, type: 'clarification', audience: 'users', about: `Customer segment "${cut(seg.text, 120)}" has no persona: nothing says who they are or what they do.`, supports: [{ kind: 'entry', id: seg.id }] })
    }
  }
  const steps = accepted(item, 'operations')
  if (!steps.some((e) => str(e.systems)) && basisOf(item, 'channels') === 'unknown') {
    add({ key: 'tech:systems', source: 5, type: 'clarification', audience: 'technical', about: 'No system, tool or product the client runs on is recorded, so nothing is known about technical limits.', supports: [{ kind: 'fact', key: 'channels' }] })
  }

  // 7. Answers that need a follow-up.
  for (const q of questionsOf(item)) {
    if (q.status !== 'answered' || !str(q.answer)) continue
    add({ key: `followup:${q.id}`, source: 7, type: 'follow-up', audience: q.audience, about: `"${cut(q.text, 140)}" was answered: "${cut(q.answer, 220)}"`, supports: [{ kind: 'question', id: q.id }, ...(q.supportsIds ?? [])] })
  }

  // 8. Workflow: steps with no owner or tool; pain points and bottlenecks at a handoff or approval.
  for (const e of steps) {
    const missing = [!str(e.who) && 'an owner', !str(e.systems) && 'a tool'].filter(Boolean)
    if (missing.length) add({ key: `step:${e.id}`, source: 8, type: 'clarification', audience: 'workflow', about: `Operations step "${cut(e.text, 120)}" has no ${missing.join(' and no ')} recorded, and no time or check.`, supports: [{ kind: 'entry', id: e.id }] })
    if (HANDOFF_RE.test(str(e.bottleneck))) add({ key: `bottleneck:${e.id}`, source: 8, type: 'verification', audience: 'workflow', about: `The likely bottleneck at "${cut(e.text, 80)}" sits at a handoff or approval: "${cut(e.bottleneck, 140)}"`, supports: [{ kind: 'entry', id: e.id }], need: 'reason' })
  }
  for (const c of accepted(item, 'journeys').filter((e) => e.kind === 'cell' && e.lane === 'pain')) {
    if (!HANDOFF_RE.test(str(c.text))) continue
    add({ key: `pain:${c.id}`, source: 8, type: 'verification', audience: 'workflow', about: `Pain point at a handoff or approval: "${cut(c.text, 160)}"`, supports: [{ kind: 'entry', id: c.id }, ...(c.stageId ? [{ kind: 'entry', id: c.stageId }] : []), ...(c.hypothesisIds ?? []).map((id) => ({ kind: 'hypothesis', id }))], need: 'reason' })
  }
  return gaps
}

/**
 * The gaps nothing asks about yet, most worth asking first. A gap that has a
 * question (open, asked, answered, not needed or a draft) is skipped, so an
 * answered gap is never asked again.
 */
export function openGaps(item, { audience = null } = {}) {
  const refs = hypothesisRefs(item)
  const taken = new Set(questionsOf(item).map((q) => q.gapKey).filter(Boolean))
  return findGaps(item)
    .filter((g) => !taken.has(g.key) && (!audience || g.audience === audience))
    .map((g) => ({ ...g, priority: priorityOfLinks(g.supports.map((l) => resolveLink(item, l, refs)).filter(Boolean)) }))
    .sort((a, b) => b.priority.score - a.priority.score || a.source - b.source)
}

/** Gaps per audience, for "No open gaps for Workflow". */
export function gapCounts(item) {
  const out = Object.fromEntries(AUDIENCE_KEYS.map((a) => [a, 0]))
  for (const g of openGaps(item)) out[g.audience] = (out[g.audience] ?? 0) + 1
  return out
}

// ── Checks on every drafted question (code, after the model) ─────────────────

const SECOND_CLAUSE = /(?:,|;|\band\b|\bor\b)\s+(?:how|what|why|when|where|who|whom|which|whether|do|does|did|is|are|can|could|would|will|should|has|have)\b/i
const YES_NO = /^(?:is|are|was|were|do|does|did|can|could|will|would|has|have|had|should|shall|may|might)\b/i
const FILLER = /^(?:hi|hello|hey|thanks|thank you|great|quick question|just (?:to|wondering)|i was wondering|could you (?:please )?tell (?:me|us))\b/i
const STOP = new Set('a an the of to in on for and or is are was were be do does did it its this that these those what how why when who which with by at as from your their they them we our you'.split(' '))
const content = (t) => new Set(sameText(t).split(' ').filter((w) => w.length > 2 && !STOP.has(w)))
/** Share of the smaller set's words found in the other: 1 is the same words. */
function overlap(a, b) {
  const x = content(a), y = content(b)
  if (!x.size || !y.size) return 0
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n / Math.min(x.size, y.size)
}
export const NEAR_DUPLICATE = 0.75

/** Every number written anywhere in the project, for the invented-figure check. */
export function projectText(item) {
  const parts = [JSON.stringify(item?.clientProfile ?? {}), ...register(item).map((h) => `${h.statement} ${h.method} ${h.changeIf} ${h.outcome}`)]
  for (const s of SECTION_KEYS) for (const e of entries(item, s)) parts.push(Object.values(e).filter((v) => typeof v === 'string').join(' '))
  for (const q of questionsOf(item)) parts.push(`${q.text} ${q.answer ?? ''}`)
  // The short labels (H-03) are PointZero's own, not figures.
  parts.push([...hypothesisRefs(item).values()].join(' '))
  return parts.join('\n')
}

/** Why one question is refused, or null. `gap` is the gap it answers. */
export function refuseReason(q, { gap, known, existing }) {
  const text = str(q.text, 400)
  if (!gap) return 'It does not answer a gap PointZero found.'
  if (!text) return 'It is empty.'
  if (FILLER.test(text)) return 'It opens with a greeting or filler.'
  if (!text.endsWith('?') || (text.match(/\?/g) ?? []).length !== 1) return 'It is not one question ending in a question mark.'
  if (SECOND_CLAUSE.test(text)) return 'It asks two things at once.'
  if (words(text).length > MAX_WORDS) return `It is longer than ${MAX_WORDS} words.`
  const why = str(q.why, 600)
  if (!why) return 'It does not say why we are asking.'
  if (words(why).length > MAX_WHY_WORDS) return `Its reason is longer than ${MAX_WHY_WORDS} words.`
  if (str(q.answerEffect, 400).length > MAX_EFFECT_CHARS) return `What a good answer changes is longer than ${MAX_EFFECT_CHARS} characters.`
  for (const t of [text, why, q.answerEffect]) if (/\d/.test(str(t)) && !statedFigure(str(t), known)) return 'It holds a figure that is not in the project.'
  if (gap.need && gap.need !== 'decision' && YES_NO.test(text)) return 'It asks yes or no where the gap needs a reason, a number or a date.'
  if (gap.restates && overlap(text, gap.restates) >= 0.9) return 'It only repeats a fact already recorded.'
  if (existing.some((t) => overlap(text, t) >= NEAR_DUPLICATE)) return 'It repeats a question already recorded.'
  return null
}

/**
 * The model's questions for `gaps` (numbered G1, G2… in that order), checked.
 * Each gap gives at most `perGap` questions (1; 2 for follow-ups after an
 * answer); at most `limit` in all. Ordered by what they unlock. Returns
 * { accepted, refused } where refused lists the text and the reason.
 */
export function checkDrafts(item, raw, { gaps, limit = PER_AUDIENCE, perGap = 1 } = {}) {
  const list = Array.isArray(raw?.questions) ? raw.questions : Array.isArray(raw) ? raw : []
  const known = projectText(item)
  const refs = hypothesisRefs(item)
  const existing = questionsOf(item).flatMap((q) => [q.text, q.answer].filter(Boolean))
  const people = peopleIn(item)
  const used = new Map()
  const ok = [], refused = []
  for (const x of list) {
    const n = Number(/^G(\d{1,2})$/i.exec(str(x?.gap, 4))?.[1])
    const gap = gaps[n - 1] ?? null
    const restates = gap?.supports.find((l) => l.kind === 'fact') ? str(item?.clientProfile?.[gap.supports.find((l) => l.kind === 'fact').key], 400) : ''
    const reason = refuseReason(x ?? {}, { gap: gap && { ...gap, restates }, known, existing })
      ?? ((used.get(gap.key) ?? 0) >= perGap ? 'Its gap already has a question.' : null)
    if (reason) { refused.push({ gap: str(x?.gap, 4) || null, text: str(x?.text, 300), reason }); continue }
    used.set(gap.key, (used.get(gap.key) ?? 0) + 1)
    const text = str(x.text, 300)
    existing.push(text)
    const supportsIds = gap.supports
    ok.push({
      text,
      type: TYPE_KEYS.includes(x.type) ? x.type : gap.type,
      audience: gap.audience,
      askWho: askWhoFor(str(x.askWho, 60), people, gap.audience),
      why: str(x.why, 400),
      supportsIds,
      answerEffect: str(x.answerEffect, MAX_EFFECT_CHARS),
      method: METHOD_KEYS.includes(x.method) ? x.method : DEFAULT_METHOD[gap.audience] ?? 'meeting',
      gapKey: gap.key,
      source: gap.source,
      priority: priorityOfLinks(supportsIds.map((l) => resolveLink(item, l, refs)).filter(Boolean)),
    })
  }
  ok.sort((a, b) => b.priority.score - a.priority.score)
  for (const q of ok.slice(limit)) refused.push({ gap: null, text: q.text, reason: `Over the limit of ${limit} for this run.` })
  return { accepted: ok.slice(0, limit).map((q) => Object.fromEntries(Object.entries(q).filter(([k]) => k !== 'priority'))), refused }
}

/** The people the project names: stakeholder entries and the brief's stakeholders line. */
export function peopleIn(item) {
  const out = accepted(item, 'stakeholders').map((e) => str(e.text, 60)).filter(Boolean)
  for (const part of str(item?.clientProfile?.stakeholders, 400).split(/[,;\n]+/)) { const p = str(part.replace(/\(.*?\)/g, ''), 60); if (p.length > 2) out.push(p) }
  return [...new Set(out)].slice(0, 12)
}

/** Who to ask: a person or role the project names, else the audience's usual role. A name the project never mentions is not used. */
function askWhoFor(said, people, audience) {
  const role = AUDIENCES.find((a) => a.value === audience)?.role ?? 'The project sponsor'
  if (!said) return role
  const named = /\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/.test(said)
  if (!named) return said
  return people.some((p) => overlap(p, said) >= 0.6) ? said : role
}

// ── Changes (all return a new item) ───────────────────────────────────────────

function withList(item, list) { return { ...item, questionsToAsk: list, updatedAt: iso() } }

function clean(fields, prior = {}) {
  return {
    text: str(fields.text ?? prior.text, 300),
    type: TYPE_KEYS.includes(fields.type) ? fields.type : prior.type ?? 'clarification',
    audience: AUDIENCE_KEYS.includes(fields.audience) ? fields.audience : prior.audience ?? 'business',
    askWho: str(fields.askWho ?? prior.askWho, 60),
    why: str(fields.why ?? prior.why, 400),
    supportsIds: Array.isArray(fields.supportsIds) ? fields.supportsIds.filter((l) => l && typeof l === 'object' && l.kind) : prior.supportsIds ?? [],
    answerEffect: str(fields.answerEffect ?? prior.answerEffect, MAX_EFFECT_CHARS),
    method: METHOD_KEYS.includes(fields.method) ? fields.method : prior.method ?? 'meeting',
  }
}

/** Rules for a question you write: the text ends in a question mark, and it supports at least one thing. */
export function validateQuestion(item, fields) {
  const errors = {}
  const text = str(fields.text, 400)
  if (!text) errors.text = 'Write the question.'
  else if (!text.endsWith('?')) errors.text = 'End it with a question mark.'
  if (!(fields.supportsIds ?? []).some((l) => resolveLink(item, l))) errors.supports = 'Link it to at least one hypothesis, fact, intent or entry, so it is clear what it supports.'
  return { ok: !Object.keys(errors).length, errors }
}

/** A question you wrote. Returns { item, question } or { item, errors } when it is not valid. */
export function addQuestion(item, fields, { at = iso() } = {}) {
  const v = validateQuestion(item, fields)
  if (!v.ok) return { item, question: null, errors: v.errors }
  const q = {
    id: newId(), ...clean(fields), status: 'open', answer: null, answeredBy: null, answeredAt: null, source: null, outcome: null,
    createdBy: 'you', reusedFrom: fields.reusedFrom ?? null, gapKey: fields.gapKey ?? null, followUpOf: fields.followUpOf ?? null, review: null,
    createdAt: at, updatedAt: at, history: [{ at, by: 'you', change: 'added' }],
  }
  return { item: withList(item, [...questionsOf(item), q]), question: q }
}

/** Agent .0's questions, waiting for you (like hypothesis drafts). Keeps the run (newest five). */
export function addQuestionDrafts(item, drafts, { model = null, at = iso(), run = null, followUpOf = null } = {}) {
  const qs = drafts.map((d) => ({
    id: newId(), ...clean(d), status: 'open', answer: null, answeredBy: null, answeredAt: null, source: null, outcome: null,
    createdBy: 'agent', model, reusedFrom: null, gapKey: d.gapKey ?? null, followUpOf, review: 'pending',
    createdAt: at, updatedAt: at, history: [{ at, by: 'Agent .0', change: 'drafted' }],
  }))
  const runs = run ? [{ at, model, ...run }, ...(Array.isArray(item?.questionRuns) ? item.questionRuns : [])].slice(0, 5) : item?.questionRuns
  return { item: { ...withList(item, [...questionsOf(item), ...qs]), ...(run ? { questionRuns: runs } : {}) }, added: qs }
}

/**
 * Research-plan questions already recorded become questions to ask as they
 * are (source 6: reused and linked, not reworded). Only those written as a
 * question; each once.
 */
export function reuseResearchQuestions(item, { at = iso() } = {}) {
  const have = new Set(questionsOf(item).map((q) => q.reusedFrom?.id).filter(Boolean))
  const added = []
  let next = item
  for (const e of accepted(item, 'questions')) {
    const text = str(e.text, 300)
    if (have.has(e.id) || !text.endsWith('?') || words(text).length > MAX_WORDS) continue
    const audience = { team: 'team', data: 'technical', customers: 'users', you: 'business' }[e.audience] ?? 'users'
    const r = addQuestion(next, {
      text, type: 'verification', audience, why: 'From the research plan in Hypotheses & validation plan.',
      supportsIds: [{ kind: 'entry', id: e.id }, ...(e.hypothesisIds ?? []).map((id) => ({ kind: 'hypothesis', id }))],
      method: { 'user-interviews': 'interview', survey: 'survey', analytics: 'data', 'usability-testing': 'usability', 'desk-research': 'documents' }[e.method] ?? DEFAULT_METHOD[audience],
      reusedFrom: { kind: 'research-question', id: e.id }, gapKey: `research:${e.id}`,
    }, { at })
    if (r.question) { next = r.item; added.push(r.question) }
  }
  return { item: next, added }
}

const EDITABLE = ['text', 'type', 'audience', 'askWho', 'why', 'supportsIds', 'answerEffect', 'method']

/** Edit a question. Its links are kept unless you change them; an Agent .0 draft you edit is accepted. */
export function updateQuestion(item, id, patch, { at = iso() } = {}) {
  return withList(item, questionsOf(item).map((q) => {
    if (q.id !== id) return q
    const next = clean(patch, q)
    const changed = EDITABLE.filter((k) => k in patch && JSON.stringify(next[k]) !== JSON.stringify(q[k]))
    if (!changed.length && !isDraft(q)) return q
    return { ...q, ...next, ...(q.createdBy === 'agent' && changed.length ? { editedByYou: true } : {}), review: isDraft(q) ? 'accepted' : q.review, updatedAt: at, history: [...(q.history ?? []), { at, by: 'you', change: isDraft(q) ? 'accepted, edited' : 'edited', fields: changed }] }
  }))
}

export function acceptQuestion(item, id, { at = iso() } = {}) {
  return withList(item, questionsOf(item).map((q) => (q.id === id && isDraft(q) ? { ...q, review: 'accepted', updatedAt: at, history: [...(q.history ?? []), { at, by: 'you', change: 'accepted' }] } : q)))
}
export const acceptAllQuestions = (item, opts) => questionsOf(item).filter(isDraft).reduce((acc, q) => acceptQuestion(acc, q.id, opts), item)
export function removeQuestion(item, id) { return withList(item, questionsOf(item).filter((q) => q.id !== id)) }

/** Open, asked or not needed. Answered goes through recordAnswer. */
export function setQuestionStatus(item, id, status, { at = iso() } = {}) {
  if (!STATUS_KEYS.includes(status) || status === 'answered') return item
  return withList(item, questionsOf(item).map((q) => (q.id !== id || q.status === status ? q
    : { ...q, status, review: isDraft(q) ? 'accepted' : q.review, updatedAt: at, history: [...(q.history ?? []), { at, by: 'you', change: 'status', from: q.status, to: status }] })))
}

/**
 * Record an answer: the text, who answered, when, where it came from, and
 * for each linked hypothesis what it does. The register moves only through
 * its own rules (setStatus, by you): Confirms from the client makes an
 * assumed hypothesis Client-reported (from a public source, Sourced);
 * Contradicts makes it Invalidated with the answer as what you learned.
 * Changes it moves nothing: the hypothesis opens for you to edit. Returns
 * { item, toEdit } with the ids to open.
 */
export function recordAnswer(item, id, { answer, answeredBy = '', answeredAt = null, source = 'from-client', effects = [] }, { at = iso() } = {}) {
  const q = questionsOf(item).find((x) => x.id === id)
  const text = str(answer, 2000)
  if (!q || !text) return { item, toEdit: [] }
  const src = ANSWER_SOURCES.some((s) => s.value === source) ? source : 'from-client'
  const outcome = effects.filter((e) => e && EFFECTS.some((x) => x.value === e.effect) && register(item).some((h) => h.id === e.id)).map((e) => ({ id: e.id, effect: e.effect }))
  let next = withList(item, questionsOf(item).map((x) => (x.id !== id ? x : {
    ...x, status: 'answered', answer: text, answeredBy: str(answeredBy, 80), answeredAt: answeredAt || at.slice(0, 10), source: src, outcome,
    review: isDraft(x) ? 'accepted' : x.review, updatedAt: at,
    history: [...(x.history ?? []), { at, by: 'you', change: x.status === 'answered' ? 'answer edited' : 'answered' }],
  })))
  const toEdit = []
  for (const o of outcome) {
    const h = register(next).find((x) => x.id === o.id)
    if (!h || isPending(h)) continue
    if (o.effect === 'confirms' && h.status === 'assumed' && src !== 'assumed') next = setStatus(next, h.id, src === 'public' ? 'sourced' : 'client-reported', { by: 'you', at, note: text })
    else if (o.effect === 'contradicts' && !STATUS[h.status]?.resolved) next = setStatus(next, h.id, 'invalidated', { by: 'you', at, note: text })
    else if (o.effect === 'changes') toEdit.push(h.id)
  }
  return { item: next, toEdit }
}

/** What Record answer will do to a hypothesis, in words, before you save. */
export function effectPreview(item, hypId, effect, source) {
  const refs = hypothesisRefs(item)
  const h = register(item).find((x) => x.id === hypId)
  if (!h) return ''
  const ref = refs.get(h.id)
  if (effect === 'confirms') {
    if (source === 'assumed') return `An assumed answer does not move ${ref}. Its status stays ${STATUS[h.status].label}.`
    if (h.status !== 'assumed') return `${ref} is already ${STATUS[h.status].label}; it stays so. Only you can mark it Validated.`
    return `PointZero moves ${ref} to ${source === 'public' ? 'Sourced' : 'Client-reported'} and recomputes its confidence. You can still change it on the card.`
  }
  if (effect === 'contradicts') return STATUS[h.status]?.resolved ? `${ref} is already ${STATUS[h.status].label}; it stays so.` : `PointZero moves ${ref} to Invalidated, with this answer as what you learned.`
  if (effect === 'changes') return `${ref} opens for you to edit after you save. Its status does not change.`
  return `${ref} does not change.`
}

/** The answers recorded against a hypothesis, for its card: evidence from Questions to ask. */
export function answersFor(item, hypId) {
  return questionsOf(item).filter((q) => q.status === 'answered' && (q.supportsIds ?? []).some((l) => l.kind === 'hypothesis' && l.id === hypId))
    .map((q) => ({ id: q.id, text: q.text, answer: q.answer, answeredBy: q.answeredBy, answeredAt: q.answeredAt, source: q.source, effect: (q.outcome ?? []).find((o) => o.id === hypId)?.effect ?? null }))
}

// ── Reading: summary, filters, groups ─────────────────────────────────────────

/** "14 open, 3 answered, 5 High priority". Drafts are counted apart. */
export function summary(item) {
  const refs = hypothesisRefs(item)
  const all = questionsOf(item)
  const live = all.filter((q) => !isDraft(q))
  const open = live.filter(isOpen)
  const answered = live.filter((q) => q.status === 'answered').length
  const high = open.filter((q) => priorityOf(item, q, refs).level === 'High').length
  return { open: open.length, answered, high, drafts: all.length - live.length, notNeeded: live.filter((q) => q.status === 'not-needed').length, total: all.length, text: `${open.length} open, ${answered} answered, ${high} High priority` }
}

/**
 * The questions that pass the filters: audience, type, priority, status
 * ('active' is open and asked; drafts count as open), supports (a link key).
 */
export function filterQuestions(item, { audience = 'all', type = 'all', priority = 'all', status = 'active', supports = 'all' } = {}) {
  const refs = hypothesisRefs(item)
  return questionsOf(item).filter((q) => (audience === 'all' || q.audience === audience)
    && (type === 'all' || q.type === type)
    && (priority === 'all' || priorityOf(item, q, refs).level === priority)
    && (status === 'all' || (status === 'active' ? isOpen(q) : q.status === status))
    && (supports === 'all' || (q.supportsIds ?? []).some((l) => linkKey(l) === supports)))
}

/** The order to ask in: drafts last, then priority, then what depends on it, then oldest. */
export function sortQuestions(item, list) {
  const refs = hypothesisRefs(item)
  const score = new Map(list.map((q) => [q.id, priorityOf(item, q, refs).score]))
  return [...list].sort((a, b) => (isDraft(a) - isDraft(b)) || score.get(b.id) - score.get(a.id) || String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))
}

/**
 * Groups for the screen: by audience (every audience, so an empty one can
 * say so) or by hypothesis (one group per linked hypothesis, then "Not about
 * a hypothesis").
 */
export function groupQuestions(item, list, by = 'audience') {
  const sorted = sortQuestions(item, list)
  if (by === 'hypothesis') {
    const refs = hypothesisRefs(item)
    const groups = []
    for (const h of register(item).filter((x) => !isPending(x))) {
      const qs = sorted.filter((q) => (q.supportsIds ?? []).some((l) => l.kind === 'hypothesis' && l.id === h.id))
      if (qs.length) groups.push({ key: h.id, title: `${refs.get(h.id)}: ${cut(h.statement, 90)}`, questions: qs })
    }
    const rest = sorted.filter((q) => !(q.supportsIds ?? []).some((l) => l.kind === 'hypothesis' && register(item).some((h) => h.id === l.id && !isPending(h))))
    if (rest.length) groups.push({ key: 'none', title: 'Not about a hypothesis', questions: rest })
    return groups
  }
  return AUDIENCES.map((a) => ({ key: a.value, title: a.label, questions: sorted.filter((q) => q.audience === a.value) }))
}

/** The supports filter's choices: every link used by a question. */
export function supportsChoices(item) {
  const refs = hypothesisRefs(item)
  const seen = new Map()
  for (const q of questionsOf(item)) for (const l of linksOf(item, q, refs)) if (!seen.has(linkKey(l))) seen.set(linkKey(l), l.label)
  return [...seen].map(([value, label]) => ({ value, label }))
}

// ── Out: the meeting sheet, the report, Agent .0 ─────────────────────────────

/** "Take to the meeting": the filtered questions, top five first, then by audience, with room for notes. */
export function meetingSheet(item, list, { title = 'the client', at = iso() } = {}) {
  const refs = hypothesisRefs(item)
  const live = sortQuestions(item, list.filter((q) => !isDraft(q)))
  const first = live.filter(isOpen).slice(0, 5)
  const groups = AUDIENCES.map((a) => ({ title: a.label, items: live.filter((q) => q.audience === a.value) })).filter((g) => g.items.length)
  const name = (l) => (l.kind === 'hypothesis' ? l.ref : l.kind === 'fact' ? `Fact: ${l.short}` : l.label)
  // A label that already ends a sentence keeps its own stop ("…90 days." not "…90 days..").
  const supports = (q) => linksOf(item, q, refs).map(name).join('; ').replace(/[.!?]+$/, '')
  const line = (q) => ({ text: q.text, why: q.why, askWho: q.askWho ? String(q.askWho).replace(/[.!?]+$/, '') : q.askWho, supports: supports(q), answer: q.status === 'answered' ? q.answer : null })
  return { title: `Questions for ${title}`, date: String(at).slice(0, 10), count: live.filter(isOpen).length, first: first.map((q) => q.text), groups: groups.map((g) => ({ title: g.title, items: g.items.map(line) })) }
}

/** The sheet as Markdown: the printed page and the report use the same words. */
export function meetingMarkdown(sheet) {
  const out = [`# ${sheet.title}`, '', `${sheet.date}. ${sheet.count} open ${sheet.count === 1 ? 'question' : 'questions'}, grouped by audience.`, '']
  if (sheet.first.length) out.push('## Most worth asking first', '', ...sheet.first.map((t, i) => `${i + 1}. ${t}`), '')
  for (const g of sheet.groups) {
    out.push(`## ${g.title}`, '')
    for (const q of g.items) out.push(`**${q.text}**`, '', `Why: ${q.why || 'Not given.'} Supports: ${q.supports || 'nothing linked'}.${q.askWho ? ` Ask: ${q.askWho}.` : ''}`, '', q.answer ? `Answer: ${q.answer}` : 'Notes:\n\n_____\n\n_____', '')
  }
  return out.join('\n')
}

const STATUS_ORDER = ['open', 'asked', 'answered', 'not-needed']

/**
 * "Compiled questions" in the report (user, 2026-12-08): every question you
 * accepted, grouped by who to ask. A question with no one named goes under its
 * audience, with that audience's usual role as a suggestion, labelled so. Agent
 * .0's drafts are left out and counted. The server prints the same groups
 * (daemon/src/pointzero/report/clientPdf.ts, compiledQuestions). Masking is the caller's.
 */
export function compiledQuestions(item) {
  const all = questionsOf(item)
  const live = sortQuestions(item, all.filter((q) => !isDraft(q)))
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status))
  const named = new Map()
  const unnamed = new Map()
  for (const q of live) {
    const who = String(q.askWho ?? '').trim()
    if (who) {
      const key = who.toLowerCase()
      if (!named.has(key)) named.set(key, { who: who[0].toUpperCase() + who.slice(1), named: true, suggested: null, questions: [] })
      named.get(key).questions.push(q)
    } else {
      const a = AUDIENCES.find((x) => x.value === q.audience) ?? AUDIENCES[0]
      if (!unnamed.has(a.value)) unnamed.set(a.value, { who: `No one named yet: ${a.label}`, named: false, suggested: a.role, questions: [] })
      unnamed.get(a.value).questions.push(q)
    }
  }
  const openIn = (g) => g.questions.filter(isOpen).length
  const groups = [
    ...[...named.values()].sort((a, b) => openIn(b) - openIn(a) || a.who.localeCompare(b.who)),
    ...AUDIENCES.map((a) => unnamed.get(a.value)).filter(Boolean),
  ]
  return {
    groups, total: live.length, open: live.filter(isOpen).length,
    answered: live.filter((q) => q.status === 'answered').length, drafts: all.length - live.length,
  }
}

/** The compiled questions as Markdown; nothing when the project has none. */
export function compiledQuestionsMarkdown(item) {
  const c = compiledQuestions(item)
  if (!c.total && !c.drafts) return []
  const out = ['## Compiled questions', '', `Every question in Questions to ask, grouped by who to ask: ${c.total} ${c.total === 1 ? 'question' : 'questions'}, ${c.open} open, ${c.answered} answered.${c.drafts ? ` ${c.drafts} Agent .0 ${c.drafts === 1 ? 'draft is' : 'drafts are'} left out until you accept ${c.drafts === 1 ? 'it' : 'them'}.` : ''}`, '']
  for (const g of c.groups) {
    out.push(`### ${g.who}`, '')
    if (g.suggested) out.push(`_Suggested: ${g.suggested}._`, '')
    for (const q of g.questions) {
      out.push(`- ${q.text} (${[audienceLabel(q.audience), qStatusLabel(q.status), METHODS.find((m) => m.value === q.method)?.label].filter(Boolean).join(', ')})`)
      if (q.status === 'answered' && q.answer) out.push(`  - Answer: ${q.answer}${q.answeredBy ? ` (${q.answeredBy})` : ''}`)
    }
    out.push('')
  }
  return out
}

/** For the research report: open questions, and answers as evidence. Masking is the caller's. */
export function reportLines(item) {
  const refs = hypothesisRefs(item)
  const live = sortQuestions(item, questionsOf(item).filter((q) => !isDraft(q)))
  return {
    open: live.filter(isOpen).map((q) => `${q.text} (${audienceLabel(q.audience)}, ${qTypeLabel(q.type).toLowerCase()}, priority ${priorityOf(item, q, refs).level})`),
    answered: live.filter((q) => q.status === 'answered').map((q) => `${q.text} Answer: ${q.answer} (${[q.answeredBy, q.answeredAt, sourceLabel(q.source)].filter(Boolean).join(', ')})`),
  }
}

/** For the proposal's "Assumptions, risks and dependencies": the open High priority questions only (approved 2026-12-08). */
export function highOpenQuestions(item, { limit = 3 } = {}) {
  const refs = hypothesisRefs(item)
  return sortQuestions(item, questionsOf(item).filter((q) => !isDraft(q) && isOpen(q) && priorityOf(item, q, refs).level === 'High')).slice(0, limit).map((q) => q.text)
}

/** What Agent .0 reads. Labels and priority computed by PointZero. */
export function questionsFacts(item, { limit = 6 } = {}) {
  const s = summary(item)
  if (!s.total) return 'Questions to ask: none yet.'
  const refs = hypothesisRefs(item)
  const top = sortQuestions(item, questionsOf(item).filter((q) => !isDraft(q) && isOpen(q))).slice(0, limit)
  return [`Questions to ask (computed by PointZero): ${s.text}${s.drafts ? `, ${s.drafts} drafts to review` : ''}.`,
    ...top.map((q) => `- [${audienceLabel(q.audience)}; ${qTypeLabel(q.type)}; ${priorityOf(item, q, refs).level}] ${q.text}`)].join('\n')
}
