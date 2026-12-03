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
import { wordmark, TEXT_TERTIARY } from './brand.js'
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
const BASIS: Record<string, string> = { 'known-client': 'Known (from client)', 'known-public': 'Known (public source)', assumed: 'Assumed', unknown: 'Unknown' }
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
  const basisOf = (k: string): string => (!str(profile[k]) ? 'unknown' : BASIS[str(rec(ku[k])['state'])] && str(rec(ku[k])['state']) !== 'unknown' ? str(rec(ku[k])['state']) : 'assumed')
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
  if (!canvas.length && !ops.length && !people.length) return head + absent('The business is mapped in Understand the business.')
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
  if (!all.length && !value.length) return head + absent('Intents are mapped in Understand users and intents.')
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
  return l.length ? head + entryTable(l, 'Persona') : head + absent('Personas are drafted in Understand users and intents.')
}

function research(it: SprintItem): string {
  const journeys = list(it, 'journeys'), findings = list(it, 'uxFindings')
  const ui = rec(it['uxSource'])
  const persona = new Map(list(it, 'personas').map((p) => [str(p['id']), str(p['text'])]))
  const head = pageHead('00', 'CX and UX research', journeys.length + findings.length
    ? `Journey maps, with a label on every cell, and likely usability issues from a heuristic review.${pendingNote([...journeys, ...findings])}` : '')
  if (!journeys.length && !findings.length && !str(ui['text'])) return head + absent('Journeys and the heuristic review are drafted in CX and UX research.')
  const stages = journeys.filter((e) => e['kind'] === 'stage')
  const cells = journeys.filter((e) => e['kind'] !== 'stage')
  const groups = [...new Set(journeys.map((e) => str(e['personaId'])))]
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
  return l.length ? head + entryTable(l, 'Question') : head + absent('Research questions are written in CX and UX research.')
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
  if (!all.length) return head + absent('The register is filled in Hypotheses and validation plan.')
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
    <div class="kicker">Understand a client: discovery report</div>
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
  ]
  const byKey = new Map(content)
  return reportDocument(cover(it, generatedAt), [
    ...pathOrder(it, content.map(([k]) => k)).filter((k) => !extras.skip?.has(k)).map((k) => byKey.get(k)!()),
    assumptionsSection(it), reviewSection(it), attachmentsSection(extras.attachments), runSection(it),
  ])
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
