// src/pointzero/core/discovery.js — phases 2 and 3 of a client project
// (Client Discovery update §3.2, §3.3, CD-6, CD-7; phase D3): the business
// model as Canvas cards, the operations map, the stakeholder map, and the
// business, user and UI intents with the intent map and the screen inventory.
// Pure; no React.
//
// Every entry is labelled with where it came from, the same labels the
// hypothesis register uses (CD-5). A model draft is Pending review until the
// person accepts it, and counts for nothing until then: it is not on the
// maps, not in the gaps and not in the inventory. An entry can be sent to the
// register as a hypothesis; it stays linked, and once that hypothesis is
// checked the entry carries its label (Validated, Invalidated).
//
// Gaps in the intent map are found by code from the links. Conflicts are
// marked by the person; the model may suggest one, Pending review.

import { addReviewItems, decide, newReviewItem } from './review.js'
import { INTAKE_FIELDS, intakeField, maskClient, maskItem, projectTitle } from './clientDiscovery.js'
import { STATUS, register, isPending, statusForBasis, addHypothesis, sortedRegister, OPEN_STATUSES, typeLabel } from './hypotheses.js'
import { METHOD_OPTIONS, AUDIENCE_OPTIONS, AUDIENCES } from './researchMethods.js'
import { isProtectedEntry } from './protect.js'

