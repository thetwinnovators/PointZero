// src/pointzero/views/sprint/draftPeople.js — Do it for me's "Draft personas,
// empathy maps and journey maps" (user, 2026-12-21: ".0 did not generate the
// persona & empathy maps draft as well as the journey maps during the run
// unattended session"). The same drafting as the page's Draft buttons: the
// personas (each with its empathy map) when there are none yet, then a journey
// for each persona without one, drafts included, as a client project's run
// does (core/clientRun.js). Every draft is Pending review, and the whole step
// is one .0 change you can undo.

import { entries } from '../../core/discovery.js'
import { journeyPersonas } from '../../core/clientRun.js'
import { draftSprintPersonas } from './draftSprintPersonas.js'
import { draftSection } from '../client/draftSection.js'
import { agentRun } from './agentUndoStore.js'

/** Returns { ok, personas, journeys, problems, entryId }: counts of what was drafted. */
export async function draftPeople(s, { journeys = false, signal } = {}) {
  let personas = 0
  let maps = 0
  const problems = []
  const label = journeys ? 'Personas and journey maps drafted by .0' : 'Personas drafted by .0'
  const { entry } = await agentRun(s, label, async () => {
    if (!entries(s.latest.current, 'personas').length) {
      const r = await draftSprintPersonas(s, { signal })
      personas = r.added?.length ?? 0
      if (r.problem && !r.stopped) problems.push(`Personas: ${r.problem}`)
    }
    if (!journeys) return
    const people = journeyPersonas(s.latest.current)
    if (!people.length && !problems.length) problems.push('Journey maps: there is no persona to map.')
    for (const p of people) {
      if (signal?.aborted) break
      const r = await draftSection(s, 'journeys', { signal, personaId: p.id, withDrafts: true })
      if (r.added?.length) maps += 1
      if (r.problem && !r.stopped) problems.push(`Journey map: ${r.problem}`)
    }
  })
  return { ok: personas + maps > 0, personas, journeys: maps, problems, entryId: entry?.id ?? null }
}
