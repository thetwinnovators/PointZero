// src/pointzero/core/evidenceOps.js — what a person can do to evidence, and
// to the sprint's disposition. Pure: each takes an item and returns a new one.
//
// Invariants kept here:
//  - Only a person's action promotes a draft: `confirm` is the only way an
//    item becomes `source: 'web'` with `confirmedAt`. Nothing else in the app
//    calls it except a button click.
//  - The verdict and its rationale are recomputed by code (computeVerdict)
//    after every change (FR-10); the composite score is never touched.
//  - Nothing is deleted: rejecting marks the item (`rejectedAt`), so the
//    record of what was found and turned down stays on the sprint, and the
//    server's save merge never has to tell a deletion from a stale copy.

import { computeVerdict } from './shared.js'
import { coverageSummary } from './coverage.js'

const iso = (now) => (now instanceof Date ? now : new Date(now ?? Date.now())).toISOString()

function mapEvidence(item, pillar, fn) {
  const pillars = item?.stage5?.pillars
  if (!pillars?.[pillar]) throw new Error(`No pillar named ${pillar}`)
  const list = Array.isArray(pillars[pillar].evidence) ? pillars[pillar].evidence : []
  return {
    ...item,
    stage5: { ...item.stage5, pillars: { ...pillars, [pillar]: { ...pillars[pillar], evidence: fn(list) } } },
  }
}

const patchOne = (id, patch) => (list) => {
  if (!list.some((e) => e?.id === id)) throw new Error(`No evidence item ${id}`)
  return list.map((e) => (e?.id === id ? { ...e, ...patch } : e))
}

/**
 * Recompute the verdict after an evidence or score-input change. Returns the
 * new item and, when the verdict moved, a change note (FR-10), e.g.
 * "Validate → Build: 3 of 5 pillars now have qualifying evidence."
 */
export function withVerdict(before, after, now = new Date()) {
  const prev = computeVerdict(before, { now })
  const next = computeVerdict(after, { now })
  const item = { ...after, verdict: next?.verdict ?? null, verdictRationale: next?.rationale ?? null, updatedAt: iso(now) }
  if (!prev || !next || prev.verdict === next.verdict) return { item, change: null }
  const cov = coverageSummary(after, { now })?.evidence
  const cap = (v) => v.charAt(0) + v.slice(1).toLowerCase()
  const note = `${cap(prev.verdict)} → ${cap(next.verdict)}: ${cov ? `${cov.backed} of ${cov.total} pillars now have qualifying evidence.` : next.rationale}`
  return { item, change: { from: prev.verdict, to: next.verdict, note } }
}

function apply(item, pillar, fn, now) {
  return withVerdict(item, mapEvidence(item, pillar, fn), now)
}

/** The person confirms a draft web source: it becomes `web`. Only for items with a URL. */
export function confirmEvidence(item, pillar, id, now = new Date()) {
  const e = item?.stage5?.pillars?.[pillar]?.evidence?.find((x) => x?.id === id)
  if (!e?.url) throw new Error('Only a source with a link can be confirmed as web evidence.')
  return apply(item, pillar, patchOne(id, { source: 'web', confirmedAt: iso(now), rejectedAt: null }), now)
}

/** Back to a draft. */
export function unconfirmEvidence(item, pillar, id, now = new Date()) {
  return apply(item, pillar, patchOne(id, { source: 'llm', confirmedAt: null }), now)
}

export function rejectEvidence(item, pillar, id, now = new Date()) {
  return apply(item, pillar, patchOne(id, { rejectedAt: iso(now), source: 'llm', confirmedAt: null }), now)
}

export function restoreEvidence(item, pillar, id, now = new Date()) {
  return apply(item, pillar, patchOne(id, { rejectedAt: null }), now)
}

/**
 * Stale or undated, but still holds: `kind` 'evergreen' (timeless, e.g. a
 * regulation) or 'override' (a judgement). A written reason is required and
 * stored (RS-12, RS-14). An empty reason clears it.
 */
export function setAgeReason(item, pillar, id, kind, reason, now = new Date()) {
  if (kind !== 'evergreen' && kind !== 'override') throw new Error(`Unknown kind ${kind}`)
  const r = String(reason ?? '').trim()
  return apply(item, pillar, patchOne(id, { [kind]: r ? { reason: r, at: iso(now) } : null }), now)
}

export const DISCOVERY_KINDS = ['interview', 'survey', 'waitlist', 'pre-sale', 'note']

/** The person's own discovery evidence (FR-6), tagged user_discovery. */
export function addDiscoveryEvidence(item, pillar, { claim, kind = 'note', date = null, detail = '' }, now = new Date()) {
  const c = String(claim ?? '').trim()
  if (!c) throw new Error('Describe what you found.')
  if (!DISCOVERY_KINDS.includes(kind)) throw new Error(`Unknown kind ${kind}`)
  const entry = {
    id: `ev_u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    source: 'user_discovery', kind, claim: c, detail: String(detail ?? '').trim() || null,
    date: date || null, addedAt: iso(now),
  }
  return apply(item, pillar, (list) => [...list, entry], now)
}

export const DISPOSITIONS = ['validated', 'parked', 'dropped']

/** The person's decision after the verdict (FR-20). `null` clears it. The run status is not touched. */
export function setDisposition(item, value, reason = '', now = new Date()) {
  if (value != null && !DISPOSITIONS.includes(value)) throw new Error(`Unknown disposition ${value}`)
  return {
    ...item,
    disposition: value ? { value, reason: String(reason ?? '').trim() || null, decidedAt: iso(now) } : null,
    updatedAt: iso(now),
  }
}
