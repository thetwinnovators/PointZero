// src/pointzero/core/reportOutline.js — what the project report holds (UX
// review G3/G4, §6.1–6.2): its sections for each kind of project, whether the
// project has reached each one yet, and the Markdown copy that works without
// the server. The PDF itself is made by the server (daemon/src/pointzero/
// report/sprintPdf.ts and clientPdf.ts); the section names here are its
// headings, so "Report includes 9 of 13 sections" means the same thing in both.
// Pure; no React.

import { isClientProject, maskItem, aliasOf, INTAKE_FIELDS, BASIS, basisOf } from './clientDiscovery.js'
import { buildMarkdownSummary } from './sprintDocs.js'
import { STATUS, typeLabel, isPending } from './hypotheses.js'
import { reportLines } from './questions.js'

/** Questions to ask: the open ones, then the answers as evidence. Nothing when there are none. */
function questionsBlock(it) {
  const { open, answered } = reportLines(it)
  if (!open.length && !answered.length) return []
  return [
    '## Questions to ask', '',
    ...(open.length ? open.map((t) => `- ${t}`) : ['_No open questions._']), '',
    ...(answered.length ? ['### Answered', '', ...answered.map((t) => `- ${t}`), ''] : []),
  ]
}

const has = (v) => (typeof v === 'string' ? v.trim().length > 0
  : Array.isArray(v) ? v.length > 0
    : v && typeof v === 'object' ? Object.keys(v).length > 0 : v != null)
const DOCS = ['intentDiscovery', 'competitiveResearch', 'aiConcept', 'userTestingNotes', 'prdNotes', 'techSpecNotes']

const IDEA = [
  { key: 'recommendation', title: 'Recommendation', done: (it) => has(it.verdict) },
  { key: 'problem', title: 'The problem', done: (it) => has(it.stage1) },
  { key: 'discovery', title: 'The discovery interview', done: (it) => has(it.problemDiscovery) },
  { key: 'pains', title: 'What people hit', done: (it) => has(it.stage2) },
  { key: 'preparation', title: 'Before you build', done: (it) => has(it.stage6?.assumptions) || has(it.assumptions) },
  { key: 'execution', title: 'Execution', done: (it) => has(it.stage6?.next30Days) },
  { key: 'scoring', title: 'How it scored', done: (it) => has(it.stage5?.pillars) || has(it.stage4) },
  { key: 'evidence', title: 'Evidence and sources', done: (it) => Object.values(it.stage5?.pillars ?? {}).some((p) => has(p?.evidence)) || has(it.evidenceSummary) },
  { key: 'decision', title: 'Decision and verdict history', done: (it) => has(it.disposition?.value) },
  { key: 'documents', title: 'Curated information and data', done: (it) => DOCS.some((k) => has(it[k])) },
  { key: 'interview', title: 'Interview guide and answers', done: (it) => has(it.followUpQuestions) },
  { key: 'solution', title: 'The solution', done: (it) => has(it.stage3) },
  { key: 'launch', title: 'Launch kit', done: (it) => has(it.buildKit?.artifacts) },
]

const list = (it, k) => (Array.isArray(it?.[k]) ? it[k] : [])
const CLIENT = [
  { key: 'brief', title: 'Client brief and known facts', done: (it) => has(it.problemStatement) },
  { key: 'business', title: 'The business', done: (it) => ['businessModel', 'operationsMap', 'stakeholders'].some((k) => has(it[k])) },
  { key: 'intents', title: 'Intents and value', done: (it) => has(it.intents) || has(it.valueProposition) },
  { key: 'personas', title: 'Personas', done: (it) => has(it.personas) },
  { key: 'research', title: 'CX & UX research', done: (it) => has(it.journeys) || has(it.uxFindings) || has(it.uxSource?.text) },
  { key: 'plan', title: 'Research plan', done: (it) => has(it.researchPlan) },
  { key: 'register', title: 'Hypothesis register and readiness', done: (it) => has(it.hypotheses) },
]

