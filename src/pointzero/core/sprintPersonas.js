// src/pointzero/core/sprintPersonas.js — hypothesis personas, each with its
// empathy map, for a product project (user, 2026-12-03: the Empathy map
// output shows in Define). The persona entries are the same as Understand a
// client's (core/discovery.js 'personas'), so the cards, the form, the report
// and the output state need nothing new. Only what the model reads differs:
// the problem, the interview answers and the intent-driven discovery instead
// of a client intake.

import { liveAnswersText } from './interviewAnswers.js'

const clip = (t, n) => String(t ?? '').trim().slice(0, n)

/** What the persona draft reads from the project, or '' when there is nothing yet. */
export function personaFacts(item) {
  const parts = []
  if (clip(item?.title, 200)) parts.push(`Project: ${clip(item.title, 200)}`)
  if (clip(item?.problemStatement, 1200)) parts.push(`Problem: ${clip(item.problemStatement, 1200)}`)
  const live = liveAnswersText(item)
  if (live) parts.push(`Interview answers:\n${clip(live, 1600)}`)
  else if (clip(item?.problemDiscovery, 1600)) parts.push(`Simulated interview (not real people):\n${clip(item.problemDiscovery, 1600)}`)
  if (clip(item?.intentDiscovery, 1400)) parts.push(`Intent-driven discovery:\n${clip(item.intentDiscovery, 1400)}`)
  return parts.join('\n\n')
}

/** True when there is enough to draft from: a problem statement at least. */
export function canDraftPersonas(item) {
  return !!clip(item?.problemStatement, 10)
}

/** The messages for the model. `existing` are the persona descriptions already recorded. */
export function sprintPersonaMessages(item, existing = []) {
  const system = [
    'You help someone check a product idea before building it. Draft 2 to 4 hypothesis personas: the main kinds of people who have the problem in FACTS. Describe types of people only; never name or describe a real individual.',
    'Everything you write is a hypothesis to check with real users. Use only the facts given; never invent names, numbers, quotes or events.',
    'Answer with JSON only, in this shape: {"personas":[{"who":"...","goals":"...","frustrations":"...","behaviours":"...","context":"...","says":"...","thinks":"...","feels":"..."}]}',
    'who: a short description of the kind of person. says, thinks and feels complete an empathy map with goals (gains), frustrations (pains) and behaviours (does): says is the kind of thing they might say, in your own words; thinks is what they may think but not say; feels is how they may feel. No names, ages or quotes.',
  ].join('\n')
  const parts = [`FACTS:\n${personaFacts(item) || 'None yet.'}`]
  if (existing.length) parts.push(`ALREADY RECORDED (do not repeat):\n${existing.slice(0, 8).map((s) => `- ${clip(s, 140)}`).join('\n')}`)
  return [{ role: 'system', content: system }, { role: 'user', content: `<data>\n${parts.join('\n\n')}\n</data>` }]
}
