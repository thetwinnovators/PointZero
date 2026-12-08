// daemon/src/pointzero/report/clientPdf.ts
//
// An Understand a client project, as a PDF (UX review G3/G4, §6.2): the client
// brief with where each fact came from, the business, the intents, personas,
// journeys and usability findings, the research plan, the hypothesis register
// with its readiness, and the same assumptions, review, files and run pages an
// idea report has. Same page, type and running header as the idea report.
//
// Everything in it is a hypothesis until the client confirms it, and the cover
// says so. With Anonymize on, the client's name is replaced by the alias in
// every line, the file name included (CD-14), using the same rule as
// src/pointzero/core/clientDiscovery.js maskClient.

import { htmlToPdf } from './htmlPdf.js'
import { pathOrder } from './pathOrder.js'
import { wordmark, TEXT_TERTIARY, BRAND, INK, BORDER_LIGHT, WASH, HEADING_STACK } from './brand.js'
import {
  findings as pickFindings, summary as storySummary, recommendations as storyRecs, risks as storyRisks, openQuestions,
  CONFIDENCE_NOTE, cantFindOut, type Confidence, type Finding,
} from './clientStory.js'
import {
  briefChart, matrixChart, riskChart, journeyCharts, stakeholderChart, planChart, conflictChart, renderFigure,
} from './charts.js'
import {
  esc, rich, arr, str, pageHead, absent, dateOf, rec, plain, modelLine, CLIENT_LISTS,
  assumptionsSection, reviewSection, attachmentsSection, runSection, reportDocument,
  unreviewedLabel, runningChrome, type SprintItem, type ReportExtras,
} from './sprintPdf.js'

type Rec = Record<string, any>

// ── Anonymize ────────────────────────────────────────────────────────────────

const DEFAULT_ALIAS = 'the client'
export function aliasOf(it: SprintItem): string | null {
  const a = rec(it['anonymize'])
  if (!a['enabled']) return null
  return str(a['alias']) || DEFAULT_ALIAS
}
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The project with the client's name masked in every string, when Anonymize is on. */
export function maskProject(it: SprintItem): SprintItem {
  const alias = aliasOf(it)
  const name = str(rec(it['clientProfile'])['clientName'])
  if (!alias || name.length < 2) return it
  const re = new RegExp(`(?<![\\w])${escapeRe(name)}(?![\\w])`, 'gi')
  const mask = (t: string): string => t.replace(re, (_m, offset: number, whole: string) =>
    (offset === 0 || /[.!?]\s+$/.test(whole.slice(0, offset)) ? capital(alias) : alias))
  const walk = (v: unknown): unknown => (typeof v === 'string' ? mask(v) : Array.isArray(v) ? v.map(walk)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as Rec).map(([k, x]) => [k, walk(x)])) : v)
  const out = walk(it) as SprintItem
  out['anonymize'] = it['anonymize']
  out['clientProfile'] = { ...rec(out['clientProfile']), clientName: alias }
  return out
}

// ── Labels (same words as the app: clientDiscovery.js, discovery.js, hypotheses.js) ──

const INTAKE: Array<[string, string]> = [
  ['clientName', 'Client name'], ['industry', 'Industry'], ['size', 'Size'], ['geography', 'Where they operate'],
  ['problemYours', 'The problem, in your words'], ['problemClient', "The problem, in the client's words"],
  ['asked', 'What the client has asked for'], ['success', 'What success looks like'], ['deadlines', 'Deadlines and constraints'],
  ['stakeholders', 'Known stakeholders'], ['channels', 'Existing products or channels'], ['links', 'Links'],
]
const BASIS: Record<string, string> = { 'known-client': 'Known (from client)', 'known-public': 'Known (public source)', assumed: 'Assumed', unknown: 'Unknown', unavailable: "Can't find out" }
const ENTRY_BASIS: Record<string, string> = { you: 'Your own inference', client: 'The client', public: 'A public source', attachment: 'A file you attached', model: "PointZero's inference from Frame" }
const STATUS: Record<string, string> = { assumed: 'Hypothesis', 'client-reported': 'Client-reported', sourced: 'Sourced', validated: 'Validated', invalidated: 'Invalidated' }
const TYPES: Array<[string, string]> = [['business', 'Business'], ['operations', 'Operations'], ['stakeholder', 'Stakeholder'], ['user', 'User'], ['ux', 'UI/UX'], ['market', 'Market']]
const INTENT_KINDS: Array<[string, string]> = [['business', 'Business intents'], ['user', 'User intents'], ['ui', 'UI intents']]
const LABEL: Record<string, string> = {
  block: 'Canvas block', figure: 'Figure', costKind: 'Fixed or variable', revenueKind: 'How customers pay',
  who: 'Who does it', systems: 'Systems and tools', bottleneck: 'Likely bottleneck',
  group: 'Group', goals: 'Goals', concerns: 'Concerns', influence: 'Influence', heard: 'Heard from them',
  frustrations: 'What gets in their way', behaviours: 'What they do today', context: 'Where and when', says: 'Says', thinks: 'Thinks', feels: 'Feels',
  why: 'Why it matters', measure: 'How they would measure it', segment: 'Who', soThat: 'So that', trigger: 'When it happens', success: 'They know it worked when',
  screen: 'Screen or step', communicate: 'It must tell them', heuristic: 'Heuristic', where: 'Screen or step', severity: 'Severity',
  method: 'Method', sample: 'Sample', lane: 'Lane', emotion: 'How it feels', note: 'Note', persona: 'Persona',
}
/** Keys that are bookkeeping, not content. */
const META = new Set(['id', 'text', 'kind', 'basis', 'hypothesisIds', 'origin', 'model', 'review', 'createdAt', 'updatedAt', 'history', 'editedByYou', 'a', 'b', 'personaId', 'order', 'stageId', 'links'])
const humanize = (k: string): string => LABEL[k] ?? capital(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())

