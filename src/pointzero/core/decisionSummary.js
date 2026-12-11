// src/pointzero/core/decisionSummary.js — the Decision page for leadership
// (mockup docs/pointzero/mockups/decide-leadership-summary.html, approved
// 2026-12-09: "build the new decision page"). What the project has compiled,
// and an honest read of the pillars, worked out by code from what the project
// holds. Nothing here is the model's words, and nothing sets a score or a
// verdict. Pure; no React.

import { pillarRows, whyNotBuild } from './decision.js'
import { sortedRegister, isPending, priorityOf, disputedIds } from './hypotheses.js'
import { accepted, labelOf } from './discovery.js'
import { answerList } from './interviewAnswers.js'

const BACKED = new Set(['validated', 'invalidated', 'client-reported', 'sourced'])
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const filled = (v) => String(v ?? '').trim().length > 0

/**
 * The rows of "What the project has compiled": each { key, label, detail,
 * tag: { tone, text } }. `files` is how many files .0 has read (from the
 * file notes, which live outside the item). Tones: 'ok' backed by people, the
 * client or a source; 'ai' drafted or estimated by the model; 'none' nothing yet.
 */
export function compiled(item, { files = 0, now = new Date() } = {}) {
  const rows = []

  const brief = filled(item?.problemStatement)
  rows.push({
    key: 'brief', label: 'Brief and files',
    detail: brief || files
      ? [brief && 'The problem in your words', files && `${plural(files, 'file')} read by .0`].filter(Boolean).join(', ')
      : 'No brief and no files yet',
    tag: brief || files ? { tone: 'ok', text: 'From you' } : { tone: 'none', text: 'None yet' },
  })

  const answers = answerList(item).filter((a) => filled(a?.answer))
  rows.push({
    key: 'interviews', label: 'User interviews',
    detail: answers.length ? `${plural(answers.length, 'answer')} recorded from interviews` : 'No interview answers recorded yet',
    tag: answers.length ? { tone: 'ok', text: 'From people' } : { tone: 'none', text: 'None yet' },
  })

  const people = [...accepted(item, 'personas'), ...accepted(item, 'journeys').filter((e) => e.kind === 'cell')]
  const peopleBacked = people.filter((e) => BACKED.has(labelOf(item, e).status)).length
  const personas = accepted(item, 'personas').length
  const cells = people.length - personas
  rows.push({
    key: 'people', label: 'Personas and journeys',
    detail: people.length
      ? `${plural(personas, 'persona')} and ${plural(cells, 'journey note')}; ${peopleBacked ? `${peopleBacked} checked` : 'none checked with users'}`
      : 'No personas or journey maps yet',
    tag: !people.length ? { tone: 'none', text: 'None yet' } : peopleBacked ? { tone: 'ok', text: `${peopleBacked} of ${people.length} checked` } : { tone: 'ai', text: 'Assumed' },
  })

  const disputed = disputedIds(item)
  const hyps = sortedRegister(item, now).filter((h) => !isPending(h))
  const checked = hyps.filter((h) => BACKED.has(h.status)).length
  const open = hyps.filter((h) => !BACKED.has(h.status))
  const high = open.filter((h) => priorityOf(h, now, disputed.has(h.id)).level === 'High').length
  rows.push({
    key: 'hypotheses', label: 'Hypotheses',
    detail: hyps.length
      ? `${hyps.length} in all: ${checked} checked, ${open.length} still assumed${high ? ` (${high} high priority)` : ''}`
      : 'No hypotheses in the register yet',
    tag: !hyps.length ? { tone: 'none', text: 'None yet' } : { tone: checked ? 'ok' : 'ai', text: `${checked} of ${hyps.length} checked` },
  })

  const pillars = pillarRows(item, now).filter((r) => r.mapped)
  const sources = pillars.reduce((n, r) => n + r.counts.discovery + r.counts.web, 0)
  const waiting = pillars.reduce((n, r) => n + r.counts.drafts, 0)
  rows.push({
    key: 'evidence', label: 'Evidence',
    detail: [sources ? `${plural(sources, 'confirmed source')}` : 'No confirmed sources', waiting && `${waiting} waiting for review`].filter(Boolean).join('. ') + '.',
    tag: sources ? { tone: 'ok', text: `${sources} confirmed` } : { tone: 'none', text: 'None yet' },
  })

  const scored = pillars.filter((r) => r.score != null)
  const backed = scored.filter((r) => r.qualifying).length
  rows.push({
    key: 'score', label: 'Score',
    detail: scored.length
      ? backed ? `${backed} of ${scored.length} pillars backed by outside evidence; the rest are the model's estimates` : `All ${plural(scored.length, 'pillar')} are the model's estimates; none is backed`
      : 'No pillar has a score yet',
    tag: !scored.length ? { tone: 'none', text: 'None yet' } : backed ? { tone: 'ok', text: `${backed} of ${scored.length} backed` } : { tone: 'ai', text: 'Estimated' },
  })
  return rows
}

/**
 * The honest read: the strongest and weakest pillar by score, what is not
 * known yet (the open high-priority hypotheses, else everything still
 * assumed), and what would change the decision (why it is not Build).
 */
export function honestRead(item, { now = new Date() } = {}) {
  const scored = pillarRows(item, now).filter((r) => r.mapped && r.score != null)
  const byScore = [...scored].sort((a, b) => b.score - a.score)
  const strongest = byScore[0] ?? null
  const weakest = byScore.length > 1 ? byScore.at(-1) : null
  const disputed = disputedIds(item)
  const open = sortedRegister(item, now).filter((h) => !isPending(h) && !BACKED.has(h.status))
  const high = open.filter((h) => priorityOf(h, now, disputed.has(h.id)).level === 'High')
  const unknown = (high.length ? high : open).slice(0, 2).map((h) => h.statement).filter(filled)
  const why = whyNotBuild(item, now)
  const change = why.map((w) => w.text).slice(0, 3)
  return {
    strongest: strongest && { name: strongest.name, score: strongest.score, backed: strongest.qualifying },
    weakest: weakest && weakest.score < strongest.score ? { name: weakest.name, score: weakest.score, backed: weakest.qualifying } : null,
    unknown, openCount: open.length, highCount: high.length, change,
    needsEvidence: why.some((w) => w.kind === 'evidence' || w.kind === 'age'),
  }
}