/** Printed in every report, whatever the project has reached: integrity and record pages. */
export const ALWAYS = ['Contents', 'Assumptions and context', 'Review status', 'Attached files', 'Run details']

/**
 * The report sections each output prints in (CP-16). The same table is in
 * daemon/src/pointzero/report/pathOrder.ts, which orders the PDF; its test
 * checks the two agree.
 */
export const SECTIONS_OF_OUTPUT = {
  framing: ['problem'], painMap: ['pains'], concepts: ['solution'], feasibility: ['scoring'],
  scorecard: ['recommendation', 'scoring'], evidence: ['evidence'], summary: ['preparation', 'execution'],
  interviewGuide: ['interview', 'discovery'], competitive: ['documents'], prd: ['documents'], launchKit: ['launch'],
  tracker: ['brief'], businessModel: ['business'], operations: ['business'], stakeholders: ['business'],
  intents: ['intents'], valueProp: ['intents'], personas: ['personas'], empathyMap: ['personas'],
  journey: ['research'], usability: ['research'], researchPlan: ['plan'], register: ['register'],
}

const pathSteps = (item) => (Array.isArray(item?.pathPlan?.steps) ? item.pathPlan.steps.map((s) => s?.key).filter(Boolean) : null)

/**
 * Section keys in the path's order (CP-16): the path's sections first, the
 * rest after, as usual. The Recommendation stays first when the path ends in
 * a verdict. A project without a saved path keeps the usual order.
 */
export function pathOrder(item, keys) {
  const path = pathSteps(item)
  if (!path) return keys
  const known = new Set(keys)
  const first = []
  if (path.includes('scorecard') && known.has('recommendation')) first.push('recommendation')
  for (const k of path) for (const sec of SECTIONS_OF_OUTPUT[k] ?? []) if (known.has(sec) && !first.includes(sec)) first.push(sec)
  return [...first, ...keys.filter((k) => !first.includes(k))]
}

/**
 * The report's sections for this project, in the order the report prints
 * them, each with whether the project has reached it and whether an output
 * on the path makes it (`fromPath`).
 */
export function reportSections(item) {
  const all = isClientProject(item) ? CLIENT : IDEA
  const byKey = Object.fromEntries(all.map((s) => [s.key, s]))
  const path = pathSteps(item)
  const mine = new Set((path ?? []).flatMap((k) => SECTIONS_OF_OUTPUT[k] ?? []))
  return pathOrder(item, all.map((s) => s.key)).map((k) => ({ key: k, title: byKey[k].title, done: !!byKey[k].done(item ?? {}), fromPath: !!path && mine.has(k) }))
}

/** "Report includes 9 of 13 sections". */
export function reportCompleteness(item) {
  const s = reportSections(item)
  const done = s.filter((x) => x.done).length
  return { done, total: s.length, text: `Report includes ${done} of ${s.length} sections` }
}

// ── Markdown (works without the server) ──────────────────────────────────────

const ENTRY_BASIS = { you: 'your own inference', client: 'the client', public: 'a public source', attachment: 'a file you attached', model: "PointZero's inference" }
const META = new Set(['id', 'text', 'kind', 'basis', 'hypothesisIds', 'origin', 'model', 'review', 'createdAt', 'updatedAt', 'history', 'editedByYou', 'a', 'b', 'personaId', 'order', 'stageId', 'links'])
const plain = (v) => (v == null ? '' : typeof v === 'string' ? v.trim() : typeof v !== 'object' ? String(v)
  : Array.isArray(v) ? v.map(plain).filter(Boolean).join('; ') : Object.entries(v).map(([k, x]) => (plain(x) ? `${k}: ${plain(x)}` : '')).filter(Boolean).join('; '))
const human = (k) => k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

