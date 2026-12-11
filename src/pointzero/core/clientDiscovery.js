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
  { key: 'frame', n: 1, label: 'Define', who: 'You', purpose: 'Say what you know about the client and the problem, and where each fact came from.', ready: true },
  { key: 'business', n: 2, label: 'Business context', who: 'PointZero', purpose: 'Hypotheses about how the client works: the business model as Canvas cards, how work flows, and who has a say.', ready: true },
  { key: 'users', n: 3, label: 'Intent discovery', who: 'PointZero', purpose: 'What the business, its users and each screen are trying to do, linked in an intent map with its gaps, and a screen inventory.', ready: true },
  { key: 'research', n: 4, label: 'CX research', who: 'PointZero', purpose: 'The people: the user interview, personas with their empathy maps, the intent map, an experience review and the competitors, as hypotheses.', ready: true },
  { key: 'validate', n: 5, label: 'Hypotheses & validation plan', who: 'You', purpose: 'A register of hypotheses with what backs each one, how to check it and what you learned; later, an interview guide.', ready: true },
]

/**
 * Where a fact came from (§3.1). Icon names are lucide's; the label is always shown with the icon.
 * `cls` is the source pill: the What you know legend's colours (UNIT_MARK in Misc.jsx;
 * user, 2026-12-09: "These pills should match the colors in the legend").
 */
export const BASIS = {
  'known-client': { label: 'Known (from client)', short: 'From client', icon: 'MessageSquareQuote', known: true, cls: 'border-primary bg-primary text-page font-normal' },
  'known-public': { label: 'Known (public source)', short: 'Public source', icon: 'Globe', known: true, cls: 'border-copilot bg-copilot text-page font-normal' },
  assumed: { label: 'Assumed', short: 'Assumed', icon: 'CircleHelp', known: false, // Darkest text on the legend's soft teal (user, 2026-12-09: "not enough contrast").
    cls: 'border-dashed border-primary bg-primary-soft text-heading font-semibold' },
  unknown: { label: 'Unknown', short: 'Unknown', icon: 'CircleDashed', known: false, cls: 'border-dashed border-ink-muted bg-page text-ink font-normal' },
  // Nobody can say (user, 2026-12-08: "how can I report that this is unknown so
  // the system can ignore it?"). Left out of the percentage, the next step, the
  // facts worth finding out and the questions to ask. Never the required field.
  unavailable: { label: "Can't find out", short: "Can't find out", icon: 'CircleSlash', known: false, ignored: true, cls: 'border-ink-muted bg-line-field text-ink font-normal' },
}
export const BASIS_ORDER = ['known-client', 'known-public', 'assumed', 'unknown', 'unavailable']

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
  { key: 'clientName', group: 'client', label: 'Client name', ask: 'What is the client called?', weight: 1, optional: true, example: 'Northwind Pharmacies', hint: 'Optional. Turn on Anonymize to keep it out of prompts, reports and file names.' },
  { key: 'industry', group: 'client', label: 'Industry', ask: 'What industry are they in?', weight: 3, example: 'Independent retail pharmacy' },
  { key: 'size', group: 'client', label: 'Size', ask: 'How big are they: sites, staff, customers?', weight: 2, example: '14 stores, about 220 staff' },
  { key: 'geography', group: 'client', label: 'Where they operate', ask: 'Where do they operate?', weight: 2, example: 'North-west England' },
  { key: 'problemYours', group: 'problem', label: 'The problem, in your words', ask: 'What is the problem, in a sentence or two?', weight: 5, required: 'PointZero builds every hypothesis from this, so it is the one thing it needs.', multiline: true, example: 'Repeat prescriptions are slow: patients call several times to ask whether they are ready, and staff lose hours to it.' },
  { key: 'problemClient', group: 'problem', label: "The problem, in the client's words", ask: 'How does the client describe the problem?', weight: 4, multiline: true, example: '"Our phones never stop ringing about prescriptions."' },
  { key: 'asked', group: 'problem', label: 'What the client has asked for', ask: 'What exactly have they asked you for?', weight: 4, multiline: true, example: 'A review of the prescription process and ideas for an app.' },
  { key: 'success', group: 'goals', label: 'What success looks like', ask: 'What would success look like to them?', weight: 4, multiline: true, example: 'Half as many "is it ready?" calls within six months.' },
  { key: 'deadlines', group: 'goals', label: 'Deadlines and constraints', ask: 'What deadlines or limits do they have?', weight: 2, example: 'Board meeting on 15 March; no new staff budget.' },
  { key: 'stakeholders', group: 'context', label: 'Known stakeholders', ask: 'Who are the stakeholders, and who decides?', weight: 3, multiline: true, example: 'Operations director (sponsor), store managers, pharmacists.' },
  { key: 'channels', group: 'context', label: 'Existing products or channels', ask: 'Which products or channels do they use today?', weight: 3, multiline: true, example: 'Phone, walk-in counter, a basic website; no app.' },
  // Optional: the client may have no website or public reports (user, 2026-12-06).
  { key: 'links', group: 'context', label: 'Links', ask: 'Is there a website or public report to read?', weight: 1, optional: true, multiline: true, example: 'https://… (their website, public reports)' },
]
const FIELD_BY_KEY = Object.fromEntries(INTAKE_FIELDS.map((f) => [f.key, f]))

