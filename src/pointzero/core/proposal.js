// src/pointzero/core/proposal.js — the client proposal (user, 2026-12-07,
// POINTZERO-PROPOSAL-PDF-PROMPT.md). One structured object, built from the
// project, feeds the slides, the Review panel and the PDF, so an edit to a
// price or a date reaches every slide that uses it. Pure; no React.
//
// Rules it keeps:
//  - No invented facts. A name, number, quote or price appears only when the
//    project or the person has it. Where something is missing, the wording
//    stays neutral and the gap becomes a Review item, never a blank or a
//    placeholder on a slide.
//  - Prices come from the person's rates (or a price they type). A price that
//    cannot be worked out is a blocker.
//  - Nothing is approved by the app. Approval needs every blocker cleared and
//    every "Please confirm" item confirmed; it records who, when and which
//    version, and locks the proposal. Edit again starts a new version.
//  - No em dashes and no emojis in anything the client reads.

import { executiveSummary } from './executiveSummary.js'
import { basisOf } from './clientDiscovery.js'
import { itemVerdict } from './sprintFlow.js'
import { highOpenQuestions } from './questions.js'

// ── Slides ──────────────────────────────────────────────────────────────────

/** The deck, in order: answer first, then the problem, the solution, proof, investment. */
export const SLIDES = [
  { id: 'cover', label: 'Cover', required: true },
  { id: 'summary', label: 'Executive summary', required: true },
  { id: 'heard', label: 'What we heard' },
  { id: 'opportunity', label: 'The opportunity' },
  { id: 'approach', label: 'Our approach' },
  { id: 'solution', label: 'The proposed solution' },
  { id: 'scope', label: 'Scope and deliverables' },
  { id: 'timeline', label: 'Timeline and milestones' },
  { id: 'measures', label: 'Success measures and business case' },
  { id: 'team', label: 'Team' },
  { id: 'proof', label: 'Proof' },
  { id: 'investment', label: 'Investment', required: true },
  { id: 'risks', label: 'Assumptions, risks and dependencies' },
  { id: 'next', label: 'Next steps and approval', required: true },
  { id: 'appendix', label: 'Appendix' },
]
export const slideLabel = (id) => SLIDES.find((s) => s.id === id)?.label ?? id
export const WORD_LIMIT = 60
const VERSIONS_KEPT = 10
export const VALID_DAYS = 30

// ── Small helpers ───────────────────────────────────────────────────────────