function entryLine(e) {
  const extra = Object.entries(e).filter(([k, v]) => !META.has(k) && plain(v)).map(([k, v]) => `${human(k)}: ${plain(v)}`)
  const where = isPending(e) ? 'Pending review (PointZero draft)' : `Basis: ${ENTRY_BASIS[e?.basis?.kind] ?? 'your own inference'}`
  return `- ${plain(e.text) || plain(e.note) || '—'}${extra.length ? ` (${extra.join('; ')})` : ''} — ${where}`
}
const block = (title, entries, empty) => [`## ${title}`, '', ...(entries.length ? entries.map(entryLine) : [`_${empty}_`]), '']

/** A client project as Markdown, masked when Anonymize is on. */
export function clientReportMarkdown(raw, { at = new Date().toISOString() } = {}) {
  const it = maskItem(raw)
  const hyp = list(it, 'hypotheses')
  const ledger = list(it, 'copilotAssumptions')
  const review = list(it, 'reviewItems')
  const open = review.filter((r) => ['pending', 'skipped', 'stale'].includes(r.state))
  return [
    `# ${it.title || 'Client project'}`, '',
    `_Understand a client: discovery report, ${String(at).slice(0, 10)}. This document contains hypotheses to validate; none is a finding until the client or real users confirm it.${aliasOf(raw) ? ` The client's name is replaced by "${aliasOf(raw)}".` : ''}_`, '',
    open.length || ledger.some((a) => !a.reviewedAt && a.affects !== 'none') ? `**Contains unreviewed content (${open.length + ledger.filter((a) => !a.reviewedAt && a.affects !== 'none').length} to review).**\n` : '',
    '## Client brief and known facts', '', it.problemStatement || '', '',
    '| Fact | Value | Basis |', '|---|---|---|',
    ...INTAKE_FIELDS.map((f) => `| ${f.label} | ${plain(it.clientProfile?.[f.key]).replace(/\|/g, '/').replace(/\n/g, ' ') || 'Not known'} | ${BASIS[basisOf(it, f.key)].label} |`), '',
    ...block('Business model', list(it, 'businessModel'), 'No Canvas cards yet.'),
    ...block('Operations', list(it, 'operationsMap'), 'No steps yet.'),
    ...block('Stakeholders', list(it, 'stakeholders'), 'No stakeholders yet.'),
    ...block('Intents', list(it, 'intents').filter((e) => e.kind !== 'conflict'), 'No intents yet.'),
    ...block('Value proposition', list(it, 'valueProposition'), 'No cards yet.'),
    ...block('Personas', list(it, 'personas'), 'No personas yet.'),
    ...block('Journey maps', list(it, 'journeys'), 'No journeys yet.'),
    ...block('Heuristic review', list(it, 'uxFindings'), 'No findings yet.'),
    ...(it.uxSource?.text ? ['### The current interface, as described', '', it.uxSource.text, ''] : []),
    ...block('Research plan', list(it, 'researchPlan'), 'No research questions yet.'),
    '## Hypothesis register', '',
    ...(hyp.length ? hyp.map((h) => `- ${h.statement} — ${typeLabel(h.type)}, ${isPending(h) ? 'Pending review' : STATUS[h.status]?.label ?? 'Hypothesis'}${h.risk ? `, ${h.risk} risk` : ''}${h.method ? `. Check: ${h.method}` : ''}`) : ['_No hypotheses yet._']), '',
    ...questionsBlock(it),
    '## Assumptions and context', '',
    ...(ledger.length ? ledger.map((a) => `- ${a.text} — ${a.reviewedAt ? 'reviewed' : '**not reviewed**'}`) : ['_Nothing was assumed for you._']), '',
    '## Review status', '',
    review.length ? `${open.length} of ${review.length} items still open.` : 'Nothing has been through the review queue.', '',
  ].join('\n')
}

/** The report as Markdown, for either kind of project. */
export const reportMarkdown = (item) => (isClientProject(item) ? clientReportMarkdown(item) : buildMarkdownSummary(item))
