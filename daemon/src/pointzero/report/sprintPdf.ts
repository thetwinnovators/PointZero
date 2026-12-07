// daemon/src/pointzero/report/sprintPdf.ts
//
// An innovation sprint, as the document somebody takes into a room.
//
// ── Why this is here and not in the browser ──────────────────────────────────
//
// The export used to build Georgia-serif HTML in the SPA, open it in a tab and
// leave the reader at the browser's print dialog. That produces a different
// file on every machine — system fonts, whatever paper size is set, headers and
// footers the browser adds — and it cannot do the things the Flow Reports PDF
// does: a full-bleed cover, an embedded typeface, a landscape page.
//
// The sprint data is already in the daemon, so this renders exactly the way
// Flow Reports does: the same brand tokens, the same font faces, the same
// Playwright renderer, the same page box. What comes back is a real file rather
// than an invitation to print one.
//
// ── The order is the argument ────────────────────────────────────────────────
//
// Recommendation first, because a reader who stops after one page should still
// have the answer. Then what was found, then what to do about it, and the
// solution LAST — after the evidence that earns it, and carrying a diagram,
// because the shape of a thing is read faster than it is described.
//
// The discovery interview sits third, right behind the framing it produced. It
// used to be one entry among seven in the appendix, which put the longest piece
// of reasoning the sprint holds six sections away from the claims derived from
// it — the pain points are read out of those answers, the score weighs those
// pains, and the verdict follows the score. A reader deciding whether to
// believe page one has to be able to reach what page one was built on.
//
// ── It says only what the sprint said ────────────────────────────────────────
//
// Nothing here is generated at export time. Every section is a view of stage
// output the sprint already produced, and a stage that produced nothing prints
// as absent rather than being filled in — an export that quietly invents a
// 30-day plan is worse than one that admits the sprint never made one.

import { htmlToPdf } from './htmlPdf.js'
import { markdownToHtml } from './markdown.js'
import {
  fontFace, wordmark,
  ACCENT_ON_LIGHT, TEAL_ON_LIGHT, BRAND, CANVAS, COVER_GRADIENT,
  TEXT_PRIMARY, TEXT_SECONDARY, TEXT_TERTIARY,
  INK, INK_SECONDARY, INK_TERTIARY,
  BORDER_DARK, BORDER_LIGHT, WASH,
  HEADING_STACK, BODY_STACK, DATA_STACK,
} from './brand.js'
import { icon } from './icons.js'
import { pathOrder } from './pathOrder.js'

// Text from the model and the user goes into element content and into
// attributes, so quotes are escaped too.
export const esc = (s: unknown): string =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/** Text that may hold the model's markdown emphasis, rendered as emphasis. */
export const rich = (s: unknown): string => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\*(.+?)\*/g, '<em>$1</em>')

export const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : [])
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/**
 * A list entry the stages write two ways.
 *
 * Some are plain strings, some are `{ label, detail }`, and reading them all as
 * strings printed a column of "[object Object]" where the drivers and
 * detractors should be — visible in the first export of a real sprint. Where
 * both parts are present they are kept apart, because the label is the point
 * and the detail is why.
 */
function entry(v: unknown): { label: string; detail: string } | null {
  if (typeof v === 'string') return v.trim() ? { label: v.trim(), detail: '' } : null
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const label = str(o['label']) || str(o['title']) || str(o['name'])
    || str(o['text']) || str(o['assumption'])
  const detail = str(o['detail']) || str(o['description']) || str(o['rationale'])
  if (!label && !detail) return null
  return { label: label || detail, detail: label ? detail : '' }
}

/** Entries as list items, label bold where there is a detail to separate. */
export const entryList = (items: unknown[]): string => items
  .map(entry)
  .filter((e): e is { label: string; detail: string } => e !== null)
  .map((e) => `<li>${e.detail ? `<strong>${rich(e.label)}</strong> ${rich(e.detail)}` : rich(e.label)}</li>`)
  .join('')

/** The shape this reads. Everything is optional: sprints are produced stage by
 *  stage and a partial one still has to export. */
export interface SprintItem {
  id?: string
  title?: string
  conceptTitle?: string
  shortSummary?: string
  problemStatement?: string
  problemDiscovery?: string
  wedge?: string
  status?: string
  verdict?: string
  verdictRationale?: string
  compositeScore?: number | null
  ideaScore?: number | null
  assumptions?: unknown[]
  createdAt?: string
  updatedAt?: string
  stage1?: Record<string, unknown>
  stage2?: unknown[]
  stage3?: unknown[]
  stage4?: unknown[]
  stage5?: Record<string, unknown>
  stage6?: Record<string, unknown>
  [extra: string]: unknown
}

/**
 * The verdict, as a colour.
 *
 * Two hues and a neutral, the same rule the rest of the brand follows: teal
 * where things are fine, magenta where they want attention, slate where the
 * sprint declined to say. A third hue would make the reader learn a new scale
 * for one badge.
 */
const VERDICT_COLOUR: Record<string, string> = {
  VALIDATE: TEAL_ON_LIGHT,
  PROCEED: TEAL_ON_LIGHT,
  PIVOT: ACCENT_ON_LIGHT,
  PARK: INK_TERTIARY,
  KILL: ACCENT_ON_LIGHT,
}

const verdictColour = (v: string): string => VERDICT_COLOUR[v.toUpperCase()] ?? INK_TERTIARY

/**
 * Why the verdict is provisional, or '' (Copilot update UA-4). While any
 * assumption Copilot made (copilotAssumptions) is unreviewed, the report must
 * not present the verdict as final. Same rule as src/pointzero/core/assumptions.js.
 */
export function provisionalReason(it: SprintItem): string {
  const list = Array.isArray(it['copilotAssumptions']) ? (it['copilotAssumptions'] as Array<Record<string, unknown>>) : []
  const open = list.filter((a) => a && !a['reviewedAt'] && a['affects'] !== 'none')
  const queued = openReview(it)
  if (!open.length && !queued.length) return ''
  const parts = [
    open.length ? `${open.length} ${open.length === 1 ? 'assumption' : 'assumptions'} Copilot made ${open.length === 1 ? 'has' : 'have'} not been reviewed` : '',
    queued.length ? `${queued.length} ${queued.length === 1 ? 'item waits' : 'items wait'} in the review queue` : '',
  ].filter(Boolean)
  return `Provisional: ${parts.join(', and ')}, so this verdict is not final.`
}

// ── Who wrote what (same rules as src/pointzero/core/provenance.js) ──
const STAGES = ['stage1', 'stage2', 'stage3', 'stage4', 'stage5', 'stage6']
const filled = (v: unknown): boolean => (typeof v === 'string' ? v.trim().length > 0 : v != null && !(Array.isArray(v) && v.length === 0))
function originOf(it: SprintItem, key: string): string | null {
  if (!filled(it[key])) return null
  const rec = ((it['provenance'] ?? {}) as Record<string, { by?: string }>)[key]
  if (rec?.by) return rec.by
  return STAGES.includes(key) ? 'ai' : null
}
/** " (AI)" or " (AI, edited by you)" after a section title, or ''. */
export function aiTag(it: SprintItem, keys: string[]): string {
  const all = keys.map((k) => originOf(it, k))
  if (all.includes('ai')) return ' (AI)'
  if (all.includes('ai-edited')) return ' (AI, edited by you)'
  return ''
}
const ORIGIN_KEYS = ['problemStatement', 'problemDiscovery', 'intentDiscovery', 'competitiveResearch', 'aiConcept', 'userTestingNotes', 'prdNotes', 'techSpecNotes', ...STAGES]
const anyAI = (it: SprintItem): boolean => ORIGIN_KEYS.some((k) => ['ai', 'ai-edited'].includes(originOf(it, k) ?? ''))

/** Review-queue items still open (same rule as src/pointzero/core/review.js). */
const openReview = (it: SprintItem): unknown[] => (Array.isArray(it['reviewItems']) ? (it['reviewItems'] as Array<Record<string, unknown>>) : [])
  .filter((r) => r && ['pending', 'skipped', 'stale'].includes(String(r['state'])))

/** RV-8: the cover of a report with unreviewed content says so; it cannot be turned off. */
export function unreviewedLabel(it: SprintItem): string {
  const list = Array.isArray(it['copilotAssumptions']) ? (it['copilotAssumptions'] as Array<Record<string, unknown>>) : []
  const n = list.filter((a) => a && !a['reviewedAt'] && a['affects'] !== 'none').length + openReview(it).length
  return n ? `Contains unreviewed content (${n} ${n === 1 ? 'item' : 'items'} to review)` : ''
}

/** Severity of a pain point, on the same two hues. */
const PAIN_COLOUR: Record<string, string> = {
  critical: ACCENT_ON_LIGHT,
  high: ACCENT_ON_LIGHT,
  medium: INK_SECONDARY,
  low: TEAL_ON_LIGHT,
}

// ── Sections ─────────────────────────────────────────────────────────────────

/** A heading with its lede, which travel together across a page break. */
export const pageHead = (n: string, title: string, lede: string): string => {
  // A title can end with an origin mark from aiTag(): it is shown as a label
  // beside the title, so the title itself stays clean.
  const m = title.match(/^(.*?) \((AI(?:, edited by you)?)\)$/)
  const tag = m ? `<span class="ai-tag">${esc(m[2])}</span>` : ''
  return `<div class="sec-head"><div class="sec-n">${esc(n)}</div>`
    + `<h1 class="page-title">${esc(m ? m[1] : title)}</h1>${tag}</div>`
    + (lede ? `<p class="page-lede">${rich(lede)}</p>` : '')
}

/** Printed where a stage produced nothing, instead of the section vanishing. */
export const absent = (what: string): string =>
  `<p class="absent"><strong>Not completed.</strong> ${esc(what)} This project did not produce that stage, so this `
  + 'section is empty rather than estimated.</p>'

// The PRD's pillars and weights (FR-11). The app maps other names onto these
// or leaves them out of the score (src/pointzero/core/pillars.js); the PDF
// shows the same thing: the model's own weights are not used.
const PILLAR_WEIGHTS: Record<string, number> = { Desirability: 25, Feasibility: 25, Viability: 20, Defensibility: 15, Responsibility: 15 }

