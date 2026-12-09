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
import { register, isPending, STATUS } from './hypotheses.js'
import { phasesInUse, researchOnlyInterview, RESEARCH_ONLY } from './outputState.js'
import { outputsForIntents, typeForIntents } from './intents.js'
import { buildPath, pathPlanOf } from './pathBuilder.js'

export const CLIENT_IDEA_PHASES = [
  { key: 'define', label: 'Problem definition', who: 'You', purpose: 'The problem statement, its framing, and the discovery questions with your answers.', ready: true },
  { key: 'analyse', label: 'Analyze', who: 'PointZero', purpose: 'Concepts, a competitive scan and feasibility, from the client’s problem and what has been checked so far.', ready: true },
  { key: 'decide', label: 'Decide', who: 'You', purpose: 'The scorecard, the evidence behind it and the verdict.', ready: true },
  { key: 'build', label: 'Build', who: 'PointZero', purpose: 'The PRD, the launch kit and the executive summary.', ready: true },
]
export const IDEA_KEYS = CLIENT_IDEA_PHASES.map((p) => p.key)

/** A client project can have the idea phases, when its path needs them (user, 2026-12-07: tabs, not a "Draft everything" button). */
export const hasIdeaPhases = (item) => isClientProject(item)

/**
 * The tab order: Problem definition straight after Define (user, 2026-12-08),
 * Analyse before Intent discovery and CX & UX research (user, 2026-12-08),
 * Decide and Build after the hypotheses.
 */
const ORDER = ['frame', 'define', 'business', 'analyse', 'users', 'research', 'validate', 'decide', 'build']

/** The phases this client project shows, in order: Define, then the ones its outputs are shown in. */
export function clientPhases(item) {
  if (!hasIdeaPhases(item)) return CD_PHASES
  const used = phasesInUse(item)
  // Define and Hypotheses & validation plan are on every path (user, 2026-12-08).
  const onlyInterview = researchOnlyInterview(item)
  return ORDER.filter((k) => k === 'frame' || k === 'validate' || used.has(k))
    .map((k) => CD_PHASES.find((p) => p.key === k) ?? CLIENT_IDEA_PHASES.find((p) => p.key === k))
    .map((p) => (p.key === 'research' && onlyInterview ? { ...p, ...RESEARCH_ONLY } : p))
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
  return { client: false, keys: phasesInUse({ pathPlan }) }
}

const CHECKED = ['validated', 'invalidated', 'client-reported', 'sourced']

/** What has been checked so far, for the analysis: the register's hypotheses with more than an assumption behind them. Masked. */
export function checkedFacts(item) {
  const hs = register(item).filter((h) => !isPending(h) && CHECKED.includes(h.status))
    .sort((a, b) => CHECKED.indexOf(a.status) - CHECKED.indexOf(b.status))
  if (!hs.length) return 'What has been checked so far: nothing yet. Everything about this client is still an assumption.'
  return [
    'What has been checked so far (the hypothesis register; anything not listed is still an assumption):',
    ...hs.slice(0, 20).map((h) => `- [${STATUS[h.status].label}] ${maskClient(h.statement, item)}${h.outcome ? ` What was found: ${maskClient(h.outcome, item)}` : ''}`),
    'Build on what is Validated, drop what is Invalidated, and treat Client-reported and Sourced as likely but unconfirmed.',
  ].join('\n')
}
