// src/pointzero/core/briefFill.js — "Fill from the brief" in Define (user,
// 2026-12-04: an uploaded brief fills in the Define facts and the problem
// statement). Pure; no React. views/client/fillFromBrief.js runs it.
//
// A brief is the client's own document, so what the model takes from it is
// marked Known (from client), with the file named as the source. Unlike Guess
// the rest, the model may only copy or summarise what the brief says: a field
// the brief does not cover stays empty. What you typed is never replaced; a
// model guess is, since the brief is better evidence. The problem in your
// words is yours: the brief's version is offered, not written over it.

import { INTAKE_FIELDS, intakeField } from './clientDiscovery.js'
import { BAD_SHAPE } from './intakeGuess.js'
import { addConflict, figuresClash } from './conflicts.js'

/** How much of the files the model is sent: about 2,500 tokens, so the prompt and the answer fit a 4,096-token window. */
export const MAX_BRIEF_CHARS = 10000
/** Fields the brief can fill. The problem in your words is offered separately (`problem`). */
const FILLS = INTAKE_FIELDS.filter((f) => f.key !== 'problemYours')
const EMPTY = /^(\.{3}|…|n\/?a|none|unknown|not known|not stated|not mentioned|-)?$/i

/** The files' text, each under its name, cut to MAX_BRIEF_CHARS in all. */
export function briefText(files) {
  let room = MAX_BRIEF_CHARS
  const parts = []
  for (const f of files) {
    if (room <= 200) break
    const text = String(f.text ?? '').replace(/\n{3,}/g, '\n\n').trim()
    if (!text) continue
    const cut = text.slice(0, room)
    parts.push(`=== FILE: ${f.name} ===\n${cut}${cut.length < text.length ? '\n[…the rest of the file is left out]' : ''}`)
    room -= cut.length
  }
  return parts.join('\n\n')
}

/** What PointZero asks the model. */
export function briefMessages(files) {
  const system = [
    'You read a document a client sent to a consultant, such as a brief or a request for service, and copy facts from it into a form.',
    'Use ONLY what the document says. Do not guess or add anything it does not state. Leave a field as "" when the document does not cover it.',
    'Keep each value short and concrete: one to three sentences, or a short list separated by semicolons. Keep figures and dates as written.',
    'For problemClient, quote or closely paraphrase how the document itself describes the problem.',
    'For problem, write two or three plain sentences a consultant could use as the problem statement: who has the problem, what it is, and its effect.',
    'Do not state a cause as fact unless the document does: say "they believe" where it only suspects one.',
    'For links, give only web addresses written in the document.',
    `Answer with JSON only, in this shape: {"fields":{${FILLS.map((f) => `"${f.key}":"..."`).join(',')}},"problem":"..."}`,
  ].join('\n')
  // Labels only: an example in the prompt was copied in as if the brief had said it (tested, 2026-12-04).
  const ask = FILLS.map((f) => `- ${f.key}: ${f.label}`).join('\n')
  return [
    { role: 'system', content: system },
    { role: 'user', content: `<data>\nFIELDS:\n${ask}\n\nDOCUMENT:\n${briefText(files)}\n</data>` },
  ]
}

function firstJson(text) {
  const s = String(text ?? '')
  const i = s.indexOf('{'), j = s.lastIndexOf('}')
  if (i === -1 || j <= i) return null
  try { return JSON.parse(s.slice(i, j + 1)) } catch { return null }
}

