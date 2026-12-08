// src/pointzero/core/questionsPrompt.js — what Agent .0 is asked when it
// drafts "Questions to ask" (questions-to-ask/PLAN.md, approved 2026-12-08):
// one call per audience, the gaps code found (G1, G2…), the people the
// project names and the questions already recorded. The answer's shape is a
// JSON schema checked by the model-call layer; the content is checked by
// core/questions.js (checkDrafts). Text is masked by the caller.

import { fitText } from '../lib/llm/context.js'
import { AUDIENCES, Q_TYPES, METHODS, PER_AUDIENCE } from './questions.js'

export const QUESTIONS_SYSTEM = [
  'You help a consultant prepare questions to ask in a client meeting. Write one question for each GAP you are given, in the audience you are given.',
  `Definitions: ${Q_TYPES.map((t) => `a ${t.label.toLowerCase()} ${t.text.charAt(0).toLowerCase()}${t.text.slice(1)}`).join(' ')}`,
  'Rules: one sentence a person can read aloud, under 25 words, ending in one question mark, one question only, neutral wording that does not suggest the answer.',
  'Ask "why", "how often" or "how many" when the gap needs a reason or a number; ask yes or no only when the answer decides something.',
  '"why" names the gap in this project in under 40 words. "answerEffect" says in one short line what a good answer changes, naming the item.',
  '"askWho" is a person or role from PEOPLE, or a role; never a new name.',
  'Use only the facts and gaps given. Never invent a name, number, date or source. If a gap needs no question, leave it out. No greeting, no advice. Answer with JSON only.',
].join('\n')

/** The answer's shape. The checker reads type, required, enum and maxItems; the rest guides Ollama. */
export function questionsSchema(max = PER_AUDIENCE) {
  return {
    type: 'object',
    required: ['questions'],
    properties: {
      questions: {
        type: 'array',
        maxItems: max,
        items: {
          type: 'object',
          required: ['gap', 'text', 'type', 'why', 'answerEffect', 'method'],
          properties: {
            gap: { type: 'string', pattern: '^G[0-9]{1,2}$' },
            text: { type: 'string', maxLength: 200 },
            type: { type: 'string', enum: Q_TYPES.map((t) => t.value) },
            askWho: { type: 'string', maxLength: 60 },
            why: { type: 'string', maxLength: 280 },
            answerEffect: { type: 'string', maxLength: 140 },
            method: { type: 'string', enum: METHODS.map((m) => m.value) },
          },
        },
      },
    },
  }
}

/** How many gaps one call carries: the answer must fit the 4,096-token window. */
export const GAPS_PER_CALL = 8

/**
 * The messages for one audience. `gaps` are already in order and masked;
 * `followUps` asks for up to two questions for a single answered gap.
 */
export function questionsMessages({ audience, gaps, people = [], existing = [], followUps = false, budget = 1600 }) {
  const a = AUDIENCES.find((x) => x.value === audience) ?? AUDIENCES[0]
  const lines = [
    `AUDIENCE: ${a.label}. ${a.who}`,
    followUps ? 'Write up to 2 follow-up questions for G1. They go deeper into the answer; they do not repeat it.' : `Write at most one question per gap, at most ${Math.min(gaps.length, PER_AUDIENCE)} in all.`,
    '',
    'GAPS:',
    ...gaps.map((g, i) => `G${i + 1} [${g.type}${g.need ? `; needs a ${g.need}` : ''}; supports: ${g.labels.join(', ')}] ${g.about}`),
  ]
  if (people.length) lines.push('', `PEOPLE: ${people.join('; ')}`)
  if (existing.length) lines.push('', 'ALREADY ASKED (do not repeat):', ...existing.slice(0, 12).map((t) => `- ${String(t).slice(0, 160)}`))
  const data = fitText(lines.join('\n'), budget).text
  const shape = '{"questions":[{"gap":"G1","text":"...?","type":"clarification","askWho":"...","why":"...","answerEffect":"...","method":"meeting"}]}'
  return [
    { role: 'system', content: `${QUESTIONS_SYSTEM}\nShape: ${shape}\ntype is one of ${Q_TYPES.map((t) => t.value).join(', ')}; method is one of ${METHODS.map((m) => m.value).join(', ')}.` },
    { role: 'user', content: `<data>\n${data}\n</data>` },
  ]
}