/** "4/5 pillars" (FR-8), from the coverage the app stored (FR-12) or the pillar names. */
function pillarCoverageLine(it: SprintItem): string {
  const pc = (it as Record<string, any>)['pillarCoverage']
  const pillars = ((it.stage5 ?? {}) as Record<string, any>)['pillars'] ?? {}
  const scored = typeof pc?.scored === 'number' ? pc.scored
    : Object.keys(PILLAR_WEIGHTS).filter((n) => typeof pillars[n]?.score === 'number').length
  return `${scored}/5 pillars${scored < 5 ? ', not comparable with other projects' : ''}`
}

/**
 * The project's name: the title you gave; the model's concept name only when
 * you gave none (usability test, 2026-12-03; src/pointzero/core/projectName.js).
 */
export function projectNameOf(it: { title?: unknown; conceptTitle?: unknown }): string {
  const t = str(it.title).replace(/\s+/g, ' ').trim()
  if (t && !/^untitled\b/i.test(t)) return t
  return str(it.conceptTitle).trim() || t || 'Innovation project'
}

function coverPage(it: SprintItem, generatedAt: string): string {
  const title = projectNameOf(it)
  const verdict = str(it.verdict).toUpperCase()
  const score = typeof it.compositeScore === 'number' ? it.compositeScore
    : typeof it.ideaScore === 'number' ? it.ideaScore : null
  const summary = str(it.shortSummary) || str((it.stage6 as Record<string, unknown>)?.['shortSummary'])

  return `<div class="cover">
    <div class="brandline">${wordmark(26)}<span class="name">PointZero</span>
      <span class="sub">Innovation project</span></div>
    <div class="hr-dark"></div>
    <div class="kicker">Innovation project report</div>
    ${unreviewedLabel(it) ? `<div class="kicker flag">${esc(unreviewedLabel(it))}</div>` : ''}
    ${anyAI(it) ? '<p class="standfirst">Sections marked (AI) were written by the AI; (AI, edited by you) were changed by you after. The score and the verdict are computed by PointZero.</p>' : ''}
    <h1>${esc(title)}</h1>
    ${str(it.title) && str(it.title) !== title ? `<p class="standfirst">Started as: ${esc(str(it.title))}</p>` : ''}
    ${str(it.conceptTitle) && str(it.conceptTitle) !== title ? `<p class="standfirst">Concept from the analysis: ${esc(str(it.conceptTitle))}</p>` : ''}
    ${summary ? `<p class="standfirst">${esc(summary)}</p>` : ''}
    ${verdict ? `<div class="score-box">
      <div class="k">Verdict</div>
      <div class="v words">${esc(verdict)}</div>
      ${provisionalReason(it) ? `<div class="k" style="margin-top:2mm">${esc(provisionalReason(it))}</div>` : ''}
      ${score !== null ? `<div class="k" style="margin-top:4mm">Score</div>
        <div class="v">${score}<span style="font-size:11pt;color:${TEXT_TERTIARY}"> / 100</span></div>
        <div class="k" style="margin-top:2mm">${esc(pillarCoverageLine(it))}</div>` : ''}
    </div>` : ''}
    <div class="meta">
      <div><div class="k">Status</div><div class="v">${esc(it.status ?? 'unknown')}</div></div>
      <div><div class="k">Run</div><div class="v">${esc(dateOf(it.createdAt))}</div></div>
      <div><div class="k">Exported</div><div class="v">${esc(generatedAt)}</div></div>
      <div><div class="k">Project</div><div class="v">${esc(it.id ?? '—')}</div></div>
      <div><div class="k">Mode</div><div class="v">Evaluate an idea</div></div>
      <div><div class="k">Review</div><div class="v">${esc(unreviewedLabel(it) ? 'Provisional: not fully reviewed' : 'Reviewed')}</div></div>
      <div><div class="k">Model</div><div class="v">${esc(modelLine(it))}</div></div>
      <div><div class="k">Sources dated</div><div class="v">${esc(freshnessRange(it, parsed(generatedAt) ?? new Date()))}</div></div>
    </div>
  </div>`
}

export const dateOf = (v: unknown): string => {
  const d = v ? new Date(String(v)) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '—'
}

/**
 * The recommendation, in full, first.
 *
 * A reader who stops after one page should still have the answer. The verdict
 * is the sprint's own, the rationale is the sprint's own, and where it gave no
 * rationale that is said rather than covered with a sentence written here.
 */
function recommendation(it: SprintItem): string {
  const verdict = str(it.verdict).toUpperCase()
  const rationale = str(it.verdictRationale)
  const wedge = str(it.wedge) || str((it.stage6 as Record<string, unknown>)?.['wedge'])
  const summary = str(it.shortSummary) || str((it.stage6 as Record<string, unknown>)?.['shortSummary'])
  const score = typeof it.compositeScore === 'number' ? it.compositeScore : null

  if (!verdict && !rationale && !summary) return pageHead('01', 'Recommendation', '')
    + absent('A verdict is produced by the scoring stage.')

  return `${pageHead('01', 'Recommendation', summary)}
  <div class="rec">
    <div class="rec-badge" style="border-color:${verdictColour(verdict)}">
      <div class="k">The project says</div>
      <div class="v" style="color:${verdictColour(verdict)}">${esc(verdict || 'No verdict')}</div>
      ${score !== null ? `<div class="s">${score} / 100 composite</div>` : ''}
      ${provisionalReason(it) ? '<div class="s">Provisional</div>' : ''}
    </div>
    <div class="rec-body">
      ${provisionalReason(it) ? `<p>${esc(provisionalReason(it))} Review the assumptions in Decide to make it final.</p>` : ''}
      ${rationale
    ? `<p>${rich(rationale)}</p>`
    : '<p class="absent">The project recorded a verdict without a rationale.</p>'}
      ${wedge ? `<div class="callout">${icon('target', 4.2, ACCENT_ON_LIGHT)}
        <div><div class="callout-k">Where it goes in</div><div>${rich(wedge)}</div></div></div>` : ''}
    </div>
  </div>`
}

/**
 * A stage field the model writes either as a sentence or as a small object.
 *
 * `whyHow` comes back as prose on some sprints and as `{ rootCause, ... }` on
 * others. Read as a string it was silently empty on the second kind, which took
 * the root cause out of the report altogether.
 */
function proseOf(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (!v || typeof v !== 'object') return ''
  const o = v as Record<string, unknown>
  return [str(o['summary']), str(o['why']), str(o['how']), str(o['detail'])]
    .filter(Boolean).join(' ')
}

/**
 * One question from the discovery interview, and the answer it got.
 *
 * The stage writes a regular shape — a numbered heading, a bold question that
 * opens with the lens it is asking through, then the answer as markdown:
 *
 *     ### Q1:
 *     **WHO: What specific pain points do batch developers experience?**
 *
 *     - **Batch Developers:**
 *       - Frequent delays …
 */
export interface DiscoveryQA { n: string; label: string; question: string; answer: string }

/**
 * The interview, split back into the exchanges it was written as.
 *
 * Returns nothing when the text has no numbered questions to split on, which is
 * the case when somebody typed their own answers straight into the box. The
 * caller prints the whole thing as prose then — losing the structure is far
 * better than losing the content.
 */
