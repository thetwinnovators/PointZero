// src/pointzero/core/sprintFlow.js — where a sprint is, and what to do next.
//
// Pure functions over a sprint item, so the stepper (FR-1), the per-stage
// status (PRD §6.2 run view) and the Next best action (FR-2) are derived from
// the stored state, never kept as state of their own.

import { wantsVerdict } from './intents.js'
import { STAGE_KEYS, STAGE_LABELS, pathStagesOf } from './stageMeta.js'
import { coverageSummary, outsideEvidence } from './coverage.js'
import { computeVerdict, computeCompositeScore } from './shared.js'
import { hasLiveAnswers, interviewView } from './interviewAnswers.js'
import { STAGE_HOME } from './navigation.js'

// Hypotheses & validation plan is on every project's path, an idea's too (user, 2026-12-08).
// Define comes first in every project (user, 2026-12-08): what you want to do, and your files.
// The tabs follow the discovery and ideation process (user, 2026-12-08): the brief,
// the problem right after it (user, 2026-12-09), research, ideas, hypotheses, the
// decision, the build. The framing waits for a Research answer, and Problem
// definition says so and links there. The analysis is not a tab: each stage's
// result is in the tab of its step (core/navigation.js).
export const PHASES = ['frame', 'define', 'research', 'ideate', 'validate', 'decide', 'build']
export const PHASE_LABELS = { frame: 'Define', research: 'CX research', define: 'Problem definition', ideate: 'Ideate', analyse: 'Analysis', validate: 'Hypotheses & validation plan', decide: 'Decide', build: 'Build' }

const text = (v) => typeof v === 'string' && v.trim().length > 0

export const hasOutput = (item) => STAGE_KEYS.some((k) => item?.[k] != null)
/** Answers to the discovery questions: simulated, or written down in a live interview (user, 2026-12-02). */
// A client project's discovery is its own phases: the problem it states is enough to run on (user, 2026-12-06).
export const discoveryDone = (item) => text(item?.problemDiscovery) || hasLiveAnswers(item) || (item?.projectMode === 'client_discovery' && text(item?.problemStatement))

/**
 * The verdict, computed by code from the pillars and evidence as they are now.
 * The stored verdict is a copy kept for exports and other readers; it is
 * shown only for a sprint with no scored pillars to compute from.
 */
export function itemVerdict(item, now = new Date()) {
  const composite = computeCompositeScore(item?.stage5?.pillars)
  const fresh = computeVerdict(composite != null ? { ...item, compositeScore: composite } : item, { now })
  if (fresh) return fresh
  return item?.verdict ? { verdict: item.verdict, rationale: item.verdictRationale ?? '' } : null
}

/**
 * Each of the six stages: not-started | running | done | failed | empty |
 * skipped. `running` is the stage the runner is on (from the run log),
 * `failed` is a parse problem, `empty` is a model that answered with
 * nothing (FR-17), `skipped` is a stage the project's path does not need
 * (CP-8) and that has no output.
 */
export function stageStates(item, { running = false } = {}) {
  const errors = item?.stageErrors ?? {}
  const log = Array.isArray(item?.runLogs) ? item.runLogs.at(-1) ?? '' : ''
  const current = running || item?.status === 'running' ? Number(log.match(/^Stage (\d):/)?.[1]) : NaN
  const doneInLog = /complete$/.test(log)
  const needed = pathStagesOf(item)
  return STAGE_KEYS.map((key, i) => {
    const n = i + 1
    const err = errors[key]
    let state
    if (!needed.includes(key) && item?.[key] == null) state = 'skipped'
    else if ((running || item?.status === 'running') && (n === current + (doneInLog ? 1 : 0) || (!Number.isFinite(current) && n === 1 && item?.[key] == null))) state = 'running'
    else if (err === 'empty-response' || err === 'thinking-empty') state = 'empty'
    else if (typeof err === 'string' && err && err !== 'not-run') state = 'failed'
    else if (item?.[key] != null) state = 'done'
    // A run left it empty ('not-run', or no record on an older project). A stage
    // added to the path after the run has a record with no error: not started.
    else if ((item?.status === 'complete' || item?.status === 'partial') && (err === 'not-run' || !(key in errors))) state = 'failed'
    else state = 'not-started'
    return { key, n, label: STAGE_LABELS[key], state, error: err && err !== 'not-run' ? err : null }
  })
}

