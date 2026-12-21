// src/pointzero/core/copilot/doitContinue.js — Do it for me on an open
// project: "do it for me", "take over", "finish this project". Pure.
//
// The plan is the continue-project task's steps (doit.pz.json) less what the
// project already holds, worked out by code from the project as it is now:
// its saved path (pathPlan, or the derived one for an older project), the
// stages that path needs (pathStagesOf) and where each stands (stageStates,
// needsWork), discovery, and each output's status (outputState.js). Copilot
// follows the saved path; it never changes it, and never sets the score, the
// verdict or the evidence. Outputs it has no step for, stale outputs and
// drafts waiting for review are named in the plan as left for you.

import { STAGE_LABELS, pathStagesOf } from '../stageMeta.js'
import { stageStates, needsWork, discoveryDone, hasOutput } from '../sprintFlow.js'
import { planOf, outputRows } from '../outputState.js'
import { isClientProject } from '../clientDiscovery.js'
import { analysisLabel } from './doitPath.js'
import { PEOPLE_OUTPUTS } from './doit.js'
import { entries } from '../discovery.js'
import { journeyPersonas } from '../clientRun.js'

export const CONTINUE_TASK = 'task.continue-project'

/**
 * Is this message asking Copilot to take over the open project? "Take over"
 * counts only at the end ("can you take over?"), so a question about a
 * market someone may take over is not one.
 */
export const CONTINUE_RE = /\b(?:(?:just\s+)?do\s+it\s+(?:all\s+)?for\s+me|do\s+(?:all\s+)?the\s+rest(?:\s+for\s+me)?|(?:finish|complete|wrap\s+up)\s+(?:this|the|my)\s+(?:project|sprint|research)(?:\s+for\s+me)?|(?:carry\s+on|continue|keep\s+going)\s+for\s+me|work\s+through\s+(?:the\s+)?(?:rest|remaining\s+steps)|take\s+over(?:\s+(?:from\s+here|this\s+project|the\s+project|for\s+me))?\s*[.!?]*\s*$)/i

const text = (v) => typeof v === 'string' && v.trim().length > 0
const HANDLED = (row) => row.kind === 'stage' || row.kind === 'research' || (row.kind === 'generator' && row.ref === 'followUpQuestions') || PEOPLE_OUTPUTS.includes(row.key)
const list = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/**
 * What is still to do on this project's path.
 * @returns {{ ok: false, reason: string } | { ok: true, todo: string[], toRun: string[], partial: boolean,
 *   verdict: boolean, research: boolean, steps: { key, name }[], notes: string[] }}
 */
export function remainingWork(item, { running = false } = {}) {
  if (!item) return { ok: false, reason: 'Open a project first.' }
  if (isClientProject(item)) return { ok: false, reason: 'Do it for me works on idea projects. In a client project you fill in Define yourself; I can explain any field or suggest what to ask the client.' }
  if (running || item.status === 'running') return { ok: false, reason: 'The analysis is running. Ask me again when it finishes, and I will take over from there.' }

  const plan = planOf(item)
  const keys = new Set(plan.steps.filter((s) => !s.skip).map((s) => s.key))
  const needed = pathStagesOf(item)
  const states = stageStates(item)
  const toRun = states.filter((s) => needed.includes(s.key) && needsWork(s)).map((s) => s.key)
  const ran = states.filter((s) => needed.includes(s.key) && s.state === 'done').length
  const rows = outputRows(item).filter((r) => !r.skip)
  const evidence = rows.find((r) => r.key === 'evidence')

  const discovery = needed.length > 0 && !discoveryDone(item) && !hasOutput(item)
  const verdict = needed.includes('stage5')
  const research = verdict && keys.has('evidence') && evidence?.status !== 'done'
  const todo = []
  if (!text(item.followUpQuestions) && (discovery || keys.has('interviewGuide'))) todo.push('write-questions')
  if (discovery) todo.push('draft-discovery', 'approve-discovery')
  // Before the stages that still run: they read its reframed request and guardrails.
  if (toRun.length && !text(item.intentDiscovery)) todo.push('intent-discovery')
  // Personas (with their empathy maps) and journeys on the path, not drafted yet.
  const people = PEOPLE_OUTPUTS.some((k) => keys.has(k))
  if (people && (!entries(item, 'personas').length || (keys.has('journey') && journeyPersonas(item).length))) todo.push('draft-people')
  if (toRun.length) todo.push('run-analysis')
  if (verdict) todo.push('explain-scorecard')
  if (research) todo.push('research', 'confirm-sources')
  if (needed.length) todo.push('export-report')

  const notes = []
  const theirs = rows.filter((r) => !HANDLED(r) && r.status !== 'done' && r.status !== 'stale' && r.status !== 'needs-review').map((r) => r.name)
  if (theirs.length) notes.push(`${list(theirs)}: .0 does not make ${theirs.length === 1 ? 'this one' : 'these'} yet. Make ${theirs.length === 1 ? 'it' : 'them'} from Outputs.`)
  const stale = rows.filter((r) => r.status === 'stale').map((r) => r.name)
  if (stale.length) notes.push(`${list(stale)}: out of date. .0 does not remake ${stale.length === 1 ? 'it' : 'them'} on its own; regenerate or keep ${stale.length === 1 ? 'it' : 'them'} from Outputs.`)
  const review = rows.filter((r) => r.status === 'needs-review').map((r) => r.name)
  if (review.length) notes.push(`${list(review)}: drafts wait for your review in Review.`)

  return {
    ok: true, todo, toRun, partial: ran > 0 && toRun.length > 0, verdict, research,
    steps: plan.steps.filter((s) => !s.skip).map((s) => ({ key: s.key, name: s.name })), notes,
  }
}

/**
 * The buildPlan options for this project: the steps already done, the
 * stages still to run (as the plan's path) and the wording for them.
 */
export function continuePlanOpts(task, work) {
  const todo = new Set(work.todo)
  const done = (task?.steps ?? []).map((s) => s.id).filter((id) => !todo.has(id))
  const names = work.toRun.map((k) => STAGE_LABELS[k])
  const n = work.toRun.length
  const run = work.partial
    ? { label: `Run the ${n === 1 ? 'stage' : `${n} stages`} still to do`, does: `Runs ${names.join(', ')}, which your path needs and which ${n === 1 ? 'has' : 'have'} no usable output yet; the stages already done are kept.`, seconds: 50 * n, modelCalls: n }
    : (({ label, does }) => ({ label, does, seconds: 50 * n, modelCalls: n }))(analysisLabel({ stages: work.toRun }))
  return {
    done,
    path: {
      stages: work.toRun, verdict: work.verdict, steps: work.steps, saved: true,
      text: `${work.steps.length} ${work.steps.length === 1 ? 'output' : 'outputs'} on your saved path. .0 follows it and does not change it.`,
    },
    overrides: n ? { 'run-analysis': run } : {},
    notes: work.notes,
  }
}

/** What the person told Copilot before, plus what this run knows: for drafting the discovery answers. */
export function continueContext(item, known = {}) {
  const ctx = item?.projectContext && typeof item.projectContext === 'object' ? item.projectContext : {}
  const out = { ...ctx, ...known }
  delete out.webResearch
  return out
}

/** "Nothing is left …": the answer when the plan would be empty. */
export function nothingLeftText(work) {
  return `Nothing is left on this project's path that I can do.${work.notes.length ? ` ${work.notes.join(' ')}` : ''}`
}