export function parseDiscovery(raw: unknown): DiscoveryQA[] {
  const text = str(raw)
  if (!text) return []

  const chunks = text.split(/^[ \t]*#{1,6}[ \t]*Q[ \t]*(\d+)[ \t]*[:.]?[ \t]*$/gim)
  if (chunks.length < 3) return []

  const out: DiscoveryQA[] = []
  for (let i = 1; i < chunks.length; i += 2) {
    const body = (chunks[i + 1] ?? '').trim()
    if (!body) continue

    let label = ''
    let question = ''
    let answer = body

    // The question is the first bold run. Everything after it is the answer.
    const bold = body.match(/^\*\*([\s\S]+?)\*\*/)
    if (bold) {
      const q = bold[1]!.trim()
      // "WHO: …", "CURRENT STATE: …" — the lens the question asks through.
      const lens = q.match(/^([A-Z][A-Z \-/&]{1,28}):\s*([\s\S]+)$/)
      if (lens) { label = lens[1]!.trim(); question = lens[2]!.trim() } else { question = q }
      answer = body.slice(bold[0].length).trim()
    }

    out.push({ n: chunks[i]!, label, question, answer })
  }
  return out
}

/**
 * The discovery interview, printed as the exchange it was.
 *
 * ── Why it is here and not buried in the appendix ────────────────────────────
 *
 * It was already in the export — as one more entry in "Curated information and
 * data", six sections back, rendered as an undifferentiated wall of markdown.
 * That is the wrong place for it twice over. It is the longest piece of
 * reasoning the sprint holds, and every stage after it is derived from it: the
 * pain points are read out of these answers, the scoring weighs those pains,
 * and the verdict follows the score. A reader who wants to know whether to
 * believe the recommendation has to be able to read what it was built on.
 *
 * ── And it says where the answers came from ──────────────────────────────────
 *
 * The answers are written in the target user's voice, by PointZero unless
 * somebody typed over them. That has to be on the page. A document that
 * presents a model's impression of a batch developer as though it were an
 * interview with one is the most misleading thing this export could do — the
 * reader would weigh it as field evidence, and the whole chain above rests on
 * it.
 */
function discovery(it: SprintItem): string {
  const raw = str(it.problemDiscovery)
  const head = pageHead('03', 'The discovery interview' + aiTag(it, ['problemDiscovery']),
    'Answered in the target user\'s voice — by PointZero unless somebody typed over it. These are '
    + 'stated experience, not observed behaviour, and every stage below is derived from them.')

  if (!raw) {
    return pageHead('03', 'The discovery interview' + aiTag(it, ['problemDiscovery']), '')
      + absent('The discovery stage writes this interview.')
  }

  const qas = parseDiscovery(raw)
  if (qas.length === 0) {
    // Typed in by hand, with no question headings to split on.
    return `${head}<div class="doc"><div class="doc-b">${markdownToHtml(raw)}</div></div>`
  }

  return head + qas.map((qa) => `<div class="qa">
    <div class="qa-h"><span class="qa-n">Q${esc(qa.n)}</span>${
  qa.label ? `<span class="qa-k">${esc(qa.label)}</span>` : ''}</div>
    ${qa.question ? `<p class="qa-q">${rich(qa.question)}</p>` : ''}
    <div class="doc-b qa-a">${markdownToHtml(qa.answer)}</div>
  </div>`).join('')
}

/** What the sprint was asked to look at, and who it concerns. */
function framing(it: SprintItem): string {
  const s1 = (it.stage1 ?? {}) as Record<string, unknown>
  const problem = str(it.problemStatement)
  const who = s1['who'] as Record<string, unknown> | string | undefined
  const whyHow = s1['whyHow']
  const rootCause = str((whyHow as Record<string, unknown>)?.['rootCause']) || str(s1['rootCause'])
  const whoText = typeof who === 'string' ? who.trim()
    : [str(who?.['primary']), arr<string>(who?.['adjacent']).join(', ')].filter(Boolean).join(' · ') || plain(who)

  // Any other field the stage wrote prints too, under its own name (§6.2).
  const SHOWN = new Set(['who', 'what', 'when', 'where', 'whyHow', 'rootCause', 'evidence'])
  const rows: Array<[string, string]> = ([
    ['Who', whoText],
    ['What', str(s1['what'])],
    ['When', str(s1['when'])],
    ['Where', str(s1['where'])],
    ['Why and how', proseOf(whyHow)],
    ['Root cause', rootCause],
    ...Object.entries(s1).filter(([k]) => !SHOWN.has(k)).map(([k, v]) => [k.replace(/([a-z])([A-Z])/g, '$1 $2'), plain(v)]),
  ] as Array<[string, string]>).filter((r) => r[1].length > 0)

  // `evidence` is a list of `{ claim, source }`, not a sentence. Read as a
  // string it printed nothing at all, which made a sprint that HAD evidence
  // look like one that had none.
  const evidence = arr<unknown>(s1['evidence']).map((e) => {
    if (typeof e === 'string') return e.trim() ? `<li>${rich(e)}</li>` : ''
    const o = (e ?? {}) as Record<string, unknown>
    const claim = str(o['claim']) || str(o['text'])
    if (!claim) return ''
    const src = str(o['source'])
    return `<li>${rich(claim)}${src ? ` <span class="src">source: ${rich(src)}</span>` : ''}</li>`
  }).join('')

  if (!problem && rows.length === 0 && !evidence) {
    return pageHead('02', 'The problem' + aiTag(it, ['stage1']), '') + absent('Framing comes from the discovery stage.')
  }
  return `${pageHead('02', 'The problem' + aiTag(it, ['stage1']), problem)}
  ${rows.length ? `<table class="kv">${rows.map(([k, v]) =>
    `<tr><th>${esc(k)}</th><td>${rich(v)}</td></tr>`).join('')}</table>` : ''}
  ${evidence ? `<div class="note"><span class="note-k">Evidence the project had</span>
    <ul>${evidence}</ul></div>` : ''}`
}

/**
 * Everything the sprint wrote at length, carried through rather than summarised.
 *
 * ── Why this section exists ──────────────────────────────────────────────────
 *
 * The first version of this export had seven sections and looked complete. It
 * was not: BatchFlowPro alone carries 21,775 characters of intent discovery and
 * 1,427 of AI-enhanced concept, and neither appeared anywhere. A reader with
 * the old markdown export beside the new PDF would have found the PDF shorter
 * and had no way to know what was missing.
 *
 * These are long-form documents the stages produced as markdown. They are
 * printed whole, in the order the sprint produced them, and a sprint that never
 * ran one of these stages simply has no entry for it — which is different from
 * the stage producing nothing, and is why the empty ones are not listed.
 */
function curated(it: SprintItem): string {
  const docs: Array<[string, string]> = ([
    ['Intent-driven discovery' + aiTag(it, ['intentDiscovery']), str(it.intentDiscovery)],
    ['Competitive research' + aiTag(it, ['competitiveResearch']), str(it.competitiveResearch)],
    ['AI-enhanced concept' + aiTag(it, ['aiConcept']), str(it.aiConcept)],
    ['Virtual user testing' + aiTag(it, ['userTestingNotes']), str(it.userTestingNotes)],
    ['Product requirements' + aiTag(it, ['prdNotes']), str(it.prdNotes)],
    ['Technical specification' + aiTag(it, ['techSpecNotes']), str(it.techSpecNotes)],
  ] as Array<[string, string]>).filter((d) => d[1].length > 0)

  if (docs.length === 0) {
    return pageHead('08', 'Curated information and data', '')
      + absent('The long-form stages — discovery, competitive research, the PRD — write these.')
  }

  return `${pageHead('08', 'Curated information and data',
    `${docs.length} long-form ${docs.length === 1 ? 'document' : 'documents'} the project produced, `
    + 'carried through in full rather than summarised.')}
  ${docs.map(([name, body]) => `<div class="doc">
    <h2>${esc(name)}</h2>
    <div class="doc-b">${markdownToHtml(body)}</div>
  </div>`).join('')}`
}

/** The pain points, which is the curated data the rest rests on. */
function painPoints(it: SprintItem): string {
  const pains = arr<Record<string, unknown>>(it.stage2)
  if (pains.length === 0) {
    return pageHead('04', 'What people hit' + aiTag(it, ['stage2']), '') + absent('Pain points come from the discovery stage.')
  }
  const rows = pains.map((p) => {
    const sev = str(p['severity']).toLowerCase()
    return `<tr>
      <td class="id">${esc(p['id'])}</td>
      <td><strong>${esc(p['title'])}</strong><div class="sub">${esc(p['description'])}</div></td>
      <td><span class="sev" style="color:${PAIN_COLOUR[sev] ?? INK_SECONDARY}">${esc(sev || '—')}</span></td>
      <td>${esc(p['category'] ?? '—')}</td>
      <td class="who">${esc(p['affectedPersona'] ?? '—')}</td>
    </tr>`
  }).join('')

  const bySev = pains.reduce<Record<string, number>>((m, p) => {
    const k = str(p['severity']).toLowerCase() || 'unrated'
    m[k] = (m[k] ?? 0) + 1
    return m
  }, {})

  return `${pageHead('04', 'What people hit' + aiTag(it, ['stage2']), `${pains.length} pain points, as the project recorded them.`)}
  <div class="chips">${Object.entries(bySev).map(([k, n]) =>
    `<div class="chip"><span class="dot" style="background:${PAIN_COLOUR[k] ?? INK_TERTIARY}"></span>
      <span class="n">${n}</span><span class="l">${esc(k)}</span></div>`).join('')}</div>
  <table class="grid">
    <thead><tr><th>ID</th><th>Pain</th><th>Severity</th><th>Kind</th><th>Who it lands on</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`
}

/**
 * Preparation, as steps.
 *
 * Built from what the sprint said needs establishing — its assumptions — rather
 * than from a template of good practice. An assumption is exactly a thing to
 * settle before building, so the list already is the preparation; numbering it
 * and saying what settles each one is the whole transformation.
 */
function preparation(it: SprintItem): string {
  const s6 = (it.stage6 ?? {}) as Record<string, unknown>
  // Both lists, the stage's first; one the project keeps apart is not hidden by it (§6.2).
  const seen = new Set(arr<unknown>(s6['assumptions']).map((a) => entry(a)?.label.toLowerCase()))
  const assumptions = [...arr<unknown>(s6['assumptions']),
    ...arr<unknown>(it.assumptions).filter((a) => !seen.has(entry(a)?.label.toLowerCase()))]

  if (assumptions.length === 0) {
    return pageHead('05', 'Before you build' + aiTag(it, ['stage6']), '')
      + absent('Assumptions come from the synthesis stage.')
  }

  const steps = assumptions.map(entry).filter((a): a is { label: string; detail: string } => a !== null)
    .map((a, i) => {
    const text = a.detail ? `${a.label} — ${a.detail}` : a.label
    return `<li><div class="step-n">${String(i + 1).padStart(2, '0')}</div>
      <div class="step-b"><div class="step-t">${rich(text)}</div>
      <div class="step-c">${icon('search', 3.6, INK_TERTIARY)} Settle this before it becomes a
      dependency. An assumption carried into a build is a decision nobody made.</div></div></li>`
  }).join('')

  return `${pageHead('05', 'Before you build' + aiTag(it, ['stage6']),
    'Each of these is something the project assumed rather than established. They are the '
    + 'preparation: the work that decides whether the rest is worth doing.')}
  <ol class="steps">${steps}</ol>`
}

/** Execution: the sprint's own thirty days, numbered, with its success tests. */
function execution(it: SprintItem): string {
  const s6 = (it.stage6 ?? {}) as Record<string, unknown>
  const plan = arr<unknown>(s6['next30Days'])
  if (plan.length === 0) {
    return pageHead('06', 'Execution' + aiTag(it, ['stage6']), '') + absent('The 30-day plan comes from the synthesis stage.')
  }

  const steps = plan.map((p, i) => {
    const e = entry(p)
    const raw = e ? (e.detail ? `${e.label} — ${e.detail}` : e.label) : ''
    // The stage writes "do the thing — success = the test". Split on it so the
    // test can be set apart, and print the whole line unchanged where it does
    // not follow that shape.
    const m = raw.split(/\s+[—-]\s*success\s*=\s*/i)
    const action = m[0] ?? raw
    const test = m.length > 1 ? m.slice(1).join(' ') : ''
    return `<li><div class="step-n">${String(i + 1).padStart(2, '0')}</div>
      <div class="step-b"><div class="step-t">${rich(action)}</div>
      ${test ? `<div class="step-c success">${icon('check', 3.6, TEAL_ON_LIGHT)}
        <span><strong>Done when</strong> ${rich(test)}</span></div>` : ''}</div></li>`
  }).join('')

  return `${pageHead('06', 'Execution' + aiTag(it, ['stage6']),
    `The first thirty days, as the project set them out. ${plan.length} steps, in order.`)}
  <ol class="steps">${steps}</ol>`
}

/** How it scored, which is the data behind the verdict on page one. */
function scoring(it: SprintItem): string {
  const criteria = arr<Record<string, unknown>>(it.stage4)
  const s5 = (it.stage5 ?? {}) as Record<string, unknown>
  const pillars = (s5['pillars'] ?? {}) as Record<string, Record<string, unknown>>
  const names = Object.keys(pillars)

  if (criteria.length === 0 && names.length === 0) {
    return pageHead('07', 'How it scored' + aiTag(it, ['stage5']), '') + absent('Scoring comes from the evaluation stage.')
  }

  // A bar per pillar, drawn rather than described: the shape of a lopsided
  // score is the thing a reader takes away, and a column of numbers is not it.
  const bars = names.map((n) => {
    const p = pillars[n]!
    const score = Number(p['score'] ?? 0)
    const weight = PILLAR_WEIGHTS[n]
    if (weight === undefined) {
      return `<div class="bar-row">
      <div class="bar-l">${esc(n)}<span class="bar-w">not one of the five pillars; left out of the score</span></div>
      <div class="bar-t"></div><div class="bar-v">${esc(p['score'] ?? '—')}<span>/10</span></div>
    </div>`
    }
    const pct = Math.max(0, Math.min(10, score)) * 10
    const colour = score >= 7 ? TEAL_ON_LIGHT : score >= 5 ? INK_SECONDARY : ACCENT_ON_LIGHT
    return `<div class="bar-row">
      <div class="bar-l">${esc(n)}<span class="bar-w">${weight}% weight</span></div>
      <div class="bar-t"><div class="bar-f" style="width:${pct}%;background:${colour}"></div></div>
      <div class="bar-v" style="color:${colour}">${score}<span>/10</span></div>
    </div>`
  }).join('')

  const sub = names.flatMap((n) => arr<Record<string, unknown>>(pillars[n]!['subFactors'])
    .map((f) => `<tr><td>${esc(n)}</td><td>${esc(f['name'])}</td><td class="num">${esc(f['score'])}</td></tr>`))
    .join('')

  const critRows = criteria.map((c) => `<tr>
    <td>${esc(c['name'])}</td>
    <td class="num">${esc(c['weightPct'])}%</td>
    <td class="num">${esc(c['modelScore'] ?? '—')}</td>
    <td class="num">${c['userScore'] != null ? esc(c['userScore']) : '<span class="dim">not rated</span>'}</td>
    <td class="sub">${esc(c['rationale'])}</td>
  </tr>`).join('')

  return `${pageHead('07', 'How it scored' + aiTag(it, ['stage5']),
    'The numbers behind the verdict. A pillar is a weighted view of the concept; the criteria '
    + 'below it are what the model actually rated.')}
  ${bars ? `<div class="bars">${bars}</div>` : ''}
  ${sub ? `<table class="grid compact"><thead><tr><th>Pillar</th><th>Sub-factor</th><th class="num">Score</th></tr></thead>
    <tbody>${sub}</tbody></table>` : ''}
  ${critRows ? `<h2>Criteria</h2><table class="grid">
    <thead><tr><th>Criterion</th><th class="num">Weight</th><th class="num">Model</th><th class="num">You</th><th>Why</th></tr></thead>
    <tbody>${critRows}</tbody></table>` : ''}
  ${arr<unknown>(s5['drivers']).length || arr<unknown>(s5['detractors']).length ? `<div class="two-col">
    <div class="note"><span class="note-k">What carries it</span>
      <ul>${entryList(arr<unknown>(s5['drivers']))}</ul></div>
    <div class="note"><span class="note-k">What holds it back</span>
      <ul>${entryList(arr<unknown>(s5['detractors']))}</ul></div>
  </div>` : ''}`
}

/**
 * The solution, last, with the diagram.
 *
 * Last because a proposal read before the evidence is a pitch, and read after
 * it is a conclusion. The diagram carries the one thing prose is worst at: that
 * several separate pains converge on one mechanism, and that the mechanism is
 * what produces the outcome.
 */
/**
 * The Launch Kit (FR-23): the experiment plan and the one-pager as text. The
 * landing page and prototype are model-written HTML; they are named, not
 * reproduced, because a PDF of untrusted HTML is a risk (see htmlPdf.ts).
 */
function launchKit(it: SprintItem): string {
  const kit = (it as Record<string, any>)['buildKit']
  const a = kit && typeof kit === 'object' ? (kit['artifacts'] ?? {}) : {}
  const md = (k: string): string => (typeof a[k]?.markdown === 'string' ? a[k].markdown.trim() : '')
  const plan = md('experimentPlan')
  const onePager = md('onePager')
  const html = ['landingPage', 'prototype'].filter((k) => typeof a[k]?.html === 'string' && a[k].html.trim())
  if (!plan && !onePager && !html.length) return ''
  const names: Record<string, string> = { landingPage: 'a landing page', prototype: 'a product prototype' }
  return `${pageHead('10', 'Launch kit', 'What was prepared to test the idea in the market.')}
  ${onePager ? `<h2>One-pager</h2><div class="prose">${markdownToHtml(onePager)}</div>` : ''}
  ${plan ? `<h2>Experiment plan</h2><div class="prose">${markdownToHtml(plan)}</div>` : ''}
  ${html.length ? `<p class="note">Also generated: ${html.map((k) => names[k]).join(' and ')} (HTML, opened from PointZero; not reproduced in this report).</p>` : ''}`
}

function solution(it: SprintItem): string {
  const concepts = arr<Record<string, unknown>>(it.stage3)
  if (concepts.length === 0) {
    return pageHead('09', 'The solution' + aiTag(it, ['stage3']), '') + absent('Concepts come from the ideation stage.')
  }
  const pains = arr<Record<string, unknown>>(it.stage2)
  const painTitle = (id: string): string =>
    str(pains.find((p) => str(p['id']) === id)?.['title']) || id

  const lead = concepts[0]!
  const addressed = arr<string>(lead['addressesPainIds'])

  const cards = concepts.map((c, i) => `<div class="concept${i === 0 ? ' lead' : ''}">
    <div class="concept-h">
      <span class="concept-n">${String(i + 1).padStart(2, '0')}</span>
      <strong>${esc(c['title'])}</strong>
      ${i === 0 ? '<span class="tag">Lead concept</span>' : ''}
    </div>
    <p class="pitch">${rich(c['pitch'])}</p>
    ${str(c['mechanism']) ? `<div class="mech"><span class="note-k">How it works</span>
      ${rich(str(c['mechanism']))}</div>` : ''}
    ${arr<string>(c['addressesPainIds']).length ? `<div class="addresses">${
  arr<string>(c['addressesPainIds']).map((id) =>
    `<span class="pill">${esc(painTitle(id))}</span>`).join('')}</div>` : ''}
  </div>`).join('')

  return `${pageHead('09', 'The solution' + aiTag(it, ['stage3']),
    'Read last, on purpose: a proposal met before the evidence is a pitch, and met after it is '
    + 'a conclusion.')}
  ${solutionDiagram(str(lead['title']), addressed.map(painTitle), str(it.wedge))}
  ${cards}`
}

/**
 * Pains converging on a mechanism, and what comes out.
 *
 * Drawn in SVG rather than fetched: this renders in a headless browser with no
 * network, so an icon font from a CDN would print as empty boxes. Every glyph
 * here is a path in the document.
 */
export function solutionDiagram(concept: string, pains: string[], outcome: string): string {
  const shown = pains.slice(0, 4)
  if (shown.length === 0) return ''
  const H = 26 + shown.length * 17
  const midY = H / 2
  const boxes = shown.map((p, i) => {
    const y = 14 + i * 17
    return `<g>
      <rect x="0" y="${y}" width="74" height="13" rx="1" fill="${WASH}" stroke="${BORDER_LIGHT}"/>
      <text x="5" y="${y + 8.4}" font-size="4.4" fill="${INK_SECONDARY}"
        font-family="${BODY_STACK}">${esc(p.slice(0, 40))}</text>
      <path d="M74 ${y + 6.5} L104 ${midY}" stroke="${BORDER_LIGHT}" stroke-width="0.7" fill="none"/>
    </g>`
  }).join('')

  return `<figure class="diagram">
  <svg viewBox="0 0 250 ${H}" width="100%" role="img"
    aria-label="Pain points converging on ${esc(concept)}">
    <text x="0" y="7" font-size="4.2" fill="${INK_TERTIARY}" font-family="${BODY_STACK}"
      letter-spacing="1.2">WHAT PEOPLE HIT</text>
    <text x="104" y="7" font-size="4.2" fill="${INK_TERTIARY}" font-family="${BODY_STACK}"
      letter-spacing="1.2">THE MECHANISM</text>
    <text x="186" y="7" font-size="4.2" fill="${INK_TERTIARY}" font-family="${BODY_STACK}"
      letter-spacing="1.2">WHAT CHANGES</text>
    ${boxes}
    <rect x="104" y="${midY - 11}" width="72" height="22" rx="1"
      fill="${CANVAS}" stroke="${BRAND}" stroke-width="0.8"/>
    <text x="140" y="${midY + 1.6}" font-size="5.4" fill="#fff" text-anchor="middle"
      font-family="${HEADING_STACK}" font-weight="600">${esc(concept.slice(0, 22))}</text>
    <path d="M176 ${midY} L186 ${midY}" stroke="${BRAND}" stroke-width="0.9"/>
    <path d="M183 ${midY - 2.2} L186 ${midY} L183 ${midY + 2.2}" stroke="${BRAND}"
      stroke-width="0.9" fill="none"/>
    <rect x="186" y="${midY - 9}" width="64" height="18" rx="1"
      fill="none" stroke="${TEAL_ON_LIGHT}" stroke-width="0.8"/>
    <text x="190" y="${midY + 1.4}" font-size="4.4" fill="${TEAL_ON_LIGHT}"
      font-family="${BODY_STACK}">${esc((outcome || 'The wedge').slice(0, 34))}</text>
  </svg>
  <figcaption>Each pain on the left is one the lead concept claims to address. The arrow is a
    claim the project made, not a result it measured.</figcaption>
</figure>`
}

// ── The document ─────────────────────────────────────────────────────────────

// ── The rest of what the project holds (UX review G3, §6.2) ───────────────────
//
// Every stored field is in the report or left out on purpose, and report/
// coverage.ts says which (its test fails for a field it does not list). These
// sections carry what the first ten did not: the evidence behind each pillar
// with its age, the decision and every change of verdict, the assumptions
// ledger, the interview guide with the answers, the review queue, the files
// attached, and how the run went.

type Rec = Record<string, any>
export const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? v as Rec : {})