export const PROBLEM_MIN = 40

/**
 * A value that says the answer is missing ("Not specified in the document",
 * "Unknown", "N/A") is not a fact (UX review F5, 2026-12-07): it counted as
 * Known and the tracker said every fact was known.
 */
const NON_ANSWER = /^(?:not\s+(?:specified|stated|mentioned|given|provided|known|available|clear)|unknown|unspecified|n\/?a|none given|tbd|tbc|to be (?:confirmed|determined)|-+|\?+)(?:\b|$)/i
export const isNonAnswer = (value) => NON_ANSWER.test(String(value ?? '').trim())

/** The basis of one field: an empty field, or one that only says it is missing, is Unknown; a filled one is what you marked, or Assumed until you say. */
export function basisOf(item, key) {
  const value = String(item?.clientProfile?.[key] ?? '').trim()
  const state = item?.knownUnknown?.[key]?.state
  const missing = !value || isNonAnswer(value)
  // Can't find out holds only while there is no answer; once you write one, say where it came from.
  if (missing) return state === 'unavailable' && canBeUnavailable(key) ? 'unavailable' : 'unknown'
  return state && state !== 'unknown' && state !== 'unavailable' && BASIS[state] ? state : 'assumed'
}

/** Every fact but the required one may be marked Can't find out. */
export const canBeUnavailable = (key) => !!FIELD_BY_KEY[key] && !FIELD_BY_KEY[key].required

/** Every intake fact with its state, known first (for the one-square-per-fact meter). */
export function factUnits(item) {
  const rank = Object.fromEntries(BASIS_ORDER.map((s, i) => [s, i]))
  return INTAKE_FIELDS
    .map((f) => { const state = basisOf(item, f.key); return { key: f.key, state, title: `${f.label}: ${BASIS[state].label}` } })
    .sort((a, b) => rank[a.state] - rank[b.state])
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
  const optionalOpen = []
  const unavailable = []
  for (const f of INTAKE_FIELDS) {
    const state = basisOf(item, f.key)
    counts[state]++
    // A fact nobody can find out is left out of the percentage and of what to ask.
    if (BASIS[state].ignored) { unavailable.push({ key: f.key, label: f.label }); continue }
    total += f.weight
    if (BASIS[state].known) known += f.weight
    else if (!f.optional) open.push({ key: f.key, label: f.label, ask: f.ask, state, weight: f.weight })
    else optionalOpen.push({ key: f.key, label: f.label, ask: f.ask, state, weight: f.weight })
  }
  // Unknown before assumed at the same weight: an assumption is at least written down.
  open.sort((a, b) => b.weight - a.weight || (a.state === 'unknown' ? -1 : 1) - (b.state === 'unknown' ? -1 : 1))
  return { counts, completeness: total ? Math.round((100 * known) / total) : 0, worthFindingOut: open.slice(0, 3), optionalOpen, unavailable, fields: INTAKE_FIELDS.length }
}