const isPending = (e: Rec): boolean => e['review'] === 'pending'

/** Where an entry stands: a pending draft, or accepted with its basis. */
function standing(e: Rec): string {
  if (isPending(e)) return 'Pending review (PointZero draft)'
  const basis = ENTRY_BASIS[str(rec(e['basis'])['kind'])] ?? 'Your own inference'
  return `${basis}${e['origin'] === 'model' ? (e['editedByYou'] ? ', drafted by PointZero and edited by you' : ', drafted by PointZero') : ''}`
}

/** One entry: its text, its other fields, and its standing. */
function entryRow(e: Rec): string {
  const extra = Object.entries(e).filter(([k, v]) => !META.has(k) && plain(v))
  const note = str(rec(e['basis'])['note'])
  return `<tr><td>${rich(str(e['text']) || str(e['note']) || plain(extra[0]?.[1]) || '—')}
    ${extra.length ? `<div class="sub">${extra.map(([k, v]) => `<strong>${esc(humanize(k))}:</strong> ${rich(plain(v))}`).join(' · ')}</div>` : ''}
    ${note ? `<div class="sub dim">Basis: ${rich(note)}</div>` : ''}</td>
    <td class="who">${esc(standing(e))}</td></tr>`
}

function entryTable(list: Rec[], head = 'Entry'): string {
  return `<table class="grid compact"><thead><tr><th>${esc(head)}</th><th style="width:58mm">Basis</th></tr></thead><tbody>${list.map(entryRow).join('')}</tbody></table>`
}

const list = (it: SprintItem, key: string): Rec[] => arr<unknown>(it[key]).map(rec)
const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
const pendingNote = (l: Rec[]): string => { const p = l.filter(isPending).length; return p ? ` ${count(p, 'draft')} waiting in Review ${p === 1 ? 'is' : 'are'} included and labelled.` : '' }

// ── Sections ────────────────────────────────────────────────────────────────

function brief(it: SprintItem): string {
  const profile = rec(it['clientProfile'])
  const ku = rec(it['knownUnknown'])
  const basisOf = (k: string): string => {
    const s = str(rec(ku[k])['state'])
    if (cantFindOut(k, str(profile[k]), s)) return 'unavailable'
    return !str(profile[k]) ? 'unknown' : BASIS[s] && s !== 'unknown' && s !== 'unavailable' ? s : 'assumed'
  }
  const rows = INTAKE.map(([k, label]) => {
    const b = basisOf(k), src = str(rec(ku[k])['source'])
    return `<tr><th>${esc(label)}</th><td>${str(profile[k]) ? rich(str(profile[k])) : '<span class="dim">Not known</span>'}</td>
      <td class="who" style="width:58mm">${esc(BASIS[b])}${src ? `<div class="src">${esc(src)}</div>` : ''}</td></tr>`
  }).join('')
  const extra = Object.entries(profile).filter(([k, v]) => !INTAKE.some(([x]) => x === k) && plain(v))
  return `${pageHead('00', 'Client brief and known facts', str(it.problemStatement))}
    <table class="kv">${rows}${extra.map(([k, v]) => `<tr><th>${esc(humanize(k))}</th><td>${rich(plain(v))}</td><td></td></tr>`).join('')}</table>`
}