/** A stored value as one line of text: objects and lists are flattened, never printed as [object Object]. */
export function plain(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) return v.map(plain).filter(Boolean).join('; ')
  const e = entry(v)
  if (e) return e.detail ? `${e.label}: ${e.detail}` : e.label
  return Object.entries(v as Rec).map(([k, x]) => (plain(x) ? `${k}: ${plain(x)}` : '')).filter(Boolean).join('; ')
}

/** Lists a client project keeps, whose entries may say which model drafted them. */
export const CLIENT_LISTS = ['businessModel', 'operationsMap', 'stakeholders', 'intents', 'valueProposition', 'personas', 'journeys', 'uxFindings', 'researchPlan', 'hypotheses']

/** The models that wrote this project and how PointZero reached them (provenance, runs, drafts). */
export function modelsUsed(it: SprintItem): { models: string[]; via: string[] } {
  const models = new Set<string>(), via = new Set<string>()
  const take = (r: Rec) => {
    const m = str(r['model']); if (m) models.add(m)
    const v = str(r['via']); if (v) via.add(v)
  }
  for (const p of Object.values(rec(it['provenance']))) take(rec(p))
  for (const k of ['researchRuns', 'hypothesisRuns', 'discoveryRuns', ...CLIENT_LISTS]) for (const r of arr<Rec>(it[k])) take(rec(r))
  return { models: [...models], via: [...via] }
}

