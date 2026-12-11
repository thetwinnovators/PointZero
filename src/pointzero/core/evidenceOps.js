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

import { computeVerdict, computeCompositeScore } from './shared.js'
import { coverageSummary, pillarCoverage } from './coverage.js'
import { EVIDENCE_KINDS } from './evidenceLift.js'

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

const cap = (v) => v.charAt(0) + v.slice(1).toLowerCase()
const sameCoverage = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/**
 * Everything derived from the scorecard, computed by code: the composite,
 * the verdict and its rationale (FR-10), and pillar coverage (FR-12). When
 * the verdict changes, an entry is added to verdictHistory saying why.
 * `cause`: 'evidence' (an evidence change), 'analysis' (a new scorecard) or
 * 'recalculated' (the stored copy was made by older scoring rules).
 * Returns { item, change } where change is the new history entry or null.
 */
export function recompute(before, after, now = new Date(), cause = 'evidence') {
  const pillars = after?.stage5?.pillars
  const composite = computeCompositeScore(pillars)
  const next = computeVerdict(composite != null ? { ...after, compositeScore: composite } : after, { now })
  const prevVerdict = before?.verdict ?? computeVerdict(before, { now })?.verdict ?? null
  const item = {
    ...after,
    compositeScore: composite ?? after?.compositeScore ?? null,
    verdict: next?.verdict ?? null,
    verdictRationale: next?.rationale ?? null,
    pillarCoverage: pillars ? pillarCoverage(pillars) : null,
    updatedAt: iso(now),
  }
  if (!prevVerdict || !next || prevVerdict === next.verdict) return { item, change: null }
  const cov = coverageSummary(item, { now })?.evidence
  // Checked evidence can move the score as well as the coverage (user, 2026-12-10).
  const prevScore = Number.isFinite(Number(before?.compositeScore)) && before?.compositeScore != null ? Number(before.compositeScore) : null
  const moved = prevScore != null && composite != null && prevScore !== composite ? ` The score moved from ${prevScore} to ${composite}.` : ''
  const why = cause === 'evidence'
    ? (cov ? `${cov.backed} of ${cov.total} pillars now have qualifying evidence.${moved}` : next.rationale)
    : cause === 'analysis'
      ? `the scorecard was produced again; the score is now ${composite}.`
      : `recalculated with the current scoring rules (score ${before?.compositeScore ?? '—'} → ${composite ?? '—'}).`
  const change = { at: iso(now), from: prevVerdict, to: next.verdict, cause, note: `${cap(prevVerdict)} → ${cap(next.verdict)}: ${why}` }
  return { item: { ...item, verdictHistory: [...(Array.isArray(after?.verdictHistory) ? after.verdictHistory : []), change] }, change }
}

/** Kept for callers: recompute after an evidence change. */
export const withVerdict = (before, after, now = new Date()) => recompute(before, after, now, 'evidence')

/**
 * The stored score, verdict, rationale and pillar coverage, brought in line
 * with what the code computes now (a sprint scored by older rules, or never
 * given coverage). Returns { item, changed, change } — `changed` false means
 * nothing needs saving.
 */