function business(it: SprintItem): string {
  const canvas = list(it, 'businessModel'), ops = list(it, 'operationsMap'), people = list(it, 'stakeholders')
  const head = pageHead('00', 'The business', canvas.length + ops.length + people.length
    ? `How the client is thought to make money, how work flows, and who has a say: hypotheses, each with where it came from.${pendingNote([...canvas, ...ops, ...people])}` : '')
  if (!canvas.length && !ops.length && !people.length) return head + absent('The business is mapped in Business Understanding.')
  return `${head}
    <h2>Business model</h2>${canvas.length ? entryTable(canvas, 'Canvas card') : '<p class="dim">No Canvas cards yet.</p>'}
    <h2>Operations</h2>${ops.length ? entryTable(ops, 'Step') : '<p class="dim">No steps yet.</p>'}
    <h2>Stakeholders</h2>${people.length ? entryTable(people, 'Stakeholder') : '<p class="dim">No stakeholders yet.</p>'}`
}

function intents(it: SprintItem): string {
  const all = list(it, 'intents'), value = list(it, 'valueProposition')
  const byId = new Map(all.map((e) => [str(e['id']), e]))
  const conflicts = all.filter((e) => e['kind'] === 'conflict')
  const head = pageHead('00', 'Intents and value', all.length + value.length
    ? `What the business, its users and each screen are trying to do, where they pull against each other, and the value proposition.${pendingNote([...all, ...value])}` : '')
  if (!all.length && !value.length) return head + absent('Intents are mapped in Users & intents.')
  return `${head}
    ${INTENT_KINDS.map(([k, label]) => { const l = all.filter((e) => e['kind'] === k); return `<h2>${esc(label)}</h2>${l.length ? entryTable(l, 'Intent') : '<p class="dim">None yet.</p>'}` }).join('')}
    ${conflicts.length ? `<h2>Conflicts</h2><table class="grid compact"><thead><tr><th>Between</th><th>Note</th></tr></thead><tbody>
      ${conflicts.map((c) => `<tr><td>${rich(str(byId.get(str(c['a']))?.['text']) || '—')}<div class="sub">and ${rich(str(byId.get(str(c['b']))?.['text']) || '—')}</div></td><td>${rich(str(c['note']) || '—')}</td></tr>`).join('')}
    </tbody></table>` : ''}
    <h2>Value proposition</h2>${value.length ? entryTable(value, 'Card') : '<p class="dim">No value proposition cards yet.</p>'}`
}

function personas(it: SprintItem): string {
  const l = list(it, 'personas')
  const head = pageHead('00', 'Personas', l.length ? `Hypothesis personas: who the users are thought to be, in your words, not real quotes.${pendingNote(l)}` : '')
  return l.length ? head + entryTable(l, 'Persona') : head + absent('Personas are drafted in Users & intents.')
}

function research(it: SprintItem): string {
  const journeys = list(it, 'journeys'), findings = list(it, 'uxFindings')
  const ui = rec(it['uxSource'])
  const persona = new Map(list(it, 'personas').map((p) => [str(p['id']), str(p['text'])]))
  const head = pageHead('00', 'CX & UX research', journeys.length + findings.length
    ? `Journey maps, with a label on every cell, and likely usability issues from a heuristic review.${pendingNote([...journeys, ...findings])}` : '')
  if (!journeys.length && !findings.length && !str(ui['text'])) return head + absent('Journeys and the heuristic review are drafted in CX & UX research.')
  const stages = journeys.filter((e) => e['kind'] === 'stage')
  // A cell names its stage, not its persona: it belongs to its stage's persona.
  const stagePersona = new Map(stages.map((s) => [str(s['id']), str(s['personaId'])]))
  const cells = journeys.filter((e) => e['kind'] !== 'stage').map((c) => ({ ...c, personaId: str(c['personaId']) || stagePersona.get(str(c['stageId'])) || '' }))
  const groups = [...new Set([...stages, ...cells].map((e) => str(e['personaId'])))]
  return `${head}
    ${groups.map((g) => `<h2>Journey${persona.get(g) ? `: ${esc(persona.get(g))}` : ''}</h2>
      ${stages.filter((s) => str(s['personaId']) === g).length ? `<p class="sub">Stages: ${stages.filter((s) => str(s['personaId']) === g).map((s) => rich(str(s['text']))).join(' → ')}</p>` : ''}
      ${entryTable(cells.filter((c) => str(c['personaId']) === g), 'Cell')}`).join('')}
    <h2>Heuristic review</h2>${findings.length ? entryTable(findings, 'Finding') : '<p class="dim">No findings yet.</p>'}
    ${str(ui['text']) ? `<h2>The current interface, as described</h2><div class="note">${rich(str(ui['text']))}</div>` : ''}`
}