export function modelLine(it: SprintItem): string {
  const { models, via } = modelsUsed(it)
  if (!models.length) return 'Not recorded'
  return models.join(', ') + (via.length ? ` (via ${via.join(', ')})` : '')
}

// Freshness, same rule as src/pointzero/core/freshness.js: fresh within
// freshMonths (24), aging within agingMonths (60), stale before that.
function thresholds(it: SprintItem): { fresh: number; aging: number } {
  const s = rec(it['researchSettings'])
  const f = Number(s['freshMonths']), a = Number(s['agingMonths'])
  return { fresh: Number.isFinite(f) && f > 0 ? f : 24, aging: Number.isFinite(a) && a > 0 ? a : 60 }
}
const parsed = (v: unknown): Date | null => {
  if (!v) return null
  const d = new Date(String(v))
  return Number.isNaN(d.getTime()) ? null : d
}
const monthsBefore = (d: Date, n: number): Date => { const x = new Date(d.getTime()); x.setUTCMonth(x.getUTCMonth() - n); return x }
export function freshnessOf(date: unknown, now: Date, t: { fresh: number; aging: number }): 'fresh' | 'aging' | 'stale' | 'undated' {
  const d = parsed(date)
  if (!d) return 'undated'
  if (d >= monthsBefore(now, t.fresh)) return 'fresh'
  if (d >= monthsBefore(now, t.aging)) return 'aging'
  return 'stale'
}

export interface EvidenceRow { pillar: string; claim: string; kind: string; date: string; freshness: string; status: string; url: string; counted: boolean }

const KIND_LABEL: Record<string, string> = { web: 'Web source', llm: 'Model knowledge', user_discovery: 'Your discovery' }

/** Every evidence item behind the pillar scores, rejected ones included and labelled. */
export function evidenceRows(it: SprintItem, now: Date): EvidenceRow[] {
  const t = thresholds(it)
  const pillars = rec(rec(it.stage5)['pillars'])
  const rows: EvidenceRow[] = []
  for (const [pillar, p] of Object.entries(pillars)) {
    for (const raw of arr<Rec>(rec(p)['evidence'])) {
      const e = rec(raw)
      const source = str(e['source'])
      const claim = str(e['claim']) || str(e['text']) || str(e['title']) || str(e['snippet']) || plain(e)
      const date = str(e['publishedDate']) || str(e['date'])
      const external = source === 'web' || source === 'llm' || !!str(e['url'])
      const status = e['rejectedAt'] ? 'Rejected'
        : source === 'llm' || (source === 'web' && !e['confirmedAt']) ? 'Draft, not confirmed'
          : source === 'user_discovery' ? 'Yours' : 'Confirmed'
      const age = external ? freshnessOf(date, now, t) : null
      const override = str(e['evergreen'] ? 'evergreen' : '') || (e['override'] ? 'kept by you' : '')
      rows.push({
        pillar, claim,
        kind: source === 'user_discovery' ? `Your ${str(e['kind']) || 'note'}` : KIND_LABEL[source] ?? (source || 'Not recorded'),
        date: date ? dateOf(date) : 'Undated',
        freshness: age ? `${age[0]!.toUpperCase()}${age.slice(1)}${override ? `, ${override}` : ''}` : '—',
        status, url: str(e['url']), counted: !e['rejectedAt'],
      })
    }
  }
  return rows
}

/** "2019-03-01 to 2026-10-12 · 3 fresh, 1 aging, 0 stale", or "No dated sources". */
export function freshnessRange(it: SprintItem, now: Date): string {
  const t = thresholds(it)
  const dates: Date[] = []
  const n = { fresh: 0, aging: 0, stale: 0 }
  for (const p of Object.values(rec(rec(it.stage5)['pillars']))) {
    for (const raw of arr<Rec>(rec(p)['evidence'])) {
      const e = rec(raw)
      if (e['rejectedAt']) continue
      const d = parsed(e['publishedDate'] ?? e['date'])
      if (!d) continue
      dates.push(d)
      const f = freshnessOf(d.toISOString(), now, t)
      if (f !== 'undated') n[f]++
    }
  }
  if (!dates.length) return 'No dated sources'
  dates.sort((a, b) => a.getTime() - b.getTime())
  return `${dateOf(dates[0]!.toISOString())} to ${dateOf(dates.at(-1)!.toISOString())} · ${n.fresh} fresh, ${n.aging} aging, ${n.stale} stale`
}

