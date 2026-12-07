// src/pointzero/core/clientIdea.js — the idea phases in a client project
// (user, 2026-12-06: "Add the idea phases to the project"). Pure.
//
// When a client project's intents include solving a problem or validating an
// idea, it gets the idea project's phases after Hypotheses and validation
// plan: Analyse (concepts, competitive scan, feasibility), Decide (scorecard,
// evidence, verdict) and Build (PRD, launch kit, executive summary). They run
// on the client's problem and on what has been checked so far, masked when
// Anonymize is on. One project that follows your intents.
import { CD_PHASES, isClientProject, maskClient } from './clientDiscovery.js'
import { intentsOf } from './intents.js'
import { register, isPending, STATUS } from './hypotheses.js'

export const CLIENT_IDEA_PHASES = [
  { key: 'analyse', label: 'Analyse', who: 'PointZero', purpose: 'Concepts, a competitive scan and feasibility, from the client’s problem and what has been checked so far.', ready: true },
  { key: 'decide', label: 'Decide', who: 'You', purpose: 'The scorecard, the evidence behind it and the verdict.', ready: true },
  { key: 'build', label: 'Build', who: 'PointZero', purpose: 'The PRD, the launch kit and the executive summary.', ready: true },
]
export const IDEA_KEYS = CLIENT_IDEA_PHASES.map((p) => p.key)

/** A client project whose intents include solving a problem or validating an idea. */
export const hasIdeaPhases = (item) => isClientProject(item) && intentsOf(item).some((k) => k === 'problem' || k === 'validate')

/** The phases this client project shows, in order. */
export const clientPhases = (item) => (hasIdeaPhases(item)
  ? [...CD_PHASES, ...CLIENT_IDEA_PHASES.map((p, i) => ({ ...p, n: CD_PHASES.length + i + 1 }))]
  : CD_PHASES)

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
