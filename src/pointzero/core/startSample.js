// src/pointzero/core/startSample.js — the start page filled in with a
// made-up project, at a later step (user, 2026-12-03: Show me should always
// show a control in context, never leave you on a page without it).
//
// /?sample=questions, path, client-questions or client-path opens the start
// at that step with Northgate Gyms, the same made-up client the path page's
// examples use. Nothing is saved: it is the start screen with answers typed
// in for you, and Start or Save as draft still save only when you choose.

import { readStart, questionsToAsk, recommend } from './questionnaire.js'
import { timeBox, timeBoxFor } from './pathBuilder.js'

export const START_SAMPLES = ['questions', 'path', 'client-questions', 'client-path']

const IDEA = 'Independent gym owners lose new members in the first 90 days because they cannot see who has stopped coming until the membership lapses.'
const CLIENT = 'Northgate Gyms, a chain of five independent gyms, asked us why so many new members cancel in their first 90 days and what to do about it.'

/**
 * The start's state for a sample, or null for anything else. The answers are
 * marked as typed by you, as if you had answered them, so every question
 * shows its answered state.
 */
export function startSample(name) {
  if (!START_SAMPLES.includes(name)) return null
  const client = name.startsWith('client')
  const statement = client ? CLIENT : IDEA
  const fromStart = readStart(statement)
  const asked = questionsToAsk(fromStart, 1).map((q) => q.key)
  const answers = {
    situation: { value: client ? 'client' : 'idea', by: 'you' },
    time: { value: '1h', by: 'you' },
    research: { value: 'no', by: 'you' },
    ...(client ? { clientName: { value: 'Northgate Gyms', by: 'you' } } : {}),
  }
  const base = { statement, fromStart, asked, answers, typeChoice: client ? 'client' : null, step: 'questions', selection: [], settings: {}, pathFrom: null, box: null }
  if (!name.endsWith('path')) return base
  const all = { ...fromStart, ...answers, ...(client ? { projectType: { value: 'client', by: 'you' } } : {}) }
  const rec = recommend(all)
  const minutes = timeBoxFor(all.time?.value)
  const t = minutes ? timeBox([...rec.outputs], minutes) : null
  return {
    ...base,
    step: 'path',
    selection: t ? t.selection : [...rec.outputs],
    settings: t ? t.settings : {},
    pathFrom: `${rec.outputs.join()}|${minutes ?? ''}`,
    box: t ? { minutes, text: `You have ${minutes === 15 ? '15 minutes' : 'about an hour'}. ${t.text}` } : null,
  }
}