function evidenceSection(it: SprintItem, now: Date): string {
  const rows = evidenceRows(it, now)
  const legacy = arr<unknown>(it['evidenceSummary'])
  const lede = rows.length
    ? `${rows.length} ${rows.length === 1 ? 'item' : 'items'} behind the pillar scores, with where each came from and how old it is. Drafts and rejected items are listed and labelled; only confirmed sources and your own discovery count. Dated sources: ${freshnessRange(it, now)}.`
    : ''
  const head = pageHead('00', 'Evidence and sources', lede)
  if (!rows.length && !legacy.length) return head + absent('Evidence comes from web research and from what you record in Decide.')
  const table = rows.length ? `<table class="grid compact"><thead><tr><th>Pillar</th><th>Claim</th><th>Type</th><th>Date</th><th>Freshness</th><th>Status</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.pillar)}</td><td>${rich(r.claim)}${r.url ? `<div class="src">${esc(r.url)}</div>` : ''}</td>
      <td class="who">${esc(r.kind)}</td><td class="id">${esc(r.date)}</td><td class="who">${esc(r.freshness)}</td>
      <td class="who"${r.counted ? '' : ' style="text-decoration:line-through"'}>${esc(r.status)}</td></tr>`).join('')}
  </tbody></table>` : ''
  return `${head}${table}${legacy.length ? `<h2>Evidence summary</h2><ul>${entryList(legacy)}</ul>` : ''}`
}

const DISPOSITION: Record<string, string> = { validated: 'Validated: go ahead', parked: 'Parked', dropped: 'Dropped' }

function decisionSection(it: SprintItem): string {
  const d = rec(it['disposition'])
  const hist = arr<Rec>(it['verdictHistory'])
  const head = pageHead('00', 'Decision and verdict history', 'What you decided after the verdict, and every time the verdict changed, with why.')
  const decision = str(d['value'])
    ? `<table class="kv"><tr><th>Decision</th><td>${esc(DISPOSITION[str(d['value'])] ?? d['value'])}</td></tr>
       <tr><th>Reason</th><td>${rich(str(d['reason']) || 'None given')}</td></tr>
       <tr><th>Decided</th><td>${esc(dateOf(d['decidedAt']))}</td></tr></table>`
    : absent('No decision is recorded yet: it is made in Decide, after the verdict.')
  const history = hist.length
    ? `<h2>Verdict history</h2><table class="grid compact"><thead><tr><th>Date</th><th>From</th><th>To</th><th>Why</th></tr></thead><tbody>
      ${hist.map((h) => `<tr><td class="id">${esc(dateOf(h['at']))}</td><td>${esc(str(h['from']) || '—')}</td><td>${esc(str(h['to']) || '—')}</td>
        <td>${rich([str(h['note']), str(h['cause']) && `(${str(h['cause'])})`].filter(Boolean).join(' ') || '—')}</td></tr>`).join('')}
    </tbody></table>`
    : '<p class="dim">The verdict has not changed since it was first given.</p>'
  return head + decision + history
}

/** The assumptions ledger (copilotAssumptions) and what you told Copilot (projectContext). */
export function assumptionsSection(it: SprintItem, title = 'Assumptions and context'): string {
  const ledger = arr<Rec>(it['copilotAssumptions']).map(rec)
  const ctx = Object.entries(rec(it['projectContext'])).filter(([, v]) => plain(v))
  const head = pageHead('00', title, 'What Copilot assumed or drafted for you, whether you have reviewed it, and the answers you gave so it would not ask again. An unreviewed assumption keeps the result provisional.')
  if (!ledger.length && !ctx.length) return head + '<p class="dim">Nothing was assumed for you, and no context was recorded.</p>'
  const table = ledger.length ? `<h2>Assumptions ledger</h2><table class="grid compact"><thead><tr><th>Assumption</th><th>Affects</th><th>Reviewed</th></tr></thead><tbody>
    ${ledger.map((a) => `<tr><td>${rich(str(a['text']) || plain(a))}</td><td class="who">${esc(str(a['affects']) || '—')}</td>
      <td class="who">${a['reviewedAt'] ? esc(`Yes, ${dateOf(a['reviewedAt'])}`) : '<strong>Not reviewed</strong>'}</td></tr>`).join('')}
  </tbody></table>` : ''
  const context = ctx.length ? `<h2>Context you gave</h2><table class="kv">${ctx.map(([k, v]) => `<tr><th>${esc(k.replace(/([a-z])([A-Z])/g, '$1 $2'))}</th><td>${rich(plain(v))}</td></tr>`).join('')}</table>` : ''
  return head + table + context
}

function interviewSection(it: SprintItem): string {
  const questions = str(it['followUpQuestions'])
  const answers = arr<Rec>(it['interviewAnswers']).map(rec).filter((a) => str(a['answer']))
  const head = pageHead('00', 'Interview guide and answers' + aiTag(it, ['followUpQuestions']), 'The follow-up questions to take into interviews, and what people said.')
  if (!questions && !answers.length) return head + absent('The interview guide is generated in Define.')
  return `${head}${questions ? `<div class="doc"><h2>Follow-up questions</h2><div class="doc-b">${markdownToHtml(questions)}</div></div>` : ''}
    ${answers.length ? `<h2>Answers from live interviews</h2>${answers.map((a, i) => `<div class="qa"><div class="qa-h"><span class="qa-n">${String(i + 1).padStart(2, '0')}</span></div>
      <p class="qa-q">${rich(str(a['question']) || 'Question')}</p><div class="qa-a"><p>${rich(str(a['answer']))}</p></div></div>`).join('')}` : '<p class="dim">No answers recorded yet.</p>'}`
}

const REVIEW_STATE: Record<string, string> = { pending: 'Waiting', skipped: 'Skipped', stale: 'Re-run recommended', approved: 'Approved', edited: 'Edited and approved', rejected: 'Rejected', dismissed: 'Dismissed' }

/** The review queue: what waits, what was decided, and the sign-off. Always printed: the label cannot be turned off. */
export function reviewSection(it: SprintItem): string {
  const items = arr<Rec>(it['reviewItems']).map(rec)
  const sign = rec(it['reviewSignoff'])
  const open = items.filter((r) => ['pending', 'skipped', 'stale'].includes(str(r['state'])))
  const lede = items.length
    ? `${open.length} of ${items.length} ${items.length === 1 ? 'item' : 'items'} still open${str(sign['at']) ? `; signed off by ${str(sign['by']) || 'you'} on ${dateOf(sign['at'])}` : ''}.`
    : 'Nothing has been through the review queue.'
  const head = pageHead('00', 'Review status', lede)
  if (!items.length) return head
  return `${head}<table class="grid compact"><thead><tr><th>Item</th><th>Kind</th><th>State</th><th>Decided</th></tr></thead><tbody>
    ${[...open, ...items.filter((r) => !open.includes(r))].map((r) => `<tr><td>${rich(str(r['title']) || str(r['what']) || plain(r['quote']) || 'Review item')}${str(r['what']) && str(r['title']) ? `<div class="sub">${rich(str(r['what']))}</div>` : ''}</td>
      <td class="who">${esc([str(r['group']), str(r['kind'])].filter(Boolean).join(', ') || '—')}</td>
      <td class="who">${open.includes(r) ? `<strong>${esc(REVIEW_STATE[str(r['state'])] ?? str(r['state']))}</strong>` : esc(REVIEW_STATE[str(r['state'])] ?? str(r['state']))}</td>
      <td class="id">${esc(dateOf(r['decidedAt']))}</td></tr>`).join('')}
  </tbody></table>`
}

export interface AttachmentInfo { name: string; ext?: string; size?: number; pages?: number | null; permission?: string; status?: string; uploadedAt?: string }

const kb = (n: unknown): string => (typeof n === 'number' ? (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`) : '—')

export function attachmentsSection(files: AttachmentInfo[] | undefined): string {
  const head = pageHead('Appendix A', 'Attached files', 'The files attached to this project. Their contents stay in PointZero and are not copied into this report.')
  if (!files) return head + '<p class="absent">The file list was not available when this report was made.</p>'
  if (!files.length) return head + '<p class="dim">No files are attached.</p>'
  return `${head}<table class="grid compact"><thead><tr><th>File</th><th>Type</th><th class="num">Size</th><th class="num">Pages</th><th>Use</th><th>Added</th></tr></thead><tbody>
    ${files.map((f) => `<tr><td>${esc(f.name)}</td><td class="who">${esc((f.ext ?? '').toUpperCase() || '—')}</td><td class="num">${esc(kb(f.size))}</td>
      <td class="num">${esc(f.pages ?? '—')}</td><td class="who">${esc(f.permission === 'read' ? 'PointZero may read it' : 'Stored only')}${f.status && f.status !== 'indexed' ? ` (${esc(f.status)})` : ''}</td>
      <td class="id">${esc(dateOf(f.uploadedAt))}</td></tr>`).join('')}
  </tbody></table>`
}

/** How the run went: status, errors per stage, prompts near the context limit, research runs, tools, the log. */
/** The project types of src/pointzero/core/questionnaire.js. */
const DEPTH_LABEL: Record<string, string> = { quick: 'Quick', standard: 'Standard', deep: 'Deep' }
const PROJECT_TYPE_LABEL: Record<string, string> = { idea: 'Evaluating an idea', client: 'Client discovery', mixed: 'Idea and users' }

export function runSection(it: SprintItem): string {
  const errors = Object.entries(rec(it['stageErrors'])).filter(([, v]) => plain(v))
  const warnings = Object.entries(rec(it['contextWarnings'])).filter(([, v]) => v)
  const runs = arr<Rec>(it['researchRuns']).map(rec)
  const tools = arr<unknown>(it['toolsUsed'])
  const logs = arr<unknown>(it['runLogs']).map(plain).filter(Boolean)
  const settings = rec(it['researchSettings'])
  const kv: Array<[string, string]> = [
    ['Status', str(it.status) || 'unknown'],
    ['Error', str(it['error']) || 'None'],
    ['Started', dateOf(it.createdAt)],
    ['Last change', dateOf(it.updatedAt)],
    ['Models', modelLine(it)],
    ['Web research', settings['enabled'] ? `On${str(settings['timeRange']) ? `, ${str(settings['timeRange'])}` : ''}` : 'Off'],
    ['Deep research', it['deepResearchEnabled'] ? 'On' : 'Off'],
    ['Started from', str(it['source']) || 'You'],
    ...(PROJECT_TYPE_LABEL[str(it['projectType'])] ? [['Looks like', PROJECT_TYPE_LABEL[str(it['projectType'])]!] as [string, string]] : []),
  ]
  const answers = Object.values(rec(it['intakeAnswers'])).map(rec).filter((a) => a['by'] !== 'skipped' && (str(a['label']) || str(a['value'])))
  const outputs = arr<unknown>(it['desiredOutputs']).map((o) => (typeof o === 'string' ? o : str(rec(o)['name']) || str(rec(o)['key']))).filter(Boolean)
  const plan = arr<unknown>(rec(it['pathPlan'])['steps']).map(rec)
  const num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
  const byNote = (by: unknown): string => (by === 'copilot' ? ' (assumed by Copilot)' : by === 'start' ? ' (from what you wrote)' : '')
  const startPart = `${answers.length ? `<h2>Answers at the start</h2><table class="kv">${answers.map((a) => `<tr><th>${esc(str(a['question']) || 'Answer')}</th><td>${esc((str(a['label']) || str(a['value'])) + byNote(a['by']))}</td></tr>`).join('')}</table>` : ''}
    ${outputs.length ? `<h2>Outputs chosen at the start</h2><ul>${outputs.map((o) => `<li>${esc(o)}</li>`).join('')}</ul>` : ''}
    ${plan.length ? `<h2>Your path${num(rec(it['pathPlan'])['version']) ? ` (version ${num(rec(it['pathPlan'])['version'])})` : ''}</h2><ol>${plan.map((p) => `<li>${esc(str(p['name']) || str(p['key']))} (${esc(DEPTH_LABEL[str(p['depth'])] ?? 'Standard')}${p['skip'] ? ', skipped for now' : ''}${p['autoAdded'] ? ', added for another output' : ''})</li>`).join('')}</ol>` : ''}`
  return `${pageHead('Appendix B', 'Run details', 'For whoever has to trust or repeat this: how the analysis ran and what went wrong, if anything.')}
    <table class="kv">${kv.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    ${startPart}
    ${errors.length ? `<h2>Stage errors</h2><table class="kv">${errors.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(plain(v))}</td></tr>`).join('')}</table>` : ''}
    ${warnings.length ? `<h2>Prompts near the model's context limit</h2><table class="kv">${warnings.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(plain(v))}</td></tr>`).join('')}</table>` : ''}
    ${runs.length ? `<h2>Research runs</h2><table class="grid compact"><thead><tr><th>Started</th><th>Status</th><th>Time range</th><th class="num">Queries</th><th>Message</th></tr></thead><tbody>
      ${runs.map((r) => `<tr><td class="id">${esc(dateOf(r['startedAt']))}</td><td>${esc(str(r['status']) || '—')}</td><td>${esc(str(r['timeRange']) || '—')}</td>
        <td class="num">${arr(r['queries']).length}</td><td class="who">${esc([str(r['message']), ...arr<string>(r['warnings']).map(plain)].filter(Boolean).join(' ') || '—')}</td></tr>`).join('')}
    </tbody></table>` : ''}
    ${tools.length ? `<h2>Tools used</h2><ul>${entryList(tools)}</ul>` : ''}
    ${logs.length ? `<h2>Run log</h2><ol class="doc-b">${logs.slice(-40).map((l) => `<li>${esc(l)}</li>`).join('')}</ol>${logs.length > 40 ? `<p class="dim">The last 40 of ${logs.length} lines.</p>` : ''}` : ''}`
}

