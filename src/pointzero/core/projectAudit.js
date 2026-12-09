// src/pointzero/core/projectAudit.js — the Project audit (user, 2026-12-04):
// one timeline of what happened on a project. What Agent .0 did, what you
// did, what PointZero worked out, who decided or validated what and when, and
// the comments made.
//
// Built by code from what the project already records (provenance, the
// verdict history, your decision, sources confirmed, reviews, hypotheses,
// discovery entries, research runs) and from Agent .0's append-only audit log
// on the server, where comments are kept too. Nothing is inferred: an event
// without a recorded time is left out. Pure.

import { commentEvents } from './comments.js'
import { COPILOT_FIELDS } from './copilot/actions.js'
import { STAGE_LABELS } from './stageMeta.js'
import { STATUS as HYP_STATUS } from './hypotheses.js'
import { canonicalPillar } from './pillars.js'
import { INTAKE_FIELDS } from './clientDiscovery.js'

export const ACTORS = { agent: 'Agent .0', you: 'You', system: 'PointZero', team: 'Teammate' }

/** Filters, in the order the tab shows them. */
export const AUDIT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'decisions', label: 'Decisions and validations' },
  { id: 'agent', label: 'Agent .0' },
  { id: 'you', label: 'You' },
  // The simulated team's activity (user, 2026-12-04).
  { id: 'team', label: 'Teammates' },
  { id: 'system', label: 'PointZero' },
  { id: 'comments', label: 'Comments' },
]

const FIELD_LABEL = { ...COPILOT_FIELDS, ...STAGE_LABELS }
const DISCOVERY = {
  businessModel: 'Business model', operationsMap: 'Operations map', stakeholders: 'Stakeholders', intents: 'Intents',
  valueProposition: 'Value proposition', personas: 'Personas', journeys: 'Journey maps', uxFindings: 'Usability findings',
}
const DISPOSITION = { validated: 'Go ahead', parked: 'Park it', dropped: 'Drop it' }
const INTAKE_LABEL = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, f.label]))

const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v))
const clip = (s, n = 160) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }
const who = (by) => (by === 'you' ? 'you' : by === 'PointZero' || by === 'model' || by === 'ai' || by === 'agent' ? 'agent' : 'system')