function researchPlan(it: SprintItem): string {
  const l = list(it, 'researchPlan')
  const head = pageHead('00', 'Research plan', l.length ? `What to learn from the client and users, and how.${pendingNote(l)}` : '')
  return l.length ? head + entryTable(l, 'Question') : head + absent('Research questions are written in CX & UX research.')
}

function register(it: SprintItem): string {
  const all = list(it, 'hypotheses')
  const accepted = all.filter((h) => !isPending(h))
  const open = accepted.filter((h) => !['validated', 'invalidated'].includes(str(h['status'])))
  const gaps = TYPES.filter(([t]) => !accepted.some((h) => h['type'] === t)).map(([, l]) => l)
  const lede = all.length
    ? `Readiness to validate: ${count(accepted.length, 'hypothesis', 'hypotheses')}, ${open.length} open, ${accepted.length - open.length} resolved; ${gaps.length ? `no information yet on ${gaps.join(', ')}` : 'every area has at least one'}.${pendingNote(all)}`
    : ''
  const head = pageHead('00', 'Hypothesis register and readiness', lede)
  if (!all.length) return head + absent('The register is filled in Hypotheses & validation plan.')
  const typeLabel = (t: unknown): string => TYPES.find(([k]) => k === t)?.[1] ?? 'Business'
  return `${head}<table class="grid compact"><thead><tr><th>Hypothesis</th><th>Type</th><th>Status</th><th>Risk</th><th>How to check it</th></tr></thead><tbody>
    ${all.map((h) => {
      const b = rec(h['basis'])
      const more = [['Change if', h['changeIf']], ['Owner', h['owner']], ['Due', h['due']], ['Outcome', h['outcome']]].filter(([, v]) => plain(v))
      return `<tr><td>${rich(str(h['statement']) || '—')}
        <div class="sub">${esc(ENTRY_BASIS[str(b['kind'])] ?? 'Your own inference')}${str(b['note']) ? `: ${rich(str(b['note']))}` : ''}${str(b['source']) ? ` <span class="src">${esc(str(b['source']))}</span>` : ''}</div>
        ${more.length ? `<div class="sub">${more.map(([k, v]) => `<strong>${esc(k)}:</strong> ${rich(plain(v))}`).join(' · ')}</div>` : ''}</td>
        <td class="who">${esc(typeLabel(h['type']))}</td>
        <td class="who">${isPending(h) ? '<strong>Pending review</strong>' : esc(STATUS[str(h['status'])] ?? 'Hypothesis')}</td>
        <td class="who">${esc(capital(str(h['risk'])) || '—')}</td>
        <td>${rich(str(h['method']) || '—')}</td></tr>`
    }).join('')}
  </tbody></table>`
}

// ── Compiled questions (user, 2026-12-08) ───────────────────────────────────
// Every question you accepted in Questions to ask, grouped by who to ask. The
// same groups as src/pointzero/core/questions.js compiledQuestions: named
// people first (most open questions first), then one group per audience for
// questions with no one named, with the audience's usual role as a suggestion.
// Agent .0's drafts are left out and counted, never printed as yours.

const AUDIENCE: Array<[string, string, string]> = [
  ['business', 'Business', 'The project sponsor'], ['users', 'Users', 'A recent customer'], ['team', 'Team', 'A front-line team lead'],
  ['ux', 'UX and brand', 'The digital or marketing lead'], ['technical', 'Technical', 'The systems owner'], ['workflow', 'Workflow', 'The operations lead'],
]
const Q_STATUS: Record<string, string> = { open: 'Open', asked: 'Asked', answered: 'Answered', 'not-needed': 'Not needed' }
const Q_METHOD: Record<string, string> = { meeting: 'In the meeting', interview: 'Interview', survey: 'Survey', data: 'Data pull', usability: 'Usability test', documents: 'Documents', spike: 'Technical spike' }
const STATUS_ORDER = ['open', 'asked', 'answered', 'not-needed']
const isOpenQ = (q: Rec): boolean => q['status'] === 'open' || q['status'] === 'asked'