const iso = () => new Date().toISOString()
let seq = 0
const newId = (p) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`
const str = (v, max = 400) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

// ── The business model framework (built so another can be added later) ──────

/**
 * The Business Model Canvas, as cards (§3.2; 9 blocks, user 2026-12-02), in
 * the order it is filled in (`n`): customers first, costs last. Cost
 * structure and revenue streams hold figures, so they are `money` blocks: the
 * model drafts them only from what the research states, and otherwise the
 * block asks you for them (`question`).
 */
export const CANVAS = {
  key: 'canvas',
  label: 'Business Model Canvas',
  blocks: [
    { key: 'segments', n: 1, label: 'Customer segments', ask: 'Who they create value for, and which customers matter most.' },
    { key: 'value', n: 2, label: 'Value propositions', ask: 'What they deliver, and which customer problems or needs it answers.' },
    { key: 'channels', n: 3, label: 'Channels', ask: 'How they reach customers and deliver to them.' },
    { key: 'relationships', n: 4, label: 'Customer relationships', ask: 'The relationship each segment expects: self-service, personal, community.' },
    { key: 'revenue', n: 5, label: 'Revenue streams', money: true, ask: 'What customers pay for, how they pay, and how much each stream brings in.', question: 'Where does the money come from, and roughly how much does each stream bring in a year?' },
    { key: 'resources', n: 6, label: 'Key resources', ask: 'What they must have: people, systems, data, licences, money.' },
    { key: 'activities', n: 7, label: 'Key activities', ask: 'What they must do well to deliver.' },
    { key: 'partners', n: 8, label: 'Key partners', ask: 'Who they rely on outside the business: suppliers, partners.' },
    { key: 'costs', n: 9, label: 'Cost structure', money: true, ask: 'The biggest costs, fixed and variable, and what they come to.', question: 'What are the biggest costs of running the business, and roughly how much is each a year?' },
  ],
}
export const COST_KINDS = [
  { value: 'fixed', label: 'Fixed' },
  { value: 'variable', label: 'Variable' },
]
export const REVENUE_KINDS = [
  { value: 'sale', label: 'Sale' },
  { value: 'usage', label: 'Usage fee' },
  { value: 'subscription', label: 'Subscription' },
  { value: 'rental', label: 'Rental or leasing' },
  { value: 'licensing', label: 'Licensing' },
  { value: 'commission', label: 'Commission or brokerage' },
  { value: 'advertising', label: 'Advertising' },
  { value: 'other', label: 'Other' },
]
const MONEY_BLOCKS = CANVAS.blocks.filter((b) => b.money).map((b) => b.key)
export const FRAMEWORKS = { canvas: CANVAS }

/**
 * The Value Proposition Canvas (user, 2026-12-02), in Peter J. Thomson's
 * arrangement: the product side (benefits, features, experience, the product
 * and its ideal customer) and the customer side (wants, needs, fears and the
 * substitutes they use today). Each block holds cards, like the Business
 * Model Canvas; the hypothesis type follows the block.
 */
export const VALUE_CANVAS = {
  key: 'valueProp',
  label: 'Value Proposition Canvas',
  credit: 'Value Proposition Canvas by Peter J. Thomson, after Steve Blank, Clayton Christensen, Seth Godin, Yves Pigneur and Alex Osterwalder (CC BY-SA 3.0).',
  blocks: [
    { key: 'benefits', side: 'product', label: 'Benefits', type: 'business', ask: 'What the product does for the customer: how it makes their life easier or better.' },
    { key: 'features', side: 'product', label: 'Features', type: 'business', ask: 'The facts of how it works.' },
    { key: 'experience', side: 'product', label: 'Experience', type: 'ux', ask: 'How owning or using it makes the customer feel.' },
    { key: 'product', side: 'product', label: 'Product', type: 'business', ask: 'The product or service, named in a few words.' },
    { key: 'customer', side: 'product', label: 'Ideal customer', type: 'user', ask: 'Who it is for.' },
    { key: 'wants', side: 'customer', label: 'Wants', type: 'user', ask: 'The emotional pull: what they want to be, do or have.' },
    { key: 'needs', side: 'customer', label: 'Needs', type: 'user', ask: 'The rational jobs they must get done, including ones they may not know about yet.' },
    { key: 'fears', side: 'customer', label: 'Fears', type: 'user', ask: 'What worries them, including the risk and effort of switching.' },
    { key: 'substitutes', side: 'customer', label: 'Substitutes', type: 'market', ask: 'What they do today instead: competitors, habits and workarounds.' },
  ],
}
const VALUE_KEYS = VALUE_CANVAS.blocks.map((b) => b.key)
export const frameworkOf = (item) => FRAMEWORKS[item?.businessFramework] ?? CANVAS
const BLOCK_KEYS = CANVAS.blocks.map((b) => b.key)
export const blockLabel = (k) => [...CANVAS.blocks, ...VALUE_CANVAS.blocks].find((b) => b.key === k)?.label ?? k

export const STAKEHOLDER_GROUPS = [
  { value: 'decision', label: 'Decision maker' },
  { value: 'user', label: 'User' },
  { value: 'operator', label: 'Operator or staff' },
  { value: 'partner', label: 'Partner or supplier' },
  { value: 'regulator', label: 'Regulator' },
  { value: 'other', label: 'Other' },
]
export const INFLUENCE = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
]
export const HEARD = [
  { value: 'no', label: 'Not yet' },
  { value: 'yes', label: 'Yes' },
]
const optLabel = (opts, v) => opts.find((o) => o.value === v)?.label ?? ''

// ── Personas and CX & UX research (D4, §3.3, §3.4, CD-8 to CD-10) ──────────

/** The lanes of a journey map (D4 answer, 2026-12-02), and the hypothesis type a cell becomes. */
export const LANES = [
  { key: 'actions', label: 'Actions', ask: 'What they do at this stage.', type: 'user' },
  { key: 'thoughts', label: 'Thoughts', ask: 'What they are thinking or asking themselves.', type: 'user' },
  { key: 'emotions', label: 'Emotions', ask: 'How they feel, in a few words, and how good or bad it is.', type: 'user' },
  { key: 'touchpoints', label: 'Touchpoints', ask: 'Where they meet the client: channels, people, screens.', type: 'ux' },
  { key: 'pain', label: 'Pain points', ask: 'What goes wrong or slows them down.', type: 'user' },
  { key: 'opportunities', label: 'Opportunities', ask: 'Where the client could do better.', type: 'business' },
]
// Lanes you add to a persona's journey (user, 2026-12-06: "I should be able to add a
// swim-lane"): kept as journey entries of kind 'lane'; their cells use the key
// `custom:<name>`, so a cell always knows its lane's name.
export const CUSTOM_LANE = 'custom:'
export const customLaneKey = (name) => `${CUSTOM_LANE}${String(name ?? '').trim().slice(0, 60)}`
export const isCustomLane = (k) => typeof k === 'string' && k.startsWith(CUSTOM_LANE) && k.length > CUSTOM_LANE.length + 1
export const laneLabel = (k) => LANES.find((l) => l.key === k)?.label ?? (isCustomLane(k) ? k.slice(CUSTOM_LANE.length) : k)
/** How a stage feels, from 1 (very negative) to 5 (very positive); drawn as a line with these words. */
export const EMOTIONS = [
  { value: '1', label: 'Very negative' },
  { value: '2', label: 'Negative' },
  { value: '3', label: 'Neutral' },
  { value: '4', label: 'Positive' },
  { value: '5', label: 'Very positive' },
]
/** A pain point's severity: set by you, never by the model. */
export const SEVERITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
]
/** Jakob Nielsen's 10 usability heuristics (1994, revised 2020), the ones a finding names. */
export const HEURISTICS = [
  { value: 'visibility', label: 'Visibility of system status' },
  { value: 'match', label: 'Match between the system and the real world' },
  { value: 'control', label: 'User control and freedom' },
  { value: 'consistency', label: 'Consistency and standards' },
  { value: 'prevention', label: 'Error prevention' },
  { value: 'recognition', label: 'Recognition rather than recall' },
  { value: 'flexibility', label: 'Flexibility and efficiency of use' },
  { value: 'minimalist', label: 'Aesthetic and minimalist design' },
  { value: 'recovery', label: 'Help users recognise, diagnose and recover from errors' },
  { value: 'help', label: 'Help and documentation' },
]
export const HEURISTICS_CREDIT = "Jakob Nielsen's 10 usability heuristics for user interface design (Nielsen Norman Group)."
/** How bad a usability finding would be if it is real: set by you. */
export const FINDING_SEVERITY = [
  { value: 'cosmetic', label: 'Cosmetic' },
  { value: 'minor', label: 'Minor' },
  { value: 'major', label: 'Major' },
  { value: 'critical', label: 'Critical' },
]

/** A journey map holds stages (columns, per persona) and cells (one lane of one stage). */
export const JOURNEY_KINDS = {
  stage: { label: 'Stage', fields: [
    { key: 'text', label: 'Stage', kind: 'text', required: true, min: 2, placeholder: 'Example: Asks for a refill' },
  ] },
  lane: { label: 'Lane', fields: [
    { key: 'text', label: 'Lane name', kind: 'text', required: true, min: 2, placeholder: 'Example: Systems they use' },
    { key: 'ask', label: 'What goes in it', kind: 'text', optional: true, placeholder: 'Example: The tools and screens they touch at this stage.' },
  ] },
  cell: { label: 'Cell', fields: [
    { key: 'lane', label: 'Lane', kind: 'select', required: true, options: LANES.map((l) => ({ value: l.key, label: l.label })) },
    { key: 'text', label: 'What you think', kind: 'textarea', required: true, min: 3, placeholder: 'Example: Phones the pharmacy to ask if it is ready' },
    { key: 'emotion', label: 'How it feels', kind: 'select', optional: true, options: EMOTIONS, onlyFor: { lane: ['emotions'] } },
    { key: 'severity', label: 'Severity', kind: 'select', optional: true, options: SEVERITIES, onlyFor: { lane: ['pain'] } },
  ] },
}

/** The three kinds of intent (§3.3), what each records, and which kinds it can serve. */
export const INTENT_KINDS = {
  business: {
    label: 'Business intent', plural: 'Business intents', hypothesisType: 'business', serves: [],
    fields: [
      { key: 'text', label: 'What the organisation wants to achieve', kind: 'textarea', required: true, min: 8, placeholder: 'Example: Cut the time staff spend on prescription phone calls.' },
      { key: 'why', label: 'Why it matters to them', kind: 'text', placeholder: 'Example: Pharmacists are needed at the counter, not on the phone.' },
      { key: 'measure', label: 'How they would measure it', kind: 'text', placeholder: 'Example: Calls about prescriptions per store per day.' },
    ],
  },
  user: {
    label: 'User intent', plural: 'User intents', hypothesisType: 'user', serves: ['business'],
    fields: [
      { key: 'segment', label: 'Who', kind: 'text', placeholder: 'Example: Patients on repeat medication' },
      { key: 'text', label: 'I want to…', kind: 'textarea', required: true, min: 8, placeholder: 'Example: know when my prescription is ready' },
      { key: 'soThat', label: '…so that', kind: 'text', placeholder: 'Example: I only go to the pharmacy once.' },
      { key: 'trigger', label: 'When it happens', kind: 'text', placeholder: 'Example: A few days after asking for a refill' },
      { key: 'success', label: 'They know it worked when', kind: 'text', placeholder: 'Example: They collect it on the first visit.' },
    ],
  },
  ui: {
    label: 'UI intent', plural: 'UI intents', hypothesisType: 'ux', serves: ['user', 'business'],
    fields: [
      { key: 'screen', label: 'Screen, step or touchpoint', kind: 'text', required: true, min: 2, placeholder: 'Example: Prescription status page' },
      { key: 'text', label: 'It must let the user…', kind: 'textarea', required: true, min: 8, placeholder: 'Example: see whether each item is ready, and when it will be' },
      { key: 'communicate', label: 'It must tell them…', kind: 'text', placeholder: 'Example: what to do if an item is out of stock' },
    ],
  },
}
export const INTENT_KIND_KEYS = ['business', 'user', 'ui']

/**
 * The sections (§3.2, §3.3): where each is stored, what an entry records,
 * the hypothesis type it becomes, and its screen anchor. Intents keep their
 * fields per kind (INTENT_KINDS); a conflict is an intents entry of kind
 * 'conflict' linking two intents.
 */
export const SECTIONS = {
  canvas: {
    key: 'canvas', store: 'businessModel', phase: 'business', title: 'Business canvas', noun: 'card', hypothesisType: 'business', anchor: 'business.entry',
    fields: [
      { key: 'block', label: 'Canvas block', kind: 'select', options: CANVAS.blocks.map((b) => ({ value: b.key, label: b.label })), required: true },
      { key: 'text', label: 'What you think', kind: 'textarea', required: true, min: 8, placeholder: 'Example: Most revenue comes from prescription fees, not shop sales.' },
      { key: 'figure', label: 'Figure', kind: 'text', onlyFor: { block: MONEY_BLOCKS }, placeholder: 'Example: about £2.1m a year, or 70% of revenue' },
      { key: 'costKind', label: 'Fixed or variable', kind: 'select', optional: true, options: COST_KINDS, onlyFor: { block: ['costs'] } },
      { key: 'revenueKind', label: 'How customers pay', kind: 'select', optional: true, options: REVENUE_KINDS, onlyFor: { block: ['revenue'] } },
    ],
  },
  operations: {
    key: 'operations', store: 'operationsMap', phase: 'business', title: 'Operations', noun: 'step', hypothesisType: 'operations', anchor: 'business.entry',
    fields: [
      { key: 'text', label: 'Step', kind: 'text', required: true, min: 4, placeholder: 'Example: Pharmacist checks the prescription' },
      { key: 'who', label: 'Who does it', kind: 'text', placeholder: 'Example: Pharmacist' },
      { key: 'systems', label: 'Systems and tools likely used', kind: 'text', placeholder: 'Example: Dispensing system, phone' },
      { key: 'bottleneck', label: 'Likely bottleneck', kind: 'text', placeholder: 'Leave empty if you see none.' },
    ],
  },
  stakeholders: {
    key: 'stakeholders', store: 'stakeholders', phase: 'business', title: 'Stakeholders', noun: 'stakeholder', hypothesisType: 'stakeholder', anchor: 'business.entry',
    fields: [
      { key: 'text', label: 'Who', kind: 'text', required: true, min: 3, placeholder: 'Example: Store managers' },
      { key: 'group', label: 'Group', kind: 'select', options: STAKEHOLDER_GROUPS },
      { key: 'goals', label: 'Likely goals', kind: 'text', placeholder: 'Example: Fewer queues at the counter' },
      { key: 'concerns', label: 'Likely concerns', kind: 'text', placeholder: 'Example: A new system that slows staff down' },
      { key: 'influence', label: 'Influence', kind: 'select', options: INFLUENCE },
      { key: 'heard', label: 'Have you heard from them?', kind: 'select', options: HEARD },
    ],
  },
  intents: { key: 'intents', store: 'intents', phase: 'research', title: 'Intents', noun: 'intent', anchor: 'users.entry' },
  valueProp: {
    key: 'valueProp', store: 'valueProposition', phase: 'ideate', title: 'Value proposition', noun: 'card', hypothesisType: 'user', anchor: 'research.entry',
    fields: [
      { key: 'block', label: 'Canvas block', kind: 'select', options: VALUE_CANVAS.blocks.map((b) => ({ value: b.key, label: b.label })), required: true },
      { key: 'text', label: 'What you think', kind: 'textarea', required: true, min: 3, placeholder: 'Example: Patients want to stop chasing the pharmacy.' },
    ],
  },
  personas: {
    // In Business & users (user, 2026-12-08: "move personas here").
    key: 'personas', store: 'personas', phase: 'research', title: 'Personas', noun: 'persona', hypothesisType: 'user', anchor: 'business.entry',
    fields: [
      { key: 'text', label: 'Who they are', kind: 'text', required: true, min: 3, placeholder: 'Example: Shift worker on repeat medication' },
      { key: 'goals', label: 'What they are trying to do', kind: 'text', placeholder: 'Example: Collect a refill without taking time off' },
      { key: 'frustrations', label: 'What gets in their way', kind: 'text', placeholder: 'Example: Not knowing when it will be ready' },
      { key: 'behaviours', label: 'What they do today', kind: 'text', placeholder: 'Example: Phones the pharmacy before going' },
      { key: 'context', label: 'Where and when', kind: 'text', placeholder: 'Example: On a break at work, on their phone' },
      { key: 'says', label: 'Says', kind: 'text', placeholder: 'Example: I just want to know if it is ready. (In your words, not a real quote.)' },
      { key: 'thinks', label: 'Thinks', kind: 'text', placeholder: 'Example: They will have lost my request again.' },
      { key: 'feels', label: 'Feels', kind: 'text', placeholder: 'Example: Anxious about running out, annoyed at wasted calls' },
    ],
  },
  journeys: { key: 'journeys', store: 'journeys', phase: 'define', title: 'Journey maps', noun: 'cell', anchor: 'research.entry', kinds: JOURNEY_KINDS },
  heuristics: {
    key: 'heuristics', store: 'uxFindings', phase: 'research', title: 'Heuristic review', noun: 'finding', hypothesisType: 'ux', anchor: 'research.entry',
    fields: [
      { key: 'heuristic', label: 'Heuristic', kind: 'select', required: true, options: HEURISTICS },
      { key: 'text', label: 'What may go wrong for users', kind: 'textarea', required: true, min: 8, placeholder: 'Example: Nothing tells patients their refill request was received.' },
      { key: 'where', label: 'Screen or step', kind: 'text', placeholder: 'Example: Refill request form' },
      { key: 'severity', label: 'Severity if it is real', kind: 'select', optional: true, options: FINDING_SEVERITY },
    ],
  },
  questions: {
    key: 'questions', store: 'researchPlan', phase: 'validate', title: 'Research plan', noun: 'question', hypothesisType: 'business', anchor: 'research.entry',
    fields: [
      { key: 'text', label: 'What we need to learn', kind: 'textarea', required: true, min: 8, placeholder: 'Example: How patients find out a refill is ready today' },
      { key: 'audience', label: 'Who to ask', kind: 'select', optional: true, options: AUDIENCE_OPTIONS },
      { key: 'method', label: 'Method', kind: 'select', optional: true, options: METHOD_OPTIONS },
      { key: 'sample', label: 'Sample', kind: 'text', placeholder: 'Leave empty for the guidance for the method' },
    ],
  },
}
export const SECTION_KEYS = Object.keys(SECTIONS)
export const BUSINESS_SECTIONS = ['canvas', 'operations', 'stakeholders']
export const RESEARCH_SECTIONS = ['journeys', 'heuristics', 'questions']
/** Entries that cannot become a hypothesis themselves: a journey stage, a research question, a conflict. */
export const noHypothesis = (section, e) => section === 'questions' || e?.kind === 'stage' || e?.kind === 'conflict'

/** Whether a field applies to an entry: some only to some blocks (`onlyFor: { block: [...] }`). */
export const appliesTo = (f, values) => !f.onlyFor || Object.entries(f.onlyFor).every(([k, allowed]) => allowed.includes(values?.[k]))

/** The fields an entry of this section (and intent kind) records. */
export const fieldsOf = (section, kind) => (section === 'intents' ? INTENT_KINDS[kind]?.fields ?? []
  : SECTIONS[section]?.kinds ? SECTIONS[section].kinds[kind]?.fields ?? [] : SECTIONS[section]?.fields ?? [])
const DEFAULTS = { group: 'other', influence: 'medium', heard: 'no', block: 'value' }

export const entries = (item, section) => (Array.isArray(item?.[SECTIONS[section]?.store]) ? item[SECTIONS[section].store] : [])
/** Accepted entries only: what counts. */
export const accepted = (item, section) => entries(item, section).filter((e) => !isPending(e))
const acceptedOnly = accepted
export const intentsOf = (item, kind, { all = false } = {}) => (all ? entries(item, 'intents') : accepted(item, 'intents')).filter((e) => e.kind === kind)
export const findEntry = (item, section, id) => entries(item, section).find((e) => e.id === id) ?? null

/** Which section an entry id lives in, or null. */
export function sectionOfEntry(item, id) {
  for (const s of SECTION_KEYS) if (findEntry(item, s, id)) return s
  return null
}

// ── Labels (CD-5) ─────────────────────────────────────────────────────────────

/**
 * The label an entry shows: the label of a checked hypothesis it is linked to
 * (Validated or Invalidated) when there is one, else the status you set on
 * the entry, else of a linked accepted hypothesis, else from where it came
 * from. { status, via } where via is 'register' when it comes from the
 * register and 'you' when you set it.
 */
export function labelOf(item, e) {
  const linked = (e?.hypothesisIds ?? []).map((id) => register(item).find((h) => h.id === id)).filter((h) => h && !isPending(h))
  const checked = linked.find((h) => STATUS[h.status]?.resolved)
  if (checked) return { status: checked.status, via: 'register' }
  if (STATUS[e?.status]) return { status: e.status, via: 'you' }
  if (linked[0]) return { status: linked[0].status, via: 'register' }
  return { status: statusForBasis(e?.basis?.kind), via: null }
}

/** The hypotheses linked to an entry (accepted or not). */
export const linkedHypotheses = (item, e) => (e?.hypothesisIds ?? []).map((id) => register(item).find((h) => h.id === id)).filter(Boolean)

// ── Changes (all return a new item) ───────────────────────────────────────────

function withList(item, section, list) { return { ...item, [SECTIONS[section].store]: list, updatedAt: iso() } }

function cleanFields(section, kind, fields) {
  const out = {}
  for (const f of fieldsOf(section, kind)) {
    let v = fields[f.key]
    const valid = (x) => f.options.some((o) => o.value === x) || (section === 'journeys' && f.key === 'lane' && isCustomLane(x))
    if (f.kind === 'select') v = valid(v) || (f.optional && !v) ? v || '' : valid(DEFAULTS[f.key]) ? DEFAULTS[f.key] : f.options[0].value
    else v = String(v ?? '').trim().slice(0, f.kind === 'textarea' ? 600 : 300)
    out[f.key] = v
  }
  return out
}

function cleanBasis(b) {
  const kind = ['you', 'client', 'public', 'attachment', 'model'].includes(b?.kind) ? b.kind : 'you'
  return { kind, note: str(b?.note, 300), source: kind === 'public' && b?.source ? { name: str(b.source.name, 200), date: b.source.date || null } : null, fields: (b?.fields ?? []).filter((k) => intakeField(k)), files: cleanFiles(b?.files) }
}

/** The client files an entry was drafted from (user, 2026-12-08: name the document on the card). */
function cleanFiles(list) {
  return (Array.isArray(list) ? list : []).filter((f) => f && str(f.name, 200)).slice(0, 6)
    .map((f) => ({ id: str(f.id, 80), name: str(f.name, 200), n: Number.isInteger(f.n) ? f.n : null }))
}

/** Ids of intents an intent of `kind` may serve. */
const servable = (item, kind, ids) => (Array.isArray(ids) ? ids : []).filter((id) => {
  const t = findEntry(item, 'intents', id)
  return t && INTENT_KINDS[kind]?.serves.includes(t.kind)
})

/** The links an entry of a D4 section keeps: a persona's user intents, a stage's persona, a cell's stage. */
function refsFor(item, section, kind, f) {
  if (section === 'personas') return { intentIds: (Array.isArray(f.intentIds) ? f.intentIds : []).filter((id) => findEntry(item, 'intents', id)?.kind === 'user') }
  if (section === 'journeys' && (kind === 'stage' || kind === 'lane')) return { personaId: entries(item, 'personas').some((p) => p.id === f.personaId) ? f.personaId : null }
  if (section === 'journeys' && kind === 'cell') return { stageId: entries(item, 'journeys').some((x) => x.kind === 'stage' && x.id === f.stageId) ? f.stageId : null }
  return {}
}

/** An entry you wrote. `fields.kind` picks the intent kind, or stage or cell in a journey map. Returns { item, entry }. */
export function addEntry(item, section, fields, { at = iso() } = {}) {
  const kinds = SECTIONS[section]?.kinds
  const kind = section === 'intents' ? (INTENT_KIND_KEYS.includes(fields.kind) ? fields.kind : 'business')
    : kinds ? (kinds[fields.kind] ? fields.kind : Object.keys(kinds)[0]) : section
  const e = {
    id: newId(section === 'intents' ? 'in' : 'dx'),
    kind,
    ...cleanFields(section, kind, fields),
    basis: cleanBasis(fields.basis),
    ...(section === 'intents' ? { serves: servable(item, kind, fields.serves) } : {}),
    ...refsFor(item, section, kind, fields),
    hypothesisIds: (fields.hypothesisIds ?? []).filter((id) => register(item).some((h) => h.id === id)),
    origin: 'you', model: null, review: null,
    createdAt: at, updatedAt: at, history: [{ at, by: 'you', change: 'added' }],
  }
  return { item: withList(item, section, [...entries(item, section), e]), entry: e }
}

/** Edit an entry: its fields, basis, links. */
export function updateEntry(item, section, id, patch, { at = iso() } = {}) {
  return withList(item, section, entries(item, section).map((e) => {
    if (e.id !== id) return e
    const next = { ...e }
    const fields = cleanFields(section, e.kind, { ...e, ...patch })
    const changed = Object.keys(fields).filter((k) => fields[k] !== e[k])
    Object.assign(next, fields)
    if ('basis' in patch) { next.basis = cleanBasis({ ...e.basis, ...patch.basis }); changed.push('basis') }
    if ('serves' in patch && section === 'intents') { next.serves = servable(item, e.kind, patch.serves); changed.push('serves') }
    if ('note' in patch && e.kind === 'conflict') { next.note = str(patch.note, 400); changed.push('note') }
    if ('intentIds' in patch && section === 'personas') { next.intentIds = refsFor(item, section, e.kind, patch).intentIds; changed.push('intents') }
    if ('stageId' in patch && e.kind === 'cell') { const r = refsFor(item, section, 'cell', patch); if (r.stageId && r.stageId !== e.stageId) { next.stageId = r.stageId; changed.push('stage') } }
    // A status you set yourself (user, 2026-12-04: move an entry from Hypothesis to Validated). '' or the
    // status its basis already gives clears it.
    if ('status' in patch) {
      const st = STATUS[patch.status] && patch.status !== statusForBasis(e.basis?.kind) ? patch.status : null
      if (st !== (e.status ?? null)) { if (st) next.status = st; else delete next.status; changed.push('status') }
    }
    if ('hypothesisIds' in patch) { next.hypothesisIds = patch.hypothesisIds.filter((h) => register(item).some((x) => x.id === h)); changed.push('hypotheses') }
    if (!changed.length) return e
    if (e.origin === 'model' && changed.some((k) => fieldsOf(section, e.kind).some((f) => f.key === k))) next.editedByYou = true
    const step = changed.length === 1 && changed[0] === 'status'
      ? { at, by: 'you', change: 'status', to: next.status ?? statusForBasis(e.basis?.kind) }
      : { at, by: 'you', change: 'edited', fields: changed }
    return { ...next, updatedAt: at, history: [...(e.history ?? []), step] }
  }))
}

/** Move an operations step, or a journey stage among its persona's stages, earlier (-1) or later (+1). */
export function moveEntry(item, section, id, by) {
  const list = [...entries(item, section)]
  const i = list.findIndex((e) => e.id === id)
  if (i >= 0 && list[i].kind === 'stage') {
    const same = list.map((e, k) => [e, k]).filter(([e]) => e.kind === 'stage' && e.personaId === list[i].personaId).map(([, k]) => k)
    const k = same[same.indexOf(i) + by]
    if (k == null) return item
    ;[list[i], list[k]] = [list[k], list[i]]
    return withList(item, section, list)
  }
  const j = i + by
  if (i < 0 || j < 0 || j >= list.length) return item
  ;[list[i], list[j]] = [list[j], list[i]]
  return withList(item, section, list)
}

const reviewItemFor = (item, id) => (item?.reviewItems ?? []).find((r) => r.kind === 'discovery' && r.entity === id)

/** Remove an entry, and every link to it. A pending draft is rejected in Review too. */
export function removeEntry(item, section, id, { at = iso() } = {}) {
  if (!findEntry(item, section, id)) return item
  let list = entries(item, section).filter((e) => e.id !== id)
  if (section === 'intents') {
    const gone = new Set([id])
    for (const e of list) if (e.kind === 'conflict' && (e.a === id || e.b === id)) gone.add(e.id)
    list = list.filter((e) => !gone.has(e.id)).map((e) => (e.serves?.includes(id) ? { ...e, serves: e.serves.filter((x) => x !== id) } : e))
    let next = withList(item, section, list)
    for (const g of gone) { const rv = reviewItemFor(next, g); if (rv) next = decide(next, rv.id, 'reject', { at }).item }
    return next
  }
  // A persona takes its journey with it; a stage takes its cells; a lane you added takes its cells.
  const removed = findEntry(item, section, id)
  if (section === 'journeys' && removed?.kind === 'lane') {
    const key = customLaneKey(removed.text)
    const stages = new Set(entries(item, 'journeys').filter((e) => e.kind === 'stage' && e.personaId === removed.personaId).map((e) => e.id))
    const gone = new Set([id, ...entries(item, 'journeys').filter((e) => e.kind === 'cell' && e.lane === key && stages.has(e.stageId)).map((e) => e.id)])
    let next = withList(item, 'journeys', entries(item, 'journeys').filter((e) => !gone.has(e.id)))
    for (const g of gone) { const rv = reviewItemFor(next, g); if (rv) next = decide(next, rv.id, 'reject', { at }).item }
    return next
  }
  if (section === 'personas' || removed.kind === 'stage') {
    const stages = section === 'personas' ? entries(item, 'journeys').filter((e) => e.kind === 'stage' && e.personaId === id).map((e) => e.id) : [id]
    const goneJ = new Set([...stages, ...entries(item, 'journeys').filter((e) => e.kind === 'cell' && stages.includes(e.stageId)).map((e) => e.id)])
    let next = section === 'personas' ? withList(item, section, list) : item
    next = withList(next, 'journeys', entries(next, 'journeys').filter((e) => !goneJ.has(e.id)))
    for (const g of [id, ...goneJ]) { const rv = reviewItemFor(next, g); if (rv) next = decide(next, rv.id, 'reject', { at }).item }
    return next
  }
  let next = withList(item, section, list)
  const rv = reviewItemFor(next, id)
  if (rv) next = decide(next, rv.id, 'reject', { at }).item
  return next
}

/** Accept a draft, as it is or with its main text edited. Its review item is approved or edited. */
export function acceptEntry(item, section, id, { text = null, at = iso() } = {}) {
  const e = findEntry(item, section, id)
  if (!e || !isPending(e)) return item
  const main = e.kind === 'conflict' ? 'note' : 'text'
  const value = text != null && String(text).trim() ? String(text).trim().slice(0, 600) : e[main]
  const edited = value !== e[main]
  let next = withList(item, section, entries(item, section).map((x) => (x.id === id
    ? { ...x, [main]: value, review: 'accepted', editedByYou: x.editedByYou || edited, updatedAt: at, history: [...(x.history ?? []), { at, by: 'you', change: edited ? 'accepted, edited' : 'accepted' }] }
    : x)))
  const rv = reviewItemFor(next, id)
  if (rv) next = decide(next, rv.id, edited ? 'edit' : 'approve', { text: value, at }).item
  return next
}

/**
 * Reject a draft. Only a pending draft is rejected, and it takes only its
 * other drafts with it: a journey stage or cell you accepted, wrote or edited
 * under it stays (user, 2026-12-09: a reject never deletes what a person
 * entered). Delete (removeEntry) is yours to use on anything.
 */
export function discardEntry(item, section, id, opts) {
  const e = findEntry(item, section, id)
  if (!e || !isPending(e)) return item
  const cascades = section === 'personas' || e.kind === 'stage' || (section === 'journeys' && e.kind === 'lane')
  if (!cascades) return removeEntry(item, section, id, opts)
  const at = opts?.at ?? iso()
  const J = entries(item, 'journeys')
  let under
  if (e.kind === 'lane') {
    const stages = new Set(J.filter((j) => j.kind === 'stage' && j.personaId === e.personaId).map((j) => j.id))
    under = J.filter((j) => j.kind === 'cell' && j.lane === customLaneKey(e.text) && stages.has(j.stageId))
  } else {
    const stages = section === 'personas' ? J.filter((j) => j.kind === 'stage' && j.personaId === id).map((j) => j.id) : [id]
    under = J.filter((j) => stages.includes(j.id) || (j.kind === 'cell' && stages.includes(j.stageId)))
  }
  // A stage you kept keeps its cells too.
  const keptStages = new Set(under.filter((j) => j.kind === 'stage' && isProtectedEntry(j)).map((j) => j.id))
  const gone = new Set([id, ...under.filter((j) => !isProtectedEntry(j) && !keptStages.has(j.stageId)).map((j) => j.id)])
  let next = section === 'personas' ? withList(item, 'personas', entries(item, 'personas').filter((p) => p.id !== id)) : item
  next = withList(next, 'journeys', entries(next, 'journeys').filter((j) => !gone.has(j.id)))
  for (const g of gone) { const rv = reviewItemFor(next, g); if (rv) next = decide(next, rv.id, 'reject', { at }).item }
  return next
}

/** Link or unlink a register hypothesis to an entry. */
export function linkHypothesis(item, section, id, hypothesisId, on = true) {
  const e = findEntry(item, section, id)
  if (!e || !register(item).some((h) => h.id === hypothesisId)) return item
  const ids = new Set(e.hypothesisIds ?? [])
  if (on) ids.add(hypothesisId)
  else ids.delete(hypothesisId)
  return updateEntry(item, section, id, { hypothesisIds: [...ids] })
}

// Lower-case the first letter, but not of an acronym or a name in capitals ("NHS", "GP").
const lower = (s) => (s && !/^[A-Z]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s)
const bare = (s) => String(s ?? '').trim().replace(/[.!?]+$/, '')

/** A first wording of the hypothesis an entry becomes; you edit it before adding. */
export function hypothesisWording(section, e) {
  switch (e.kind) {
    case 'canvas': return `We believe that this is true of the client's ${blockLabel(e.block).toLowerCase()}: ${bare(e.text)}.`
    case 'operations': return `We believe that "${bare(e.text)}" is a step in how the work gets done${e.bottleneck ? `, and that it is slowed by ${lower(bare(e.bottleneck))}` : ''}.`
    case 'stakeholders': return `We believe that ${lower(bare(e.text))}${e.goals ? ` want ${lower(bare(e.goals))}` : ' matter to this work'}${e.concerns ? ` and worry about ${lower(bare(e.concerns))}` : ''}.`
    case 'business': return `We believe that the client wants to ${lower(bare(e.text)).replace(/^to /, '')}${e.why ? ` because ${lower(bare(e.why))}` : ''}.`
    case 'user': return `We believe that ${e.segment ? lower(bare(e.segment)) : 'users'} want to ${lower(bare(e.text)).replace(/^(i want to|to) /i, '')}${e.soThat ? ` so that ${lower(bare(e.soThat))}` : ''}.`
    case 'ui': return `We believe that ${lower(bare(e.screen))} must let the user ${lower(bare(e.text))}.`
    case 'valueProp': return `We believe that ${lower(bare(e.text))} (value proposition: ${blockLabel(e.block).toLowerCase()}).`
    case 'personas': return `We believe that there are ${lower(bare(e.text))}${e.goals ? ` who are trying to ${lower(bare(e.goals)).replace(/^to /, '')}` : ''}${e.frustrations ? `, and that ${lower(bare(e.frustrations))} gets in their way` : ''}.`
    case 'cell': return e.lane === 'pain' ? `We believe that ${lower(bare(e.text))} is a pain point in the journey.` : `We believe that ${lower(bare(e.text))} (journey: ${laneLabel(e.lane).toLowerCase()}).`
    case 'heuristics': return `We believe that users struggle because ${lower(bare(e.text))}${e.where ? ` (${bare(e.where)})` : ''}: ${optLabel(HEURISTICS, e.heuristic).toLowerCase()}.`
    default: return ''
  }
}