/** Agent .0 log outcomes made by the person (the rest are Agent .0's own). */
const PERSON_OUTCOMES = new Set(['applied', 'discarded', 'undone', 'approved', 'skipped', 'cancelled', 'stop', 'resumed', 'answered', 'allowed-once', 'declined', 'edited', 'replaced', 'rejected', 'flagged', 'signed-off', 'reopened', 'helpful', 'not-helpful', 'mismatch', 'uploaded', 'deleted', 'permission', 'clear'])
const DECIDING_OUTCOMES = new Set(['applied', 'approved', 'rejected', 'signed-off', 'replaced', 'edited'])
const OUTCOME_TEXT = {
  proposed: 'proposed', applied: 'applied', discarded: 'discarded', undone: 'undid', refused: 'refused', failed: 'failed',
  requested: 'requested', answered: 'answered', cancelled: 'cancelled', approved: 'approved', skipped: 'skipped', done: 'finished',
  paused: 'paused', stop: 'stopped', resumed: 'resumed', completed: 'completed', stopped: 'stopped', waiting: 'is waiting on',
  queued: 'queued', provisional: 'marked provisional', uploaded: 'uploaded', permission: 'changed permission on', deleted: 'deleted',
  read: 'read', 'allowed-once': 'allowed once', declined: 'declined', edited: 'edited', replaced: 'replaced', rejected: 'rejected',
  flagged: 'flagged', stale: 'marked stale', 'signed-off': 'signed off', reopened: 'reopened', helpful: 'rated helpful',
  'not-helpful': 'rated not helpful', mismatch: 'said does not match', started: 'started', 'missing-anchor': 'could not find', clear: 'cleared',
}
/** "doit.run-analysis" → "Do it for me, run analysis"; "createSprint" → "create project". */
function actionText(a) {
  let s = String(a ?? '')
  const doit = /^doit[._-]?/i.test(s)
  s = s.replace(/^doit[._-]?/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ').toLowerCase().replace(/\bsprints?\b/g, 'project').trim()
  if (doit) return s && s !== 'control' ? `Do it for me, ${s}` : 'Do it for me'
  return s
}
/** Internal bookkeeping in the log, not activity on the project. */
const NOT_ACTIVITY = new Set(['missing-anchor'])

/**
 * Every event, newest first.
 * @param item  the project
 * @param log   Agent .0's audit entries for it: [{ id, at, action, outcome, args, detail }]
 * @returns Array<{ id, at, actor: 'agent'|'you'|'system', kind: 'event'|'decision'|'validation'|'comment', title, body, where }>
 */
export function projectAudit(item, log = []) {
  const out = []
  const add = (e) => { if (isTime(e.at)) out.push({ kind: 'event', body: '', where: '', ...e, id: e.id ?? `${e.at}|${out.length}` }) }
  if (!item) return out

  add({ at: item.createdAt, actor: 'you', title: 'Project created', body: clip(item.title, 120) })

  // Who wrote each content field (provenance.js).
  for (const [key, p] of Object.entries(item.provenance ?? {})) {
    const label = FIELD_LABEL[key] ?? key
    if (p?.by === 'ai' || p?.by === 'ai-edited') add({ at: p.at, actor: 'agent', title: `Wrote ${label}`, body: p.model ? `Model: ${p.model}` : '', where: label })
    if (p?.by === 'you') add({ at: p.at, actor: 'you', title: `Wrote ${label}`, where: label })
    if (p?.by === 'ai-edited') add({ at: p.editedAt, actor: 'you', title: `Edited ${label}`, body: 'Changed what Agent .0 wrote.', where: label })
  }

  // The verdict: PointZero's own computation.
  for (const h of Array.isArray(item.verdictHistory) ? item.verdictHistory : []) {
    add({ at: h.at, actor: 'system', kind: 'decision', title: 'Verdict changed', body: clip(h.note, 240), where: 'Decide' })
  }
  const d = item.disposition
  if (d?.value) add({ at: d.decidedAt, actor: 'you', kind: 'decision', title: `Decided: ${DISPOSITION[d.value] ?? d.value}`, body: clip(d.reason), where: 'Decide' })
  const path = item.pathPlan
  if (path?.approvedAt) add({ at: path.approvedAt, actor: path.approvedBy === 'copilot' ? 'agent' : 'you', kind: 'decision', title: 'Approved the path', body: `${(path.steps ?? []).filter((s) => !s.skip).length} outputs`, where: 'Outputs' })

  // Evidence on the pillars.
  for (const [name, p] of Object.entries(item.stage5?.pillars ?? {})) {
    const pillar = canonicalPillar(name) ?? name
    for (const e of Array.isArray(p?.evidence) ? p.evidence : []) {
      const what = clip(e.claim, 140) + (e.domain ? ` (${e.domain})` : '')
      if (e.confirmedAt) add({ at: e.confirmedAt, actor: 'you', kind: 'validation', title: 'Confirmed a source', body: what, where: `Decide · ${pillar}` })
      if (e.rejectedAt) add({ at: e.rejectedAt, actor: 'you', kind: 'validation', title: 'Rejected a source', body: what, where: `Decide · ${pillar}` })
      if (e.source === 'user_discovery') add({ at: e.addedAt, actor: 'you', title: 'Added evidence', body: clip(e.claim, 140), where: `Decide · ${pillar}` })
    }
  }
  for (const r of Array.isArray(item.researchRuns) ? item.researchRuns : []) {
    const claims = (r.pillars ?? []).reduce((n, p) => n + (p.claims ?? 0), 0)
    add({ at: r.startedAt, actor: 'agent', title: 'Searched the web', body: `${(r.pillars ?? []).map((p) => p.pillar).join(', ')}: ${r.status}${r.finishedAt ? `, ${claims} sourced ${claims === 1 ? 'claim' : 'claims'} drafted` : ''}`, where: 'Decide · Web research' })
  }

  // Assumptions Agent .0 made, and your review of them.
  for (const a of Array.isArray(item.copilotAssumptions) ? item.copilotAssumptions : []) {
    add({ at: a.at ?? a.createdAt, actor: a.origin === 'skipped' ? 'you' : 'agent', title: a.origin === 'skipped' ? 'Skipped a question' : 'Made an assumption', body: clip(a.text), where: 'Decide · Assumptions' })
    if (a.reviewedAt) add({ at: a.reviewedAt, actor: 'you', kind: 'validation', title: 'Reviewed an assumption', body: clip(a.text), where: 'Decide · Assumptions' })
  }

  // The review queue.
  for (const r of Array.isArray(item.reviewItems) ? item.reviewItems : []) {
    for (const h of Array.isArray(r.history) ? r.history : []) {
      add({ at: h.at, actor: who(h.by), kind: ['approved', 'rejected', 'edited', 'replaced'].includes(h.to) ? 'validation' : 'event', title: `Review: ${h.to ?? 'updated'}`, body: clip(r.title, 140) + (h.note ? `. ${clip(h.note, 120)}` : ''), where: 'Review' })
    }
  }
  if (item.reviewSignoff?.at) add({ at: item.reviewSignoff.at, actor: 'you', kind: 'validation', title: 'Signed off the review', where: 'Review' })

  // Hypotheses and discovery entries carry their own history.
  for (const h of Array.isArray(item.hypotheses) ? item.hypotheses : []) {
    for (const x of Array.isArray(h.history) ? h.history : []) {
      const status = x.change === 'status' ? HYP_STATUS[x.to]?.label ?? x.to : null
      add({
        at: x.at, actor: who(x.by),
        kind: status ? (HYP_STATUS[x.to]?.resolved ? 'validation' : 'decision') : 'event',
        title: status ? `Hypothesis marked ${status}` : `Hypothesis ${x.change}`,
        body: clip(h.statement, 140) + (x.note ? `. ${clip(x.note, 120)}` : ''), where: 'Hypotheses',
      })
    }
  }
  for (const [key, label] of Object.entries(DISCOVERY)) {
    for (const e of Array.isArray(item[key]) ? item[key] : []) {
      for (const x of Array.isArray(e.history) ? e.history : []) {
        const marked = x.change === 'status' ? HYP_STATUS[x.to]?.label ?? x.to : null
        const validation = String(x.change).startsWith('accepted') || HYP_STATUS[x.to]?.resolved
        add({ at: x.at, actor: who(x.by), kind: validation ? 'validation' : 'event', title: marked ? `${label}: marked ${marked}` : `${label}: ${x.change}`, body: clip(e.text ?? e.name ?? e.statement ?? e.title, 140), where: label })
      }
    }
  }

  // Client research and guesses in Define.
  const cr = item.clientResearch
  if (cr?.ranAt) add({ at: cr.ranAt, actor: 'agent', title: 'Researched the client', body: `${cr.results?.length ?? 0} pages read, ${cr.suggestions?.length ?? 0} facts suggested`, where: 'Define' })
  for (const s of cr?.suggestions ?? []) if (s.usedAt) add({ at: s.usedAt, actor: 'you', kind: 'validation', title: `Used a researched fact: ${INTAKE_LABEL[s.field] ?? s.field}`, body: clip(s.value, 140), where: 'Define' })
  for (const [key, k] of Object.entries(item.knownUnknown ?? {})) {
    if (k?.by === 'model') add({ at: k.at, actor: 'agent', title: `Guessed ${INTAKE_LABEL[key] ?? key}`, body: 'Marked AI assumed until you check it.', where: 'Define' })
  }

  // Comments, replies and resolves (core/comments.js; user, 2026-12-09).
  for (const e of commentEvents(item)) add(e)

  // Agent .0's audit log (server): its actions, your answers to them, and comments.
  for (const l of Array.isArray(log) ? log : []) {
    if (l.action === 'comment') {
      add({ id: `log${l.id}`, at: l.at, actor: 'you', kind: 'comment', title: 'Comment', body: String(l.detail ?? ''), where: l.args?.where ?? '' })
      continue
    }
    if (NOT_ACTIVITY.has(l.outcome)) continue
    const mine = PERSON_OUTCOMES.has(l.outcome)
    add({
      id: `log${l.id}`, at: l.at, actor: mine ? 'you' : 'agent',
      kind: mine && DECIDING_OUTCOMES.has(l.outcome) ? 'decision' : 'event',
      title: `${mine ? 'You' : 'Agent .0'} ${OUTCOME_TEXT[l.outcome] ?? l.outcome}: ${actionText(l.action)}`,
      body: clip(l.detail, 200), where: 'Agent .0',
    })
  }

  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** The events a filter keeps. */
export function filterAudit(events, filter) {
  switch (filter) {
    case 'decisions': return events.filter((e) => e.kind === 'decision' || e.kind === 'validation')
    case 'agent': case 'you': case 'system': case 'team': return events.filter((e) => e.actor === filter && e.kind !== 'comment')
    case 'comments': return events.filter((e) => e.kind === 'comment')
    default: return events
  }
}

/** Events grouped by local day, newest day first: [{ day: 'YYYY-MM-DD', events }]. */
export function byDay(events) {
  const groups = []
  for (const e of events) {
    const d = new Date(e.at)
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const g = groups.at(-1)
    if (g?.day === day) g.events.push(e)
    else groups.push({ day, events: [e] })
  }
  return groups
}