const str = (v) => (typeof v === 'string' ? v.trim() : '')
const list = (v) => (Array.isArray(v) ? v : [])
let seq = 0
export const newId = (p = 'x') => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`
const DAY = 86_400_000
export const isoDay = (d) => new Date(d).toISOString().slice(0, 10)
export const addDays = (iso, n) => isoDay(new Date(`${iso}T00:00:00Z`).getTime() + n * DAY)
export const words = (t) => str(t).split(/\s+/).filter(Boolean).length

/**
 * Copy the client reads: no em or en dashes used as dashes, no emojis, no
 * doubled spaces. A dash between two numbers becomes "to".
 */
export function clean(text) {
  return String(text ?? '')
    .replace(/(\d)\s*[–—]\s*(\d)/g, '$1 to $2')
    .replace(/\s*[—–]\s*/g, ', ')
    .replace(/\p{Extended_Pictographic}️?/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ ,/g, ',')
    .trim()
}

/** A sentence-trimmed version of `text` within `max` words. */
export function fit(text, max = WORD_LIMIT) {
  const t = clean(text)
  if (words(t) <= max) return t
  const sentences = t.match(/[^.!?]+[.!?]+/g) ?? [t]
  let out = ''
  for (const s of sentences) {
    if (words(out + s) > max) break
    out += s
  }
  return (out || t.split(/\s+/).slice(0, max).join(' ')).trim()
}

const first = (t) => str(t).split(/(?<=[.!?])\s+/)[0] ?? ''
// A small count in words, for the start of a title: "04  4 short phases" read as a glitch once titles carried a section number (user, 2026-12-07).
const countWord = (n) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][n] ?? String(n)
// Lower-case the first letter to run a phrase on in a sentence, but never a
// name ("Dana Okafor") or an acronym ("CRM"): those keep their capitals.
const lowerFirst = (s) => (!s || /^[A-Z][a-z'’-]*\s+[A-Z]|^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1))
const noStop = (s) => str(s).replace(/[.!?]+$/, '')

/** Two-letter initials of a name, for the proposal ID. */
function initials(name) {
  const parts = str(name).split(/\s+/).filter((w) => /^[A-Za-z]/.test(w))
  return ((parts[0]?.[0] ?? 'P') + (parts[1]?.[0] ?? parts[0]?.[1] ?? 'R')).toUpperCase()
}
function hash(s) { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h }

/** A proposal ID like "HP-2026-014": client initials, year, a number from the project. */
export function proposalId(item, clientName, today) {
  return `${initials(clientName || item?.title)}-${String(today).slice(0, 4)}-${String(hash(item?.id ?? '') % 1000).padStart(3, '0')}`
}

/** The next Monday on or after `iso`. */
function monday(iso) {
  const d = new Date(`${iso}T00:00:00Z`)
  const add = (8 - d.getUTCDay()) % 7
  return addDays(iso, add)
}

// ── Facts from the project ──────────────────────────────────────────────────

/**
 * What the project knows, in one place. `quote` is the client's own words
 * only when they were recorded as from the client; otherwise there is none.
 */
export function projectFacts(item, now = new Date()) {
  const cp = item?.clientProfile ?? {}
  const es = executiveSummary(item, now)
  const v = itemVerdict(item, now)
  const clientWords = str(cp.problemClient)
  const fromClient = clientWords && basisOf(item, 'problemClient') === 'known-client'
  const hypotheses = list(item?.hypotheses)
    .filter((h) => h?.review !== 'pending' && str(h?.statement))
    .slice(0, 5)
    .map((h) => ({ statement: str(h.statement), method: str(h.method) }))
  return {
    client: str(cp.clientName),
    industry: str(cp.industry),
    size: str(cp.size),
    geography: str(cp.geography),
    problem: str(es.problem.what) || str(cp.problemYours) || str(item?.problemStatement),
    who: str(es.problem.who),
    rootCause: str(es.problem.rootCause),
    asked: str(cp.asked),
    success: str(cp.success),
    deadlines: str(cp.deadlines),
    stakeholders: str(cp.stakeholders),
    quote: fromClient ? clientWords.replace(/^["“]|["”]$/g, '') : '',
    paraphrase: fromClient ? '' : clientWords,
    pains: es.pains,
    solution: es.solution,
    impact: str(es.impact),
    risks: es.risks,
    assumptions: es.assumptions,
    // Questions to ask: only the open High priority ones (approved 2026-12-08).
    openQuestions: highOpenQuestions(item),
    next: es.next,
    verdict: v?.verdict ?? null,
    title: str(es.title) || str(item?.conceptTitle) || str(item?.title),
    hypotheses,
  }
}

/** Every number the project's text contains, so a number the model adds can be caught. */
export function knownNumbers(facts, extra = '') {
  const text = JSON.stringify(facts) + ' ' + extra
  return new Set((text.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, '')))
}

/** Numbers in `text` that the project does not have. */
export function newNumbers(text, known) {
  return [...new Set((String(text).match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, '').replace(/,/g, '')))]
    .filter((n) => n && !known.has(n))
}

// ── Building the draft ──────────────────────────────────────────────────────

const PHASES = {
  validate: [
    { name: 'Discover', purpose: 'Interview the people closest to the problem and map how it happens today.', outcome: 'A shared, evidence-backed view of the problem.', weeks: 2, deliverables: ['Interview findings', 'Current journey map'] },
    { name: 'Define', purpose: 'Turn what we learn into the few changes worth testing.', outcome: 'Agreed hypotheses and a plan to test them.', weeks: 2, deliverables: ['Hypotheses and validation plan'] },
    { name: 'Prototype', purpose: 'Build a working prototype of the leading change.', outcome: 'Something real to put in front of users.', weeks: 3, deliverables: ['Clickable prototype'] },
    { name: 'Test', purpose: 'Test the prototype with real users and measure the result.', outcome: 'A clear verdict: build, change or stop.', weeks: 3, deliverables: ['Test report and verdict'] },
  ],
  build: [
    { name: 'Define', purpose: 'Confirm scope, success measures and the first release.', outcome: 'A signed-off plan for version one.', weeks: 2, deliverables: ['Product requirements', 'Release plan'] },
    { name: 'Design', purpose: 'Design the experience and test it with users.', outcome: 'A tested design ready to build.', weeks: 3, deliverables: ['Tested designs'] },
    { name: 'Build', purpose: 'Build version one in short, reviewed increments.', outcome: 'A working first version.', weeks: 6, deliverables: ['Version one'] },
    { name: 'Launch', purpose: 'Release, measure and hand over.', outcome: 'Live, measured and owned by your team.', weeks: 2, deliverables: ['Launch report', 'Handover'] },
  ],
}

/** A flag the Review panel shows under "Please confirm"; dropped when you edit what it is about. */
const flag = (id, field, slide, text) => ({ id, field, slide, text })

/**
 * The first complete draft, from the project alone, with no model. Every
 * slide reads as finished work; every estimate is flagged for you to confirm.
 * `settings` is { company, rates }; `team` the project's people.
 */
export function draftProposal(item, { settings = {}, team = [], now = new Date(), who = '' } = {}) {
  const f = projectFacts(item, now)
  const company = settings.company ?? {}
  const rates = settings.rates ?? {}
  const date = isoDay(now)
  const start = monday(addDays(date, 14))
  const kind = f.verdict === 'BUILD' ? 'build' : 'validate'
  const phases = PHASES[kind].map((p) => ({ id: newId('ph'), ...p, deliverables: p.deliverables.map((text) => ({ id: newId('dl'), text })) }))
  const weeks = phases.reduce((n, p) => n + p.weeks, 0)
  const clientName = f.client || 'your organisation'
  const us = str(company.name) || 'our team'
  const problemShort = noStop(first(f.problem)) || 'the problem you described'
  const goal = noStop(first(f.success))
  const flags = [
    flag('confirm:phases', 'phases', 'approach', `Phase lengths (${phases.map((p) => `${p.name} ${p.weeks} weeks`).join(', ')}) are estimates.`),
    flag('confirm:start', 'start', 'timeline', `The start date, ${start}, is assumed: two weeks from today, on a Monday.`),
    flag('confirm:scope', 'deliverables', 'scope', 'The deliverables and what is out of scope are a standard outline for this kind of work. Check they match what you will do.'),
    flag('confirm:days', 'options', 'investment', 'The days in each option are worked out from the phase lengths at three days a week.'),
    flag('confirm:payment', 'payment', 'investment', 'The payment schedule (40%, 30%, 30%) is a common split, not one you set.'),
  ]

  const s = {}
  const put = (id, title, body, extra = {}) => { s[id] = { title: clean(title), body: fit(body), hidden: false, origin: 'project', ...extra } }

  put('cover', goal ? `A ${weeks}-week plan to ${lowerFirst(goal)}` : `A ${weeks}-week plan to solve ${lowerFirst(problemShort)}`,
    str(company.positioning) || `A proposal for ${clientName}.`)
  put('summary', f.solution?.title ? `${f.solution.title}, tested with your users in ${weeks} weeks` : `A clear answer on ${lowerFirst(problemShort)} in ${weeks} weeks`,
    [f.problem && `${first(f.problem)}`, goal && `The outcome: ${lowerFirst(goal)}.`, `We work in ${phases.length} short phases, ${phases.map((p) => p.name).join(', ')}, with a review at the end of each.`, company.positioning && `Why ${us}: ${lowerFirst(noStop(company.positioning))}.`].filter(Boolean).join(' '))
  put('heard', f.quote ? 'You told us what is getting in the way' : 'What we heard from you',
    [f.asked && `You asked for ${lowerFirst(noStop(f.asked))}.`, f.success && `Success, in your terms: ${lowerFirst(noStop(f.success))}.`, f.paraphrase && `In short: ${noStop(f.paraphrase)}.`, f.deadlines && `It has to work within this: ${lowerFirst(noStop(f.deadlines))}.`].filter(Boolean).join(' ') || first(f.problem))
  if (!f.quote && f.paraphrase) flags.push(flag('confirm:paraphrase', 'slides.heard', 'heard', "The client's words are paraphrased; the brief did not record them as a quote."))
  put('opportunity', f.rootCause ? `Fixing the cause, not the symptom: ${lowerFirst(noStop(first(f.rootCause)))}` : `Why ${lowerFirst(problemShort)} is worth solving now`,
    [first(f.problem), f.rootCause && `The cause underneath: ${lowerFirst(noStop(first(f.rootCause)))}.`, f.deadlines && `Timing matters: ${lowerFirst(noStop(f.deadlines))}.`, f.solution?.pitch && `The opening: ${lowerFirst(noStop(first(f.solution.pitch)))}.`].filter(Boolean).join(' '))
  put('approach', `${countWord(phases.length)} short phases, each ending in a decision you make`, `Each phase has one purpose and one outcome. You review the result before the next one starts.`)
  put('solution', f.solution?.title ? clean(f.solution.title) : `A focused change to ${lowerFirst(problemShort)}`,
    f.solution?.pitch || `We will design and test the change that does most to ${lowerFirst(goal || problemShort)}.`,
    { points: list(f.solution?.scope).map((t) => clean(t)).slice(0, 4) })
  if (!f.solution) flags.push(flag('confirm:solution', 'slides.solution', 'solution', 'The project has no lead solution yet, so this slide describes the change in general terms.'))
  put('scope', 'What is included, phase by phase', `Everything below is included in the Recommended option. Anything else is quoted separately.`)
  put('timeline', `From kickoff to a clear verdict in ${weeks} weeks`, `Each phase ends with a review. We need a decision maker from your side at each one.`)
  put('measures', 'How we will know it worked',
    [goal && `We will know it worked when ${lowerFirst(noStop(goal))}.`, f.impact, f.solution?.signal && `The first signal to watch: ${lowerFirst(noStop(f.solution.signal))}.`].filter(Boolean).join(' ') || 'We agree the measures, their baselines and their targets with you in the first phase.')
  put('team', `The people who will do the work`, `One team from kickoff to handover.`)
  put('proof', 'Work like this, and what it achieved', 'Recent projects with similar goals.', { hidden: true })
  put('investment', 'Three ways to start, priced against the outcome', 'Each option includes the phases listed. Work outside the scope is quoted separately at the day rate.')
  put('risks', 'What we assume, and how we handle what could change', 'We review these with you at every phase review.')
  put('next', 'Three steps to start', 'Sign below to accept this proposal.')
  put('appendix', 'Appendix: rates and detailed scope', 'For reference.', { hidden: true })

  // Measures: only numbers the project has; a target with no baseline is flagged.
  const measures = [goal && { id: newId('ms'), metric: 'What success looks like', baseline: '', target: clean(goal), source: 'From the brief' },
    f.solution?.signal && { id: newId('ms'), metric: clean(f.solution.signal), baseline: '', target: '', source: 'From the lead solution' }]
    .filter(Boolean)
  if (measures.length) flags.push(flag('confirm:measures', 'measures', 'measures', 'No baseline is recorded for the success measures. Add one if you have it, or confirm that the first phase will set it.'))

  const people = [{ name: str(who) || 'You', you: true }, ...list(team).filter((m) => str(m?.name) && m.role !== 'owner')]
  const teamRows = people.slice(0, 6).map((m, i) => ({ id: newId('tm'), name: clean(m.name), role: i === 0 ? 'Engagement lead' : 'Consultant', experience: '' }))
  flags.push(flag('confirm:team', 'team', 'team', 'Team roles are suggested. Check each role, and add relevant experience if you want it shown.'))

  const days = (ps) => ps.reduce((n, p) => n + p.weeks, 0) * 3
  const options = [
    { id: newId('op'), name: 'Essential', includes: phases.slice(0, 2).map((p) => p.name).join(', '), days: days(phases.slice(0, 2)), price: null },
    { id: newId('op'), name: 'Recommended', includes: phases.map((p) => p.name).join(', '), days: days(phases), price: null, recommended: true },
    { id: newId('op'), name: 'Extended', includes: `${phases.map((p) => p.name).join(', ')}, and a second round of testing`, days: days(phases) + 6, price: null },
  ]

  const assumptions = list(f.assumptions).slice(0, 4).map((t) => ({ id: newId('as'), text: clean(t) }))
  if (!assumptions.length) assumptions.push({ id: newId('as'), text: `${clientName} can give us access to the people named on the timeline.` })
  for (const q of list(f.openQuestions)) assumptions.push({ id: newId('as'), text: `To confirm with you: ${clean(q)}` })
  const risks = list(f.risks).slice(0, 3).map((t) => ({ id: newId('rk'), risk: clean(t), response: 'We raise it at the next phase review and agree a change with you.' }))
  if (!list(f.risks).length) flags.push(flag('confirm:risks', 'risks', 'risks', 'The project records no risks yet. Add the ones you see, or confirm there are none worth showing.'))
  if (!list(f.assumptions).length) flags.push(flag('confirm:assumptions', 'assumptions', 'risks', 'The assumption listed is a standard one; the project records none.'))

  return {
    v: 1,
    version: 1,
    status: 'draft',
    id: proposalId(item, f.client, date),
    date,
    validDays: VALID_DAYS,
    start,
    client: { name: f.client, contact: '' },
    // A copy of who it is from, kept with the version so an approved PDF never changes.
    company: { name: str(company.name), website: str(company.website), positioning: str(company.positioning), contact: str(company.contact), accent: str(company.accent), logo: str(company.logo) },
    currency: CURRENCY,
    dayRate: Number.isFinite(rates.dayRate) && rates.dayRate > 0 ? rates.dayRate : null,
    slides: s,
    order: SLIDES.map((x) => x.id),
    phases,
    outOfScope: [{ id: newId('os'), text: kind === 'validate' ? 'Building and launching the production version.' : 'Running the service after handover.' }, { id: newId('os'), text: 'Work for other teams or sites not named in this proposal.' }],
    clientTasks: [{ id: newId('ct'), text: f.stakeholders ? `Access to ${lowerFirst(noStop(first(f.stakeholders)))}.` : 'Access to the people who live with the problem.' }, { id: newId('ct'), text: 'A decision maker at each phase review.' }],
    measures,
    team: teamRows,
    proof: [],
    quotes: f.quote ? [{ id: newId('qt'), text: clean(f.quote), source: f.client || 'The client brief' }] : [],
    options,
    payment: [{ id: newId('pm'), when: 'At kickoff', percent: 40 }, { id: newId('pm'), when: 'At the end of the second phase', percent: 30 }, { id: newId('pm'), when: 'At the final review', percent: 30 }],
    assumptions,
    risks,
    dependencies: [{ id: newId('dp'), text: 'Timely feedback at each phase review keeps the dates on the timeline.' }],
    steps: [{ id: newId('st'), text: `Agree this proposal by the date it is valid until.` }, { id: newId('st'), text: 'Kickoff on the start date.' }, { id: newId('st'), text: 'First deliverable at the end of the first phase.' }],
    terms: 'Fees, payment and change requests as set out on the Investment slide. Full terms are in the agreement you sign.',
    flags,
    confirmed: {},
    approval: null,
    versions: [],
    updatedAt: now.toISOString(),
  }
}

// ── Worked-out values (never stored, so they never disagree) ────────────────

/** An option's price: the one typed, or its days at the day rate; null when neither. */
export function optionPrice(p, o) {
  if (Number.isFinite(o?.price) && o.price > 0) return o.price
  if (Number.isFinite(o?.days) && o.days > 0 && Number.isFinite(p?.dayRate) && p.dayRate > 0) return Math.round(o.days * p.dayRate)
  return null
}

/** Proposals are priced in dollars only (user, 2026-12-07: "only use $"), older drafts too. */
export const CURRENCY = 'USD'
const DOLLARS = new Intl.NumberFormat('en-US', { style: 'currency', currency: CURRENCY, maximumFractionDigits: 0 })

export function money(_p, n) {
  return Number.isFinite(n) ? DOLLARS.format(n) : ''
}

/** The phases with their dates, from the start date and each phase's weeks. */
export function schedule(p) {
  let at = p?.start
  return list(p?.phases).map((ph) => {
    const from = at
    const to = at ? addDays(at, Math.max(1, Math.round(Number(ph.weeks) || 0)) * 7 - 3) : ''
    at = at ? addDays(at, Math.max(1, Math.round(Number(ph.weeks) || 0)) * 7) : at
    return { ...ph, from, to }
  })
}

export const totalWeeks = (p) => list(p?.phases).reduce((n, ph) => n + (Number(ph.weeks) || 0), 0)
export const validUntil = (p) => (p?.date ? addDays(p.date, Number(p.validDays) || VALID_DAYS) : '')
export const recommendedOption = (p) => list(p?.options).find((o) => o.recommended) ?? list(p?.options)[0] ?? null

/** One line for the summary and cover: the recommended investment and the timeline. */
export function investmentLine(p) {
  const o = recommendedOption(p)
  const price = optionPrice(p, o)
  const wk = totalWeeks(p)
  return price != null ? `${o.name}: ${money(p, price)} over ${wk} weeks.` : `${wk} weeks, priced on the Investment slide.`
}

export const visibleSlides = (p) => list(p?.order).filter((id) => p?.slides?.[id] && !p.slides[id].hidden)

/** Every piece of client-facing text, with where it is, for the checks below. */
function texts(p) {
  const out = []
  for (const id of visibleSlides(p)) {
    const sl = p.slides[id]
    out.push({ slide: id, field: 'title', text: sl.title }, { slide: id, field: 'body', text: sl.body })
    for (const t of list(sl.points)) out.push({ slide: id, field: 'points', text: t })
  }
  const add = (slide, arr, keys) => { if (p.slides?.[slide] && !p.slides[slide].hidden) for (const r of list(arr)) for (const k of keys) out.push({ slide, field: k, text: r[k] }) }
  add('approach', p.phases, ['name', 'purpose', 'outcome'])
  add('measures', p.measures, ['metric', 'baseline', 'target'])
  add('team', p.team, ['name', 'role', 'experience'])
  add('proof', p.proof, ['project', 'result'])
  add('investment', p.options, ['name', 'includes'])
  add('risks', p.risks, ['risk', 'response'])
  add('risks', p.assumptions, ['text'])
  add('next', p.steps, ['text'])
  return out.filter((t) => str(t.text))
}

const TITLE_WORDS = 14

/**
 * A finder for shortened or nicknamed forms of the client's name: a word that
 * starts like the first word of the name (four letters or more) but is not
 * that word, such as "Harb" for "Harbourline". Returns the phrase it found.
 */
export function nameVariants(name) {
  const first = (str(name).split(/\s+/)[0] ?? '').replace(/[^A-Za-z]/g, '').toLowerCase()
  if (first.length < 5) return () => null
  const stem = first.slice(0, 4)
  return (text) => {
    const s = String(text ?? '')
    for (const m of s.matchAll(/[A-Za-z]+/g)) {
      const w = m[0].toLowerCase()
      if (w.startsWith(stem) && w !== first) return m[0] + (s.slice(m.index + m[0].length).match(/^\s+[A-Z][a-z]+/)?.[0] ?? '')
    }
    return null
  }
}

const PLACEHOLDER = /\b(TBD|TBC|lorem|ipsum|XXX?|placeholder)\b|\[[^\]]{1,40}\]|\{\{|<\s*client\s*>|\?\?/i

// ── The Review panel ────────────────────────────────────────────────────────

/**
 * What the person must clear before approving: blockers, items to confirm and
 * quality checks. Each item names the slide (and field) it is about.
 */
export function reviewItems(p) {
  const blockers = []
  const confirm = []
  const quality = []
  if (!p) return { blockers, confirm, quality }
  const shown = (id) => p.slides?.[id] && !p.slides[id].hidden

  if (!str(p.company?.name)) blockers.push({ id: 'block:company', slide: 'cover', field: 'company', text: 'Add your company name in Settings, under Your company, so the cover, footer and signature say who the proposal is from.' })
  if (!str(p.client?.name)) blockers.push({ id: 'block:client', slide: 'cover', field: 'client', text: "Add the client's name." })
  if (!str(p.client?.contact)) blockers.push({ id: 'block:contact', slide: 'next', field: 'client', text: 'Add the client contact who will sign.' })
  if (shown('investment')) {
    for (const o of list(p.options)) {
      if (optionPrice(p, o) == null) blockers.push({ id: `block:price:${o.id}`, slide: 'investment', field: 'options', text: `No price for the ${o.name || 'unnamed'} option. Add your day rate, or type the price.` })
    }
    if (!list(p.options).length) blockers.push({ id: 'block:options', slide: 'investment', field: 'options', text: 'Add at least one pricing option.' })
  }

  // A hidden slide's items wait until it is shown again.
  for (const fl of list(p.flags)) if (!fl.slide || shown(fl.slide)) confirm.push({ ...fl, done: !!p.confirmed?.[fl.id] })

  for (const sl of SLIDES) if (sl.required && !shown(sl.id)) quality.push({ id: `q:required:${sl.id}`, slide: sl.id, text: `${sl.label} is hidden. A proposal needs it.`, blocks: true })
  for (const t of texts(p)) {
    if (PLACEHOLDER.test(t.text)) quality.push({ id: `q:ph:${t.slide}:${t.field}`, slide: t.slide, field: t.field, text: `Placeholder text on ${slideLabel(t.slide)}: "${t.text.slice(0, 60)}".`, blocks: true })
    if (/[—–]|\p{Extended_Pictographic}/u.test(t.text)) quality.push({ id: `q:dash:${t.slide}:${t.field}`, slide: t.slide, field: t.field, text: `${slideLabel(t.slide)} has an em dash or an emoji. Approving replaces it.`, blocks: false })
  }
  // Money in another currency, and the client's name shortened (user, 2026-12-07:
  // "$928,000" in a pounds deck; .0 wrote "Harb Phiz" for Harbourline).
  const nick = nameVariants(p.client?.name)
  for (const t of texts(p)) {
    const foreign = String(t.text).match(/(?:NZ\$|A\$|C\$|US\$|[$€£¥])\s?\d[\d,.]*(?:\s?(?:k|m|bn|million|billion))?/gi)?.filter((m) => !/^(?:US)?\$/i.test(m))
    if (foreign?.length) quality.push({ id: `q:currency:${t.slide}:${t.field}`, slide: t.slide, field: t.field, text: `${slideLabel(t.slide)} shows ${foreign.join(', ')}, but proposals are priced in dollars ($). Convert it, or check the figure.`, blocks: false })
    const short = nick(t.text)
    if (short) quality.push({ id: `q:name:${t.slide}:${t.field}`, slide: t.slide, field: t.field, text: `${slideLabel(t.slide)} calls the client "${short}". Use their name as it is: ${p.client.name}.`, blocks: false })
  }
  for (const id of visibleSlides(p)) {
    const tw = words(p.slides[id].title)
    if (tw > TITLE_WORDS) quality.push({ id: `q:title:${id}`, slide: id, field: 'title', text: `${slideLabel(id)}'s title has ${tw} words; keep it under ${TITLE_WORDS} so it reads as a headline.`, blocks: false })
  }
  for (const id of visibleSlides(p)) {
    const n = words(p.slides[id].body)
    if (n > WORD_LIMIT) quality.push({ id: `q:words:${id}`, slide: id, field: 'body', text: `${slideLabel(id)} has ${n} words of body copy; keep it to ${WORD_LIMIT}.`, blocks: false })
  }
  if (shown('investment')) {
    const sum = list(p.payment).reduce((n, x) => n + (Number(x.percent) || 0), 0)
    if (list(p.payment).length && sum !== 100) quality.push({ id: 'q:payment', slide: 'investment', field: 'payment', text: `The payment schedule adds up to ${sum}%, not 100%.`, blocks: true })
    const prices = list(p.options).map((o) => optionPrice(p, o))
    if (prices.every((x) => x != null) && prices.some((x, i) => i && x < prices[i - 1])) quality.push({ id: 'q:order', slide: 'investment', field: 'options', text: 'The options are not in price order.', blocks: false })
  }
  if (p.start && p.date && p.start < p.date) quality.push({ id: 'q:start', slide: 'timeline', field: 'start', text: 'The start date is before the proposal date.', blocks: true })
  if (list(p.phases).some((ph) => !(Number(ph.weeks) > 0))) quality.push({ id: 'q:weeks', slide: 'timeline', field: 'phases', text: 'Every phase needs a length of at least one week.', blocks: true })
  if (!list(p.phases).length) quality.push({ id: 'q:phases', slide: 'approach', field: 'phases', text: 'Add at least one phase.', blocks: true })
  if (shown('proof') && !list(p.proof).length) quality.push({ id: 'q:proof', slide: 'proof', field: 'proof', text: 'The Proof slide is shown but has no projects. Add one, or hide the slide.', blocks: true })
  return { blockers, confirm, quality }
}

