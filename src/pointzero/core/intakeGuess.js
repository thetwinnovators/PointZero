// src/pointzero/core/intakeGuess.js — "Guess the rest" in Define (user,
// 2026-12-02: let the model take its best guess, from what it knows or
// assumes; the person reviews it). The model fills only empty fields; every
// guess is saved as Assumed and marked as the model's, so it never counts as
// known and the tracker still shows it as worth finding out.
//
// Not guessed: the client's name (yours to give), the problem in your words
// (already there), the problem in the client's words (a made-up quote is
// worse than none) and links (a guessed address may not exist).

import { INTAKE_FIELDS, clientFacts, maskClient } from './clientDiscovery.js'

/** Said when the model's answer is not the JSON asked for (shared with clientResearch.js). */
export const BAD_SHAPE = 'The model did not answer in the expected shape.'
/** Said when the model sends back nothing (shared with Fill from the brief). */
/** Said when a thinking model used its whole answer on thinking. */
export const ALL_THINKING = 'The model spent its whole answer thinking and wrote nothing. Pick a non-thinking model in Settings.'
export const NOTHING_BACK = 'The model sent back nothing. Ollama may be offline, or the model failed to load.'

const NEVER = new Set(['clientName', 'problemYours', 'problemClient', 'links'])

/** The fields a guess may fill: empty now, and not one of NEVER. */
export function guessableFields(item) {
  return INTAKE_FIELDS.filter((f) => !NEVER.has(f.key) && !String(item?.clientProfile?.[f.key] ?? '').trim() && item?.knownUnknown?.[f.key]?.state !== 'unavailable')
}

/** What PointZero asks the model. Facts are masked when Anonymize is on. */
export function guessMessages(item) {
  const fields = guessableFields(item)
  const system = [
    'You help a consultant prepare to meet a client. Some facts about the client are not filled in yet. Give your best guess for each one listed under TO GUESS.',
    'If you actually know this organisation, use what you know. Otherwise guess what is typical for a business like this, given the problem. A person will check every guess with the client.',
    'Keep each guess short and concrete, one or two sentences. Never invent names of people, quotes or web addresses. Leave a field as "" when you cannot make a sensible guess.',
    `Answer with JSON only, in this shape: {"fields":{${fields.map((f) => `"${f.key}":"..."`).join(',')}}}`,
  ].join('\n')
  const ask = fields.map((f) => `- ${f.key}: ${f.label} (for example: ${f.example})`).join('\n')
  return [
    { role: 'system', content: system },
    { role: 'user', content: `<data>\nFACTS:\n${clientFacts(item)}\n\nTO GUESS:\n${ask}\n</data>` },
  ]
}

function firstJson(text) {
  const s = String(text ?? '')
  const i = s.indexOf('{'), j = s.lastIndexOf('}')
  if (i === -1 || j <= i) return null
  try { return JSON.parse(s.slice(i, j + 1)) } catch { return null }
}

const PLACEHOLDER = /^(\.{3}|…|n\/?a|none|unknown|not known|-|"")?$/i
/** A non-answer dressed as one: "No specific deadlines mentioned", "Not stated in the facts". */
const NON_ANSWER = /^(no|not|none)\b.{0,40}\b(mentioned|given|stated|provided|specified|known|available)\b/i

/** The usable guesses in the model's answer: { values: {key: text}, problem }. */
export function parseGuess(raw, item) {
  const json = firstJson(raw)
  if (!json) return { values: {}, problem: BAD_SHAPE }
  const src = json.fields && typeof json.fields === 'object' ? json.fields : json
  const values = {}
  for (const f of guessableFields(item)) {
    const v = typeof src[f.key] === 'string' ? src[f.key].replace(/\s+/g, ' ').trim().slice(0, 400) : ''
    if (v && !PLACEHOLDER.test(v) && !NON_ANSWER.test(v) && !/https?:\/\//i.test(v)) values[f.key] = v
  }
  return { values, problem: Object.keys(values).length ? null : 'The model made no usable guesses.' }
}

/**
 * The project with the guesses filled in: each one Assumed and marked as the
 * model's (`by: 'model'`). A field filled meanwhile is left alone. When
 * Anonymize is on, the client's name is replaced with the alias if the model
 * wrote it.
 */
export function applyGuess(item, values, { at = new Date().toISOString() } = {}) {
  const profile = { ...(item.clientProfile ?? {}) }
  const ku = { ...(item.knownUnknown ?? {}) }
  const filled = []
  for (const [key, v] of Object.entries(values)) {
    if (String(profile[key] ?? '').trim()) continue
    if (!guessableFields(item).some((f) => f.key === key)) continue
    profile[key] = maskClient(v, item)
    ku[key] = { ...(ku[key] ?? {}), state: 'assumed', by: 'model', at }
    filled.push(key)
  }
  return { item: filled.length ? { ...item, clientProfile: profile, knownUnknown: ku, updatedAt: at } : item, filled }
}

/** True while a field still holds the model's guess, unreviewed. */
export const isGuess = (item, key) => item?.knownUnknown?.[key]?.by === 'model' && !!String(item?.clientProfile?.[key] ?? '').trim()