/** A stage the path needs that has nothing usable yet (Retry counts these). */
export const needsWork = (s) => s.state !== 'done' && s.state !== 'skipped' && s.state !== 'running'

/** The stepper (FR-1): per phase, state 'done' | 'current' | 'attention' | 'open' | 'locked' plus a short reason. */
export function phaseStates(item, { running = false, now = new Date() } = {}) {
  const out = hasOutput(item)
  const stages = stageStates(item, { running })
  const inPath = stages.filter((s) => s.state !== 'skipped')
  const isRunning = running || item?.status === 'running'
  const verdict = itemVerdict(item, now)

  // Each stage's line says what it is waiting for, in its own terms (user, 2026-12-04: "These need to be contextual").
  const asked = interviewView(item).rows.length
  const frame = text(item?.problemStatement) ? { state: 'done', note: 'Problem stated' } : { state: 'open', note: 'Say what you want to do' }
  // Research is about its answers, never the problem statement (user, 2026-12-08: it said "Problem stated").
  const research = discoveryDone(item)
    ? { state: 'done', note: 'Discovery answered' }
    : { state: 'open', note: asked ? `${asked} ${asked === 1 ? 'question' : 'questions'} to answer` : 'Generate the discovery questions' }

  let analyse
  if (isRunning) analyse = { state: 'current', note: 'Running' }
  else if (!discoveryDone(item) && !out) analyse = { state: 'locked', note: asked ? 'Runs once Research has an answer' : 'Runs on your discovery answers' }
  else if (inPath.length && inPath.every((s) => s.state === 'done')) analyse = { state: 'done', note: `${inPath.length} of ${inPath.length} stages` }
  else if (!inPath.length) analyse = { state: 'done', note: 'No stages in your path' }
  else if (inPath.some((s) => s.state === 'failed' || s.state === 'empty')) analyse = { state: 'attention', note: `${inPath.filter((s) => s.state === 'done').length} of ${inPath.length} stages` }
  else { const d = inPath.filter((s) => s.state === 'done').length; analyse = { state: 'open', note: d ? `${d} of ${inPath.length} stages` : 'Not run yet' } }

  // Problem definition and Ideate hold the analysis's results for their step.
  const byKey = Object.fromEntries(stages.map((s) => [s.key, s]))
  const stepOf = (keys, doneNote, todo, { lock = true } = {}) => {
    const mine = keys.map((k) => byKey[k]).filter((s) => s && s.state !== 'skipped')
    if (analyse.state === 'locked') return { state: lock ? 'locked' : 'open', note: analyse.note }
    if (isRunning && mine.some((s) => s.state === 'running' || s.state === 'not-started')) return { state: 'current', note: 'Being generated' }
    if (mine.some((s) => s.state === 'failed' || s.state === 'empty')) return { state: 'attention', note: 'A stage did not finish' }
    if (mine.length && mine.every((s) => s.state === 'done')) return { state: 'done', note: doneNote }
    return { state: 'open', note: todo }
  }
  // Never locked: the framing and intent discovery can start before the answers.
  const define = stepOf(['stage1', 'stage2'], 'Problem framed', out ? 'Frame the problem' : 'Run the analysis', { lock: false })
  const concepts = Array.isArray(item?.stage3) ? item.stage3.length : 0
  const ideate = stepOf(['stage3'], `${concepts} ${concepts === 1 ? 'concept' : 'concepts'}`, 'No concepts yet')

  let decide
  // Decide opens once the questions are answered (user, 2026-12-03); Build once there is a verdict.
  if (!discoveryDone(item) && !out) decide = { state: 'locked', note: 'Scores the analysis for a verdict' }
  else if (!item?.stage5?.pillars) decide = { state: 'open', note: 'No scorecard yet (stage 5)' }
  else if (item?.disposition?.value) decide = { state: 'done', note: `Marked ${item.disposition.value}` }
  else decide = { state: 'open', note: verdict ? `Verdict: ${verdict.verdict.toLowerCase()}` : 'Review the score' }

  let build
  if (!verdict) build = { state: 'locked', note: 'Opens when Decide gives a verdict' }
  else if (text(item?.prdNotes)) build = { state: 'done', note: 'Artefacts started' }
  else build = { state: 'open', note: 'Nothing generated yet' }

  // Never locked: you can write a hypothesis down at any time.
  const hs = Array.isArray(item?.hypotheses) ? item.hypotheses : []
  const kept = hs.filter((h) => h?.review !== 'pending')
  const drafts = hs.length - kept.length
  const toCheck = kept.filter((h) => ['assumed', 'client-reported', 'sourced'].includes(h?.status)).length
  const validate = !kept.length
    ? { state: 'open', note: drafts ? `${drafts} ${drafts === 1 ? 'draft' : 'drafts'} to review` : 'No hypotheses yet' }
    : toCheck
      ? { state: 'open', note: `${toCheck} of ${kept.length} to check` }
      : { state: 'done', note: `${kept.length} checked` }

  return { frame, research, define, ideate, analyse, validate, decide, build }
}


