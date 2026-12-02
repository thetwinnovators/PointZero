// src/pointzero/core/clientDiscovery.js — Client Discovery mode (Client
// Discovery update §2–§3, phase D1): the two kinds of project, the five
// phases, the intake form's fields, where each fact came from, the
// known/unknown tracker, and masking the client's name. Pure; no React.
//
// The tracker's completeness and "worth finding out" are computed here, by
// code, from what the person entered and marked. Copilot never sets them.

/** The two kinds of project (§2.4). */
export const MODES = {
  idea: {
    key: 'idea',
    title: 'Evaluate an idea',
    text: 'Test whether an idea is worth building.',
  },
  client_discovery: {
    key: 'client_discovery',
    title: 'Understand a client',
    text: "Learn about a client's business and users, then form hypotheses to validate with them.",
  },
}

export const isClientProject = (item) => item?.projectMode === 'client_discovery'
export const modeOf = (item) => (isClientProject(item) ? MODES.client_discovery : MODES.idea)

/** The five phases of Understand a client (§3). `ready` marks those built so far. */
export const CD_PHASES = [
  { key: 'frame', n: 1, label: 'Frame', who: 'You', purpose: 'Say what you know about the client and the problem, and where each fact came from.', ready: true },
  { key: 'business', n: 2, label: 'Understand the business', who: 'PointZero', purpose: 'Hypotheses about how the client works: business model, operations, stakeholders, market.' },
  { key: 'users', n: 3, label: 'Understand users and intents', who: 'PointZero', purpose: 'Who uses the product or service, and what the business, its users and each screen are trying to do.' },
  { key: 'research', n: 4, label: 'CX and UX research', who: 'PointZero', purpose: 'Journey maps, pain points and likely usability issues, as hypotheses.' },
  { key: 'validate', n: 5, label: 'Hypotheses and validation plan', who: 'You', purpose: 'A register of hypotheses, an interview guide, and what you learn from the client.' },
]

/** Where a fact came from (§3.1). Icon names are lucide's; the label is always shown with the icon. */
export const BASIS = {
  'known-client': { label: 'Known (from client)', short: 'From client', icon: 'MessageSquareQuote', known: true, cls: 'border-build-accent bg-build-tint' },
  'known-public': { label: 'Known (public source)', short: 'Public source', icon: 'Globe', known: true, cls: 'border-primary bg-primary-tint' },
  assumed: { label: 'Assumed', short: 'Assumed', icon: 'CircleHelp', known: false, cls: 'border-park-accent bg-provisional-tint' },
  unknown: { label: 'Unknown', short: 'Unknown', icon: 'CircleDashed', known: false, cls: 'border-ink-muted bg-page' },
}
export const BASIS_ORDER = ['known-client', 'known-public', 'assumed', 'unknown']

/**
 * The intake form (§3.1), in the order a person fills it. `weight` is how
 * much knowing it matters for forming good hypotheses (used to rank what is
 * most worth finding out); `required` fields say why on screen (UX-11).
 */
export const INTAKE_GROUPS = [
  { key: 'client', title: 'About the client' },
  { key: 'problem', title: 'The problem' },
  { key: 'goals', title: 'Goals and limits' },
  { key: 'context', title: 'People and channels' },
]