/** Whether Approve can be pressed, and what is in the way. */
export function approvalGate(p) {
  const r = reviewItems(p)
  const open = r.confirm.filter((c) => !c.done).length
  const qual = r.quality.filter((q) => q.blocks).length
  const reasons = [
    r.blockers.length && `${r.blockers.length} blocker${r.blockers.length > 1 ? 's' : ''}`,
    open && `${open} item${open > 1 ? 's' : ''} to confirm`,
    qual && `${qual} quality check${qual > 1 ? 's' : ''}`,
  ].filter(Boolean)
  return { ok: p?.status === 'draft' && reasons.length === 0, reasons }
}

// ── Changes ─────────────────────────────────────────────────────────────────

/** Text-bearing keys that are cleaned on every edit. */
const TEXT_KEYS = new Set(['title', 'body', 'name', 'purpose', 'outcome', 'text', 'metric', 'baseline', 'target', 'role', 'experience', 'project', 'result', 'includes', 'risk', 'response', 'when', 'terms', 'contact'])

function cleanDeep(v, key) {
  if (typeof v === 'string') return TEXT_KEYS.has(key) ? clean(v) : v
  if (Array.isArray(v)) return v.map((x) => cleanDeep(x, key))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanDeep(x, k)]))
  return v
}

/**
 * Your change to one part of the proposal. `field` is a top-level key
 * ('phases', 'options', 'client'…) or 'slides.<id>' for a slide. Editing what
 * a "Please confirm" flag is about makes it yours, so the flag goes. A locked
 * (approved) proposal does not change.
 */
