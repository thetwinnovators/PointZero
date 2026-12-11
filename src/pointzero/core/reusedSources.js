// src/pointzero/core/reusedSources.js — sources validated in your other
// projects, offered here for review (user, 2026-12-08: "Validated sources from
// other projects can be used as a source to validate information in another
// project but ... will require someone to review." Mockup approved:
// docs/pointzero/mockups/conflicts-and-reused-sources.html, "Source from
// another project").
//
// Decided (memory: reuse decisions): matched by keywords in code, no model;
// accepting copies it into this project and the copy never updates, nor does
// it change the original; older than 24 months is said plainly; client work
// shows a reminder to check the engagement terms. An offered source counts for
// nothing until you accept it here. One whose figure differs from a fact in
// this project is flagged as a conflict (core/conflicts.js) when accepted.
// Pure; everything stays on this computer.

import { register, isPending, STATUS } from './hypotheses.js'
import { INTAKE_FIELDS, isClientProject, maskClient } from './clientDiscovery.js'
import { projectName } from './projectName.js'
import { addConflict, figuresOf, figuresClash } from './conflicts.js'

export const MAX_AGE_MONTHS = 24
const REUSABLE = ['validated', 'sourced']
const MIN_SHARED = 3
const MAX_OFFERS = 6

const STOP = new Set(('a an and are as at be been but by can could do does for from had has have how if in into is it its of on or our so than that the their them then there these they this to too was we were what when where which who why will with would you your about after all also any because before being both each few more most much not only other over same some such through under until very while just make made like need needs want wants get gets one two three four five six seven eight nine ten per week weeks month months year years day days time often most many lot lots believe believes ' +
  'client clients business businesses customer customers people person user users staff team project problem problems data').split(/\s+/))

const stem = (w) => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '')

/**
 * The meaningful words of a text, stemmed, without common words. `seen`, when
 * given, keeps the first word as written for each stem, for showing.
 */
export function keywordsOf(text, seen = null) {
  const out = new Set()
  for (const w of String(text ?? '').toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? []) {
    if (STOP.has(w)) continue
    const s = stem(w)
    if (s.length < 3 || STOP.has(s)) continue
    out.add(s)
    if (seen && !seen.has(s)) seen.set(s, w)
  }
  return out
}

/** What this project is about, as keywords: Define, the problem and its hypotheses. */
function projectWords(item) {
  const p = item?.clientProfile ?? {}
  const text = [item?.problemStatement, p.industry, p.problemYours, p.problemClient, p.asked, p.success, p.channels,
    ...(item?.tags ?? []), ...register(item).map((h) => h.statement)].join(' ')
  return keywordsOf(text)
}

const monthsBetween = (from, to) => {
  const a = new Date(from), b = new Date(to)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()) - (b.getDate() < a.getDate() ? 1 : 0))
}

/** When it was given its status: the last status change, or when it was last changed. */
function checkedAt(h) {
  const last = [...(h.history ?? [])].reverse().find((x) => x.change === 'status' && x.to === h.status)
  return last?.at ?? h.updatedAt ?? h.createdAt ?? null
}

/** The key of a source offered from another project. */
export const reuseKey = (projectId, hypothesisId) => `${projectId}:${hypothesisId}`
export const reusedOf = (item) => (Array.isArray(item?.reusedSources) ? item.reusedSources : [])
export const acceptedSources = (item) => reusedOf(item).filter((r) => r.state === 'accepted')

/** A checked hypothesis of another project, as a source to offer, or null. */
function asSource(project, h, now) {
  if (isPending(h) || !REUSABLE.includes(h.status)) return null
  const b = h.basis ?? {}
  const mask = (t) => (project?.anonymize?.enabled ? maskClient(t, project) : t)
  // What was found, when it was written down; else the statement itself.
  const quote = String(h.outcome ?? '').trim() || h.statement
  const at = checkedAt(h)
  const dated = b.kind === 'public' && b.source?.date ? b.source.date : at
  return {
    key: reuseKey(project.id, h.id),
    projectId: project.id,
    hypothesisId: h.id,
    projectTitle: projectName(project),
    clientWork: isClientProject(project),
    title: b.kind === 'public' && b.source?.name ? String(b.source.name).trim().slice(0, 160) : null,
    statement: mask(h.statement),
    quote: mask(quote).slice(0, 400),
    url: b.kind === 'public' ? (b.source?.url ?? null) : null,
    public: b.kind === 'public',
    status: h.status,
    statusLabel: STATUS[h.status]?.label ?? h.status,
    checkedAt: at,
    ageMonths: dated ? monthsBetween(dated, now) : null,
  }
}

/**
 * Sources checked in your other projects that match this one, best first,
 * leaving out those you already accepted or marked not relevant here.
 * `items` is every project (core/storage.js loadItems). Each has `shared`,
 * the keywords it has in common with this project, and `stale` when it is
 * older than 24 months.
 */
