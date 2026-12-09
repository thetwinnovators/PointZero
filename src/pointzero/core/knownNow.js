// src/pointzero/core/knownNow.js: what a project now knows, for Decide's
// "What you now know" (user, 2026-12-09). Pure; nothing here is the model's.
//
// Known means a person, the client or a source has backed it: the hypotheses in
// the register and the accepted entries in each phase whose status is
// Validated, Invalidated (ruled out), Client-reported or Sourced. Drafts waiting
// for review count for nothing. An entry that a hypothesis tests is counted
// once, as the hypothesis (as in the Info registry). Journey maps count their
// notes, not their stages or lanes.
import { sortedRegister, isPending } from './hypotheses.js'
import { SECTIONS, accepted, labelOf, linkedHypotheses, entryTitle } from './discovery.js'
import { isClientProject, trackerSummary, INTAKE_FIELDS } from './clientDiscovery.js'

/** Strongest first: checked with real people, then the client's word, then a source. */
export const KNOWN_ORDER = ['validated', 'invalidated', 'client-reported', 'sourced']

export function whatYouNowKnow(item) {
  const known = []
  let assumed = 0
  const add = (status, row) => {
    if (KNOWN_ORDER.includes(status)) known.push({ status, ...row })
    else assumed += 1
  }
  for (const h of sortedRegister(item)) {
    if (!isPending(h)) add(h.status, { id: h.id, text: h.statement, kind: 'Hypothesis', phase: 'validate' })
  }
  for (const sec of Object.values(SECTIONS)) {
    for (const e of accepted(item, sec.key)) {
      if (sec.key === 'journeys' && e.kind !== 'cell') continue
      if (linkedHypotheses(item, e).some((h) => !isPending(h))) continue
      add(labelOf(item, e).status, { id: e.id, text: entryTitle(item, e), kind: sec.title, phase: sec.phase })
    }
  }
  known.sort((a, b) => KNOWN_ORDER.indexOf(a.status) - KNOWN_ORDER.indexOf(b.status))
  const counts = Object.fromEntries(KNOWN_ORDER.map((s) => [s, known.filter((k) => k.status === s).length]))
  let intake = null
  if (isClientProject(item)) {
    const t = trackerSummary(item)
    intake = { known: t.counts['known-client'] + t.counts['known-public'], total: INTAKE_FIELDS.length }
  }
  return { known, counts, assumed, intake }
}