export function syncDerived(item, now = new Date()) {
  if (!item?.stage5?.pillars) return { item, changed: false, change: null }
  const { item: next, change } = recompute(item, item, now, 'recalculated')
  const changed = next.compositeScore !== item.compositeScore || next.verdict !== item.verdict
    || next.verdictRationale !== item.verdictRationale || !sameCoverage(next.pillarCoverage, item.pillarCoverage)
  return changed ? { item: next, changed, change } : { item, changed: false, change: null }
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

export const DISCOVERY_KINDS = EVIDENCE_KINDS

const person = (by, now) => (by && String(by.name ?? '').trim()
  ? { id: by.id ?? null, name: String(by.name).trim().slice(0, 80), role: by.role ? String(by.role).slice(0, 80) : null, at: iso(now) }
  : null)

/**
 * The person's own evidence (FR-6), tagged user_discovery. With `by`, it is
 * saved as checked by that person, so with a source (a project file or a
 * link) and a recent date it can move the pillar's score (evidenceLift.js).
 * `direction`: 'supports' (default) or 'weakens'.
 */
export function addDiscoveryEvidence(item, pillar, { claim, kind = 'note', date = null, detail = '', sourceFile = null, url = null, direction = 'supports' }, now = new Date(), by = null) {
  const c = String(claim ?? '').trim()
  if (!c) throw new Error('Describe what you found.')
  if (!DISCOVERY_KINDS.includes(kind)) throw new Error(`Unknown kind ${kind}`)
  if (direction !== 'supports' && direction !== 'weakens') throw new Error(`Unknown direction ${direction}`)
  // Only web links: a javascript: or data: address would run when clicked.
  const u = String(url ?? '').trim()
  let link = null
  if (u) {
    try { const p = new URL(u); if (p.protocol === 'http:' || p.protocol === 'https:') link = p.href } catch { /* not a link */ }
    if (!link) throw new Error('The link must start with http:// or https://')
  }
  const entry = {
    id: `ev_u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    source: 'user_discovery', kind, claim: c, detail: String(detail ?? '').trim() || null,
    date: date || null, addedAt: iso(now),
    sourceFile: String(sourceFile ?? '').trim() || null,
    url: link,
    direction,
    checkedBy: person(by, now),
  }
  return apply(item, pillar, (list) => [...list, entry], now)
}

/**
 * Tick an item: it counts again, and it is recorded as checked by `by` when
 * nobody's name is on it yet. Nothing about the evidence itself changes.
 */
export function checkEvidence(item, pillar, id, now = new Date(), by = null) {
  const e = item?.stage5?.pillars?.[pillar]?.evidence?.find((x) => x?.id === id)
  const patch = { excludedAt: null }
  if (!e?.checkedBy && person(by, now)) patch.checkedBy = person(by, now)
  return apply(item, pillar, patchOne(id, patch), now)
}

/** Untick an item: kept as a record with who unticked it, but it no longer counts or moves the score. */
export function uncheckEvidence(item, pillar, id, now = new Date(), by = null) {
  return apply(item, pillar, patchOne(id, { excludedAt: { at: iso(now), by: person(by, now) } }), now)
}

export const DISPOSITIONS = ['validated', 'parked', 'dropped']

/** A short ID for a signed decision, from its choice, reason, signer and time (FNV-1a). */
export function signatureOf(d) {
  const text = [d.value, d.reason ?? '', d.by?.name ?? '', d.by?.role ?? '', d.decidedAt].join('|')
  let h = 0x811c9dc5
  let g = 0x01000193
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
    g = Math.imul(g ^ text.charCodeAt(text.length - 1 - i), 0x811c9dc5) >>> 0
  }
  const hex = (h.toString(16).padStart(8, '0') + g.toString(16).padStart(8, '0')).toUpperCase()
  return `PZ-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`
}

/**
 * The person's decision after the verdict (FR-20). `null` clears it. The run
 * status is not touched. `by` is who made it ({ id, name }; user, 2026-12-09:
 * "records who made the decision"). Every save and clear is added to
 * `dispositionHistory`, so an earlier decision and its reason are never lost.
 */
export function setDisposition(item, value, reason = '', now = new Date(), by = null) {
  if (value != null && !DISPOSITIONS.includes(value)) throw new Error(`Unknown disposition ${value}`)
  const who = by && String(by.name ?? '').trim() ? { id: by.id ?? null, name: String(by.name).trim().slice(0, 80), role: by.role ? String(by.role).slice(0, 80) : null } : null
  const entry = { value: value ?? null, reason: value ? String(reason ?? '').trim() || null : null, decidedAt: iso(now), by: who }
  // A signature ID from what was signed, so a changed record no longer matches it.
  if (value && who) entry.signature = signatureOf(entry)
  const earlier = Array.isArray(item.dispositionHistory) ? item.dispositionHistory
    // A decision saved before there was a history becomes its first entry.
    : item.disposition ? [{ by: null, ...item.disposition }] : []
  return {
    ...item,
    disposition: value ? entry : null,
    dispositionHistory: [...earlier, entry],
    updatedAt: iso(now),
  }
}