export function offeredSources(item, items, { now = new Date() } = {}) {
  if (!item) return []
  const here = projectWords(item)
  if (!here.size) return []
  const decided = new Set(reusedOf(item).map((r) => r.key))
  const out = []
  for (const p of items ?? []) {
    if (!p || p.id === item.id || p.deletedAt) continue
    for (const h of register(p)) {
      const s = asSource(p, h, now)
      if (!s || decided.has(s.key)) continue
      const seen = new Map()
      const theirs = keywordsOf(`${h.statement} ${s.quote} ${s.title ?? ''} ${p.clientProfile?.industry ?? ''} ${(p.tags ?? []).join(' ')}`, seen)
      const shared = [...theirs].filter((w) => here.has(w)).map((w) => seen.get(w) ?? w)
      if (shared.length < MIN_SHARED) continue
      out.push({ ...s, shared, stale: s.ageMonths != null && s.ageMonths > MAX_AGE_MONTHS, differs: differsFrom(item, s.quote) })
    }
  }
  return out.sort((a, b) => b.shared.length - a.shared.length || (a.ageMonths ?? 999) - (b.ageMonths ?? 999)).slice(0, MAX_OFFERS)
}

// ── Does its figure differ from a fact here? ──

const NOUN_STOP = new Set(['a', 'an', 'the', 'of', 'to', 'and', 'or', 'per', 'in', 'on', 'at', 'for', 'each', 'every', 'about', 'around', 'than'])
/** The words that say what a figure counts: the two after each number ("600 refill enquiries" → refill, enquiry). */
export function unitsOf(text) {
  const out = new Set()
  const s = String(text ?? '').replace(/(\d),(?=\d{3}\b)/g, '$1')
  for (const m of s.matchAll(/\d+(?:\.\d+)?%?\s+((?:[A-Za-z-]+\s+){0,3})/g)) {
    const words = m[1].toLowerCase().split(/\s+/).filter((w) => w && !NOUN_STOP.has(w)).slice(0, 2)
    for (const w of words) out.add(stem(w))
  }
  return out
}

/**
 * The fact here whose figure counts the same thing as the quote's and
 * clashes with it, or null: { key, label, value, file }. Code only, and only
 * when both count the same thing, so "14 stores" is never compared with
 * "600 enquiries".
 */
export function differsFrom(item, quote) {
  const units = unitsOf(quote)
  if (!units.size || !figuresOf(quote).length) return null
  for (const f of INTAKE_FIELDS) {
    const value = String(item?.clientProfile?.[f.key] ?? '').trim()
    if (!value) continue
    const theirs = unitsOf(value)
    if (![...units].some((u) => theirs.has(u))) continue
    if (figuresClash(value, quote)) {
      const src = String(item?.knownUnknown?.[f.key]?.source ?? '')
      return { key: f.key, label: f.label, value, file: src.match(/"([^"]+)"/)?.[1] ?? null }
    }
  }
  return null
}

// ── Your choice ──

/**
 * Accept it here: a copy is kept in this project (it never updates, and the
 * original is not changed), labelled with where it came from. When its figure
 * differs from a fact here, the conflict is flagged. Returns { item, conflict }.
 */
export function acceptSource(item, offered, { at = new Date().toISOString() } = {}) {
  const copy = {
    key: offered.key, state: 'accepted', at, by: 'you',
    from: { projectId: offered.projectId, hypothesisId: offered.hypothesisId, projectTitle: offered.projectTitle, checkedAt: offered.checkedAt, status: offered.status, clientWork: !!offered.clientWork },
    title: offered.title ?? null, quote: offered.quote, statement: offered.statement, url: offered.url, public: !!offered.public, ageMonths: offered.ageMonths ?? null,
  }
  let next = { ...item, reusedSources: [...reusedOf(item).filter((r) => r.key !== offered.key), copy], updatedAt: at }
  let conflict = null
  const d = offered.differs ?? differsFrom(item, offered.quote)
  if (d) {
    const r = addConflict(next, {
      kind: 'source', key: offered.key, about: offered.title ?? `A finding from ${offered.projectTitle}`,
      sides: [
        { label: d.file ? `This project: ${d.file}` : `This project: ${d.label}`, file: d.file, value: d.value },
        { label: `${offered.projectTitle}, ${offered.statusLabel ?? 'checked'}`, value: offered.quote, quote: offered.quote },
      ],
    }, { at })
    next = r.item
    conflict = r.conflict
  }
  return { item: next, conflict }
}

/** Not relevant here: it is not offered again in this project. */
export function dismissSource(item, offered, { at = new Date().toISOString() } = {}) {
  return { ...item, reusedSources: [...reusedOf(item).filter((r) => r.key !== offered.key), { key: offered.key, state: 'not-relevant', at, by: 'you' }], updatedAt: at }
}

/** Take an accepted copy out of this project; it can be offered again. */
export function removeReused(item, key, { at = new Date().toISOString() } = {}) {
  // Its open conflict goes with it: there is nothing left here to disagree.
  const conflicts = (item.conflicts ?? []).filter((c) => !(c.kind === 'source' && c.key === key && c.state === 'open'))
  return { ...item, reusedSources: reusedOf(item).filter((r) => r.key !== key), conflicts, updatedAt: at }
}

/** "13 months old" / "33 months old, past your 24-month limit" / null. */
export function ageText(months) {
  if (months == null) return null
  const base = months < 1 ? 'Less than a month old' : `${months} ${months === 1 ? 'month' : 'months'} old`
  return months > MAX_AGE_MONTHS ? `${base}, past your ${MAX_AGE_MONTHS}-month limit` : base
}