/** The hypothesis type an entry becomes. */
export const hypothesisTypeOf = (section, e) => (section === 'intents' ? INTENT_KINDS[e.kind]?.hypothesisType
  : section === 'valueProp' ? VALUE_CANVAS.blocks.find((b) => b.key === e.block)?.type
    : section === 'journeys' ? LANES.find((l) => l.key === e.lane)?.type ?? (isCustomLane(e.lane) ? 'user' : undefined)
      : SECTIONS[section]?.hypothesisType) ?? 'business'

/** Add a hypothesis made from an entry, linked to it. Returns { item, hypothesis }. */
export function sendToRegister(item, section, id, fields, opts) {
  if (!findEntry(item, section, id)) return { item, hypothesis: null }
  const { item: withH, hypothesis } = addHypothesis(item, fields, opts)
  return { item: linkHypothesis(withH, section, id, hypothesis.id), hypothesis }
}

/** Mark two intents as conflicting, with a note. Yours counts at once. Returns { item, entry }. */
export function markConflict(item, a, b, note, { at = iso() } = {}) {
  const ia = findEntry(item, 'intents', a), ib = findEntry(item, 'intents', b)
  if (!ia || !ib || a === b || ia.kind === 'conflict' || ib.kind === 'conflict') return { item, entry: null }
  if (conflicts(item, { all: true }).some((c) => (c.a === a && c.b === b) || (c.a === b && c.b === a))) return { item, entry: null }
  const e = { id: newId('cf'), kind: 'conflict', a, b, note: str(note, 400), basis: { kind: 'you', note: '', source: null, fields: [] }, hypothesisIds: [], origin: 'you', model: null, review: null, createdAt: at, updatedAt: at, history: [{ at, by: 'you', change: 'added' }] }
  return { item: withList(item, 'intents', [...entries(item, 'intents'), e]), entry: e }
}

