// src/pointzero/core/openAssumptions.js — everything in a client project still
// to check (user, 2026-12-06). Pure.
//
// The hypotheses in the register not yet Validated or Invalidated, highest
// priority first; then, per phase, the accepted entries whose label is still
// open and that no accepted hypothesis tests yet (those are listed once, as the
// hypothesis). Drafts waiting for review count for nothing and are left out.
// Journey maps list their notes, not their stages or lanes.
import { STATUS, sortedRegister, isPending } from './hypotheses.js'
import { SECTIONS, accepted, labelOf, linkedHypotheses } from './discovery.js'
import { CD_PHASES } from './clientDiscovery.js'

const open = (status) => !STATUS[status]?.resolved

export function openAssumptions(item) {
  const hypotheses = sortedRegister(item).filter((h) => !isPending(h) && open(h.status))
  const groups = CD_PHASES.map((phase) => ({
    phase,
    sections: Object.values(SECTIONS).filter((sec) => sec.phase === phase.key).map((sec) => ({
      sec,
      list: accepted(item, sec.key)
        .filter((e) => !(sec.key === 'journeys' && e.kind !== 'cell'))
        .filter((e) => open(labelOf(item, e).status) && !linkedHypotheses(item, e).some((h) => !isPending(h))),
    })).filter((x) => x.list.length),
  })).filter((g) => g.sections.length)
  const entries = groups.reduce((n, g) => n + g.sections.reduce((m, s) => m + s.list.length, 0), 0)
  return { hypotheses, groups, total: hypotheses.length + entries }
}