export const INTAKE_FIELDS = [
  { key: 'clientName', group: 'client', label: 'Client name', weight: 1, optional: true, example: 'Northwind Pharmacies', hint: 'Optional. Turn on Anonymize to keep it out of prompts, reports and file names.' },
  { key: 'industry', group: 'client', label: 'Industry', weight: 3, example: 'Independent retail pharmacy' },
  { key: 'size', group: 'client', label: 'Size', weight: 2, example: '14 stores, about 220 staff' },
  { key: 'geography', group: 'client', label: 'Where they operate', weight: 2, example: 'North-west England' },
  { key: 'problemYours', group: 'problem', label: 'The problem, in your words', weight: 5, required: 'PointZero builds every hypothesis from this, so it is the one thing it needs.', multiline: true, example: 'Repeat prescriptions are slow: patients call several times to ask whether they are ready, and staff lose hours to it.' },
  { key: 'problemClient', group: 'problem', label: "The problem, in the client's words", weight: 4, multiline: true, example: '"Our phones never stop ringing about prescriptions."' },
  { key: 'asked', group: 'problem', label: 'What the client has asked for', weight: 4, multiline: true, example: 'A review of the prescription process and ideas for an app.' },
  { key: 'success', group: 'goals', label: 'What success looks like', weight: 4, multiline: true, example: 'Half as many "is it ready?" calls within six months.' },
  { key: 'deadlines', group: 'goals', label: 'Deadlines and constraints', weight: 2, example: 'Board meeting on 15 March; no new staff budget.' },
  { key: 'stakeholders', group: 'context', label: 'Known stakeholders', weight: 3, multiline: true, example: 'Operations director (sponsor), store managers, pharmacists.' },
  { key: 'channels', group: 'context', label: 'Existing products or channels', weight: 3, multiline: true, example: 'Phone, walk-in counter, a basic website; no app.' },
  { key: 'links', group: 'context', label: 'Links', weight: 1, multiline: true, example: 'https://… (their website, public reports)' },
]
const FIELD_BY_KEY = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, f]))

export const PROBLEM_MIN = 40

/** The basis of one field: an empty field is always Unknown; a filled one is what you marked, or Assumed until you say. */
export function basisOf(item, key) {
  const value = String(item?.clientProfile?.[key] ?? '').trim()
  if (!value) return 'unknown'
  const state = item?.knownUnknown?.[key]?.state
  return state && state !== 'unknown' && BASIS[state] ? state : 'assumed'
}

/**
 * The known/unknown tracker (§3.1), computed by code: how many fields are in
 * each state, completeness (the share of the weight that is known, from the
 * client or a public source), and the three unknown or assumed fields most
 * worth finding out.
 */
export function trackerSummary(item) {
  const counts = Object.fromEntries(BASIS_ORDER.map((s) => [s, 0]))
  let known = 0, total = 0
  const open = []
  for (const f of INTAKE_FIELDS) {
    const state = basisOf(item, f.key)
    counts[state]++
    total += f.weight
    if (BASIS[state].known) known += f.weight
    else if (!f.optional) open.push({ key: f.key, label: f.label, state, weight: f.weight })
  }
  // Unknown before assumed at the same weight: an assumption is at least written down.
  open.sort((a, b) => b.weight - a.weight || (a.state === 'unknown' ? -1 : 1) - (b.state === 'unknown' ? -1 : 1))
  return { counts, completeness: Math.round((100 * known) / total), worthFindingOut: open.slice(0, 3), fields: INTAKE_FIELDS.length }
}

/** Rules for starting a client project (FR-3's pattern): only the problem is needed. */
export function validateClientStart({ problem = '' }) {
  const s = String(problem).trim()
  const errors = {}
  if (!s) errors.problem = 'Describe the problem to start.'
  else if (s.length < PROBLEM_MIN) errors.problem = `Add a little more detail: at least ${PROBLEM_MIN} characters (${s.length} so far).`
  return { ok: !errors.problem, errors, reason: errors.problem ?? null }
}

// ── Anonymize (CD-14) ─────────────────────────────────────────────────────────

export const DEFAULT_ALIAS = 'the client'