export const conflicts = (item, { all = false } = {}) => (all ? entries(item, 'intents') : accepted(item, 'intents')).filter((e) => e.kind === 'conflict')

// ── The intent map and its gaps (CD-7, test 9), computed by code ─────────────

const shortText = (e) => (e.kind === 'ui' ? `${e.screen}: ${e.text}` : e.text)

/**
 * The intent map from accepted intents: the three columns, the links between
 * them, the hypotheses that test them, the gaps and the conflicts.
 *
 * Gaps: a business intent no user intent serves; a user intent that serves
 * no business intent, or that no UI intent serves; a UI intent that serves
 * no user intent. "Untested": an intent with no hypothesis in the register.
 */
export function intentMap(item) {
  const business = intentsOf(item, 'business'), user = intentsOf(item, 'user'), ui = intentsOf(item, 'ui')
  const all = [...business, ...user, ...ui]
  const ids = new Set(all.map((e) => e.id))
  const edges = []
  for (const e of [...user, ...ui]) for (const t of e.serves ?? []) if (ids.has(t)) edges.push({ from: e.id, to: t, kind: 'serves' })
  const hypIds = new Set()
  for (const e of all) for (const h of linkedHypotheses(item, e)) if (!isPending(h)) { edges.push({ from: e.id, to: h.id, kind: 'tests' }); hypIds.add(h.id) }
  const hypotheses = register(item).filter((h) => hypIds.has(h.id))
  const servedBy = (id, kind) => all.filter((e) => e.kind === kind && (e.serves ?? []).includes(id))
  const gaps = []
  const gap = (e, text, severity = 'gap') => gaps.push({ id: `${e.id}:${gaps.length}`, intentId: e.id, kind: e.kind, severity, text, about: shortText(e) })
  for (const e of business) if (!servedBy(e.id, 'user').length) gap(e, 'No user intent serves this business intent.')
  for (const e of user) {
    if (!(e.serves ?? []).some((t) => business.some((b) => b.id === t))) gap(e, 'This user intent serves no business intent.')
    if (!servedBy(e.id, 'ui').length) gap(e, 'No screen or step lets users do this.')
  }
  for (const e of ui) if (!(e.serves ?? []).some((t) => user.some((u) => u.id === t))) gap(e, 'This UI intent serves no user intent.')
  for (const e of all) if (!linkedHypotheses(item, e).some((h) => !isPending(h))) gap(e, 'Nothing in the register tests it.', 'untested')
  const marked = conflicts(item).filter((c) => ids.has(c.a) && ids.has(c.b))
  return {
    business, user, ui, hypotheses, edges, gaps, conflicts: marked,
    counts: { intents: all.length, gaps: gaps.filter((g) => g.severity === 'gap').length, untested: gaps.filter((g) => g.severity === 'untested').length, conflicts: marked.length },
  }
}