export interface ReportExtras {
  /** The files attached to the project; undefined when the list could not be read. */
  attachments?: AttachmentInfo[]
  /** Content sections left out by choice (report panel, user 2026-12-03); record pages always print. */
  skip?: Set<string>
}

export function renderSprintHtml(it: SprintItem, generatedAt = new Date().toISOString().slice(0, 10), extras: ReportExtras = {}): string {
  const now = parsed(generatedAt) ?? new Date()
  // The content sections in their usual order; a saved path reorders them
  // (pathOrder.ts, CP-16). The record pages always close the report.
  const content: Array<[string, () => string]> = [
    ['recommendation', () => recommendation(it)], ['problem', () => framing(it)], ['discovery', () => discovery(it)], ['pains', () => painPoints(it)],
    ['preparation', () => preparation(it)], ['execution', () => execution(it)], ['scoring', () => scoring(it)], ['evidence', () => evidenceSection(it, now)], ['decision', () => decisionSection(it)],
    ['documents', () => curated(it)], ['interview', () => interviewSection(it)], ['solution', () => solution(it)], ['launch', () => launchKit(it)],
  ]
  const byKey = new Map(content)
  const sections = [
    ...pathOrder(it, content.map(([k]) => k)).filter((k) => !extras.skip?.has(k)).map((k) => byKey.get(k)!()),
    assumptionsSection(it), reviewSection(it), attachmentsSection(extras.attachments), runSection(it),
  ].filter(Boolean)
  return reportDocument(coverPage(it, generatedAt), sections)
}

/**
 * Sections numbered in the order they print (a section passes '00'), and a
 * contents page read from their headings. Appendices keep their letters.
 */
export function numberSections(sections: string[]): { html: string[]; toc: Array<{ n: string; title: string; id: string }> } {
  let i = 0
  const toc: Array<{ n: string; title: string; id: string }> = []
  const html = sections.map((s, k) => {
    const id = `sec-${k + 1}`
    const out = s.replace(/<div class="sec-n">(\d+)<\/div>/, () => `<div class="sec-n">${String(++i).padStart(2, '0')}</div>`)
    const m = out.match(/<div class="sec-n">([^<]*)<\/div><h1 class="page-title">([^<]*)<\/h1>/)
    if (m) toc.push({ n: m[1]!, title: m[2]!, id })
    return `<section id="${id}">${out}</section>`
  })
  return { html, toc }
}

export function reportDocument(cover: string, sections: string[], extraCss = ''): string {
  const font = fontFace()
  const { html, toc } = numberSections(sections)
  const contents = `<section class="toc"><div class="sec-head"><h1 class="page-title">Contents</h1></div>
    <p class="page-lede">Page numbers are in the footer of every page. A section the project has not reached yet says so: Not completed.</p>
    <ol class="toc-l">${toc.map((t) => `<li><a href="#${t.id}"><span class="toc-n">${esc(t.n)}</span><span>${t.title}</span></a></li>`).join('')}</ol></section>`

  return `<!doctype html><html><head><meta charset="utf-8"><style>
${font.css}
@page { size: 297mm 210mm; margin: 15mm 20mm 14mm; }
@page cover { margin: 0; }
* { box-sizing: border-box; }
/* PointZero type is never heavier than semibold (600). Elements a browser
   makes bold by default are capped here; specific rules below stay at 600. */
strong, b, th, h1, h2, h3, h4, h5, h6 { font-weight: 600; }
html, body { margin: 0; padding: 0; }
body { font-family: ${BODY_STACK}; color: ${INK}; font-size: 9.9pt; line-height: 1.62;
  background: #fff; }

.cover { page: cover; break-after: page; width: 297mm; height: 210mm;
  background: ${CANVAS}; background-image: ${COVER_GRADIENT}; color: ${TEXT_PRIMARY}; padding: 18mm 22mm;
  position: relative; overflow: hidden; }
.cover > * { position: relative; }
.brandline { display: flex; align-items: center; gap: 3.5mm; }
.brandline .name { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 13pt;
  letter-spacing: -.01em; color: #fff; }
.brandline .sub { font-size: 8pt; color: ${TEXT_TERTIARY}; margin-left: auto;
  letter-spacing: .16em; text-transform: uppercase; }
/* On the gradient every cover mark is white; the unreviewed label is outlined so it still stands out (RV-8). */
.kicker.flag { display: inline-block; color: #fff; border: 1px solid rgba(255,255,255,.7); padding: 1.6mm 3mm; margin: 0 0 5mm; }
.hr-dark { height: 1px; background: ${BORDER_DARK}; margin: 5mm 0 0; }
.kicker { font-size: 7.5pt; letter-spacing: .26em; text-transform: uppercase;
  color: ${TEXT_SECONDARY}; font-weight: 600; margin: 24mm 0 5mm; }
.cover h1 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 38pt;
  line-height: 1.04; letter-spacing: -.025em; margin: 0 0 6mm; color: #fff; max-width: 170mm; }
.standfirst { font-size: 10.5pt; line-height: 1.65; color: ${TEXT_SECONDARY};
  max-width: 155mm; margin: 0; }
.score-box { position: absolute; top: 50mm; right: 22mm; width: 62mm;
  border: 1px solid ${BORDER_DARK}; background: rgba(255,255,255,.04); padding: 6mm; }
.score-box .k { font-size: 7.1pt; letter-spacing: .2em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.score-box .v { font-family: ${HEADING_STACK}; font-variant-numeric: tabular-nums; font-weight: 600; font-size: 26pt;
  line-height: 1.1; margin-top: 2mm; color: #fff; letter-spacing: -.02em; }
.score-box .v.words { font-size: 17pt; }
/* The cover footer (user, 2026-12-02): a full-width band in the dark grey (#231F20). */
.cover .meta { position: absolute; left: 0; right: 0; bottom: 0; padding: 7mm 22mm 9mm;
  background: ${INK}; display: grid; grid-template-columns: repeat(4, 1fr); row-gap: 5mm; }
.cover .meta > div:nth-child(4n+1) { border-left: 0; padding-left: 0; }
.toc-l { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 12mm; max-width: 240mm; }
.toc-l li { break-inside: avoid; border-bottom: 1px solid ${BORDER_LIGHT}; }
.toc-l a { display: flex; gap: 4mm; padding: 2.6mm 0; color: ${INK}; text-decoration: none; font-size: 10.6pt; }
.toc-n { font-family: ${DATA_STACK}; font-weight: 600; color: ${INK_TERTIARY}; min-width: 22mm; }
.cover .meta > div { border-left: 1px solid ${BORDER_DARK}; padding: 0 4mm; }
.cover .meta > div:first-child { border-left: 0; padding-left: 0; }
.cover .meta .k { font-size: 7.1pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.cover .meta .v { font-size: 9.5pt; margin-top: 1.5mm; color: ${TEXT_PRIMARY};
  word-break: break-word; }

section { break-before: page; }
.sec-head { display: flex; align-items: baseline; gap: 4mm; break-after: avoid; }
.sec-n { font-family: ${DATA_STACK}; font-weight: 600; font-size: 11pt;
  color: ${INK_TERTIARY}; letter-spacing: .04em; }
h1.page-title { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 26pt;
  letter-spacing: -.025em; margin: 0 0 2mm; break-after: avoid; }
.ai-tag { font-size: 8.5pt; font-weight: 500; color: ${INK_SECONDARY}; border: .3mm solid ${INK_TERTIARY};
  border-radius: 1mm; padding: .4mm 1.6mm; white-space: nowrap; }
h2 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 13pt; margin: 8mm 0 3mm;
  break-after: avoid; }
.page-lede { font-size: 10.5pt; color: ${INK_SECONDARY}; max-width: 175mm; margin: 0 0 7mm;
  break-after: avoid; break-inside: avoid; }
.absent { font-size: 10pt; color: ${INK_TERTIARY}; border-left: 2px solid ${BORDER_LIGHT};
  padding-left: 4mm; max-width: 170mm; }

.rec { display: grid; grid-template-columns: 62mm 1fr; gap: 8mm; break-inside: avoid; }
.rec-badge { border: 1px solid; padding: 5mm; }
.rec-badge .k { font-size: 7.1pt; letter-spacing: .2em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; }
.rec-badge .v { font-family: ${HEADING_STACK}; font-variant-numeric: tabular-nums; font-weight: 600; font-size: 20pt;
  margin-top: 2mm; letter-spacing: -.02em; }
.rec-badge .s { font-size: 9pt; color: ${INK_SECONDARY}; margin-top: 2mm; }
.rec-body p { margin: 0 0 4mm; font-size: 10.6pt; line-height: 1.7; }
.callout { display: flex; gap: 3mm; background: ${WASH}; padding: 4mm; border-radius: 3px; }
.callout-k, .note-k { display: block; font-size: 7.1pt; letter-spacing: .18em;
  text-transform: uppercase; color: ${INK_TERTIARY}; font-weight: 600; margin-bottom: 1.5mm; }
.note { background: ${WASH}; padding: 4mm 5mm; margin: 5mm 0; break-inside: avoid; }
.note ul { margin: 0; padding-left: 4mm; }
.two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 6mm; }

table.kv, table.grid { border-collapse: collapse; width: 100%; font-size: 9.4pt; margin: 0 0 6mm; }
table.kv th { text-align: left; width: 32mm; vertical-align: top; padding: 2.4mm 4mm 2.4mm 0;
  color: ${INK_TERTIARY}; font-size: 7.6pt; letter-spacing: .14em; text-transform: uppercase;
  border-bottom: 1px solid ${BORDER_LIGHT}; font-weight: 600; }
table.kv td { padding: 2.4mm 0; border-bottom: 1px solid ${BORDER_LIGHT}; vertical-align: top; }
table.grid th { text-align: left; font-size: 7.6pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; border-bottom: 1px solid ${INK}; padding: 0 3mm 2mm 0; font-weight: 600; }
table.grid td { padding: 2.6mm 3mm 2.6mm 0; border-bottom: 1px solid ${BORDER_LIGHT};
  vertical-align: top; }
table.grid tr { break-inside: avoid; }
table.grid .num, table.grid th.num { text-align: right; padding-right: 3mm;
  font-variant-numeric: tabular-nums; }
table.grid .id { font-size: 8pt; color: ${INK_TERTIARY}; white-space: nowrap; }
table.grid .who { font-size: 8.4pt; color: ${INK_SECONDARY}; }
table.grid.compact td, table.grid.compact th { padding-top: 1.6mm; padding-bottom: 1.6mm; }
.sub { font-size: 8.8pt; color: ${INK_SECONDARY}; margin-top: 1mm; }
.dim { color: ${INK_TERTIARY}; }
.sev { font-weight: 600; text-transform: capitalize; }

.chips { display: flex; border-top: 1px solid ${BORDER_LIGHT};
  border-bottom: 1px solid ${BORDER_LIGHT}; margin: 0 0 6mm; }
.chip { flex: 1; padding: 3.4mm 0 3.4mm 3.5mm; border-left: 1px solid ${BORDER_LIGHT};
  display: flex; align-items: baseline; gap: 1.8mm; }
.chip:first-child { border-left: 0; padding-left: 0; }
.chip .dot { width: 2.1mm; height: 2.1mm; border-radius: 0; display: inline-block;
  align-self: center; }
.chip .n { font-family: ${DATA_STACK}; font-weight: 600; font-size: 14pt; }
.chip .l { font-size: 7.6pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; }

ol.steps { list-style: none; margin: 0; padding: 0; }
ol.steps li { display: grid; grid-template-columns: 12mm 1fr; gap: 3mm; padding: 3.5mm 0;
  border-bottom: 1px solid ${BORDER_LIGHT}; break-inside: avoid; }
.step-n { font-family: ${DATA_STACK}; font-weight: 600; font-size: 15pt;
  color: ${BORDER_LIGHT}; line-height: 1; }
.step-t { font-size: 10.4pt; line-height: 1.6; }
.step-c { display: flex; gap: 2mm; align-items: flex-start; margin-top: 2mm;
  font-size: 8.8pt; color: ${INK_TERTIARY}; }
.step-c.success { color: ${INK_SECONDARY}; }

.bars { margin: 0 0 7mm; }
.bar-row { display: grid; grid-template-columns: 52mm 1fr 18mm; gap: 4mm;
  align-items: center; padding: 2.2mm 0; break-inside: avoid; }
.bar-l { font-size: 9.6pt; }
.bar-w { display: block; font-size: 7.6pt; color: ${INK_TERTIARY}; }
.bar-t { height: 3.4mm; background: ${WASH}; }
.bar-f { height: 100%; }
.bar-v { font-family: ${HEADING_STACK}; font-variant-numeric: tabular-nums; font-weight: 600; font-size: 13pt; text-align: right; }
.bar-v span { font-size: 8pt; color: ${INK_TERTIARY}; }

.diagram { margin: 0 0 8mm; break-inside: avoid; }
.diagram figcaption { font-size: 8.4pt; color: ${INK_TERTIARY}; margin-top: 2.5mm;
  max-width: 170mm; }
.src { color: ${INK_TERTIARY}; font-size: 8.4pt; }
.doc { break-inside: auto; margin: 0 0 7mm; }
.doc h2 { border-bottom: 1px solid ${INK}; padding-bottom: 1.5mm; }
.doc-b { font-size: 9.6pt; }
.doc-b h1, .doc-b h2, .doc-b h3, .doc-b h4 { font-family: ${HEADING_STACK}; font-weight: 600;
  font-size: 10.6pt; margin: 5mm 0 2mm; break-after: avoid; }
.doc-b p { margin: 0 0 2.6mm; }
.doc-b ul, .doc-b ol { margin: 0 0 3mm; padding-left: 5mm; }
.doc-b li { margin: 0 0 1.2mm; }
.doc-b li > ul, .doc-b li > ol { margin: 1mm 0 1.5mm; }
.doc-b table { border-collapse: collapse; width: 100%; font-size: 8.8pt; margin: 0 0 4mm; }
.doc-b th { text-align: left; font-size: 7.4pt; letter-spacing: .12em; text-transform: uppercase;
  color: ${INK_TERTIARY}; border-bottom: 1px solid ${INK}; padding: 0 2.5mm 1.5mm 0; }
.doc-b td { padding: 1.8mm 2.5mm 1.8mm 0; border-bottom: 1px solid ${BORDER_LIGHT};
  vertical-align: top; }
.doc-b blockquote { margin: 0 0 3mm; padding-left: 4mm; border-left: 2px solid ${BORDER_LIGHT};
  color: ${INK_SECONDARY}; }
.doc-b pre { background: ${WASH}; padding: 3mm; font-size: 8.4pt; white-space: pre-wrap;
  overflow-wrap: anywhere; }
/* Code in Hanken Grotesk, never the browser's monospace (typeface correction §2):
   a chip inline, the block background above for a block. */
pre, code, kbd, samp { font-family: ${DATA_STACK}; }
.doc-b code { background: #F3F2F4; padding: 0 1mm; overflow-wrap: anywhere; }
.doc-b pre code { background: none; padding: 0; }
/* Question and answer. A question stays with the start of its answer, but the
   block as a whole is allowed to break: some answers run half a page, and
   refusing to split them would leave the page before mostly empty. */
.qa { border-top: 1px solid ${BORDER_LIGHT}; padding: 4.5mm 0; max-width: 205mm; }
.qa-h { display: flex; align-items: baseline; gap: 3mm; break-after: avoid; }
.qa-n { font-family: ${DATA_STACK}; font-weight: 600; font-size: 11.5pt;
  color: ${INK_TERTIARY}; }
.qa-k { font-size: 7.4pt; letter-spacing: .16em; text-transform: uppercase;
  color: ${ACCENT_ON_LIGHT}; font-weight: 600; }
.qa-q { font-size: 11pt; font-weight: 600; line-height: 1.5; margin: 1.5mm 0 3mm;
  max-width: 180mm; break-after: avoid; }
.qa-a { color: ${INK_SECONDARY}; }
.qa-a > *:last-child { margin-bottom: 0; }

.concept { border-top: 1px solid ${BORDER_LIGHT}; padding: 4mm 0; break-inside: avoid; }
.concept.lead { border-top: 2px solid ${INK}; }
.concept-h { display: flex; align-items: baseline; gap: 3mm; font-size: 11.5pt; }
.concept-n { font-family: ${DATA_STACK}; font-weight: 600; color: ${INK_TERTIARY}; }
.tag { font-size: 7.4pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${BRAND}; border: 1px solid ${BRAND}; padding: .6mm 2mm; margin-left: auto; }
.pitch { margin: 2mm 0 0; font-size: 10.2pt; color: ${INK_SECONDARY}; }
.mech { margin-top: 3mm; font-size: 9.6pt; }
.addresses { margin-top: 3mm; display: flex; flex-wrap: wrap; gap: 2mm; }
.pill { font-size: 8.2pt; background: ${WASH}; padding: 1.2mm 2.5mm; border-radius: 3px;
  color: ${INK_SECONDARY}; }
${extraCss}
</style></head><body>
${cover}
${contents}
${html.join('\n')}
</body></html>`
}