/** What replaces the client's name, or null when nothing is masked. */
export function aliasOf(item) {
  if (!item?.anonymize?.enabled) return null
  return String(item.anonymize.alias ?? '').trim() || DEFAULT_ALIAS
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Text with the client's name replaced by the alias, when Anonymize is on.
 * Case-insensitive, whole words, possessives kept ("Northwind's" → "the
 * client's"); at the start of a sentence the alias is capitalised.
 */
export function maskClient(text, item) {
  const alias = aliasOf(item)
  const name = String(item?.clientProfile?.clientName ?? '').trim()
  if (text == null || !alias || name.length < 2) return text
  const re = new RegExp(`(?<![\\w])${escapeRe(name)}(?![\\w])`, 'gi')
  return String(text).replace(re, (_m, offset, whole) =>
    (offset === 0 || /[.!?]\s+$/.test(whole.slice(0, offset)) ? capital(alias) : alias))
}

/** A project's title as shown, in prompts and in file names: masked when Anonymize is on. */
export const projectTitle = (item) => maskClient(item?.title ?? '', item)

/** The title a client project gets from its intake: "Client name: first words of the problem". */
export function clientProjectTitle({ clientName = '', problem = '' }, anonymize) {
  const name = String(clientName).trim()
  const who = anonymize?.enabled ? capital(String(anonymize.alias ?? '').trim() || DEFAULT_ALIAS) : name
  // With Anonymize on, the name is masked in the problem's words too, so the saved title never holds it.
  const text = anonymize?.enabled ? maskClient(String(problem), { clientProfile: { clientName: name }, anonymize }) : String(problem)
  const words = text.trim().replace(/[.!?].*$/s, '').split(/\s+/).filter(Boolean)
  const gist = words.slice(0, 7).join(' ') + (words.length > 7 ? '…' : '')
  return who ? `${who}: ${gist}` : gist || 'Client project'
}

/**
 * A copy of a project safe to put in a prompt or an export: with Anonymize
 * on, the client's name is masked in every text field and removed from the
 * intake. Never saved.
 */
export function maskItem(item) {
  if (!aliasOf(item)) return item
  const walk = (v) => (typeof v === 'string' ? maskClient(v, item) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v)
  const out = walk(item)
  out.anonymize = item.anonymize
  out.clientProfile = { ...out.clientProfile, clientName: aliasOf(item) }
  return out
}

export const intakeField = (key) => FIELD_BY_KEY[key]

/** The one next step for a client project, computed from the tracker (CD-2), or null when Frame is complete. */
export function nextClientAction(item) {
  if (!String(item?.clientProfile?.problemYours ?? '').trim()) return { id: 'problem', label: 'Describe the problem', reason: 'PointZero needs the problem for every hypothesis.', field: 'problemYours' }
  const t = trackerSummary(item)
  const first = t.worthFindingOut[0]
  if (first) return { id: 'find', label: `Add: ${first.label}`, reason: `${t.completeness}% of what matters is known. This is the most useful fact to add next.`, field: first.key }
  return null
}

/**
 * What Copilot is told about a client project (CD-18): the kind, the rule
 * that everything is a hypothesis, and each intake fact with where it came
 * from. Masked when Anonymize is on.
 */
export function clientFacts(item, { phase } = {}) {
  const m = maskItem(item)
  const lines = [
    `Project: ${projectTitle(item)}`,
    'Kind: Understand a client. Everything this project produces is a hypothesis until the person validates it with the client or a real source. Never state a hypothesis as a fact, and never invent details about the client.',
    phase ? `Current phase: ${CD_PHASES.find((p) => p.key === phase)?.label ?? phase}` : null,
    aliasOf(item) ? `The client is called "${aliasOf(item)}" here; their real name is withheld.` : null,
    'Intake (field, where it came from, value):',
  ]
  for (const f of INTAKE_FIELDS) {
    if (f.key === 'clientName') continue
    const v = String(m.clientProfile?.[f.key] ?? '').trim()
    lines.push(`- ${f.label} (${BASIS[basisOf(item, f.key)].label}): ${v ? v.slice(0, 400) : 'not known'}`)
  }
  const t = trackerSummary(item)
  lines.push(`Known: ${t.completeness}% (computed by PointZero). Most worth finding out: ${t.worthFindingOut.map((w) => w.label).join(', ') || 'nothing'}.`)
  return lines.filter(Boolean).join('\n')
}
