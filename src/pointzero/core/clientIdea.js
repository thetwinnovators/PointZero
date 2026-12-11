// src/pointzero/core/clientIdea.js — the idea phases in a client project
// (user, 2026-12-06: "Add the idea phases to the project"). Pure.
//
// The tabs are curated to the project's intents (user, 2026-12-07: "curate
// the tabs and customize the sub tabs to the user's intentions"): a phase is
// a tab when an output on the project's path, or one it already holds, is
// shown there. Define is always first. In order: Problem definition after
// Define, Analyse after CX & UX research, Decide and Build after the hypotheses. The
// idea phases run on the client's problem and on what has been checked so
// far, masked when Anonymize is on.
import { CD_PHASES, isClientProject, maskClient } from './clientDiscovery.js'
import { register, isPending, STATUS, disputedIds } from './hypotheses.js'
import { phasesInUse } from './outputState.js'
import { outputsForIntents, typeForIntents } from './intents.js'
import { buildPath, pathPlanOf } from './pathBuilder.js'
import { outputOf } from './outputs.js'

export const CLIENT_IDEA_PHASES = [
  { key: 'define', label: 'Problem definition', who: 'You', purpose: 'The problem statement, its framing, and the discovery questions with your answers.', ready: true },
  { key: 'ideate', label: 'Ideate', who: 'PointZero', purpose: 'Solution concepts and the value proposition, from the client’s problem and what has been checked so far.', ready: true },
  { key: 'decide', label: 'Decide', who: 'You', purpose: 'The scorecard, the evidence behind it and the verdict.', ready: true },
  { key: 'build', label: 'Build', who: 'PointZero', purpose: 'The PRD, the launch kit and the executive summary.', ready: true },
]
export const IDEA_KEYS = CLIENT_IDEA_PHASES.map((p) => p.key)

/** A client project can have the idea phases, when its path needs them (user, 2026-12-07: tabs, not a "Draft everything" button). */
export const hasIdeaPhases = (item) => isClientProject(item)

/**
 * The tab order of a client project: Define, Problem definition right after it
 * (user, 2026-12-09), then Business context and Research, Ideate, the
 * hypotheses, Decide and Build. Idea projects have the same order without
 * Business context (sprintFlow.PHASES).
 */
const ORDER = ['frame', 'define', 'business', 'research', 'ideate', 'validate', 'decide', 'build']

/** The phases this client project shows, in order: Define, then the ones its outputs are shown in. */
export function clientPhases(item) {
  if (!hasIdeaPhases(item)) return CD_PHASES
  const used = phasesInUse(item)
  // Define and Hypotheses & validation plan are on every path (user, 2026-12-08).
  return ORDER.filter((k) => k === 'frame' || k === 'validate' || used.has(k))
    .map((k) => CD_PHASES.find((p) => p.key === k) ?? CLIENT_IDEA_PHASES.find((p) => p.key === k))
    .map((p, i) => ({ ...p, n: i + 1 }))
}

/**
 * The phases a new project will have, from the intents picked on Home (user,
 * 2026-12-07: "How it runs" shows the chosen path). Null when nothing curated
 * is picked, so Home keeps its neutral steps. A client path gives the client
 * phases in tab order; an idea path gives the set of idea phase keys.
 */
export function phasesForIntents(intents) {
  const outputs = outputsForIntents(intents)
  if (!outputs.length) return null
  const type = typeForIntents(intents)
  const pathPlan = pathPlanOf(buildPath(outputs.map((key) => ({ key }))), { by: 'pointzero', change: 'preview', at: null })
  if (type === 'client' || type === 'mixed') return { client: true, phases: clientPhases({ projectMode: 'client_discovery', pathPlan }) }
  // Home's preview names the analysis as one step (Home is unchanged, user 2026-12-08): it is there when a stage is on the path.
  const keys = phasesInUse({ pathPlan })
  if (outputs.some((k) => outputOf(k)?.makes.kind === 'stage')) keys.add('analyse')
  return { client: false, keys }
}

const CHECKED = ['validated', 'invalidated', 'client-reported', 'sourced']

/** What has been checked so far, for the analysis: the register's hypotheses with more than an assumption behind them. Masked. */
export function checkedFacts(item) {
  // A client document disputes it: left out until reviewed (core/conflicts.js; inline to avoid a cycle).
  const disputed = disputedIds(item)
  const all = register(item).filter((h) => !isPending(h) && CHECKED.includes(h.status))
  const hs = all.filter((h) => !disputed.has(h.id))
    .sort((a, b) => CHECKED.indexOf(a.status) - CHECKED.indexOf(b.status))
  const held = all.length - hs.length
  const heldLine = held ? `${held} more ${held === 1 ? 'is' : 'are'} disputed by a client document and left out until reviewed; do not rely on ${held === 1 ? 'it' : 'them'}.` : null
  if (!hs.length) return ['What has been checked so far: nothing yet. Everything about this client is still an assumption.', heldLine].filter(Boolean).join(' ')
  return [
    'What has been checked so far (the hypothesis register; anything not listed is still an assumption):',
    ...hs.slice(0, 20).map((h) => `- [${STATUS[h.status].label}] ${maskClient(h.statement, item)}${h.outcome ? ` What was found: ${maskClient(h.outcome, item)}` : ''}`),
    'Build on what is Validated, drop what is Invalidated, and treat Client-reported and Sourced as likely but unconfirmed.',
    heldLine,
  ].filter(Boolean).join('\n')
}