/**
 * Next best action (FR-2), deterministic. Returns { id, label, phase, reason }.
 * Order follows the PRD: discovery, run, retry failed stages, gather evidence,
 * generate the PRD, then decide and export.
 */
export function nextBestAction(item, { running = false, now = new Date() } = {}) {
  if (running || item?.status === 'running') return { id: 'watch', label: 'Follow the analysis', phase: 'define', reason: 'The analysis is running.' }
  if (!hasOutput(item)) {
    if (!text(item?.problemStatement) && !text(item?.followUpQuestions)) return { id: 'write-problem', label: 'Say what you want to do', phase: 'frame', reason: 'Everything after this reads what you want to do.' }
    if (!text(item?.followUpQuestions)) return { id: 'generate-questions', label: 'Generate discovery questions', phase: 'research', reason: 'Discovery questions come first: they draw out what the analysis needs to know.' }
    if (!discoveryDone(item)) return { id: 'answer-questions', label: 'Answer the discovery questions', phase: 'research', reason: 'The analysis reads your answers.' }
    const n = pathStagesOf(item).length
    if (n) return { id: 'run', label: 'Run analysis', phase: 'define', reason: n === 6 ? 'Discovery is answered; the six-stage analysis is next.' : `Discovery is answered; the ${n} analysis ${n === 1 ? 'stage' : 'stages'} your path needs are next.` }
  }
  const stages = stageStates(item)
  const inPath = stages.filter((s) => s.state !== 'skipped')
  const broken = stages.filter(needsWork)
  // Stages added to the path after a run have not run yet: Run, not Retry (CP-14).
  if (broken.length && broken.every((s) => s.state === 'not-started' && !s.error)) {
    return { id: 'retry-failed', label: broken.length === 1 ? `Run ${broken[0].label}` : 'Run the new stages', phase: STAGE_HOME[broken[0].key][0], reason: `${broken.length} of ${inPath.length} stages on your path have not run yet.` }
  }
  if (broken.length) return { id: 'retry-failed', label: broken.length === 1 ? `Retry ${broken[0].label}` : 'Retry failed stages', phase: STAGE_HOME[broken[0].key][0], reason: `${broken.length} of ${inPath.length} stages produced nothing usable.` }

  // A path with no verdict (Solve a problem, user 2026-12-06) goes from the analysis to the PRD.
  if (!wantsVerdict(item)) {
    if (!text(item?.prdNotes)) return { id: 'generate-prd', label: 'Generate PRD', phase: 'build', reason: 'Your path ends in a solution plan; the PRD is next.' }
    return { id: 'export', label: 'Export the report', phase: 'build', reason: 'Everything is in place.' }
  }
  const verdict = itemVerdict(item, now)
  const cov = coverageSummary(item, { now })
  if (verdict && verdict.verdict !== 'BUILD' && verdict.verdict !== 'DROP' && cov && cov.evidence.fraction < 0.6) {
    return { id: 'gather-evidence', label: 'Gather evidence', phase: 'decide', reason: `${outsideEvidence(cov.evidence.backed, cov.evidence.total)}. Build needs it on at least ${Math.ceil(0.6 * cov.evidence.total)} of the ${cov.evidence.total} pillars.` }
  }
  if (verdict && (verdict.verdict === 'BUILD' || verdict.verdict === 'VALIDATE') && !text(item?.prdNotes)) {
    return { id: 'generate-prd', label: 'Generate PRD', phase: 'build', reason: `The verdict is ${verdict.verdict.toLowerCase()}; a PRD turns it into a plan.` }
  }
  if (!item?.disposition?.value) return { id: 'set-disposition', label: 'Record your decision', phase: 'decide', reason: 'Mark the project validated, parked or dropped.' }
  return { id: 'export', label: 'Export the report', phase: 'build', reason: 'Everything is in place.' }
}