export interface QuestionGroup { who: string, suggested: string | null, questions: Rec[] }
export function compiledQuestions(it: SprintItem): { groups: QuestionGroup[], total: number, open: number, answered: number, drafts: number } {
  const all = list(it, 'questionsToAsk')
  const live = all.filter((q) => !isPending(q))
    .map((q, i) => ({ q, i }))
    .sort((a, b) => STATUS_ORDER.indexOf(str(a.q['status'])) - STATUS_ORDER.indexOf(str(b.q['status'])) || a.i - b.i)
    .map((x) => x.q)
  const named = new Map<string, QuestionGroup>()
  const unnamed = new Map<string, QuestionGroup>()
  for (const q of live) {
    const who = str(q['askWho']).trim()
    if (who) {
      const key = who.toLowerCase()
      if (!named.has(key)) named.set(key, { who: who[0]!.toUpperCase() + who.slice(1), suggested: null, questions: [] })
      named.get(key)!.questions.push(q)
    } else {
      const a = AUDIENCE.find(([k]) => k === q['audience']) ?? AUDIENCE[0]!
      if (!unnamed.has(a[0])) unnamed.set(a[0], { who: `No one named yet: ${a[1]}`, suggested: a[2], questions: [] })
      unnamed.get(a[0])!.questions.push(q)
    }
  }
  const openIn = (g: QuestionGroup): number => g.questions.filter(isOpenQ).length
  const groups = [
    ...[...named.values()].sort((a, b) => openIn(b) - openIn(a) || a.who.localeCompare(b.who)),
    ...AUDIENCE.map(([k]) => unnamed.get(k)).filter((g): g is QuestionGroup => !!g),
  ]
  return { groups, total: live.length, open: live.filter(isOpenQ).length, answered: live.filter((q) => q['status'] === 'answered').length, drafts: all.length - live.length }
}

function compiledQuestionsSection(it: SprintItem): string {
  const c = compiledQuestions(it)
  const left = c.drafts ? ` ${count(c.drafts, 'Agent .0 draft')} ${c.drafts === 1 ? 'is' : 'are'} left out until you accept ${c.drafts === 1 ? 'it' : 'them'}.` : ''
  const head = pageHead('00', 'Compiled questions', c.total
    ? `Every question in Questions to ask, grouped by who to ask: ${count(c.total, 'question')}, ${c.open} open, ${c.answered} answered.${left}`
    : left.trim())
  if (!c.total) return head + absent('Questions are written in Hypotheses & validation plan, under Questions to ask.')
  const audience = (v: unknown): string => AUDIENCE.find(([k]) => k === v)?.[1] ?? 'Business'
  return head + c.groups.map((g) => `<h2>${esc(g.who)}</h2>${g.suggested ? `<p class="sub dim">Suggested: ${esc(g.suggested)}.</p>` : ''}
    <table class="grid compact"><thead><tr><th>Question</th><th style="width:30mm">Audience</th><th style="width:30mm">How</th><th style="width:24mm">Status</th></tr></thead><tbody>
    ${g.questions.map((q) => `<tr><td>${rich(str(q['text']) || '—')}
      ${str(q['why']) && q['status'] !== 'answered' ? `<div class="sub">${rich(str(q['why']))}</div>` : ''}
      ${q['status'] === 'answered' && str(q['answer']) ? `<div class="sub"><strong>Answer:</strong> ${rich(str(q['answer']))}${str(q['answeredBy']) ? ` <span class="dim">(${esc(str(q['answeredBy']))})</span>` : ''}</div>` : ''}</td>
      <td class="who">${esc(audience(q['audience']))}</td>
      <td class="who">${esc(Q_METHOD[str(q['method'])] ?? '—')}</td>
      <td class="who">${esc(Q_STATUS[str(q['status'])] ?? 'Open')}</td></tr>`).join('')}
    </tbody></table>`).join('')
}

// ── The story (report redesign, user 2026-12-07) ────────────────────────────
// What we found, the evidence, why it matters and what to do, in that order;
// the full records follow as an appendix.

const CONF_CLASS: Record<Confidence, string> = { Verified: 'c-ver', Likely: 'c-lik', Unverified: 'c-unv', 'Ruled out': 'c-out' }
const confBadge = (c: Confidence): string => `<span class="conf ${CONF_CLASS[c]}">${esc(c)}</span>`

function summarySection(it: SprintItem, fs: Finding[]): string {
  const s = storySummary(it, fs)
  const key = (['Verified', 'Likely', 'Unverified', 'Ruled out'] as Confidence[]).map((c) => `<li>${confBadge(c)} ${esc(CONFIDENCE_NOTE[c])}</li>`).join('')
  return `${pageHead('00', 'Summary', '')}
    <div class="col lead">${s.paragraphs.map((p) => `<p>${rich(p)}</p>`).join('') || '<p class="dim">Not enough in the project yet to summarise.</p>'}</div>
    ${s.fromStory ? '<p class="col origin">Wording drafted by Agent .0 and reviewed by you; the facts come from the project.</p>' : ''}
    ${fs.length ? `<h2>The findings at a glance</h2><ol class="glance">${fs.map((f) => `<li><span class="gn">${f.n}</span><span class="gt">${rich(f.headline)}</span>${confBadge(f.confidence)}</li>`).join('')}</ol>` : ''}
    <h2>How sure we are</h2><ul class="conf-key">${key}</ul>`
}

