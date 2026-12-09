// src/pointzero/core/questionnaire.js — the quick questions after the start
// box (One Start, Curated Path update §3.2, CP-2, CP-10; phase P2), the
// project type they imply, and the outputs they recommend. Pure; no React.
//
// Rules (§3.2): never ask what the start text already says; 3 to 7
// questions; at most 2 rounds (the second only when an answer opens a
// follow-up, such as the client's name); every question says why it is
// asked in one line, and can be skipped or left to Copilot.
//
// "Let Copilot decide" records the answer as assumed, never as yours
// (`by: 'copilot'`), using the rule in decideFor() so it works with Copilot
// off. The project type is inferred by code and can be overridden.

import { PRESETS, presetOf, outputOf } from './outputs.js'

/** An answer: { value, by: 'you' | 'copilot' | 'skipped', at }. */
export const answered = (a) => !!a && a.by !== 'skipped' && a.value != null && a.value !== ''

export const QUESTIONS = [
  { key: 'situation', round: 1, title: "What's the situation?", why: 'It decides what kind of outputs make sense: a verdict for an idea, hypotheses for a client.',
    options: [
      { value: 'idea', label: 'I want to validate my own idea', text: 'Find out whether something I might build is worth building.' },
      { value: 'client', label: "I want to solve a client's problem", text: 'I am working for, or preparing to meet, a client.' },
      { value: 'product', label: 'I want to improve a product I already have', text: 'Understand how it is used and where it falls short.' },
      { value: 'exploring', label: 'I want to explore a problem in a specific domain', text: 'No idea or client yet: find what is worth solving.' },
    ] },
  { key: 'known', round: 1, kind: 'text', optional: true, title: 'What do you already know?', why: 'PointZero researches what you do not know, and keeps its suggestions inside your limits.',
    placeholder: 'Example: Five interviews say people hate waiting. Fixed: UK only, no new hires.', none: 'Very little' },
  { key: 'outputs', round: 1, title: 'What do you want to walk away with?', why: 'Your path is built from this; you can change it before anything runs.',
    options: [
      ...PRESETS.map((p) => ({ value: p.key, label: p.name, text: p.text })),
      { value: 'recommend', label: 'Not sure, recommend for me', text: 'PointZero proposes outputs from your answers.' },
    ] },
  { key: 'audience', round: 1, title: 'Who will see the result?', why: 'It sets the tone, the report sections, and whether exports hide names.',
    options: [
      { value: 'me', label: 'Just me', text: 'Working notes are fine.' },
      { value: 'team', label: 'My team', text: 'Shared inside your organization using a team link.' },
      { value: 'client', label: 'A client', text: 'Share-safe: names can be masked.' },
      { value: 'investors', label: 'Investors', text: 'Short, with the evidence up front.' },
    ] },
  { key: 'time', round: 1, title: 'How much time do you have now?', why: 'It decides how long your path is and how deep each step goes.',
    options: [
      { value: '15m', label: '15 minutes', text: 'The shortest useful path.' },
      { value: '1h', label: 'About an hour', text: 'The usual depth.' },
      { value: 'deep', label: 'As long as it takes', text: 'More detail and checking.' },
    ] },
  { key: 'research', round: 1, title: 'Can PointZero search the web for recent sources?', why: 'Recent sources make the evidence stronger; your search words leave this computer.',
    options: [
      { value: 'yes', label: 'Yes', text: 'Search the web through your search service.' },
      { value: 'no', label: 'No', text: 'Use only what you give and the model knows.' },
    ] },
  // Round 2: only when the situation is a client's problem.
  { key: 'clientName', round: 2, kind: 'text', optional: true, when: (a) => a.situation?.value === 'client', title: "What is the client's name?", why: 'It stays on this computer; turn on Anonymize to keep it out of prompts and reports.',
    placeholder: 'Example: Northwind Pharmacies', none: 'Leave it out' },
]
export const MAX_QUESTIONS = 7
export const MAX_ROUNDS = 2
const BY_KEY = Object.fromEntries(QUESTIONS.map((q) => [q.key, q]))
export const questionOf = (k) => BY_KEY[k] ?? null