/**
 * The line through one node of the map, for highlighting: what it serves, on
 * up to the business, and what serves it, on down to the screens, never
 * sideways (user, 2026-12-09: "it should trace the linear connections"; going
 * up and then down again lit every screen that shared a user intent). Plus the
 * hypotheses that test an intent on that line. A hypothesis traces the lines
 * of the intents it tests.
 */
export function connectedTo(map, id) {
  const serves = map.edges.filter((e) => e.kind === 'serves')
  const tests = map.edges.filter((e) => e.kind !== 'serves')
  // Each walk keeps its own record, so one never stops another short.
  const walk = (start, next) => {
    const seen = new Set([start]), todo = [start]
    while (todo.length) {
      const n = todo.pop()
      for (const m of next(n)) if (!seen.has(m)) { seen.add(m); todo.push(m) }
    }
    return seen
  }
  const out = new Set([id])
  const tested = tests.filter((e) => e.to === id).map((e) => e.from)
  for (const start of tested.length ? tested : [id]) {
    for (const n of walk(start, (x) => serves.filter((e) => e.from === x).map((e) => e.to))) out.add(n)
    for (const n of walk(start, (x) => serves.filter((e) => e.to === x).map((e) => e.from))) out.add(n)
  }
  if (!tested.length) for (const e of tests) if (out.has(e.from)) out.add(e.to)
  return out
}

// ── The screen inventory (Q6, 2026-12-02) ─────────────────────────────────────

/** Text compared for repeats: lower case, letters and digits only, single spaces. */
export const sameText = (t) => String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const union = (a, b) => [...a, ...b.filter((x) => !a.includes(x))]

/**
 * One row per accepted UI intent: the screen or step, what it must let the
 * user do and tell them, the user and business intents it serves (directly,
 * or through a user intent), the hypotheses that test it, and its label.
 */
export function screenInventory(item) {
  const user = intentsOf(item, 'user'), business = intentsOf(item, 'business')
  const out = intentsOf(item, 'ui').map((e) => {
    const users = user.filter((u) => e.serves?.includes(u.id))
    const viaUsers = users.flatMap((u) => u.serves ?? [])
    const biz = business.filter((b) => e.serves?.includes(b.id) || viaUsers.includes(b.id))
    return {
      id: e.id, screen: e.screen, mustLet: e.text, communicate: e.communicate ?? '',
      userIntents: users.map((u) => (u.segment ? `${u.segment}: ${u.text}` : u.text)),
      businessIntents: biz.map((b) => b.text),
      hypotheses: linkedHypotheses(item, e).filter((h) => !isPending(h)).map((h) => ({ statement: h.statement, label: STATUS[h.status]?.label })),
      label: STATUS[labelOf(item, e).status]?.label,
    }
  })
  // One row per screen and job (user, 2026-12-06: "displaying duplicate data"): two
  // draft runs can give the same UI intent twice, worded a little differently.
  // Their intents and hypotheses are put together on the first row.
  const rows = []
  const byKey = new Map()
  for (const r of out) {
    const key = `${sameText(r.screen)}|${sameText(r.mustLet)}`
    const first = byKey.get(key)
    if (!first) { byKey.set(key, r); rows.push(r); continue }
    first.userIntents = union(first.userIntents, r.userIntents)
    first.businessIntents = union(first.businessIntents, r.businessIntents)
    const said = new Set(first.hypotheses.map((h) => sameText(h.statement)))
    first.hypotheses = [...first.hypotheses, ...r.hypotheses.filter((h) => !said.has(sameText(h.statement)))]
    if (!first.communicate && r.communicate) first.communicate = r.communicate
    ;(first.mergedIds ??= [first.id]).push(r.id)
  }
  return rows.sort((a, b) => a.screen.localeCompare(b.screen))
}

export const COVER_NOTE = 'This document contains hypotheses to validate.'

const mdCell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim() || '–'

/** The screen inventory as Markdown, masked when Anonymize is on, with the cover note (CD-5). */
export function inventoryMarkdown(item, { at = iso() } = {}) {
  const m = maskItem(item)
  const rows = screenInventory(m)
  const lines = [
    `# Screen inventory: ${projectTitle(item)}`,
    '',
    `> ${COVER_NOTE} Every row is a hypothesis about what a screen must do until it is checked with the client or real users.`,
    '',
    `Made by PointZero on ${at.slice(0, 10)} from ${rows.length} UI ${rows.length === 1 ? 'intent' : 'intents'}.`,
    '',
    '| Screen or step | Must let the user | Must tell them | Serves user intents | Serves business intents | Tested by | Label |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${mdCell(r.screen)} | ${mdCell(r.mustLet)} | ${mdCell(r.communicate)} | ${mdCell(r.userIntents.join('; '))} | ${mdCell(r.businessIntents.join('; '))} | ${mdCell(r.hypotheses.map((h) => `${h.statement} (${h.label})`).join('; '))} | ${mdCell(r.label)} |`),
  ]
  if (!rows.length) lines.push('', 'No UI intents yet.')
  return `${lines.join('\n')}\n`
}

