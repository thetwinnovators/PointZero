// src/pointzero/core/journeys.js — journey maps and the pain point map
// (Client Discovery update §3.4, CD-8; D4 answers 2026-12-02). Pure.
//
// A journey belongs to one persona: its stages are the columns, the lanes
// (actions, thoughts, emotions, touchpoints, pain points, opportunities) the
// rows, and every cell carries its own label. The emotion line and the pain
// point map are computed by code from ACCEPTED cells only: a model draft
// counts for nothing until you accept it. Pain severity is set by you; a pain
// point without one is counted as not rated, never guessed.

import { isPending } from './hypotheses.js'
import { entries, LANES, EMOTIONS, SEVERITIES, accepted, customLaneKey } from './discovery.js'

const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 }

/** A persona's journey: its stages in order, and per lane the cells of each stage. `all` includes drafts. */
export function journeyFor(item, personaId, { all = true } = {}) {
  const list = entries(item, 'journeys')
  const keep = (e) => all || !isPending(e)
  const stages = list.filter((e) => e.kind === 'stage' && e.personaId === personaId && keep(e))
  const ids = new Set(stages.map((s) => s.id))
  const cells = list.filter((e) => e.kind === 'cell' && ids.has(e.stageId) && keep(e))
  // The standard lanes, then the ones you added to this persona's journey (user, 2026-12-06).
  const custom = list.filter((e) => e.kind === 'lane' && e.personaId === personaId)
    .map((e) => ({ key: customLaneKey(e.text), label: e.text, ask: e.ask || 'A lane you added.', type: 'user', entryId: e.id }))
  const lanes = [...LANES, ...custom]
  const grid = lanes.map((lane) => ({ lane, cells: stages.map((s) => cells.filter((c) => c.stageId === s.id && c.lane === lane.key)) }))
  return { stages, cells, grid, lanes: custom }
}

/** The personas that have at least one stage. */
export const personasWithJourney = (item) => entries(item, 'personas').filter((p) => entries(item, 'journeys').some((e) => e.kind === 'stage' && e.personaId === p.id))

/**
 * The emotion line: one point per accepted stage, from its first accepted
 * emotions cell that has a rating. `score` is 1–5 or null (no rating yet);
 * `words` is what the cell says, so the line is never colour or shape alone.
 */
export function emotionCurve(item, personaId) {
  const { stages, cells } = journeyFor(item, personaId, { all: false })
  return stages.map((s) => {
    const c = cells.find((x) => x.stageId === s.id && x.lane === 'emotions' && EMOTIONS.some((o) => o.value === x.emotion))
    const any = c ?? cells.find((x) => x.stageId === s.id && x.lane === 'emotions')
    return { stageId: s.id, stage: s.text, score: c ? Number(c.emotion) : null, words: any?.text ?? '', feeling: c ? EMOTIONS.find((o) => o.value === c.emotion).label : null }
  })
}

/**
 * The pain point map for one persona: per accepted stage, its accepted pain
 * points, worst first, with the worst severity you set. Counts by severity
 * across the journey, and how many are not rated yet.
 */
export function painMap(item, personaId) {
  const { stages, cells } = journeyFor(item, personaId, { all: false })
  const rank = (c) => SEV_RANK[c.severity] ?? 9
  const columns = stages.map((s) => {
    const pains = cells.filter((c) => c.stageId === s.id && c.lane === 'pain').sort((a, b) => rank(a) - rank(b))
    return { stageId: s.id, stage: s.text, pains, worst: pains.find((p) => p.severity)?.severity ?? null }
  })
  const all = columns.flatMap((c) => c.pains)
  const counts = Object.fromEntries(SEVERITIES.map((o) => [o.value, all.filter((p) => p.severity === o.value).length]))
  return { columns, total: all.length, unrated: all.filter((p) => !p.severity).length, counts, hottest: columns.filter((c) => c.worst).sort((a, b) => SEV_RANK[a.worst] - SEV_RANK[b.worst])[0] ?? null }
}

/** What phase 4 holds, computed by code, for the stepper and Copilot. */
export function researchSummary(item) {
  const j = accepted(item, 'journeys')
  const pains = j.filter((e) => e.kind === 'cell' && e.lane === 'pain')
  const findings = accepted(item, 'heuristics')
  return {
    stages: j.filter((e) => e.kind === 'stage').length,
    cells: j.filter((e) => e.kind === 'cell').length,
    pains: pains.length,
    unratedPains: pains.filter((p) => !p.severity).length,
    findings: findings.length,
    unratedFindings: findings.filter((f) => !f.severity).length,
    questions: accepted(item, 'questions').length,
    journeys: personasWithJourney(item).length,
  }
}