// What the start text already says (§3.2 "never ask what is already known").
// Word rules, so the same text always gives the same answer.
const SITUATION_RULES = [
  ['client', /\b(my|a|our|the) clients?\b|\bclient'?s\b|\bfor a client\b|\bcustomer'?s business\b|\bstakeholders?\b|\bpitch(ing)? to\b/i],
  ['product', /\b(my|our) (product|app|service|website|platform|users)\b|\bunderstand (my|our) users\b|\balready (have|built|launched)\b/i],
  ['idea', /\b(my|an|this) idea\b|\bidea i\b|\bwant to (build|start|launch|make)\b|\bshould i build\b|\bstartup\b|\btest an idea\b/i],
  ['exploring', /\bjust exploring\b|\bexplor(e|ing) (a|the) (problem|space)\b/i],
]
const RESEARCH_RULES = [['no', /\b(no|without|don'?t|do not) (web|internet|online) (search|research)\b|\boffline\b/i]]

/** Answers the start text gives, marked as read from it. */
export function readStart(text) {
  const t = String(text ?? '')
  const out = {}
  const s = SITUATION_RULES.find(([, re]) => re.test(t))
  if (s) out.situation = { value: s[0], by: 'start' }
  const r = RESEARCH_RULES.find(([, re]) => re.test(t))
  if (r) out.research = { value: r[0], by: 'start' }
  return out
}

/**
 * The questions to ask now: those of this round not already answered (by
 * the start text or earlier), whose condition holds, at most MAX_QUESTIONS
 * in all rounds together.
 */
export function questionsToAsk(answers = {}, round = 1) {
  if (round > MAX_ROUNDS) return []
  const askedBefore = QUESTIONS.filter((q) => q.round < round && !(answers[q.key]?.by === 'start') && (!q.when || q.when(answers))).length
  const left = Math.max(0, MAX_QUESTIONS - askedBefore)
  return QUESTIONS.filter((q) => q.round === round && !answers[q.key] && (!q.when || q.when(answers))).slice(0, left)
}

/** Whether another round is needed after these answers. */
export const needsRound2 = (answers) => questionsToAsk(answers, 2).length > 0

/** "Let Copilot decide": a reasonable answer from the others, recorded as assumed. */
export function decideFor(key, answers = {}) {
  const situation = answers.situation?.value
  switch (key) {
    case 'situation': return 'exploring'
    case 'outputs': return 'recommend'
    case 'audience': return situation === 'client' ? 'client' : 'me'
    case 'time': return '1h'
    case 'research': return 'no'   // the privacy-preserving choice when nobody said yes
    default: return ''
  }
}

// ── Project type (§3.6, CP-10) ────────────────────────────────────────────────

export const PROJECT_TYPES = {
  idea: { key: 'idea', label: 'Evaluating an idea', text: 'Your path can end in a verdict (Build, Validate, Park or Drop), computed by PointZero, if you include the scorecard.' },
  client: { key: 'client', label: 'Client discovery', text: "Everything is a hypothesis to check with the client; there is no verdict, and the client's name can be masked in prompts and exports." },
  mixed: { key: 'mixed', label: 'Idea and users', text: 'Hypotheses about the people and the business, and a verdict too if you add the scorecard.' },
}

/** The type the answers point to, and why; an override (`answers.projectType`, by you) wins. */
export function inferProjectType(answers = {}) {
  if (answers.projectType?.by === 'you' && PROJECT_TYPES[answers.projectType.value]) {
    return { type: answers.projectType.value, why: 'You chose it.', overridden: true }
  }
  const s = answers.situation?.value
  const audience = answers.audience?.value
  if (s === 'client') return { type: 'client', why: "You said it is a client's problem.", overridden: false }
  if (s === 'product') return { type: 'mixed', why: 'You already have a product, so it is about its users as much as the idea.', overridden: false }
  if (s === 'idea' && audience === 'client') return { type: 'mixed', why: 'It is your idea, and a client will see the result.', overridden: false }
  return { type: 'idea', why: s === 'idea' ? 'You said it is your own idea.' : 'Nothing points to a client or an existing product.', overridden: false }
}

// ── Why that type (user, 2026-12-03: "explain its conclusion") ───────────────

// What a description says that bears on the type. Read by rule, on this
// computer; each finding quotes the words it came from.
const SIGNALS = [
  { kind: 'client', says: 'a client', re: /\b(?:our|my|a|the) client\b|\bclients? (?:asked|hired|wants?|needs?)\b|\basked (?:us|me)\b|\bfor (?:a|our|my) client\b/i },
  { kind: 'product', says: 'a product you already have', re: /\b(?:our|my) (?:app|product|platform|service|tool|site|website|customers)\b|\bexisting (?:app|product|customers|users)\b/i },
  { kind: 'idea', says: 'something to build', re: /\bthe idea is\b|\bI (?:want|plan) to build\b|\b(?:an?|new) (?:app|tool|service|platform|product|device|sensor|marketplace|subscription)\b/i },
  { kind: 'people', says: 'the people it is for', re: /\b(?:users?|customers?|members?|owners?|freelancers?|patients|students|parents|shoppers|employees)\b/i },
]

/** A few words around a match, for a quote. */
function around(text, index, length) {
  const before = text.slice(0, index).match(/(?:\S+\s+){0,4}$/)?.[0] ?? ''
  const after = text.slice(index + length).match(/^\S*(?:\s+\S+){0,5}/)?.[0] ?? ''
  const start = index - before.length, end = index + length + after.length
  const quote = text.slice(start, end).replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim()
  return `${start > 0 ? '…' : ''}${quote}${end < text.length ? '…' : ''}`
}

/** What a description says about the kind of project: [{ kind, says, quote }]. */
export function readSignals(text = '') {
  const t = String(text)
  return SIGNALS.flatMap(({ kind, says, re }) => {
    const m = t.match(re)
    return m ? [{ kind, says, quote: around(t, m.index, m[0].length) }] : []
  })
}

const INTENT = { idea: 'idea', client: 'client', product: 'product' }
const TYPE_FOR = { idea: 'idea', client: 'client', product: 'mixed' }

/**
 * Why the project looks like its type, from your answers and your own words:
 * what you said you want, what your description says, and what that means.
 * @returns {string[]} sentences, in order
 */
export function explainProjectType(answers = {}, statement = '') {
  const inferred = inferProjectType(answers)
  const t = PROJECT_TYPES[inferred.type]
  const s = answers.situation
  const signals = readSignals(statement)
  const out = []
  if (inferred.overridden) out.push(`You chose ${t.label}.`)
  else if (answered(s)) {
    const said = optionLabel('situation', s.value).replace(/^I want to /, '').replace(/\bmy\b/g, 'your')
    out.push(s.by === 'copilot' ? `Agent .0 assumed you want to ${said}.` : `You want to ${said}.`)
  }
  const named = signals.filter((x) => x.kind !== 'people').slice(0, 2)
  if (named.length) out.push(`Your description points to ${named.map((x) => `${x.says} (“${x.quote}”)`).join(' and ')}.`)
  else out.push('Your description does not mention a client, a product you have, or something to build.')
  const people = signals.find((x) => x.kind === 'people')
  if (people && inferred.type !== 'client') out.push(`It also names the people it is for (“${people.quote}”), so their needs are part of the path.`)
  out.push(`So PointZero treats it as ${t.label.toLowerCase()}: ${t.text.charAt(0).toLowerCase()}${t.text.slice(1)}`)
  // Your words point elsewhere than the type: say so, and how to change it.
  const other = named.map((x) => TYPE_FOR[INTENT[x.kind]]).find((k) => k && k !== inferred.type)
  if (other) out.push(`If it is really ${other === 'client' ? 'for a client' : other === 'mixed' ? 'about a product you have' : 'your own idea'}, choose ${PROJECT_TYPES[other].label} under Change intent.`)
  else if (s?.value === 'exploring' && !named.length) out.push('With no idea yet, you can score ideas as they come up; choose Idea and users to start from the people instead.')
  return out
}

/** The existing workspace a type opens in, until the path-driven workspace (P4). */
export const modeForType = (type) => (type === 'client' ? 'client_discovery' : 'idea')

/** The type of a saved project: stored, or from its older mode field. */
export const projectTypeOf = (item) => (PROJECT_TYPES[item?.projectType] ? item.projectType : item?.projectMode === 'client_discovery' ? 'client' : 'idea')

// ── Recommendation ("Recommend for me", CP-4) ─────────────────────────────────

// The preset each type starts from; a client starts from Understand a client's needs (user, 2026-12-09).
const BY_TYPE = { idea: 'shouldIBuild', client: 'clientNeeds', mixed: 'understandUsers' }

// The presets that fit each type, the recommended one first (user, 2026-12-09):
// near-duplicates meant for another situation are left out of question 3.
const FITS = {
  client: ['clientNeeds', 'clientMeeting', 'understandUsers'],
  idea: ['shouldIBuild', 'solveProblem', 'understandUsers'],
  mixed: ['understandUsers', 'solveProblem', 'shouldIBuild'],
}

/** The preset recommended for these answers: the one "Not sure, recommend for me" starts from. */
export const recommendedPreset = (answers = {}) => BY_TYPE[inferProjectType(answers).type]

/** True once the answers say what kind of project it is: question 1, or a type you chose. */
const typeKnown = (answers) => answered(answers.situation) || answers.projectType?.by === 'you'

/** What a preset makes, by name: "Known vs unknown tracker, Stakeholder map, …". */
export const presetMakes = (key) => (presetOf(key)?.outputs ?? []).map((k) => outputOf(k)?.name).filter(Boolean).join(', ')

/**
 * The options of "What do you want to walk away with?" for these answers
 * (user, 2026-12-09): once the situation is known, only the presets that fit
 * it, the recommended one first and marked; before that, all of them. Each
 * says what it makes. A preset you picked that no longer fits stays listed.
 */
export function outputChoices(answers = {}) {
  // Nothing is marked Recommended on a guess: only once the situation is known.
  const known = typeKnown(answers)
  const rec = known ? recommendedPreset(answers) : null
  const keys = known ? [rec, ...FITS[inferProjectType(answers).type].filter((k) => k !== rec)] : PRESETS.map((p) => p.key)
  const picked = answers.outputs?.value
  if (picked && picked !== 'recommend' && presetOf(picked) && !keys.includes(picked)) keys.push(picked)
  return [
    ...keys.map((k) => { const p = presetOf(k); return { value: k, label: p.name, text: p.text, makes: presetMakes(k), recommended: k === rec } }),
    { value: 'recommend', label: 'Not sure, recommend for me', text: rec ? `Starts from ${presetOf(rec).name} and adds what your answers need.` : 'PointZero proposes outputs from your answers.' },
  ]
}

/**
 * The answers with question 3 pre-selected (user, 2026-12-09): once the
 * situation is known and question 3 has no answer, the recommended preset,
 * marked as Agent .0's choice, never as yours. A skip is kept.
 */
export function withOutputsDefault(answers = {}) {
  if (answers.outputs || !typeKnown(answers)) return answers
  return { ...answers, outputs: { value: recommendedPreset(answers), by: 'copilot' } }
}

/**
 * Outputs to propose from the answers, by rule. A preset you picked is used
 * as it is; "recommend" starts from the preset for the project type and adds
 * what the audience needs. The path builder adds prerequisites afterwards.
 */
export function recommend(answers = {}) {
  const picked = answers.outputs?.value
  const type = inferProjectType(answers).type
  // A preset you picked is used as it is; one pre-selected for you is the recommendation itself.
  if (picked && picked !== 'recommend' && presetOf(picked) && answers.outputs?.by !== 'copilot') return { outputs: [...presetOf(picked).outputs], from: presetOf(picked).name }
  const base = [...presetOf(BY_TYPE[type]).outputs]
  const add = (k) => { if (!base.includes(k)) base.push(k) }
  const audience = answers.audience?.value
  if (type === 'mixed') add('scorecard')
  if (audience === 'investors') add('summary')
  if (audience === 'client' && type !== 'idea') add('register')
  return { outputs: base, from: `${PROJECT_TYPES[type].label}${audience ? `, for ${optionLabel('audience', audience).toLowerCase()}` : ''}` }
}

export const optionLabel = (key, value) => questionOf(key)?.options?.find((o) => o.value === value)?.label ?? String(value ?? '')

/** The answers as one line each, for the project context and Copilot. */
export function answersSummary(answers = {}) {
  return QUESTIONS.filter((q) => answered(answers[q.key])).map((q) => {
    const a = answers[q.key]
    const v = q.options ? optionLabel(q.key, a.value) : a.value
    return `${q.title} ${v}${a.by === 'copilot' ? ' (assumed by Agent .0)' : a.by === 'start' ? ' (from what you wrote)' : ''}`
  })
}