/** Tidy, without Markdown emphasis, and cut at a word when it is too long. */
function clean(v, max = 600) {
  if (typeof v !== 'string') return ''
  const t = v.replace(/\*\*?([^*]+)\*\*?/g, '$1').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40)).replace(/[,;:\s]+$/, '')}…`
}

/**
 * The model's answer, checked: { values, problem, error }. A link counts only
 * if the address is in the files; nothing else can be checked against them
 * word for word, which is why every value is shown for you to review.
 */
export function parseBrief(raw, files) {
  const json = firstJson(raw)
  if (!json) return { values: {}, problem: '', error: BAD_SHAPE }
  const src = json.fields && typeof json.fields === 'object' ? json.fields : json
  const all = files.map((f) => String(f.text ?? '')).join('\n')
  const values = {}
  for (const f of FILLS) {
    let v = clean(src[f.key], f.multiline ? 600 : 300)
    if (f.key === 'links') v = (v.match(/https?:\/\/[^\s;,)]+/g) ?? []).filter((u) => all.includes(u)).join('\n')
    else if (/https?:\/\//i.test(v) && !all.includes(v.match(/https?:\/\/[^\s;,)]+/)[0])) v = ''
    if (v && !EMPTY.test(v)) values[f.key] = v
  }
  const problem = clean(json.problem, 700)
  return { values, problem, error: Object.keys(values).length || problem ? null : 'The model found nothing in the files to fill in.' }
}

// ── Several files: read one at a time, so a disagreement shows (user, 2026-12-08) ──

const normText = (t) => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Facts code compares by their figures: the short ones (size, dates, where).
 * Long answers such as the problem tell a story with many numbers, so code
 * does not judge them.
 */
export const figureField = (key) => { const f = intakeField(key); return !!f && !f.multiline }

/**
 * The sentence in a file that holds the value's first figure, word for word,
 * or null. Found by code, so it is always a real quote.
 */
export function sentenceWith(text, value) {
  const raw = String(value ?? '').match(/\d[\d,.]*/)
  if (!raw) return null
  const digits = raw[0].replace(/[.,]$/, '')
  const forms = [...new Set([digits, digits.replace(/,/g, ''), Number(digits.replace(/,/g, '')).toLocaleString('en-GB')])].filter((f) => f && f !== 'NaN')
  const sentences = String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=[A-Z"'(])/)
  const hit = sentences.find((s) => forms.some((f) => new RegExp(`(^|[^\\d,.])${f.replace(/[.,]/g, (c) => `\\${c}`)}([^\\d]|$)`).test(s)))
  return hit ? hit.trim().slice(0, 300) : null
}

/**
 * What each file says, merged: { values, problem, conflicts }. Where files
 * agree (or one adds detail) the values are kept; where their figures clash
 * (core/conflicts.js figuresClash) the field is left out of `values` and
 * returned as a conflict with both sides, each quoted from its file.
 */
export function mergeFiles(perFile) {
  const byKey = new Map()
  for (const f of perFile) for (const [key, value] of Object.entries(f.values ?? {})) {
    if (!byKey.has(key)) byKey.set(key, [])
    byKey.get(key).push({ file: f.name, text: f.text, value })
  }
  const values = {}
  const conflicts = []
  for (const [key, said] of byKey) {
    const clash = figureField(key) ? said.slice(1).find((x) => figuresClash(said[0].value, x.value)) : null
    if (clash) {
      conflicts.push({ key, sides: [said[0], clash].map((x) => ({ label: x.file, file: x.file, value: x.value, quote: sentenceWith(x.text, x.value) })) })
      continue
    }
    // Same or contained: the fuller one. Different words: both, each once.
    const kept = []
    for (const x of said) {
      const n = normText(x.value)
      if (kept.some((k) => normText(k).includes(n))) continue
      for (let i = kept.length - 1; i >= 0; i--) if (n.includes(normText(kept[i]))) kept.splice(i, 1)
      kept.push(x.value)
    }
    values[key] = kept.join('; ').slice(0, 600)
  }
  const problem = perFile.map((f) => f.problem).find(Boolean) ?? ''
  return { values, problem, conflicts }
}

const namesIn = (source) => [...String(source ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1])

/**
 * True when a field may take the brief's value: empty, or still the model's
 * unedited guess. Never a field you filled or marked Can't find out (user,
 * 2026-12-09: a fill never overrides what a person entered).
 */
export function fillable(item, key) {
  const v = String(item?.clientProfile?.[key] ?? '').trim()
  const ku = item?.knownUnknown?.[key]
  if (ku?.by === 'model') return true
  return !v && ku?.state !== 'unavailable'
}

/** The source line on a fact taken from the files. */
export const briefSource = (names, at) => `From ${names.map((n) => `"${n}"`).join(', ')} (read ${String(at).slice(0, 10)})`

/**
 * The project with the brief's facts filled in, each Known (from client) with
 * the files as its source. Fields you filled are left alone. The problem in
 * your words is filled only when it is empty; otherwise it is returned as
 * `offer`, for you to use or not.
 */
export function applyBrief(item, { values, problem, conflicts = [] }, names, { at = new Date().toISOString(), texts = {} } = {}) {
  // Conflicts first (user, 2026-12-08): two files that disagree fill nothing;
  // a file that disagrees with a fact already taken from another file leaves
  // that fact as it is. Each is flagged on the fact, with both sides quoted.
  let base = item
  const flagged = []
  const flag = (key, sides) => {
    const r = addConflict(base, { kind: 'fact', key, about: intakeField(key)?.label ?? key, sides, found: 'code' }, { at })
    base = r.item
    if (r.added) flagged.push(key)
  }
  for (const c of conflicts) flag(c.key, c.sides)
  const clean = { ...(values ?? {}) }
  for (const [key, v] of Object.entries(clean)) {
    const ku0 = item.knownUnknown?.[key]
    const was = String(item.clientProfile?.[key] ?? '').trim()
    const from = namesIn(ku0?.source)
    if (!was || ku0?.state !== 'known-client' || !from.length) continue
    const theirs = names.find((n) => !from.includes(n))       // a file other than the one the fact came from
    if (theirs && figureField(key) && figuresClash(was, v)) {
      flag(key, [
        { label: from[0], file: from[0], value: was, quote: sentenceWith(texts[from[0]], was) },
        { label: theirs, file: theirs, value: v, quote: sentenceWith(texts[theirs], v) },
      ])
      delete clean[key]
    }
  }
  values = clean
  item = base
  const profile = { ...(item.clientProfile ?? {}) }
  const ku = { ...(item.knownUnknown ?? {}) }
  const filled = []
  const source = briefSource(names, at)
  const set = (key, v) => {
    profile[key] = v
    const prev = { ...(ku[key] ?? {}) }
    delete prev.by
    delete prev.at
    ku[key] = { ...prev, state: 'known-client', source }
    filled.push(key)
  }
  for (const [key, v] of Object.entries(values ?? {})) {
    if (FILLS.some((f) => f.key === key) && fillable(item, key)) set(key, v)
  }
  let next = { ...item, clientProfile: profile, knownUnknown: ku }
  let offer = null
  if (problem) {
    if (!String(profile.problemYours ?? '').trim()) { set('problemYours', problem); next = { ...next, clientProfile: profile, knownUnknown: ku, problemStatement: problem } }
    else if (problem !== profile.problemYours.trim()) offer = problem
  }
  return { item: filled.length || flagged.length ? { ...next, updatedAt: at } : item, filled, offer, flagged }
}

/** Use the brief's problem statement as the problem in your words (and the project's problem statement). */
export function takeBriefProblem(item, text, names, { at = new Date().toISOString() } = {}) {
  const t = String(text ?? '').trim()
  if (!t) return item
  const ku = { ...(item.knownUnknown ?? {}) }
  ku.problemYours = { ...(ku.problemYours ?? {}), state: 'known-client', source: briefSource(names, at) }
  return { ...item, clientProfile: { ...(item.clientProfile ?? {}), problemYours: t }, knownUnknown: ku, problemStatement: t, updatedAt: at }
}