const csvCell = (s) => {
  const v = String(s ?? '').replace(/\r?\n/g, ' ')
  // A leading = + - @ would run as a formula in a spreadsheet: prefix it.
  const safe = /^[=+\-@]/.test(v) ? `'${v}` : v
  return /[",;\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The screen inventory as CSV (one header row, the cover note as the first line), masked. */
export function inventoryCsv(item) {
  const rows = screenInventory(maskItem(item))
  const head = ['Screen or step', 'Must let the user', 'Must tell them', 'Serves user intents', 'Serves business intents', 'Tested by', 'Label']
  return [
    csvCell(COVER_NOTE),
    head.map(csvCell).join(','),
    ...rows.map((r) => [r.screen, r.mustLet, r.communicate, r.userIntents.join('; '), r.businessIntents.join('; '), r.hypotheses.map((h) => `${h.statement} (${h.label})`).join('; '), r.label].map(csvCell).join(',')),
  ].join('\r\n') + '\r\n'
}

// ── Summaries ─────────────────────────────────────────────────────────────────

/** What phase 2 holds, computed by code: counts, drafts, empty blocks, who you have not heard from, bottlenecks. */
export function businessSummary(item) {
  const cards = accepted(item, 'canvas'), steps = accepted(item, 'operations'), people = accepted(item, 'stakeholders')
  const pending = BUSINESS_SECTIONS.reduce((n, s) => n + entries(item, s).filter(isPending).length, 0)
  return {
    cards: cards.length, steps: steps.length, stakeholders: people.length, pending,
    emptyBlocks: CANVAS.blocks.filter((b) => !cards.some((c) => c.block === b.key)),
    notHeard: people.filter((p) => p.heard !== 'yes'),
    bottlenecks: steps.filter((s) => s.bottleneck),
    total: cards.length + steps.length + people.length,
  }
}

/** What the Value Proposition Canvas holds, computed by code: cards per side, drafts, empty blocks. */
export function valueSummary(item) {
  const cards = accepted(item, 'valueProp')
  const side = (k) => cards.filter((c) => VALUE_CANVAS.blocks.find((b) => b.key === c.block)?.side === k).length
  return {
    cards: cards.length, product: side('product'), customer: side('customer'),
    pending: entries(item, 'valueProp').filter(isPending).length,
    emptyBlocks: VALUE_CANVAS.blocks.filter((b) => !cards.some((c) => c.block === b.key)),
  }
}

export const USERS_SECTIONS = ['intents', 'valueProp', 'personas']

/** Drafts waiting, per tab a section lives in: { business, research, define, ideate, validate } (user, 2026-12-08). */
export const pendingByPhase = (item) => {
  const out = { business: 0, research: 0, define: 0, ideate: 0, validate: 0 }
  for (const sec of Object.values(SECTIONS)) if (sec.phase in out) out[sec.phase] += entries(item, sec.key).filter(isPending).length
  return out
}

/** Phases 2 and 3 as Copilot reads them (CD-18): labelled, masked, short. */
export function discoveryFacts(item, { limit = 6 } = {}) {
  const lines = []
  const label = (e) => (isPending(e) ? 'Pending review' : STATUS[labelOf(item, e).status]?.label)
  const cards = entries(item, 'canvas').slice(0, limit)
  if (cards.length) lines.push('Business canvas (cards):', ...cards.map((e) => `- [${label(e)}; ${blockLabel(e.block)}] ${maskClient(e.text, item).slice(0, 160)}`))
  const steps = entries(item, 'operations').slice(0, limit)
  if (steps.length) lines.push('Operations, in order:', ...steps.map((e) => `- [${label(e)}] ${maskClient(e.text, item).slice(0, 120)}${e.bottleneck ? ` (likely bottleneck: ${maskClient(e.bottleneck, item).slice(0, 80)})` : ''}`))
  const people = entries(item, 'stakeholders').slice(0, limit)
  if (people.length) lines.push('Stakeholders:', ...people.map((e) => `- [${label(e)}; influence ${optLabel(INFLUENCE, e.influence)}; ${e.heard === 'yes' ? 'heard from' : 'not heard from yet'}] ${maskClient(e.text, item).slice(0, 100)}`))
  const vp = entries(item, 'valueProp').slice(0, limit + 4)
  if (vp.length) lines.push('Value Proposition Canvas:', ...vp.map((e) => `- [${label(e)}; ${blockLabel(e.block)}] ${maskClient(e.text, item).slice(0, 140)}`))
  const personas = entries(item, 'personas').slice(0, 4)
  if (personas.length) lines.push('Personas (hypotheses, not based on research):', ...personas.map((e) => `- [${label(e)}] ${maskClient(e.text, item).slice(0, 100)}${e.goals ? `; trying to ${maskClient(e.goals, item).slice(0, 80)}` : ''}`))
  const stages = accepted(item, 'journeys').filter((e) => e.kind === 'stage').length
  const pains = accepted(item, 'journeys').filter((e) => e.kind === 'cell' && e.lane === 'pain').length
  const findings = accepted(item, 'heuristics').length, questions = accepted(item, 'questions').length
  if (stages || findings || questions) lines.push(`CX & UX research: ${stages} journey stages, ${pains} pain points, ${findings} heuristic review findings (hypotheses), ${questions} research questions.`)
  // The pain points and opportunities themselves, worst first, so .0 names them
  // rather than guessing (user, 2026-12-09 stress test: it named a client quote as the worst pain).
  const SEV = { critical: 0, high: 1, medium: 2, low: 3 }
  const cells = accepted(item, 'journeys').filter((e) => e.kind === 'cell')
  const painCells = cells.filter((e) => e.lane === 'pain').sort((a, b) => (SEV[a.severity] ?? 9) - (SEV[b.severity] ?? 9)).slice(0, 4)
  if (painCells.length) lines.push('Pain points on the journey maps, worst first:', ...painCells.map((e) => `- [severity ${e.severity || 'not set'}] ${maskClient(e.text, item).slice(0, 120)}`))
  const opps = cells.filter((e) => e.lane === 'opportunities').slice(0, 3)
  if (opps.length) lines.push('Opportunities on the journey maps:', ...opps.map((e) => `- ${maskClient(e.text, item).slice(0, 120)}`))
  const map = intentMap(item)
  if (map.counts.intents) lines.push(`Intent map (computed by PointZero): ${map.business.length} business, ${map.user.length} user, ${map.ui.length} UI intents; ${map.counts.gaps} gaps, ${map.counts.conflicts} conflicts marked.`)
  return lines.length ? lines.join('\n') : 'Business canvas, operations, stakeholders, intents, value proposition, personas and research: none yet.'
}

// ── Model drafts (same rules as the register, CD-20) ──────────────────────────

/**
 * How detailed a persona and its empathy map are, shared with a product
 * project's personas (core/sprintPersonas.js). In the persona's own voice
 * (user, 2026-12-05: "needs to reflect what an actual persona would say").
 */
export const PERSONA_SHAPE = '{"personas":[{"who":"...","goals":"...","frustrations":"...","behaviours":"...","context":"...","says":["...","..."],"thinks":["...","..."],"feels":["...","..."]}]}'
export const PERSONA_NOTE = [
  'Make each one detailed and specific, so a designer could picture their day and hear them talk.',
  'who: one sentence on the kind of person, their role and situation.',
  'goals, frustrations, behaviours and context: 2 or 3 specific sentences each, with the tools, people, times and trade-offs in their day.',
  'says, thinks and feels complete the empathy map, 2 or 3 entries each, in the first person as this persona would put it, in plain everyday words.',
  'says: what they would say out loud to a colleague, a friend or the provider.',
  'thinks: what they would think but not say, including doubts, guilt and workarounds.',
  'feels: the feeling and what causes it.',
  'These illustrate a hypothesis; they are not quotes from real people. No names, ages, company names or figures that are not in the facts.',
]

const ASK = {
  canvas: {
    task: `Draft a Business Model Canvas of how the client's business works today, as 9 to 16 short cards, one or two per block. Blocks: ${BLOCK_KEYS.join(', ')}. Describe their existing business, not a product, fix or project to build for them. For ${MONEY_BLOCKS.join(' and ')}, write a card only when the facts or files state it, and never estimate a figure: leave those blocks out otherwise, and the consultant will ask the client.`,
    shape: '{"cards":[{"block":"...","text":"...","figure":"","basedOn":["..."]}]}',
    note: 'text: one short belief about how the client works today in that block, a hypothesis, not a fact. Never advice or a plan. figure: only for costs and revenue, copied from the facts or files, else "".',
  },
  operations: {
    task: 'Draft how work most likely flows at the client, from a request coming in to it being delivered, as 4 to 8 steps in order.',
    shape: '{"steps":[{"step":"...","who":"...","systems":"...","bottleneck":"...","basedOn":["..."]}]}',
    note: 'step: a short verb phrase. who: the role that does it. systems: tools likely used. bottleneck: why it may be slow, or "" if not likely.',
  },
  stakeholders: {
    task: 'Draft the people and groups who influence or are affected by this work, 4 to 8 of them. Include some the consultant may not have heard from.',
    shape: `{"stakeholders":[{"who":"...","group":"...","goals":"...","concerns":"...","influence":"...","basedOn":["..."]}]}`,
    note: `group is one of: ${STAKEHOLDER_GROUPS.map((g) => g.value).join(', ')}. influence is high, medium or low. who: a role or group, never a person's name.`,
  },
  intents: {
    task: 'Draft the intents: 2 to 3 business intents (what the organisation wants to achieve), 3 to 5 user intents (what each kind of user wants to do), and 3 to 6 UI intents (what a screen or step must let the user do). Link each user intent to the business intents it serves, and each UI intent to the user intents it serves, by id. List any pair of intents that pull against each other as a conflict.',
    shape: '{"business":[{"id":"B1","intent":"...","why":"...","measure":"..."}],"user":[{"id":"U1","segment":"...","want":"...","soThat":"...","serves":["B1"]}],"ui":[{"id":"S1","screen":"...","mustLet":"...","communicate":"...","serves":["U1"]}],"conflicts":[{"a":"B1","b":"U2","note":"..."}]}',
    note: 'want is what the user wants to do, without "I want to". mustLet is what the screen must let them do. Use ids B1, B2… U1… S1…; conflicts may be empty.',
  },
  valueProp: {
    task: `Draft a Value Proposition Canvas for the client's main product or service as it is today, as 10 to 16 short cards, one to three per block. Product side: ${VALUE_KEYS.slice(0, 5).join(', ')}. Customer side: ${VALUE_KEYS.slice(5).join(', ')}. Describe what the client offers now and the customers they serve, not a product to build for them.`,
    shape: '{"cards":[{"block":"...","text":"...","basedOn":["..."]}]}',
    note: 'block is one of the block names given. text: one short belief, a hypothesis, not a fact. wants are emotional, needs are rational, fears include the cost of switching, substitutes are what customers do today instead.',
  },
  personas: {
    // Detailed, in the persona's own voice (user, 2026-12-05: "needs to reflect
    // what an actual persona would say"). Each part is a short string, joined.
    task: [
      "Draft 2 to 4 hypothesis personas for the client's users: the main kinds of people the user intents and the value proposition in CONTEXT describe.",
      'Each is a kind of person, never a named or real individual.',
    ].join(' '),
    shape: PERSONA_SHAPE.replace('}]}', ',"intents":["U1"]}]}'),
    note: [...PERSONA_NOTE, 'intents: the ids of the user intents in CONTEXT that this persona has, or [].'].join(' '),
  },
  journeys: {
    // In detail (user, 2026-12-05: "elaborate the details for the journey maps"):
    // two or three specific points per lane, each a full sentence, not one short line.
    task: [
      'Draft a detailed journey map for the persona in CONTEXT: 4 to 6 stages in order, from first noticing the need to after it is done.',
      'For each stage give 2 or 3 points per lane (actions, thoughts, touchpoints, pain, opportunities), each one full, specific sentence:',
      'who does what, with which channel, tool or person, and why it matters to them.',
      'Use the persona, their goals and frustrations, and the client steps in CONTEXT.',
    ].join(' '),
    shape: '{"stages":[{"stage":"...","actions":["...","..."],"thoughts":["...","..."],"emotion":"...","feeling":3,"touchpoints":["...","..."],"pain":["...","..."],"opportunities":["...","..."]}]}',
    note: [
      'stage: 2 to 5 words. Each point: one sentence of 10 to 25 words, concrete to this persona, not generic.',
      'actions: what they do, step by step. thoughts: what they ask themselves or weigh up, in the first person.',
      'touchpoints: the channel, screen, document or person they deal with, and what happens there.',
      'pain: what goes wrong, slows them down or costs them, and the effect.',
      'opportunities: what the client could change at this stage and what it would fix.',
      'emotion: one sentence on how they feel and why. feeling: 1 very negative to 5 very positive.',
      'Use [] for a lane the facts give no reason for.',
    ].join(' '),
  },
  heuristics: {
    task: "Review the interface described in CONTEXT (and the screenshots, if any) against Jakob Nielsen's 10 usability heuristics. List 4 to 10 likely usability issues, each a hypothesis to check with real users, not a verdict.",
    shape: '{"findings":[{"heuristic":"...","issue":"...","where":"..."}]}',
    note: `heuristic is one of: ${HEURISTICS.map((h) => h.value).join(', ')}. issue: what may go wrong for users, in one sentence. where: the screen or step. Only issues the description, files or screenshots support.`,
  },
  questions: {
    task: 'Draft research questions: what the consultant needs to learn to check each hypothesis in CONTEXT. One or two per hypothesis, 4 to 12 in all.',
    shape: '{"questions":[{"question":"...","ask":"team","for":["H1"]}]}',
    note: 'question: what we need to learn, not a question to read out in an interview. ask: who can answer it: "you" (public sources), "team" (the client\'s own people), "data" (the client\'s records) or "customers" (the client\'s customers). for: the ids of the hypotheses in CONTEXT it helps check.',
  },
}

const BASED_ON = ['canvas', 'operations', 'stakeholders', 'valueProp', 'personas']

/**
 * What a D4 draft reads besides Define, masked: the user intents and value
 * proposition (personas), one persona (journeys), your description of the
 * interface (heuristic review), the open hypotheses by priority (research
 * questions). `refs` maps the ids the model sees (U1, H1) to real ones.
 * `withDrafts`: read drafts waiting for review too, for the one-process run
 * (core/clientRun.js), where nothing has been reviewed yet.
 */
export function draftContext(item, section, { personaId = null, now = new Date(), withDrafts = false } = {}) {
  const m = (t, n) => maskClient(String(t ?? ''), item).slice(0, n)
  const accepted = (it, sec) => (withDrafts ? entries(it, sec) : acceptedOnly(it, sec))
  const refs = {}
  const lines = []
  if (section === 'personas') {
    accepted(item, 'intents').filter((e) => e.kind === 'user').slice(0, 8).forEach((e, i) => { refs[`U${i + 1}`] = e.id; lines.push(`U${i + 1}: ${e.segment ? `${m(e.segment, 60)}: ` : ''}I want to ${m(e.text, 140)}`) })
    for (const e of accepted(item, 'valueProp').filter((c) => ['customer', 'wants', 'needs', 'fears'].includes(c.block)).slice(0, 8)) lines.push(`${blockLabel(e.block)}: ${m(e.text, 120)}`)
  } else if (section === 'journeys') {
    const p = findEntry(item, 'personas', personaId)
    if (p) {
      lines.push(`Persona: ${m(p.text, 120)}`)
      for (const k of ['goals', 'frustrations', 'behaviours', 'context', 'thinks', 'feels']) if (p[k]) lines.push(`${SECTIONS.personas.fields.find((f) => f.key === k).label}: ${m(p[k], 160)}`)
      for (const id of p.intentIds ?? []) { const u = findEntry(item, 'intents', id); if (u) lines.push(`Wants to: ${m(u.text, 140)}`) }
    }
    for (const e of accepted(item, 'operations').slice(0, 6)) lines.push(`Client step: ${m(e.text, 100)}`)
  } else if (section === 'heuristics') {
    const d = String(item?.uxSource?.text ?? '').trim()
    lines.push(d ? `Interface: ${m(d, 1800)}` : 'Interface: not described.')
  } else if (section === 'questions') {
    sortedRegister(item, now).filter((h) => (withDrafts || !isPending(h)) && OPEN_STATUSES.includes(h.status ?? 'assumed')).slice(0, 10)
      .forEach((h, i) => { refs[`H${i + 1}`] = h.id; lines.push(`H${i + 1} [${typeLabel(h.type)}; ${STATUS[h.status]?.label}]: ${m(h.statement, 200)}`) })
    if (!lines.length) lines.push('No open hypotheses.')
  }
  return { context: lines.join('\n'), refs }
}

/** What PointZero asks the model for when you draft a section. Facts and existing entries are masked by the caller. */
/** The rule every client draft prompt carries. */
export const DRAFT_RULE = 'Everything you write is a hypothesis to check with the client. Use only the facts given; never invent names, numbers, quotes or events about the client.'

export function sectionMessages(section, { facts, files = [], existing = [], context = '' }) {
  const a = ASK[section]
  const system = [
    `You help a consultant prepare to meet a client. ${a.task}`,
    DRAFT_RULE,
    `Answer with JSON only, in this shape: ${a.shape}`,
    a.note,
    !BASED_ON.includes(section) ? null : `basedOn lists the fact keys it rests on, from: ${INTAKE_FIELDS.map((f) => f.key).join(', ')}.`,
    files.length || /\[F\d+\]/.test(facts) ? 'Each item may also have "files": the FILE numbers it uses, or [].' : null,
  ].filter(Boolean).join('\n')
  const parts = [`FACTS:\n${facts}`]
  if (context) parts.push(`CONTEXT:\n${context}`)
  if (files.length) parts.push(`FILES:\n${files.map((f, i) => `[F${i + 1}] ${f.name}: ${String(f.text).slice(0, 600)}`).join('\n')}`)
  if (existing.length) parts.push(`ALREADY RECORDED (do not repeat):\n${existing.slice(0, 14).map((s) => `- ${String(s).slice(0, 140)}`).join('\n')}`)
  return [{ role: 'system', content: system }, { role: 'user', content: `<data>\n${parts.join('\n\n')}\n</data>` }]
}

/** A value the model wrote itself, or '' for a placeholder or an echo of the instructions. */
function own(v, max = 300) {
  const t = str(v, max)
  return /^(\.{3}|…|n\/?a|none|-)?$/i.test(t) || /^(one short belief|a short verb phrase|the role that does it|tools likely used|why it may be slow|what the user wants|what the screen must)/i.test(t) ? '' : t
}

/** A persona or empathy-map field: a list of entries (one per line) or one text, up to 600 characters. */
function voice(v) {
  const parts = (Array.isArray(v) ? v : [v]).map((x) => own(x, 300)).filter((x) => x.length >= 3)
  return parts.join('\n').slice(0, 600)
}

function firstJson(text) {
  const s = String(text ?? '')
  const i = s.indexOf('{'), j = s.lastIndexOf('}')
  if (i === -1 || j <= i) return null
  try { return JSON.parse(s.slice(i, j + 1)) } catch { return null }
}

const pick = (opts, v, fallback) => {
  const k = String(v ?? '').toLowerCase().trim()
  return opts.some((o) => o.value === k) ? k : fallback
}
const numbersIn = (v) => (String(v ?? '').match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, ''))
const hasNumber = (v) => numbersIn(v).length > 0
/** `figure` when every number in it appears in the source text, else ''. */
export function statedFigure(figure, source) {
  const nums = numbersIn(figure)
  if (!nums.length) return ''
  const have = new Set(numbersIn(source))
  return nums.every((n) => have.has(n)) ? figure : ''
}
const basedOn = (x) => (Array.isArray(x?.basedOn) ? x.basedOn : []).map(String).filter((k) => intakeField(k)).slice(0, 6)

/**
 * The model's drafts for a section, checked: known blocks and options, no
 * repeats of what is recorded, links only to ids it defined. Returns
 * { drafts, problem }. Intent drafts carry `ref` (the model's id) and
 * `serves` refs; conflicts carry `a`/`b` refs.
 */
export function parseSection(section, text, { existing = [], source = '', known = [], refs = {}, personaId = null, files = [] } = {}) {
  const j = firstJson(text)
  if (!j || typeof j !== 'object') return { drafts: [], problem: 'The model did not answer in the expected form.' }
  // The same wording twice, give or take punctuation, case and spacing, is a repeat (user, 2026-12-06).
  const seen = new Set(existing.map(sameText))
  const fresh = (t) => t && t.length >= 3 && !seen.has(sameText(t)) && (seen.add(sameText(t)), true)
  const drafts = []
  // The FILE numbers an item names, as the files that were sent; anything else is dropped.
  const fileRefs = (x) => [...new Set((Array.isArray(x?.files) ? x.files : []).map((v) => Number(String(v).replace(/^F/i, ''))))]
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= files.length)
    .map((n) => ({ id: files[n - 1].attachmentId ?? null, name: files[n - 1].name, n: files[n - 1].n ?? null }))
  const add = (x, d) => drafts.push({ ...d, files: fileRefs(x) })
  if (section === 'canvas' || section === 'valueProp') {
    const blocks = section === 'canvas' ? CANVAS.blocks : VALUE_CANVAS.blocks
    for (const x of Array.isArray(j.cards) ? j.cards : []) {
      const t = own(x?.text, 400)
      const block = String(x?.block ?? '').toLowerCase().replace(/[^a-z]/g, '')
      // "segments", "Customer Segments", "customer_segments" all name the same block.
      const norm = (v) => v.toLowerCase().replace(/[^a-z]/g, '')
      const exact = blocks.find((b) => block === b.key || block === norm(b.label))
      const key = block.length < 3 ? null : (exact ?? blocks.find((b) => block.includes(b.key) || norm(b.label).includes(block)))?.key ?? null
      if (!key) continue
      const fields = basedOn(x)
      let figure = ''
      if (section === 'canvas' && MONEY_BLOCKS.includes(key)) {
        // Costs and revenue come from the research only (user, 2026-12-02): a
        // figure is kept only when its numbers are in the facts or files, and
        // a card with neither a stated figure nor a filled fact behind it is
        // dropped, so the block asks the person instead.
        figure = statedFigure(own(x?.figure, 120), source)
        const backed = fields.some((k) => known.includes(k))
        if (!figure && !backed) continue
        if (hasNumber(t) && !statedFigure(t, source)) continue
      }
      if (!fresh(t)) continue
      add(x, { kind: section, block: key, text: t, ...(figure ? { figure } : {}), fields })
      if (drafts.length === 18) break
    }
  } else if (section === 'operations') {
    for (const x of Array.isArray(j.steps) ? j.steps : []) {
      const t = own(x?.step, 200)
      if (!fresh(t)) continue
      add(x, { kind: 'operations', text: t, who: own(x?.who, 120), systems: own(x?.systems, 160), bottleneck: own(x?.bottleneck, 200), fields: basedOn(x) })
      if (drafts.length === 10) break
    }
  } else if (section === 'stakeholders') {
    for (const x of Array.isArray(j.stakeholders) ? j.stakeholders : []) {
      const t = own(x?.who, 160)
      if (!fresh(t)) continue
      add(x, { kind: 'stakeholders', text: t, group: pick(STAKEHOLDER_GROUPS, x?.group, 'other'), goals: own(x?.goals, 200), concerns: own(x?.concerns, 200), influence: pick(INFLUENCE, x?.influence, 'medium'), heard: 'no', fields: basedOn(x) })
      if (drafts.length === 10) break
    }
  } else if (section === 'intents') {
    const refs = new Set()
    const take = (arr, kind, map) => {
      for (const x of Array.isArray(arr) ? arr : []) {
        const d = map(x)
        if (!d || !fresh(kind === 'ui' ? `${d.screen}: ${d.text}` : d.text)) continue
        const ref = str(x?.id, 12) || `${kind}${drafts.length}`
        refs.add(ref)
        add(x, { kind, ref, ...d, serves: (Array.isArray(x?.serves) ? x.serves : []).map((s) => str(s, 12)) })
      }
    }
    take(j.business, 'business', (x) => { const t = own(x?.intent, 300); return t ? { text: t, why: own(x?.why), measure: own(x?.measure) } : null })
    take(j.user, 'user', (x) => { const t = own(x?.want, 300).replace(/^i want to /i, ''); return t ? { text: t, segment: own(x?.segment, 120), soThat: own(x?.soThat), trigger: '', success: '' } : null })
    take(j.ui, 'ui', (x) => { const t = own(x?.mustLet, 300); const sc = own(x?.screen, 120); return t && sc ? { screen: sc, text: t, communicate: own(x?.communicate) } : null })
    for (const d of drafts) d.serves = d.serves.filter((r) => refs.has(r))
    for (const c of Array.isArray(j.conflicts) ? j.conflicts : []) {
      const a = str(c?.a, 12), b = str(c?.b, 12), note = own(c?.note, 300)
      if (refs.has(a) && refs.has(b) && a !== b && note) add(c, { kind: 'conflict', a, b, note })
    }
    drafts.splice(24)
  } else if (section === 'personas') {
    for (const x of Array.isArray(j.personas) ? j.personas : []) {
      const t = own(x?.who, 160)
      if (!fresh(t)) continue
      const intentIds = (Array.isArray(x?.intents) ? x.intents : []).map((r) => refs[str(r, 12)]).filter(Boolean)
      add(x, { kind: 'personas', text: t, goals: voice(x?.goals), frustrations: voice(x?.frustrations), behaviours: voice(x?.behaviours), context: voice(x?.context), says: voice(x?.says), thinks: voice(x?.thinks), feels: voice(x?.feels), intentIds, fields: basedOn(x) })
      if (drafts.length === 6) break
    }
  } else if (section === 'journeys') {
    let n = 0
    for (const x of Array.isArray(j.stages) ? j.stages : []) {
      const name = own(x?.stage, 80)
      if (!fresh(name)) continue
      const ref = `st${n++}`
      add(x, { kind: 'stage', ref, text: name, personaId })
      // A lane holds up to three points (a list), or one line from an older answer.
      const feel = Math.round(Number(x?.feeling))
      for (const lane of LANES) {
        const raw = lane.key === 'emotions' ? x?.emotion : x?.[lane.key]
        const points = (Array.isArray(raw) ? raw : [raw]).map((v) => own(v, 320)).filter((v) => v && v.length >= 3)
        const seenHere = new Set()
        for (const v of points.slice(0, lane.key === 'emotions' ? 1 : 3)) {
          if (seenHere.has(v.toLowerCase())) continue
          seenHere.add(v.toLowerCase())
          add(x, { kind: 'cell', stageRef: ref, lane: lane.key, text: v, emotion: lane.key === 'emotions' && feel >= 1 && feel <= 5 ? String(feel) : '', severity: '' })
        }
      }
      if (n === 8) break
    }
  } else if (section === 'heuristics') {
    const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
    for (const x of Array.isArray(j.findings) ? j.findings : []) {
      const h = norm(x?.heuristic)
      const num = Number(h.replace(/^h/, ''))
      const key = (HEURISTICS.find((o) => h === o.value || h === norm(o.label) || (h.length > 4 && norm(o.label).includes(h))) ?? (num >= 1 && num <= 10 ? HEURISTICS[num - 1] : null))?.value
      const t = own(x?.issue, 400)
      if (!key || !fresh(t)) continue
      add(x, { kind: 'heuristics', heuristic: key, text: t, where: own(x?.where, 160), severity: '' })
      if (drafts.length === 12) break
    }
  } else if (section === 'questions') {
    for (const x of Array.isArray(j.questions) ? j.questions : []) {
      const t = own(x?.question, 300)
      if (!fresh(t)) continue
      add(x, { kind: 'questions', text: t, audience: AUDIENCES[str(x?.ask, 12).toLowerCase()] ? str(x?.ask, 12).toLowerCase() : '', method: '', sample: '', hypothesisIds: (Array.isArray(x?.for) ? x.for : []).map((r) => refs[str(r, 12)]).filter(Boolean) })
      if (drafts.length === 14) break
    }
  }
  return { drafts, problem: drafts.length ? null : 'The model returned nothing usable.' }
}