export function update(p, field, value, now = new Date()) {
  if (!p || p.status === 'approved') return p
  const [top, sub] = field.split('.')
  // Kept as typed (cleaning while you type would eat your spaces); approve() cleans it.
  const v = value
  const next = top === 'slides'
    ? { ...p, slides: { ...p.slides, [sub]: { ...p.slides[sub], ...v, origin: 'you' } } }
    : { ...p, [top]: v }
  next.flags = list(p.flags).filter((fl) => !(fl.field === field || fl.field === top || (top === 'slides' && fl.field === `slides.${sub}`)))
  next.updatedAt = now.toISOString()
  return next
}

/** The deliverables under each phase: yours from now on, without touching the phase lengths. */
export function updateDeliverables(p, phases, now = new Date()) {
  if (!p || p.status === 'approved') return p
  return { ...p, phases, flags: list(p.flags).filter((fl) => fl.field !== 'deliverables'), updatedAt: now.toISOString() }
}

/** Every piece of text as the client reads it: no em dashes, no emojis, no stray spaces. */
export function cleanProposal(p) {
  const { versions, ...rest } = p
  return { ...cleanDeep(rest, ''), versions }
}

/**
 * Which slides you have edited (user, 2026-12-10: the Client proposal card
 * lists them). A slide's own text you change is `origin: 'you'`; a change in
 * its details (phases, options, team and the rest) is recorded here by slide,
 * because those fields are shared and carry no slide of their own.
 */
