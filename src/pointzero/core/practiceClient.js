// src/pointzero/core/practiceClient.js — the practice client project (user,
// 2026-12-03: Show me should open a demo project at the right screen, not
// leave you on a page without the control).
//
// Northgate Gyms, the same made-up client as the path page's examples
// (outputSamples.js). Every entry goes through the real discovery and
// hypothesis operations, so it behaves as your own work would: entries are
// yours ("you"), hypotheses stay hypotheses until checked, and nothing is
// scored. Marked `source: 'practice'` like the practice idea project.

import { createItem } from './storage.js'
import { addEntry } from './discovery.js'
import { addHypothesis } from './hypotheses.js'
import { PRACTICE_SOURCE } from './practice.js'

const STATEMENT = 'Northgate Gyms, a made-up chain of five independent gyms, loses many new members in their first 90 days, and only notices when the monthly payment stops.'

const PROFILE = {
  clientName: 'Northgate Gyms',
  industry: 'Independent fitness clubs',
  size: 'Five sites, about 4,000 members',
  geography: 'Two neighbouring towns',
  problemYours: STATEMENT,
  problemClient: '"People join in January and we never see them again."',
  asked: 'Ideas to keep new members coming, and whether an app would help.',
  success: 'A quarter fewer cancellations in the first 90 days within a year.',
  deadlines: 'Owners meet in March; no budget for new staff.',
  stakeholders: 'The two owners, site managers, trainers, front-desk staff.',
  channels: 'Front desk, a booking website, key fobs at the door; no app.',
}

/** A fresh practice client project, filled in across all five phases. */
export function practiceClient(now = new Date()) {
  const at = now.toISOString()
  let item = {
    ...createItem('Practice: Northgate Gyms member drop-off', STATEMENT, { mode: 'client_discovery' }),
    source: PRACTICE_SOURCE,
    clientProfile: PROFILE,
  }
  const add = (section, fields) => { const r = addEntry(item, section, fields, { at }); item = r.item; return r.entry }
  const client = { kind: 'client', note: 'Kick-off call (practice data)' }

  // Understand the business: canvas cards, how work flows, who has a say.
  add('canvas', { block: 'segments', text: 'Local adults aged 25 to 45 who want a gym close to home or work.' })
  add('canvas', { block: 'value', text: 'A friendly local gym without the price of a big chain.' })
  add('canvas', { block: 'revenue', text: 'Monthly memberships bring in most of the money; personal training the rest.', figure: 'about 85% memberships', revenueKind: 'subscription', basis: client })
  add('canvas', { block: 'costs', text: 'Rent and staff are the biggest costs, then equipment.', costKind: 'fixed' })
  add('operations', { text: 'New member joins online or at the desk', who: 'Front desk', systems: 'Booking website, membership system' })
  add('operations', { text: 'Induction session with a trainer', who: 'Trainer', bottleneck: 'Booked about two weeks out' })
  add('operations', { text: 'Visits recorded at the door', who: 'Key fob reader', systems: 'Door system', bottleneck: 'Nobody looks at the visit data' })
  add('stakeholders', { text: 'The two owners', group: 'decision', goals: 'Fewer early cancellations', concerns: 'Spending on an app nobody uses', influence: 'high', heard: 'yes' })
  add('stakeholders', { text: 'Trainers', group: 'operator', goals: 'Members who stay and book sessions', concerns: 'More admin', influence: 'medium', heard: 'no' })

  // Understand users and intents: business, user and UI intents, linked.
  const keep = add('intents', { kind: 'business', text: 'Keep more new members past their first 90 days.', why: 'Each lost member costs a year of fees.', measure: 'Cancellations in the first 90 days, per site.' })
  const habit = add('intents', { kind: 'user', segment: 'New members', text: 'build a routine I can keep', soThat: 'joining was worth it', trigger: 'The first weeks after joining', success: 'They come twice a week without thinking about it.', serves: [keep.id] })
  add('intents', { kind: 'ui', screen: 'Weekly check-in message', text: 'see how many visits they made and book the next one', communicate: 'that a trainer noticed and can help', serves: [habit.id, keep.id] })
  add('valueProp', { block: 'wants', text: 'Feel fitter and more confident within a couple of months.' })
  add('valueProp', { block: 'fears', text: 'Feeling lost or judged on the gym floor.' })
  add('valueProp', { block: 'substitutes', text: 'Home workouts from videos, or no exercise at all.' })
  const persona = add('personas', {
    text: 'Sam, a new member with a busy job',
    goals: 'Get into a routine of two or three visits a week',
    frustrations: 'Does not know what to do after the induction',
    behaviours: 'Comes in the evening, uses the treadmill, leaves',
    context: 'After work, on weekdays, on their own',
    says: 'I will go properly next week. (Practice data, not a real quote.)',
    thinks: 'Everyone else here knows what they are doing.',
    feels: 'Keen at first, then guilty about missed visits',
    intentIds: [habit.id],
  })

  // CX and UX research: a journey map, a heuristic review, a research plan.
  const stages = ['Joins', 'First weeks', 'Drifts away'].map((text) => add('journeys', { kind: 'stage', text, personaId: persona.id }))
  add('journeys', { kind: 'cell', stageId: stages[0].id, lane: 'actions', text: 'Signs up online and books an induction' })
  add('journeys', { kind: 'cell', stageId: stages[0].id, lane: 'emotions', text: 'Motivated, a bit nervous', emotion: '4' })
  add('journeys', { kind: 'cell', stageId: stages[1].id, lane: 'pain', text: 'Has no plan after the induction', severity: 'high' })
  add('journeys', { kind: 'cell', stageId: stages[2].id, lane: 'emotions', text: 'Guilty, avoids thinking about it', emotion: '2' })
  add('journeys', { kind: 'cell', stageId: stages[2].id, lane: 'opportunities', text: 'Notice the drop in visits and reach out before week 6' })
  add('heuristics', { heuristic: 'visibility', text: 'Members cannot see how often they have been, so a slipping routine goes unnoticed.', where: 'Booking website', severity: 'major' })
  add('questions', { text: 'When do new members stop coming, and what was happening then?', method: 'user-interviews' })

  // Hypotheses and validation plan.
  for (const h of [
    { statement: 'Most cancellations follow two or more weeks without a visit.', type: 'business', risk: 'high', basis: client },
    { statement: 'New members who book a second session with a trainer stay longer.', type: 'user', risk: 'medium' },
    { statement: 'A weekly visit summary would bring lapsing members back.', type: 'ux', risk: 'high' },
  ]) item = addHypothesis(item, h, { at }).item

  return { ...item, status: 'draft', updatedAt: at }
}