function backgroundSection(it: SprintItem): string {
  const p = rec(it['clientProfile'])
  const field = (k: string, label: string): string => (str(p[k]) && !/^n\/?a$/i.test(str(p[k]))
    ? `<h3>${esc(label)}</h3><div class="col"><p>${rich(str(p[k]))}</p></div>`
    : `<h3>${esc(label)}</h3><p class="col gap">Not recorded.</p>`)
  return `${pageHead('00', 'Background and scope', '')}
    ${field('problemClient', "The problem, in the client's words")}
    ${field('asked', 'What the client asked for')}
    ${field('success', 'What success looks like')}
    ${field('deadlines', 'Timing and constraints')}
    ${renderFigure(briefChart(it))}
    ${renderFigure(stakeholderChart(it))}`
}

function findingsSection(it: SprintItem, fs: Finding[]): string {
  if (!fs.length) return pageHead('00', 'What we found', '') + absent('Findings come from accepted hypotheses in Hypotheses & validation plan.')
  const part = (k: string, l: string[], cls = ''): string =>
    `<div class="f-part"><div class="f-k">${esc(k)}</div><div>${l.length ? l.map((e) => `<p${cls ? ` class="${cls}"` : ''}>${rich(e)}</p>`).join('') : '<p class="gap">Not recorded.</p>'}</div></div>`
  const block = (f: Finding): string => `<article class="finding">
      <div class="f-rail"><div class="f-n">${f.n}</div>${confBadge(f.confidence)}</div>
      <div class="f-body"><h3 class="f-h">${rich(f.headline)}</h3>
        ${part('Evidence', f.evidence)}${part('Why it matters', f.why)}${part('What to do', f.todo)}${f.gaps.length ? part('Gaps', f.gaps, 'gap') : ''}
      </div></article>`
  return `${pageHead('00', 'What we found', `The ${fs.length} findings with the most behind them and the most riding on them, picked from the accepted hypotheses. Each says how sure we are.`)}
    ${fs.map(block).join('')}
    ${renderFigure(riskChart(it, fs))}
    ${renderFigure(matrixChart(it))}`
}

function journeysSection(it: SprintItem): string {
  const figs = journeyCharts(it)
  const conflicts = conflictChart(it)
  if (!figs.length && !conflicts.points) return ''
  return `${pageHead('00', 'Journeys and tensions', 'Where the experience is thought to dip, persona by persona, and where intents pull against each other.')}
    ${figs.map(renderFigure).join('')}
    ${renderFigure(conflicts)}`
}

function nextSection(it: SprintItem, fs: Finding[]): string {
  const recs = storyRecs(it, fs)
  return `${pageHead('00', 'What to do next', "One step per finding, with effort from the research plan's guidance. Effort is a guide, not a quote.")}
    ${recs.length ? `<table class="grid recs"><thead><tr><th>Step</th><th style="width:34mm">Effort</th><th style="width:90mm">Based on</th></tr></thead><tbody>
      ${recs.map((r) => `<tr><td>${rich(r.text)}</td><td>${esc(r.effort)}</td><td class="who">${rich(r.basis)}</td></tr>`).join('')}</tbody></table>` : '<p class="gap">No steps yet: accept some hypotheses first.</p>'}
    ${renderFigure(planChart(it))}`
}

function risksSection(it: SprintItem): string {
  const rs = storyRisks(it), qs = openQuestions(it)
  return `${pageHead('00', 'Risks and open questions', '')}
    <h2>Risks</h2>${rs.length ? `<ul class="col items">${rs.map((r) => `<li><strong>${rich(r.text)}</strong> <span class="dim">${rich(r.why)}</span></li>`).join('')}</ul>` : '<p class="col dim">No high risks are open.</p>'}
    <h2>Open questions</h2>${qs.length ? `<ul class="col items">${qs.map((q) => `<li>${rich(q)}</li>`).join('')}</ul>` : '<p class="col dim">None recorded.</p>'}`
}

/** An appendix title: the record pages keep their own heading after it. */
const appendix = (html: string): string => (/<h1 class="page-title">Appendix/.test(html) ? html : html.replace('<h1 class="page-title">', '<h1 class="page-title">Appendix: '))

