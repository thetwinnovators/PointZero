// src/pointzero/core/stages.js — a project as stages (user, 2026-12-09: "a lot
// of cognitive load"; mockup docs/pointzero/mockups/project-stages.html,
// approved). Pure.
//
// Six stages, each answering one question, each holding some of today's tabs
// (phases). A project shows only the stages its tabs are in, so a client
// "Understand a client's needs" project has four and an idea has five. Named
// "Stage", not "Sprint": a sprint suggests a fixed block of time and dates.
// Assumptions and the review queue belong to the whole project, not a stage.

import { partsFor } from './navigation.js'
import { outputsInUse, curatedTabs } from './outputState.js'
import { isClientProject } from './clientDiscovery.js'

export const STAGES = [
  { key: 'brief', label: 'Brief & files', question: 'What do you already know?', phases: ['frame', 'business'] },
  { key: 'discovery', label: 'Discovery', question: 'Who has the problem, and what happens to them?', phases: ['define', 'research'] },
  { key: 'ideation', label: 'Ideation', question: 'What could solve it, and why would they want it?', phases: ['ideate'] },
  { key: 'validation', label: 'Validation', question: 'What has to be true, and how will you check it?', phases: ['validate'] },
  { key: 'decision', label: 'Decision', question: 'Is it worth doing?', phases: ['decide'] },
  { key: 'build', label: 'Build & hand over', question: 'What do you hand over?', phases: ['build'] },
]
export const STAGE_KEYS = STAGES.map((s) => s.key)
export const stageByKey = (key) => STAGES.find((s) => s.key === key) ?? null

/** The stage a tab (phase) is in, or null. */
export const stageOfPhase = (phase) => STAGES.find((s) => s.phases.includes(phase)) ?? null

/**
 * The stages a project shows, in order, from the tabs it shows (in their
 * order). Each keeps only its own tabs that the project has, and is numbered.
 */
export function projectStages(phaseKeys) {
  const keys = [...phaseKeys]
  return STAGES
    .map((s) => ({ ...s, phases: keys.filter((p) => s.phases.includes(p)) }))
    .filter((s) => s.phases.length)
    .map((s, i) => ({ ...s, n: i + 1 }))
}

/** The stages this project's path does not use: the quiet "Not in this project's path" line. */
export function otherStages(phaseKeys) {
  const keys = new Set(phaseKeys)
  return STAGES.filter((s) => !s.phases.some((p) => keys.has(p)))
}

/**
 * A stage's state from its tabs' states ({ state, note } each): done when
 * every tab is done, locked when every tab is, attention when one needs it,
 * else open. The note is the first tab's that is not done.
 */
export function stageState(stage, phaseStates) {
  const mine = stage.phases.map((p) => phaseStates[p]).filter(Boolean)
  if (!mine.length) return { state: 'open', note: '' }
  const firstOpen = mine.find((s) => s.state !== 'done') ?? mine[0]
  if (mine.every((s) => s.state === 'done')) return { state: 'done', note: 'Done' }
  if (mine.every((s) => s.state === 'locked')) return { state: 'locked', note: firstOpen.note }
  if (mine.some((s) => s.state === 'attention')) return { state: 'attention', note: mine.find((s) => s.state === 'attention').note }
  return { state: 'open', note: firstOpen.note }
}

/** The tab a stage opens on: the next step's when it is in this stage, else its first open tab. */
export function stageEntry(stage, phaseStates, nextPhase = null) {
  if (nextPhase && stage.phases.includes(nextPhase) && phaseStates[nextPhase]?.state !== 'locked') return nextPhase
  return stage.phases.find((p) => phaseStates[p]?.state !== 'locked' && phaseStates[p]?.state !== 'done')
    ?? stage.phases.find((p) => phaseStates[p]?.state !== 'locked')
    ?? null
}

/**
 * The current stage: the one the next step is in, unless it is done; else
 * the first that is neither done nor locked; else the last open one.
 */
export function currentStage(stages, phaseStates, nextPhase = null) {
  const states = stages.map((s) => ({ s, st: stageState(s, phaseStates).state }))
  const byNext = nextPhase ? states.find((x) => x.s.phases.includes(nextPhase)) : null
  if (byNext && byNext.st !== 'done' && byNext.st !== 'locked') return byNext.s
  return states.find((x) => x.st !== 'done' && x.st !== 'locked')?.s
    ?? [...states].reverse().find((x) => x.st !== 'locked')?.s
    ?? stages[0] ?? null
}

/** A stage's outputs on the path: the Outputs panel's rows (outputState.outputRows) shown in its tabs, not skipped. */
export const stageOutputs = (stage, rows) => rows.filter((r) => !r.skip && r.home && stage.phases.includes(r.home))

/** Counts for a card: { total, done, review, stale }. A draft to review never counts as done. */
export function stageCounts(rows) {
  const by = (st) => rows.filter((r) => r.status === st).length
  return { total: rows.length, done: by('done'), review: by('needs-review'), stale: by('stale') }
}

/** The output status, in one word or two, for a card. */
export const OUTPUT_WORD = {
  done: 'Done',
  'needs-review': 'Draft to review',
  stale: 'Out of date',
  'in-progress': 'Being made',
  'not-started': 'Not started',
}

/** Define's two sub-tabs: the brief, and the files on their own (user, 2026-12-09: "Place upload documents in it's own tab"). */
export const FRAME_PARTS = [{ id: 'brief', label: 'Define' }, { id: 'files', label: 'Upload documents' }]

/** Business context's sub-tabs, curated as views/client/BusinessPhase.jsx does. */
const BUSINESS_TABS = [
  { value: 'canvas', label: 'Business canvas' },
  { value: 'operations', label: 'Operations' },
  { value: 'stakeholders', label: 'Stakeholders' },
]

/**
 * A tab's sub-tabs as the stage rail lists them: [{ id, label }]. Empty for
 * a tab with none (Define). The same curation the tab itself uses, so the
 * rail and the page always agree.
 */
export function railParts(item, phase) {
  if (phase === 'frame') return FRAME_PARTS
  if (phase === 'business') {
    return curatedTabs(item, BUSINESS_TABS, { canvas: ['businessModel'], operations: ['operations'], stakeholders: ['stakeholders'] })
      .map((t) => ({ id: t.value, label: t.label }))
  }
  return partsFor(phase, { inUse: outputsInUse(item), client: isClientProject(item) }).map((p) => ({ id: p.id, label: p.label }))
}
