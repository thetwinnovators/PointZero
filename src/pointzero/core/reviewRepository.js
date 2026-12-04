// src/pointzero/core/reviewRepository.js — everything waiting for a person,
// in one list (user, 2026-12-04: "combine all of the review items into one
// review repository modal"): Agent .0's review queue for every project and
// Claude's proposals. Agent .0's suggested ideas are listed by the modal from
// the same project list. Pure, apart from reading Claude's proposals.

import { queue, decide, GROUPS } from './review.js'
import { reviewAssumption } from './assumptions.js'
import { acceptDraft, discardDraft } from './hypotheses.js'
import { acceptEntry, discardEntry } from './discovery.js'
import { waitingFor, KIND_LABEL } from './claudeReview.js'

export const SOURCES = [
  { id: 'all', label: 'All' },
  { id: 'agent', label: 'Agent .0' },
  { id: 'claude', label: 'Claude' },
]
const GROUP_LABEL = Object.fromEntries(GROUPS.map((g) => [g.id, g.label]))
const clip = (s, n) => { const t = String(s ?? '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** Every waiting item across these projects, newest first within each project. */
export function collect(items) {
  const out = []
  for (const it of items ?? []) {
    if (!it || it.status === 'proposed') continue
    for (const r of queue(it)) {
      out.push({ key: `agent:${it.id}:${r.id}`, source: 'agent', projectId: it.id, r, title: r.title, label: GROUP_LABEL[r.group] ?? 'To review',
        detail: r.what ?? '', text: r.text ? clip(r.text, 400) : '', at: r.createdAt ?? null, where: '' })
    }
    for (const p of waitingFor(it.id)) {
      out.push({ key: `claude:${p.id}`, source: 'claude', projectId: it.id, p, title: p.summary, label: KIND_LABEL[p.kind],
        detail: '', text: p.text, at: p.at, where: p.where ?? '' })
    }
  }
  return out
}

export const countBy = (entries, source) => (source === 'all' ? entries.length : entries.filter((e) => e.source === source).length)

/**
 * Whether an Agent .0 item can be decided here. Approving a decision continues
 * a run, and an assumption can only be confirmed or edited: those open the
 * project's own review instead.
 */
export function inline(entry, action) {
  if (entry.source !== 'agent') return true
  if (action === 'approve') return entry.r.kind !== 'decision'
  return entry.r.source !== 'assumption'
}

/** The project after approving or dismissing one of Agent .0's items (as the project's Review does it). */
export function applyAgent(item, r, action) {
  const ok = action === 'approve'
  if (r.source === 'assumption') return ok ? reviewAssumption(item, r.id, {}) : item
  if (r.kind === 'hypothesis') return ok ? acceptDraft(item, r.entity, {}) : discardDraft(item, r.entity)
  if (r.kind === 'discovery' && r.section) return ok ? acceptEntry(item, r.section, r.entity, {}) : discardEntry(item, r.section, r.entity)
  return decide(item, r.id, ok ? 'approve' : 'reject').item
}