export function markEdited(p, id) {
  if (!p || p.status === 'approved' || !id || p.edited?.[id]) return p
  return { ...p, edited: { ...p.edited, [id]: true } }
}
export const slideEdited = (p, id) => p?.slides?.[id]?.origin === 'you' || !!p?.edited?.[id]
/** The slides in the deck, in order, each with whether you have edited it. */
export const slidesEdited = (p) => visibleSlides(p).map((id) => ({ id, label: slideLabel(id), edited: slideEdited(p, id) }))

/** Show or hide a slide; the order list moves a slide up or down. */
export function setHidden(p, id, hidden, now = new Date()) {
  if (!p || p.status === 'approved' || !p.slides?.[id]) return p
  return { ...p, slides: { ...p.slides, [id]: { ...p.slides[id], hidden } }, updatedAt: now.toISOString() }
}
export function move(p, id, by, now = new Date()) {
  if (!p || p.status === 'approved') return p
  const order = [...list(p.order)]
  const i = order.indexOf(id)
  const j = i + by
  if (i < 0 || j < 0 || j >= order.length) return p
  ;[order[i], order[j]] = [order[j], order[i]]
  return { ...p, order, updatedAt: now.toISOString() }
}

export const confirmItem = (p, id, on = true) => (p?.status === 'approved' ? p : { ...p, confirmed: { ...p.confirmed, [id]: on } })