/**
 * The running header and footer.
 *
 * Same construction as the repository report's, because a reader with both on a
 * desk should not have to work out that they came from the same tool. The page
 * number matters more here than it looks: a sprint gets printed and passed
 * around, and a loose page with no idea which sprint it belongs to is a page
 * somebody attributes to the wrong idea.
 */
export function runningChrome(it: SprintItem, generatedAt: string): { header: string; footer: string } {
  const bar = `font-family:${BODY_STACK};width:100%;`
    + 'padding:0 20mm;box-sizing:border-box;display:flex;justify-content:space-between;'
  const caps = 'font-size:6.2pt;letter-spacing:.16em;text-transform:uppercase;color:#231F20;'
  const name = projectNameOf(it)
  // Chromium draws these apart from the page, without its @font-face rules, so
  // each carries the faces itself; otherwise it falls back to a system font
  // and embeds that too (typeface correction, 2026-12-02).
  const faces = `<style>${fontFace().css}</style>`

  return {
    header: `${faces}<div style="${bar}align-items:flex-end;height:11mm;">
      <span style="${caps}">${esc(name)} / PointZero innovation project</span>
      <span style="${caps}">Internal · a project's own output, not a measurement</span>
    </div>`,
    footer: `${faces}<div style="${bar}align-items:flex-start;height:9mm;font-size:6.6pt;color:#231F20;">
      <span>Prepared with PointZero · ${esc(generatedAt)}</span>
      <span>internal · page <span class="pageNumber"></span>
        of <span class="totalPages"></span></span>
    </div>`,
  }
}

/**
 * The sprint, as a PDF.
 *
 * `stamp` rather than the clock, so two exports of an unchanged sprint are the
 * same bytes — the property the repository report's tests pin, and the reason a
 * reader can tell a re-export from a re-run.
 */
export async function renderSprintPdf(
  it: SprintItem,
  o: { stamp?: Date } & ReportExtras = {},
): Promise<Buffer> {
  const stamp = o.stamp ?? new Date(str(it.updatedAt) || str(it.createdAt) || 0)
  const generatedAt = dateOf(stamp.toISOString())
  const html = renderSprintHtml(it, generatedAt, { attachments: o.attachments, skip: o.skip })
  const name = projectNameOf(it)

  return htmlToPdf(html, {
    stamp,
    title: `${name} — PointZero innovation project`,
    subject: 'Innovation project report — internal',
    running: {
      ...runningChrome(it, generatedAt),
      // Chromium draws the templates inside these margins and ignores the CSS
      // `@page` margin once `running` is set, so the numbers live here.
      margin: { top: '20mm', right: '20mm', bottom: '17mm', left: '20mm' },
    },
  })
}
