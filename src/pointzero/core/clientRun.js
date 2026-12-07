// src/pointzero/core/clientRun.js — one process for a client project's outputs
// (user, 2026-12-07: "it should be embedded in the project from the beginning
// rather than having the user HIT START... the user will have an expectation
// to get them all from one process").
//
// The steps run in the order the work depends on: the business, intents and
// value, personas, hypotheses, then a journey per persona, the heuristic
// review and the research questions. Each later step reads the earlier drafts
// as well as what you accepted, so nothing waits for review; every draft still
// lands in Review, labelled. A step whose input only you can give (the
// heuristic review needs the interface described) is not run: it is listed
// with what it needs, and the rest go on (curated path decision 4: warn and
// ask, never block).

import { entries } from './discovery.js'
import { register } from './hypotheses.js'

/** The steps, in order: the section drafted and the path outputs it makes. */
export const RUN_STEPS = [
  { section: 'canvas', outputs: ['businessModel'], label: 'Business model' },
  { section: 'operations', outputs: ['operations'], label: 'Operations map' },
  { section: 'stakeholders', outputs: ['stakeholders'], label: 'Stakeholder map' },
  { section: 'intents', outputs: ['intents'], label: 'Intents' },
  { section: 'valueProp', outputs: ['valueProp'], label: 'Value proposition' },
  { section: 'personas', outputs: ['personas', 'empathyMap'], label: 'Personas' },
  { section: 'hypotheses', outputs: ['register'], label: 'Hypotheses' },
  { section: 'journeys', outputs: ['journey'], label: 'Journey maps' },
  { section: 'heuristics', outputs: ['usability'], label: 'Usability review' },
  { section: 'questions', outputs: ['researchPlan'], label: 'Research questions' },
]

/** Journeys drafted in one run, at most. */
export const MAX_JOURNEYS = 3

const pathKeys = (item) => (Array.isArray(item?.pathPlan?.steps) ? new Set(item.pathPlan.steps.map((s) => s?.key).filter(Boolean)) : null)
const has = (item, section) => (section === 'hypotheses' ? register(item).length > 0 : entries(item, section).length > 0)

/**
 * What a run will do for this project now: `todo` (steps to draft, with the
 * personas for journeys) and `needs` (steps waiting on something from you).
 * Only outputs on the path, and only those with nothing in them yet, so a
 * second run fills gaps instead of doubling what is there.
 */
export function runPlan(item) {
  const path = pathKeys(item)
  const todo = []
  const needs = []
  for (const step of RUN_STEPS) {
    if (path && !step.outputs.some((o) => path.has(o))) continue
    if (step.section === 'journeys') continue // decided once personas exist, during the run
    if (has(item, step.section)) continue
    if (step.section === 'heuristics' && !String(item?.uxSource?.text ?? '').trim()) {
      needs.push({ ...step, need: 'Describe the interface in CX and UX research, under Heuristic review, or add screenshots there.' })
      continue
    }
    todo.push(step)
  }
  const journeys = RUN_STEPS.find((s) => s.section === 'journeys')
  if (!path || journeys.outputs.some((o) => path.has(o))) {
    const at = todo.findIndex((s) => s.section === 'heuristics' || s.section === 'questions')
    todo.splice(at < 0 ? todo.length : at, 0, journeys)
  }
  return { todo, needs }
}

/** The personas a run drafts journeys for: drafts count, those with a journey already do not. */
export function journeyPersonas(item) {
  const mapped = new Set(entries(item, 'journeys').map((e) => e.personaId))
  return entries(item, 'personas').filter((p) => !mapped.has(p.id)).slice(0, MAX_JOURNEYS)
}

/** A project that has never been drafted: the run starts on its own when it opens. */
export function shouldAutoRun(item) {
  if (item?.clientRun?.startedAt) return false
  if (!String(item?.problemStatement || item?.clientProfile?.problemYours || '').trim()) return false
  return !RUN_STEPS.some((s) => s.section !== 'journeys' && has(item, s.section))
}