/** Keep a copy of the proposal as it is now, the newest first, the last ten. */
export function snapshot(p, label, now = new Date()) {
  const data = { ...p }
  delete data.versions
  return { ...p, versions: [{ at: now.toISOString(), version: p.version, label, data }, ...list(p.versions)].slice(0, VERSIONS_KEPT) }
}

/** Go back to a kept copy (the copy list itself is kept). */
export function restore(p, at) {
  const found = list(p?.versions).find((x) => x.at === at)
  if (!found || p.status === 'approved') return p
  return { ...found.data, versions: p.versions, status: 'draft', approval: null }
}

/** Approve: only when the gate is open. Records who, when and which version, and locks it. */
export function approve(p, who, now = new Date()) {
  if (!approvalGate(p).ok) return p
  const approved = { ...cleanProposal(p), status: 'approved', approval: { by: str(who) || 'You', at: now.toISOString(), version: p.version } }
  return snapshot(approved, `Approved v${p.version}`, now)
}

/** Edit again: a new version, unlocked, with the approval cleared. */
export function editAgain(p, now = new Date()) {
  if (p?.status !== 'approved') return p
  return { ...p, status: 'draft', approval: null, version: p.version + 1, updatedAt: now.toISOString() }
}

/** The file name: <Client>-Proposal-<ID>-v<n>.pdf */
export function pdfName(p) {
  const client = str(p?.client?.name).replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-') || 'Client'
  return `${client}-Proposal-${p?.id ?? 'P'}-v${p?.version ?? 1}.pdf`
}