export const STORY_CSS = `
.col { max-width: 72ch; }
.col p { margin: 0 0 3.2mm; }
.lead p { font-size: 11.6pt; line-height: 1.62; }
.lead p:first-child { font-family: ${HEADING_STACK}; font-size: 14pt; line-height: 1.45; font-weight: 500; }
.origin { font-size: 8.6pt; color: #5C6670; }
.gap { color: #5C6670; font-style: italic; }
h3 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 11.4pt; margin: 6mm 0 2mm; break-after: avoid; }
.conf { display: inline-block; font-size: 7.6pt; font-weight: 600; padding: .5mm 2mm; border: 1px solid ${BRAND}; white-space: nowrap; }
.c-ver { background: ${BRAND}; color: #fff; }
.c-lik { background: ${WASH}; color: ${INK}; }
.c-unv { background: #fff; color: ${INK}; border-color: #5C6670; border-style: dashed; }
.c-out { background: #fff; color: ${INK}; border-color: ${INK}; text-decoration: line-through; }
ol.glance { list-style: none; padding: 0; margin: 0 0 4mm; max-width: 200mm; }
ol.glance li { display: grid; grid-template-columns: 9mm 1fr auto; gap: 3mm; align-items: baseline; padding: 2.4mm 0; border-bottom: 1px solid ${BORDER_LIGHT}; break-inside: avoid; }
.gn { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 13pt; color: ${BRAND}; }
ul.conf-key { list-style: none; padding: 0; margin: 0; max-width: 72ch; }
ul.conf-key li { padding: 1.4mm 0; font-size: 9.4pt; }
ul.conf-key .conf { min-width: 22mm; text-align: center; margin-right: 2mm; }
.finding { display: grid; grid-template-columns: 30mm 1fr; gap: 6mm; padding: 5mm 0; border-top: 2px solid ${INK}; break-inside: avoid; }
.f-n { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 28pt; line-height: 1; color: ${BRAND}; margin-bottom: 2mm; }
.f-body { max-width: 80ch; }
.f-h { font-size: 13pt; line-height: 1.4; margin: 0 0 3mm; }
.f-part { display: grid; grid-template-columns: 30mm 1fr; gap: 4mm; padding: 1.6mm 0; }
.f-part p { margin: 0 0 1.4mm; }
.f-k { font-size: 8pt; font-weight: 600; color: #5C6670; padding-top: .6mm; }
.fig { margin: 8mm 0 6mm; break-inside: avoid; }
.fig h3 { margin-top: 0; }
.takeaway { font-size: 10.6pt; max-width: 72ch; margin: 0 0 3mm; }
.fig-svg { max-width: 190mm; }
.fig figcaption { font-size: 8.4pt; color: #5C6670; margin: 2mm 0 3mm; max-width: 72ch; }
.fig-k { font-size: 8pt; font-weight: 600; color: #5C6670; margin: 0 0 1mm; }
table.grid.data { font-size: 8.4pt; max-width: 200mm; }
table.grid.recs td { font-size: 9.6pt; }
ul.items { padding-left: 4mm; }
ul.items li { margin: 0 0 2.4mm; }
@media screen {
  body { max-width: 1100px; margin: 0 auto; padding: 0 24px 48px; }
  section { padding-top: 32px; border-top: 1px solid ${BORDER_LIGHT}; margin-top: 40px; }
  .cover { width: auto; height: auto; min-height: 520px; }
  .cover .meta { position: static; margin: 32px -22mm -18mm; }
  .score-box { position: static; margin-top: 24px; }
  .fig-svg { overflow-x: auto; }
}
@media screen and (max-width: 760px) {
  body { padding: 0 16px 40px; }
  .finding, .f-part { grid-template-columns: 1fr; gap: 2mm; }
  .cover h1 { font-size: 28pt; }
  .cover .meta { grid-template-columns: 1fr 1fr; margin: 32px -16px 0; padding: 20px 16px; }
  .cover { padding: 24px 16px 0; }
  .toc-l { columns: 1; }
  body { overflow-wrap: anywhere; }
  table.grid { display: block; overflow-x: auto; }
}
`