const DRAFT_TITLE = { canvas: 'Drafted business model card', operations: 'Drafted operations step', stakeholders: 'Drafted stakeholder', business: 'Drafted business intent', user: 'Drafted user intent', ui: 'Drafted UI intent', conflict: 'Suggested conflict between intents', valueProp: 'Drafted value proposition card', personas: 'Drafted persona', stage: 'Drafted journey stage', cell: 'Drafted journey map cell', heuristics: 'Drafted usability finding', questions: 'Drafted research question' }

/**
 * Add a section's model drafts, each Pending review, with a review item so
 * they show in Review (CD-20). Intent links given as the model's refs become
 * ids. Keeps the run with its raw output (newest 8).
 */
export function addSectionDrafts(item, section, drafts, { raw = '', model = null, at = iso(), problem = null } = {}) {
  const idOf = {}
  for (const d of drafts) if (d.ref) idOf[d.ref] = newId(section === 'intents' ? 'in' : 'dx')
  const made = drafts.map((d) => {
    const base = { origin: 'model', model, review: 'pending', hypothesisIds: [], createdAt: at, updatedAt: at, history: [{ at, by: 'PointZero', change: 'drafted' }], basis: { kind: 'model', note: '', source: null, fields: d.fields ?? [], files: d.files ?? [] } }
    if (d.kind === 'conflict') return { ...base, id: newId('cf'), kind: 'conflict', a: idOf[d.a], b: idOf[d.b], note: d.note }
    const { ref, serves, stageRef, ...rest } = d
    delete rest.fields
    delete rest.files
    return { ...base, ...rest, id: ref ? idOf[ref] : newId('dx'), ...(section === 'intents' ? { serves: (serves ?? []).map((r) => idOf[r]).filter(Boolean) } : {}), ...(stageRef ? { stageId: idOf[stageRef] } : {}) }
  })
  const reviews = made.map((e) => newReviewItem({
    group: 'content', kind: 'discovery', entity: e.id, anchor: SECTIONS[section].anchor,
    text: e.kind === 'conflict' ? e.note : e.kind === 'cell' ? `${laneLabel(e.lane)}: ${e.text}` : e.text,
    title: DRAFT_TITLE[e.kind] ?? 'Drafted entry',
    what: `The model drafted this from Define for ${SECTIONS[section].title.toLowerCase()}. It is a hypothesis, and it counts for nothing until you accept it.`,
    why: 'It shapes the questions you take to the client.', alternatives: 'Accept it, edit it, or reject it.', risk: 'medium',
    extra: { section },
  }))
  const runs = [{ at, section, model, count: made.length, problem, raw: String(raw).slice(0, 12000) }, ...(Array.isArray(item?.discoveryRuns) ? item.discoveryRuns : [])].slice(0, 8)
  return { item: addReviewItems({ ...withList(item, section, [...entries(item, section), ...made]), discoveryRuns: runs }, reviews), added: made }
}

