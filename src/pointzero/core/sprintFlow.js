// src/pointzero/core/sprintFlow.js — where a sprint is, and what to do next.
//
// Pure functions over a sprint item, so the stepper (FR-1), the per-stage
// status (PRD §6.2 run view) and the Next best action (FR-2) are derived from
// the stored state, never kept as state of their own.

import { STAGE_KEYS, STAGE_LABELS } from './stageMeta.js'
import { coverageSummary } from './coverage.js'
import { computeVerdict, computeCompositeScore } from './shared.js'
import { hasLiveAnswers } from './interviewAnswers.js'

export const PHASES = ['define', 'analyse', 'decide', 'build']
export const PHASE_LABELS = { define: 'Define', analyse: 'Analyse', decide: 'Decide', build: 'Build' }

const text = (v) => typeof v === 'string' && v.trim().length > 0

export const hasOutput = (item) => STAGE_KEYS.some((k) => item?.[k] != null)
/** Answers to the discovery questions: simulated, or written down in a live interview (user, 2026-12-02). */
export const discoveryDone = (item) => text(item?.problemDiscovery) || hasLiveAnswers(item)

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
 * Each of the six stages: not-started | running | done | failed | empty.
 * `running` is the stage the runner is on (from the run log), `failed` is a
 * parse problem, `empty` is a model that answered with nothing (FR-17).
 */
export function stageStates(item, { running = false } = {}) {
  const errors = item?.stageErrors ?? {}
  const log = Array.isArray(item?.runLogs) ? item.runLogs.at(-1) ?? '' : ''
  const current = running || item?.status === 'running' ? Number(log.match(/^Stage (\d):/)?.[1]) : NaN
  const doneInLog = /complete$/.test(log)
  return STAGE_KEYS.map((key, i) => {
    const n = i + 1
    const err = errors[key]
    let state
    if ((running || item?.status === 'running') && (n === current + (doneInLog ? 1 : 0) || (!Number.isFinite(current) && n === 1 && item?.[key] == null))) state = 'running'
    else if (err === 'empty-response' || err === 'thinking-empty') state = 'empty'
    else if (typeof err === 'string' && err && err !== 'not-run') state = 'failed'
    else if (item?.[key] != null) state = 'done'
    else if (item?.status === 'complete' || item?.status === 'partial') state = 'failed'
    else state = 'not-started'
    return { key, n, label: STAGE_LABELS[key], state, error: err && err !== 'not-run' ? err : null }
  })
}

/** The stepper (FR-1): per phase, state 'done' | 'current' | 'attention' | 'open' | 'locked' plus a short reason. */
export function phaseStates(item, { running = false, now = new Date() } = {}) {
  const out = hasOutput(item)
  const stages = stageStates(item, { running })
  const isRunning = running || item?.status === 'running'
  const verdict = itemVerdict(item, now)

  const define = discoveryDone(item) || out
    ? { state: 'done', note: discoveryDone(item) ? 'Discovery answered' : 'Problem stated' }
    : { state: 'open', note: text(item?.followUpQuestions) ? 'Answer the discovery questions' : 'Start with discovery questions' }

  let analyse
  if (isRunning) analyse = { state: 'current', note: 'Running' }
  else if (!discoveryDone(item) && !out) analyse = { state: 'locked', note: 'Answer the discovery questions first' }
  else if (stages.every((s) => s.state === 'done')) analyse = { state: 'done', note: '6 of 6 stages' }
  else if (stages.some((s) => s.state === 'failed' || s.state === 'empty')) analyse = { state: 'attention', note: `${stages.filter((s) => s.state === 'done').length} of 6 stages` }
  else analyse = { state: 'open', note: 'Not run yet' }

  let decide
  if (!item?.stage5?.pillars) decide = { state: 'locked', note: 'Needs the scorecard (stage 5)' }
  else if (item?.disposition?.value) decide = { state: 'done', note: `Marked ${item.disposition.value}` }
  else decide = { state: 'open', note: verdict ? `Verdict: ${verdict.verdict.toLowerCase()}` : 'Review the score' }

  let build
  if (!verdict) build = { state: 'locked', note: 'Needs a verdict' }
  else if (text(item?.prdNotes) || item?.buildKit) build = { state: 'done', note: 'Artefacts started' }
  else build = { state: 'open', note: 'Nothing generated yet' }

  return { define, analyse, decide, build }
}


/**
 * Next best action (FR-2), deterministic. Returns { id, label, phase, reason }.
 * Order follows the PRD: discovery, run, retry failed stages, gather evidence,
 * generate the PRD, then decide and export.
 */
export function nextBestAction(item, { running = false, now = new Date() } = {}) {
  if (running || item?.status === 'running') return { id: 'watch', label: 'Follow the analysis', phase: 'analyse', reason: 'The analysis is running.' }
  if (!hasOutput(item)) {
    if (!text(item?.followUpQuestions)) return { id: 'generate-questions', label: 'Generate discovery questions', phase: 'define', reason: 'Discovery questions come first: they draw out what the analysis needs to know.' }
    if (!discoveryDone(item)) return { id: 'answer-questions', label: 'Answer the discovery questions', phase: 'define', reason: 'The analysis reads your answers.' }
    return { id: 'run', label: 'Run analysis', phase: 'analyse', reason: 'Discovery is answered; the six-stage analysis is next.' }
  }
  const stages = stageStates(item)
  const broken = stages.filter((s) => s.state === 'failed' || s.state === 'empty' || s.state === 'not-started')
  if (broken.length) return { id: 'retry-failed', label: broken.length === 1 ? `Retry ${broken[0].label}` : 'Retry failed stages', phase: 'analyse', reason: `${broken.length} of 6 stages produced nothing usable.` }

  const verdict = itemVerdict(item, now)
  const cov = coverageSummary(item, { now })
  if (verdict && verdict.verdict !== 'BUILD' && verdict.verdict !== 'DROP' && cov && cov.evidence.fraction < 0.6) {
    return { id: 'gather-evidence', label: 'Gather evidence', phase: 'decide', reason: `${cov.evidence.backed} of ${cov.evidence.total} pillars have evidence that is not the model's own; BUILD needs 60%.` }
  }
  if (verdict && (verdict.verdict === 'BUILD' || verdict.verdict === 'VALIDATE') && !text(item?.prdNotes)) {
    return { id: 'generate-prd', label: 'Generate PRD', phase: 'build', reason: `The verdict is ${verdict.verdict.toLowerCase()}; a PRD turns it into a plan.` }
  }
  if (!item?.disposition?.value) return { id: 'set-disposition', label: 'Record your decision', phase: 'decide', reason: 'Mark the project validated, parked or dropped.' }
  return { id: 'export', label: 'Export the report', phase: 'build', reason: 'Everything is in place.' }
}
