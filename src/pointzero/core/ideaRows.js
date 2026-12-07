// src/pointzero/core/ideaRows.js — what the Projects list shows for each sprint,
// and its filters (PRD §6.2). Pure; the views only render these rows.

import { computeCompositeScore, computeVerdict } from './shared.js'
import { coverageSummary, PILLAR_NAMES, toScore } from './coverage.js'
import { isClientProject, projectTitle, trackerSummary } from './clientDiscovery.js'
import { readiness } from './hypotheses.js'
import { projectName } from './projectName.js'

/** Statuses that count as "in progress" on the home page pill. */
export const IN_PROGRESS = ['draft', 'running', 'partial', 'failed']

/** The score and verdict, from the pillars as they are now. */
function scored(item, now) {
  const pillars = item?.stage5?.pillars
  // The score is recomputed from the pillars in code; a stored number is the
  // fallback for sprints that kept no pillars.
  const stored = Number(item?.compositeScore)
  const score = computeCompositeScore(pillars) ?? (item?.compositeScore != null && Number.isFinite(stored) ? stored : null)
  // Computed by code from the pillars as they are now; the stored copy only
  // for a sprint with nothing to compute from.
  const verdict = computeVerdict({ ...item, compositeScore: score }, { now })
    ?? (item?.verdict ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' } : null)
  return { pillars, score, verdict }
}

export function ideaRow(item, now = new Date()) {
  // A client project shows how much is known (CD-3), and its verdict score
  // once its scorecard has one (user, 2026-12-07).
  if (isClientProject(item)) {
    const { score, verdict } = scored(item, now)
    return {
      id: item.id, item, client: true,
      title: projectTitle(item) || 'Client project',
      summary: '',
      status: item.status ?? 'draft',
      disposition: null, source: 'user', score, verdict, coverage: null,
      pillarScores: Object.fromEntries(PILLAR_NAMES.map((p) => [p, null])),
      known: trackerSummary(item).completeness,
      readiness: readiness(item, now),
      updatedAt: item.updatedAt ?? item.createdAt ?? null,
    }
  }
  const { pillars, score, verdict } = scored(item, now)
  const pillarScores = Object.fromEntries(PILLAR_NAMES.map((p) => {
    const s = toScore(pillars?.[p]?.score)
    return [p, Number.isFinite(s) ? s : null]
  }))
  return {
    id: item.id,
    item,
    title: projectName(item),
    summary: item.shortSummary ?? '',
    status: item.status ?? 'draft',
    // The decision after the verdict (schema 5); older sprints kept it in the status.
    disposition: item.disposition?.value ?? (['validated', 'parked', 'dropped'].includes(item.status) ? item.status : null),
    source: item.source === 'idea_scout' ? 'scout' : 'user',
    score,
    verdict,
    coverage: coverageSummary(item, { now }),
    pillarScores,
    updatedAt: item.updatedAt ?? item.createdAt ?? null,
  }
}

/** Filter and search. `status` 'in-progress' means any of IN_PROGRESS. */
export function filterRows(rows, { query = '', status = 'all', verdict = 'all', source = 'all', decision = 'all' } = {}) {
  const q = query.trim().toLowerCase()
  return rows.filter((r) =>
    (!q || r.title.toLowerCase().includes(q))
    && (status === 'all' || (status === 'in-progress' ? IN_PROGRESS.includes(r.status) : r.status === status))
    && (verdict === 'all' || (verdict === 'none' ? !r.verdict : r.verdict?.verdict === verdict))
    && (source === 'all' || r.source === source)
    && (decision === 'all' || (decision === 'none' ? !r.disposition : r.disposition === decision)))
}

const SORTS = {
  updated: (r) => new Date(r.updatedAt ?? 0).getTime(),
  score: (r) => r.score ?? -1,
  title: (r) => r.title.toLowerCase(),
  ...Object.fromEntries(PILLAR_NAMES.map((p) => [p, (r) => r.pillarScores[p] ?? -1])),
}

export function sortRows(rows, key = 'updated', dir = 'desc') {
  const get = SORTS[key] ?? SORTS.updated
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b)
    const c = typeof x === 'string' ? x.localeCompare(y) : x - y
    return dir === 'asc' ? c : -c
  })
}