/** Rules for starting a client project (FR-3's pattern): only the problem is needed, and a short one is fine (usability test, 2026-12-03). */
export function validateClientStart({ problem = '' }) {
  const s = String(problem).trim()
  const errors = {}
  if (!s) errors.problem = 'Describe the problem to start.'
  return { ok: !errors.problem, errors, reason: errors.problem ?? null, ...(s && s.length < PROBLEM_MIN ? { hint: "Good start. We'll ask a few questions to fill in the rest." } : {}) }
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

// The start's chips begin the sentence ("I need to understand my client's
// needs: …"); the name skips that lead-in, or every project from one chip
// gets the same name (usability test, 2026-12-03).
const STARTER = /^\s*(?:i|we)\b[^:\n]{0,90}:\s*/i
const LEAD_IN = /^\s*(?:(?:i|we)\s+(?:want|would like|need)\s+to\s+(?:understand|solve|fix|address|validate)\s+|the\s+problem\s+is\s+(?:that\s+)?|problem:\s*|how\s+(?:can|do|might)\s+(?:i|we)\s+)/i

/**
 * The title a client project gets from its intake: "Who: what the problem is".
 * Who is the client's name; with Anonymize on, the alias you chose, else the
 * industry ("Dental clinic"), else "The client" — never the name.
 */
export function clientProjectTitle({ clientName = '', problem = '', industry = '' }, anonymize) {
  const name = String(clientName).trim()
  const alias = String(anonymize?.alias ?? '').trim()
  const masked = (t) => (anonymize?.enabled ? maskClient(String(t), { clientProfile: { clientName: name }, anonymize }) : String(t))
  const trade = capital(masked(String(industry).trim()))
  const who = anonymize?.enabled ? capital(alias || trade || DEFAULT_ALIAS) : name || trade
  // With Anonymize on, the name is masked in the problem's words too, so the saved title never holds it.
  const text = masked(problem).trim().replace(STARTER, '').replace(LEAD_IN, '')
  const words = text.replace(/[.!?](\s.*)?$/s, '').split(/\s+/).filter(Boolean)
  const gist = capital(words.slice(0, 7).join(' ')) + (words.length > 7 ? '…' : '')
  // "The client: The client has 15% no-shows" says it twice: the problem already names who.
  if (who && gist.toLowerCase().startsWith(`${who.toLowerCase()} `)) return gist
  return who && gist ? `${who}: ${gist}` : who || gist || 'Client project'
}

/**
 * A proposed name made unique among `taken` names: a short date is added only
 * when it clashes, then a number (fix plan, open question 4).
 */
export function uniqueName(name, taken = [], now = new Date()) {
  const has = new Set(taken.map((t) => String(t ?? '').trim().toLowerCase()))
  if (!has.has(name.trim().toLowerCase())) return name
  const dated = `${name} (${now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`
  if (!has.has(dated.toLowerCase())) return dated
  let n = 2
  while (has.has(`${dated} ${n}`.toLowerCase())) n += 1
  return `${dated} ${n}`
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
    // A fact two sources disagree on is not told as known until you resolve it (core/conflicts.js; kept here, not imported, to avoid a cycle).
    if ((item?.conflicts ?? []).some((c) => c.state === 'open' && c.kind === 'fact' && c.key === f.key)) {
      lines.push(`- ${f.label}: in conflict, two sources disagree. Do not use either value; it is being checked.`)
      continue
    }
    const v = String(m.clientProfile?.[f.key] ?? '').trim()
    lines.push(`- ${f.label} (${BASIS[basisOf(item, f.key)].label}): ${v ? v.slice(0, 400) : 'not known'}`)
  }
  const t = trackerSummary(item)
  lines.push(`Known: ${t.completeness}% (computed by PointZero). Most worth finding out: ${t.worthFindingOut.map((w) => w.label).join(', ') || 'nothing'}.`)
  return lines.filter(Boolean).join('\n')
}
