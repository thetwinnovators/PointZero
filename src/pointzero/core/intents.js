// src/pointzero/core/intents.js — what a project is for, in the person's own
// terms (user, 2026-12-06: "help the users focus on their own intentions and
// not one that is premade for them"). Replaces the two fixed kinds of project
// as the way projects are started, labelled and listed. Pure; no React.
//
// You can pick one intent, several, or all (user, 2026-12-06). Each brings a
// curated set of outputs (a preset, outputs.js); the path is their union, in
// the catalog's order, and the path builder adds what they need first. The
// type follows: only "understand a client" opens the client phases; a client
// with anything else is "idea and users" (mixed); the rest open Problem definition,
// Analyse, Decide, Build.
//
// Stored as a start answer, intakeAnswers.intent = { value: [keys], label },
// beside the situation: no new field on the server. Older projects get theirs
// from their type.

import { presetOf, OUTPUT_KEYS } from './outputs.js'

export const INTENTS = [
  {
    key: 'problem',
    starter: 'I have a problem statement that I want to solve',
    seed: 'I have a problem I want to solve: ',
    label: 'Solve a problem',
    outcome: 'A solution plan: product requirements and a technical specification.',
    preset: 'solveProblem',
  },
  {
    key: 'client',
    starter: "I need to understand my client's and their users' needs",
    seed: "I need to understand my client's needs and their users' needs: ",
    label: "Understand a client's needs",
    outcome: 'Hypotheses with a validation plan and an interview guide.',
    preset: 'clientNeeds',
  },
  {
    key: 'validate',
    starter: 'I want to validate an idea or a concept',
    seed: 'I want to validate an idea or a concept: ',
    label: 'Validate an idea',
    outcome: 'A verdict (Build, Validate, Park or Drop) and the evidence behind it.',
    preset: 'shouldIBuild',
  },
  {
    key: 'other',
    starter: 'Other (enter your own text)',
    seed: null,
    label: 'Your own goal',
    outcome: 'What you described, on a path PointZero proposes and you edit.',
    preset: null,
  },
]

const BY_KEY = Object.fromEntries(INTENTS.map((i) => [i.key, i]))
export const intentByKey = (key) => BY_KEY[key] ?? null
const known = (keys) => (Array.isArray(keys) ? keys : keys ? [keys] : []).filter((k) => BY_KEY[k])
/** The chosen intents with a curated path (all but Other). */
const curated = (keys) => known(keys).filter((k) => BY_KEY[k].preset)

/** The project type the chosen intents open; null when only Other (or none) is chosen. */
export function typeForIntents(keys) {
  const c = curated(keys)
  if (!c.length) return null
  if (c.includes('client')) return c.length === 1 ? 'client' : 'mixed'
  return 'idea'
}

/** The outputs the chosen intents bring together, in the catalog's order. */
export function outputsForIntents(keys) {
  const want = new Set(curated(keys).flatMap((k) => presetOf(BY_KEY[k].preset)?.outputs ?? []))
  return OUTPUT_KEYS.filter((k) => want.has(k))
}

/** Their names together, for labels: "Solve a problem + Validate an idea". */
export const intentsLabel = (keys) => known(keys).map((k) => BY_KEY[k].label).join(' + ')

/**
 * The answers the intents give before any question: the situation and the
 * outputs, recorded as from the start, so the quick questions do not ask
 * them again. Only Other (or nothing) gives none.
 */
export function intentAnswers(keys) {
  const c = curated(keys)
  if (!c.length) return {}
  const situation = c.includes('client') ? 'client' : c.includes('validate') ? 'idea' : 'exploring'
  return { situation: { value: situation, by: 'start' }, outputs: { value: 'intents', by: 'start' } }
}

/**
 * A saved project's intents: those chosen at the start, else from its type
 * (user, 2026-12-06: existing projects keep everything). Client projects are
 * "Understand a client's needs"; idea projects "Validate an idea".
 */
export function intentsOf(item) {
  const chosen = known(item?.intakeAnswers?.intent?.value)
  if (chosen.length) return chosen
  if (item?.projectMode === 'client_discovery' || item?.projectType === 'client') return ['client']
  return ['validate']
}

/** The first of a project's intents, for a single icon or chip. */
export const intentOf = (item) => BY_KEY[intentsOf(item)[0]]

/** Whether a project's path asks for a verdict, so Decide has something to show. */
export function wantsVerdict(item) {
  if (item?.stage5) return true    // a scorecard already made is always shown
  const outputs = Array.isArray(item?.desiredOutputs) ? item.desiredOutputs.map((o) => (typeof o === 'string' ? o : o?.key)) : null
  if (outputs && outputs.length) return outputs.includes('scorecard')
  const keys = intentsOf(item)
  return !(keys.length === 1 && keys[0] === 'problem')
}