// ── .0's rewrite of a slide ───────────────────────────────────────────

/** The slides whose title and body .0 rewrites; the rest are structured. */
export const WRITTEN = ['cover', 'summary', 'heard', 'opportunity', 'approach', 'solution', 'measures', 'investment', 'next']

const PURPOSE = {
  cover: 'The cover. Title: the outcome the client gets, as a promise. Body: one line on who we are for them.',
  summary: 'One page: the problem, the outcome we deliver, our approach in brief, and why us.',
  heard: "The client's situation and goals in their own terms. Shows we listened. Never invent a quote.",
  opportunity: 'The problem, why it matters now, what is at stake. Situation, complication, resolution.',
  approach: 'Introduce the phases: each ends in a review and a decision.',
  solution: 'What we will build or change, in plain language.',
  measures: 'How we will know it worked, and the value it brings.',
  investment: 'Introduce the pricing options, framed against the value.',
  next: 'Introduce the next steps and the signature.',
}

/** The prompt for one slide. Facts are masked when the project is anonymised (the caller passes masked facts). */
export function slidePrompt(id, p, facts) {
  const sl = p.slides[id]
  return {
    system: [
      'You write one slide of a client proposal for a professional innovation consultancy.',
      'Rules: plain, confident language. Short sentences. No em dashes, no emojis, no hype words.',
      `The title states the point as a full sentence (an action title), under 14 words. The body is at most ${WORD_LIMIT} words.`,
      'Use ONLY the facts given. Never invent names, numbers, quotes, prices, results or credentials. If a fact is missing, write around it.',
      `Call the client by their full name, exactly "${facts.client || p.client?.name || 'the client'}". Never shorten, abbreviate or nickname it.`,
      'Money is in US dollars, written with "$". Quote a figure in another currency only as the facts give it.',
      'Answer with JSON only: {"title": "...", "body": "..."}',
    ].join('\n'),
    user: [
      `Slide: ${slideLabel(id)}. ${PURPOSE[id] ?? ''}`,
      `From: ${p.company?.name || 'our team'}. For: ${facts.client || 'the client'}.`,
      `Phases: ${list(p.phases).map((ph) => `${ph.name} (${ph.weeks} weeks): ${ph.outcome}`).join('; ')}.`,
      `Facts (JSON): ${JSON.stringify({ ...facts, hypotheses: facts.hypotheses?.slice(0, 3) })}`,
      `Current draft: ${JSON.stringify({ title: sl.title, body: sl.body })}`,
    ].join('\n'),
  }
}