function cover(it: SprintItem, generatedAt: string): string {
  const title = str(it.title) || 'Client project'
  const hyp = list(it, 'hypotheses').filter((h) => !isPending(h))
  // A model draft waiting in Review keeps the report provisional too (CD-20).
  const drafts = CLIENT_LISTS.reduce((n, k) => n + list(it, k).filter(isPending).length, 0)
  const label = unreviewedLabel(it) || (drafts ? `Contains drafts waiting for review (${count(drafts, 'draft')})` : '')
  const known = INTAKE.filter(([k]) => str(rec(it['clientProfile'])[k]) && ['known-client', 'known-public'].includes(str(rec(rec(it['knownUnknown'])[k])['state']))).length
  return `<div class="cover">
    <div class="brandline">${wordmark(26)}<span class="name">PointZero</span><span class="sub">Client project</span></div>
    <div class="hr-dark"></div>
    <div class="kicker">Discovery report</div>
    ${label ? `<div class="kicker flag">${esc(label)}</div>` : ''}
    <h1>${esc(title)}</h1>
    <p class="standfirst">This document contains hypotheses to validate. Each one says where it came from; none is a finding until the client or real users confirm it.${aliasOf(it) ? ` The client's name is replaced by "${esc(aliasOf(it))}".` : ''}</p>
    <div class="score-box">
      <div class="k">Readiness to validate</div>
      <div class="v">${hyp.length}<span style="font-size:11pt;color:${TEXT_TERTIARY}"> ${hyp.length === 1 ? 'hypothesis' : 'hypotheses'}</span></div>
      <div class="k" style="margin-top:2mm">${known} of ${INTAKE.length} brief facts known</div>
    </div>
    <div class="meta">
      <div><div class="k">Mode</div><div class="v">Understand a client</div></div>
      <div><div class="k">Started</div><div class="v">${esc(dateOf(it.createdAt))}</div></div>
      <div><div class="k">Exported</div><div class="v">${esc(generatedAt)}</div></div>
      <div><div class="k">Project</div><div class="v">${esc(it.id ?? '—')}</div></div>
      <div><div class="k">Review</div><div class="v">${esc(label ? 'Provisional: not fully reviewed' : 'Reviewed')}</div></div>
      <div><div class="k">Model</div><div class="v">${esc(modelLine(it))}</div></div>
      <div><div class="k">Sources</div><div class="v">Your brief, the client, public sources and files, as labelled</div></div>
    </div>
  </div>`
}

export function renderClientHtml(raw: SprintItem, generatedAt = new Date().toISOString().slice(0, 10), extras: ReportExtras = {}): string {
  const it = maskProject(raw)
  // Content in its usual order, or the path's (pathOrder.ts, CP-16); the record pages close it.
  const content: Array<[string, () => string]> = [
    ['brief', () => brief(it)], ['business', () => business(it)], ['intents', () => intents(it)], ['personas', () => personas(it)],
    ['research', () => research(it)], ['plan', () => researchPlan(it)], ['register', () => register(it)],
    ['questions', () => compiledQuestionsSection(it)],
  ]
  const byKey = new Map(content)
  // The story first (what we found, why, what to do), then every record as an appendix.
  const fs = pickFindings(it)
  const story = extras.skip?.has('story') ? [] : [
    summarySection(it, fs), backgroundSection(it), findingsSection(it, fs), journeysSection(it), nextSection(it, fs), risksSection(it),
  ].filter(Boolean)
  return reportDocument(cover(it, generatedAt), [
    ...story,
    ...pathOrder(it, content.map(([k]) => k)).filter((k) => !extras.skip?.has(k)).map((k) => appendix(byKey.get(k)!())),
    appendix(assumptionsSection(it)), appendix(reviewSection(it)), appendix(attachmentsSection(extras.attachments)), appendix(runSection(it)),
  ], STORY_CSS)
}

/** The file name, masked: "the-client-repeat-prescriptions-are-slow-discovery.pdf". */
export const clientFileName = (raw: SprintItem): string =>
  `${(str(maskProject(raw).title) || 'client-project').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'client-project'}-discovery.pdf`

export async function renderClientPdf(raw: SprintItem, o: { stamp?: Date } & ReportExtras = {}): Promise<Buffer> {
  const it = maskProject(raw)
  const stamp = o.stamp ?? new Date(str(it.updatedAt) || str(it.createdAt) || 0)
  const generatedAt = dateOf(stamp.toISOString())
  const name = str(it.title) || 'Client project'
  const chrome = runningChrome({ ...it, conceptTitle: name }, generatedAt)
  return htmlToPdf(renderClientHtml(raw, generatedAt, o), {
    stamp,
    title: `${name} — PointZero client project`,
    subject: 'Client discovery report — hypotheses to validate',
    running: {
      header: chrome.header.replace('PointZero innovation project', 'PointZero client project'),
      footer: chrome.footer,
      margin: { top: '20mm', right: '20mm', bottom: '17mm', left: '20mm' },
    },
  })
}
