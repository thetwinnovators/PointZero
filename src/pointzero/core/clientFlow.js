// src/pointzero/core/clientFlow.js — the one next step of a client project
// (Client Discovery update CD-2), from the intake, phases 2 and 3 and the
// hypothesis register. Computed by code; Copilot does not choose it. Pure.
//
// The order follows the phases: describe the problem, review any drafts,
// draft the business model, draft the intents, draft hypotheses, close the
// gaps in the intent map, draft personas, a journey and research questions
// (D4), then fill the most useful missing fact.

import { trackerSummary } from './clientDiscovery.js'
import { register, isPending } from './hypotheses.js'
import { BUSINESS_SECTIONS, intentMap, pendingByPhase, entries, accepted, intentsOf } from './discovery.js'
import { personasWithJourney } from './journeys.js'
import { outputsInUse } from './outputState.js'

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * { id, label, reason, phase, part?, field?, section?, onScreen? } or null when
 * nothing is next. `onScreen` names the phase whose screen has its own
 * button for the step, so the header gives only the reason there (PZ-UX-011).
 */
export function nextClientAction(item) {
  if (!String(item?.clientProfile?.problemYours ?? '').trim()) {
    return { id: 'problem', label: 'Describe the problem', reason: 'PointZero needs the problem for every hypothesis.', phase: 'frame', field: 'problemYours' }
  }
  const pend = pendingByPhase(item)
  if (pend.business) return { id: 'review-business', label: `Review ${plural(pend.business, 'draft', 'drafts')}`, reason: 'Drafts count for nothing until you accept them.', phase: 'business', onScreen: 'business' }
  if (pend.research) return { id: 'review-research', label: `Review ${plural(pend.research, 'draft', 'drafts')}`, reason: 'Drafts count for nothing until you accept them.', phase: 'research', onScreen: 'research' }
  if (pend.define) return { id: 'review-journeys', label: `Review ${plural(pend.define, 'draft', 'drafts')}`, reason: 'Drafts count for nothing until you accept them.', phase: 'define', part: 'pains', onScreen: 'define' }
  if (pend.ideate) return { id: 'review-value', label: `Review ${plural(pend.ideate, 'draft', 'drafts')}`, reason: 'Drafts count for nothing until you accept them.', phase: 'ideate', part: 'value', onScreen: 'ideate' }
  if (pend.validate) return { id: 'review-plan', label: `Review ${plural(pend.validate, 'draft', 'drafts')}`, reason: 'Drafts count for nothing until you accept them.', phase: 'validate', part: 'plan', onScreen: 'validate' }
  // A draft step only for an output the project uses (user, 2026-12-07: tabs curated to the intents).
  const used = outputsInUse(item)
  const uses = (...keys) => keys.some((k) => used.has(k))
  const hs = register(item)
  const pendingH = hs.filter(isPending).length
  if (pendingH) {
    return { id: 'review-drafts', label: `Review ${plural(pendingH, 'drafted hypothesis', 'drafted hypotheses')}`, reason: 'Drafts add no confidence until you accept them.', phase: 'validate', onScreen: 'validate' }
  }
  if (uses('businessModel', 'operations', 'stakeholders') && BUSINESS_SECTIONS.every((sec) => !entries(item, sec).length)) {
    return { id: 'draft-business', label: 'Draft the business model', reason: 'The problem is set: PointZero can draft how the client likely makes money, as hypotheses.', phase: 'business', section: 'canvas', onScreen: 'business' }
  }
  if (uses('intents') && !entries(item, 'intents').length) {
    return { id: 'draft-intents', label: 'Draft intents', reason: 'Next, what the business, its users and each screen are trying to do.', phase: 'research', part: 'intents', onScreen: 'research' }
  }
  if (uses('register') && !hs.length) {
    return { id: 'draft', label: 'Draft hypotheses', reason: 'PointZero can draft hypotheses to check with the client.', phase: 'validate', onScreen: 'validate' }
  }
  const gaps = intentMap(item).counts.gaps
  if (gaps && uses('intents')) {
    return { id: 'gaps', label: `Close ${plural(gaps, 'gap', 'gaps')} in the intent map`, reason: 'An intent with nothing linked to it is a question to ask the client.', phase: 'research', part: 'intents', onScreen: 'research' }
  }
  if (uses('personas') && intentsOf(item, 'user').length && !entries(item, 'personas').length) {
    return { id: 'draft-personas', label: 'Draft personas', reason: 'Your user intents describe kinds of people: PointZero can draft them as personas to check.', phase: 'research', part: 'personas', onScreen: 'research' }
  }
  if (uses('journey') && accepted(item, 'personas').length && !personasWithJourney(item).length) {
    return { id: 'draft-journey', label: 'Draft a journey map', reason: 'A persona is set: PointZero can draft how they likely move through the service.', phase: 'define', part: 'pains', onScreen: 'define' }
  }
  if (uses('researchPlan') && hs.some((h) => !isPending(h)) && !entries(item, 'questions').length) {
    return { id: 'draft-questions', label: 'Draft research questions', reason: 'What you need to learn to check the hypotheses, and the plan to learn it.', phase: 'validate', part: 'plan', onScreen: 'validate' }
  }
  const t = trackerSummary(item)
  // Only an empty field is a next step: an assumed one may stay assumed, and
  // the tracker still lists it (user, 2026-12-06: "this should not be a blocker").
  const first = t.worthFindingOut.find((w) => w.state === 'unknown')
  if (first) return { id: 'find', label: `Add: ${first.label}`, reason: `${t.completeness}% of what matters is known. This is the most useful fact to add next.`, phase: 'frame', field: first.key }
  return null
}