/**
 * Read the model's answer for a slide. Returns { title, body, numbers } or
 * null when it is not the JSON asked for (the draft then stays).
 */
export function readSlideAnswer(text, known) {
  const m = String(text ?? '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let j
  try { j = JSON.parse(m[0]) } catch { return null }
  const title = clean(j?.title)
  const body = fit(j?.body)
  if (!title || !body || PLACEHOLDER.test(title + ' ' + body)) return null
  return { title, body, numbers: newNumbers(`${title} ${body}`, known) }
}

/** Put .0's slide in, flagging any number the project does not have. */
export function applySlideAnswer(p, id, ans) {
  if (!ans || p.status === 'approved') return p
  const flags = list(p.flags).filter((fl) => fl.id !== `confirm:num:${id}`)
  if (ans.numbers.length) flags.push(flag(`confirm:num:${id}`, `slides.${id}`, id, `.0 wrote ${ans.numbers.join(', ')} on ${slideLabel(id)}, which is not in the project. Check it or change it.`))
  return { ...p, slides: { ...p.slides, [id]: { ...p.slides[id], title: ans.title, body: ans.body, origin: 'ai' } }, flags }
}

/** What the Client proposal container says about where the proposal stands. */
export function proposalStateText(p) {
  if (!p) return 'Not started.'
  if (p.status === 'approved') return `Approved, version ${p.approval.version}, ${new Date(p.approval.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`
  const r = reviewItems(p)
  const open = r.blockers.length + r.confirm.filter((c) => !c.done).length + r.quality.filter((q) => q.blocks).length
  return approvalGate(p).ok ? `Draft, version ${p.version}, ready to approve.` : `Draft, version ${p.version}, ${open} ${open === 1 ? 'item' : 'items'} to check.`
}