/** The text already recorded in a section, for the "do not repeat" list (a journey: that persona's stages only). Masked. */
export function existingText(item, section, { personaId = null } = {}) {
  if (section === 'journeys') return entries(item, section).filter((e) => e.kind === 'stage' && e.personaId === personaId).map((e) => maskClient(e.text, item))
  return entries(item, section).filter((e) => e.kind !== 'conflict').map((e) => maskClient(e.kind === 'ui' ? `${e.screen}: ${e.text}` : e.text, item))
}

/** One line describing an entry, for lists and Review. */
export function entryTitle(item, e) {
  if (!e) return ''
  if (e.kind === 'conflict') {
    const a = findEntry(item, 'intents', e.a), b = findEntry(item, 'intents', e.b)
    return `${a ? shortText(a) : 'an intent'} ↔ ${b ? shortText(b) : 'an intent'}`
  }
  return shortText(e)
}

/** The detail lines of an entry, as { label, value } for the screen. */
/**
 * A persona's empathy map (user, 2026-12-02): six quadrants, three of them
 * the persona's own fields under their empathy-map names. Shown on each
 * persona card (EmpathyMap.jsx) instead of listing those fields.
 */
export const EMPATHY = [
  { key: 'says', label: 'Says', hint: 'What they might say' },
  { key: 'thinks', label: 'Thinks', hint: 'What they may think but not say' },
  { key: 'behaviours', label: 'Does', hint: 'What they do today' },
  { key: 'feels', label: 'Feels', hint: 'How they may feel' },
  { key: 'frustrations', label: 'Pains', hint: 'What gets in their way' },
  { key: 'goals', label: 'Gains', hint: 'What they are trying to do' },
]

export function entryFacts(section, e) {
  const out = []
  for (const f of fieldsOf(section, e.kind)) {
    if (section === 'personas' && EMPATHY.some((q) => q.key === f.key)) continue
    if (f.key === 'text' || (section === 'intents' && e.kind === 'ui' && f.key === 'screen')) continue
    if (f.key === 'block' || f.key === 'lane' || !appliesTo(f, e)) continue
    const v = f.kind === 'select' ? optLabel(f.options, e[f.key]) : e[f.key]
    if (v) out.push({ label: f.label, value: v, short: f.kind === 'select' })
  }
  return out
}
