// src/pointzero/core/copilot/doitPath.js — the path Do it for me proposes
// (One Start, Curated Path update CP-15; phase P5). Pure.
//
// Do it for me starts an idea project. Its path comes from the same rules as
// the start screen (questionnaire.js recommend), with the competitive scan
// added when the goal is to compare competitors; the path builder adds what
// the outputs need, orders the steps and estimates them. Copilot does not
// choose it. Approving the path is a gate in the plan ("Approve the path"):
// nothing is created, and nothing runs, until you approve it.

import { recommend } from '../questionnaire.js'
import { buildPath, estimateText } from '../pathBuilder.js'
import { STAGE_LABELS } from '../stageMeta.js'

const GOAL_ADDS = { 'Compare competitors': ['competitive'] }

/** The outcomes .0 proposes for a request: the start screen's for an idea, plus what the goal adds. */
export function proposedOutputs(known = {}) {
  const outputs = [...recommend({ projectType: { value: 'idea', by: 'you' } }).outputs]
  for (const k of GOAL_ADDS[known.goal?.value] ?? []) if (!outputs.includes(k)) outputs.push(k)
  return outputs
}

/**
 * The proposed path: { outputs, steps, stages, verdict, totals, text }.
 * `chosen`: the outcomes you picked when .0 asked (user, 2026-12-18: "ask if you
 * would like to add or remove an outcome"); without it, .0's proposal.
 */
export function pathForDoit(known = {}, chosen = null) {
  const outputs = Array.isArray(chosen) && chosen.length ? [...chosen] : proposedOutputs(known)
  const path = buildPath(outputs)
  return {
    outputs,
    steps: path.steps.map((s) => ({ key: s.key, name: s.name, minutes: s.minutes, autoAdded: !!s.autoAdded })),
    stages: [...path.stages],
    verdict: !!path.verdict,
    totals: path.totals,
    text: `${path.totals.steps} ${path.totals.steps === 1 ? 'step' : 'steps'}, ${estimateText(path.totals)}${path.verdict ? ', ending in a verdict computed by PointZero' : ''}.`,
  }
}

/** "Run the analysis (4 stages)" and what it does, for the plan and its gate. */
export function analysisLabel(path) {
  const n = path?.stages?.length ?? 6
  const names = (path?.stages ?? []).map((k) => STAGE_LABELS[k]).filter(Boolean)
  return {
    label: `Run the analysis (${n} ${n === 1 ? 'stage' : 'stages'})`,
    does: `Runs the ${n === 1 ? 'stage' : `${n} stages`} your path needs${names.length ? ` (${names.join(', ')})` : ''} and waits for ${n === 1 ? 'it' : 'them'}; a failed stage can be retried.`,
    n,
  }
}
