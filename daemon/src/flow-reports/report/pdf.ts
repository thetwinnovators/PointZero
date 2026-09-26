// daemon/src/flow-reports/report/pdf.ts
//
// The PDF, rendered from the Markdown rather than from the run.
//
// ── Why it converts a string instead of reading the model ────────────────────
//
// If this walked the run object it would be a second implementation of the
// report, and the two would disagree the first time one changed. Converting the
// exact Markdown that gets written to disk means the PDF cannot claim a
// different severity count from its own .md. The covers and dividers are drawn,
// so their figures come in through `meta` — built by the same caller in the
// same breath as the Markdown, with tests asserting the two agree.
//
// ── It wears FlowAgent's style guide ─────────────────────────────────────────
//
// The tokens in `../brand.ts` are transcribed from `src/index.css`, which is
// what the application renders from: the violet bolt, the magenta accent, the
// #05070f canvas. The typeface is the exception — the application's faces come
// from Google Fonts, which a renderer with no network cannot fetch, so this is
// set in Aptos falling back to Helvetica. See the note in `brand.ts`.
//
// ── Nothing is set bolder than semibold ──────────────────────────────────────
//
// 600 is the ceiling, headings included. Hierarchy is carried by size, colour
// and space instead. A document where the headings, the labels, the severity
// words and every `**emphasis**` in the prose are all at 700 has no emphasis
// left to give, and reads as shouting at 9.9pt.
//
// ── One dark page, and the rest print ────────────────────────────────────────
//
// The cover is the canvas colour, full bleed. Nothing else is. Ten reversed
// divider pages and a reversed prompt on every third page is a document nobody
// prints twice, and this one is meant to be handed around.
//
// ── Two columns, and what breaks out of them ─────────────────────────────────
//
// A 257mm measure at 10pt is about 120 characters, which is roughly twice what
// anybody reads comfortably. So the section bodies set in two columns. Tables,
// charts, diagrams, callout strips and prompts take `column-span: all` — each
// of them is a thing you look at rather than read, and each is unusable at half
// width.
//
// ── It must not go through `repaginate` ──────────────────────────────────────
//
// `htmlToPdf` runs a pass that finds `.sheet` elements taller than a page and
// shrinks them with `zoom` down to 72%. That is right for the Poschi reports,
// which are authored one sheet per page. This document FLOWS, so nothing below
// carries that class and the pass finds nothing.

import { createHash } from 'node:crypto'
import { markdownToHtml } from '../../integrations/poschi/security/securityPdf.js'
import { htmlToPdf } from '../../integrations/poschi/reports/htmlPdf.js'
import {
  flowAgentFontFace, boltMark,
  ACCENT, ACCENT_ON_LIGHT, TEAL_ON_LIGHT, BOLT_VIOLET, CANVAS,
  TEXT_PRIMARY, TEXT_SECONDARY, TEXT_TERTIARY,
  INK, INK_SECONDARY, INK_TERTIARY,
  BORDER_DARK, BORDER_LIGHT, WASH,
  HEADING_STACK, BODY_STACK, MONO_STACK,
  SEVERITY_COLOUR, accentFor,
} from '../brand.js'
import {
  overallGauge, severityDistribution, sectionRankingChart,
  findingsByAreaChart, severityByCategoryChart, scoreWord,
} from './charts.js'
import { renderFlowDiagram, flowDiagramCaption, type RepoMap } from './repoMap.js'
import { PRODUCT_HEADING } from './markdown.js'
import { icon } from './figures.js'
import type { Metric } from './metrics.js'
import { CATEGORY_LABEL, CATEGORY_SCOPE, type ReportCategory, type Severity } from '../types.js'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info',
}

export interface PdfSection {
  category: ReportCategory
  status: string
  score: number | null
  findings: number
  counts: Record<Severity, number>
  /** The figures worth setting large on the divider. May be empty. */
  metrics: Metric[]
  /** Why the section is empty or partial, when it is. */
  reason?: string | null
}

export interface PdfMeta {
  projectName: string
  repositoryDisplayName: string
  analysisMode: string
  generatedAt: string
  runStatus: string
  /** Printed as given — "Insufficient evidence" is a legitimate value and must
   *  not be turned into a number by this layer. */
  overallScore: string
  /** The number behind `overallScore`, for the gauge. Null when there is none. */
  overallScoreValue: number | null
  /** Drawn on the cover. Must come from the same run object that produced the
   *  Markdown, because the Markdown's own table is the authority. */
  severityCounts: Record<Severity, number>
  /** In report order. Drives the contents page and the divider pages. */
  sections: PdfSection[]
  /** Null when the scan produced nothing to map. */
  repoMap: RepoMap | null
}

export interface RenderedPdf {
  bytes: Buffer
  sha256: string
  /** Brand faces that were not on disk. The document still renders; it just
   *  renders in something else, and a caller that wants to say so can. */
  missingFonts: string[]
}

// ── Splitting the Markdown ───────────────────────────────────────────────────

/**
 * Cut the document at its `## ` headings.
 *
 * Fenced blocks are skipped rather than searched, so a prompt containing a line
 * that looks like a heading cannot cut the document in the wrong place. This is
 * what lets each section become its own two-column block with a full-page
 * divider in front of it — a single flowing element could not hold either.
 */
function splitByH2(markdown: string): Array<{ title: string; body: string }> {
  const lines = markdown.split('\n')
  const parts: Array<{ title: string; body: string }> = []
  let current: { title: string; body: string[] } | null = null
  let fenced = false

  for (const ln of lines) {
    if (/^```/.test(ln)) fenced = !fenced
    const h = !fenced && ln.match(/^##\s+(.*)$/)
    if (h) {
      if (current) parts.push({ title: current.title, body: current.body.join('\n') })
      current = { title: h[1]!.trim(), body: [] }
      continue
    }
    if (current) current.body.push(ln)
  }
  if (current) parts.push({ title: current.title, body: current.body.join('\n') })
  return parts
}

// ── Drawn pieces ─────────────────────────────────────────────────────────────

function severityChips(counts: Record<Severity, number>, dark: boolean): string {
  return `<div class="chips${dark ? ' on-dark' : ''}">` + SEVERITY_ORDER.map((s) => {
    const n = counts[s] ?? 0
    return `<div class="chip${n === 0 ? ' zero' : ''}">`
      + `<span class="dot" style="background:${dark ? SEVERITY_COLOUR[s].dark : SEVERITY_COLOUR[s].light}"></span>`
      + `<span class="n">${n}</span><span class="l">${SEVERITY_LABEL[s]}</span></div>`
  }).join('') + '</div>'
}

function statStrip(metrics: Metric[]): string {
  if (metrics.length === 0) return ''
  return `<div class="stats">${metrics.map((m) =>
    `<div class="stat"><div class="v">${esc(m.value)}</div>`
    + `<div class="l">${esc(m.label)}</div></div>`).join('')}</div>`
}

/** A section's title page. Light, so the document stays printable. What tells
 *  one section from another is the number, the icon and the name — not a
 *  colour; see the note on the duotone in `brand.ts`. */
function dividerPage(s: PdfSection, index: number, total: number): string {
  const label = CATEGORY_LABEL[s.category]
  const a = accentFor().light
  return `<div class="divider sec">
  <div class="d-num">${String(index).padStart(2, '0')}</div>
  <div class="d-head">
    <div class="d-icon">${icon(s.category, 9, a)}</div>
    <div>
      <div class="d-kicker">${total === 1 ? 'Single-domain report' : `Section ${index} of ${total}`}</div>
      <h2 class="d-title">${esc(label)}</h2>
    </div>
  </div>
  <div class="d-grid">
    <div class="d-gauge">
      ${overallGauge(s.score, 52)}
      <div class="d-word">${esc(scoreWord(s.score))}</div>
    </div>
    <div class="d-detail">
      <div class="d-row"><span class="k">Status</span><span class="v">${esc(s.status)}</span></div>
      <div class="d-row"><span class="k">Findings</span><span class="v">${s.findings}</span></div>
      ${severityChips(s.counts, false)}
      ${s.reason ? `<p class="d-reason">${esc(s.reason)}</p>` : ''}
    </div>
  </div>
  ${scopeBlock(s.category)}
  ${statStrip(s.metrics)}
</div>`
}

/**
 * What the section examines, on the page that introduces it.
 *
 * The divider is where a reader forms an expectation of the section — a score,
 * a finding count and a severity row, and nothing saying what was looked at. So
 * two findings under "Security QA" read as "almost nothing wrong" rather than
 * as "seven things were checked, statically, in the source". The second half
 * matters more than the first, and is the half nobody writes down.
 */
function scopeBlock(category: ReportCategory): string {
  const scope = CATEGORY_SCOPE[category]
  if (!scope) return ''
  return `<div class="d-scope">
    <p><span class="s-k">Examines</span>${esc(scope.covers)}</p>
    <p><span class="s-k">Does not</span>${esc(scope.excludes)}</p>
  </div>`
}

// ── The document ─────────────────────────────────────────────────────────────

/**
 * The document, as HTML.
 *
 * Separated from the render so the layout can be opened in a browser and looked
 * at without producing a PDF. A stylesheet nobody has seen rendered is a
 * stylesheet nobody has checked — two defects shipped before this existed, and
 * neither failed a test.
 */
export function buildReportHtml(markdown: string, meta: PdfMeta): {
  html: string
  missingFonts: string[]
} {
  const font = flowAgentFontFace()
  const parts = splitByH2(markdown)
  const find = (title: string) => parts.find((p) => p.title === title)

  const sectionLabels = new Set(meta.sections.map((s) => CATEGORY_LABEL[s.category]))
  // ── The description belongs with the numbers ───────────────────────────────
  //
  // A reader who does not already know the project cannot judge a score about
  // it, so "at a glance" has to mean the whole picture: what the product is and
  // how it works end to end, then how it scored. Split across two pages the
  // description was something to page past on the way to the number.
  //
  // Named explicitly rather than left to the unclaimed bucket, which rendered it
  // after the appendix — last is the one place a description is no use at all.
  const product = find(PRODUCT_HEADING)
  const frontMatter = parts.filter((p) =>
    p.title === 'Executive Summary' || p.title === 'Report Coverage and Limitations')
  const appendix = find('Appendix')

  // Anything the split produced that is not front matter, not a known section
  // and not the appendix still gets printed. Silently dropping an unrecognised
  // heading is how a renderer loses a section nobody notices is missing.
  const unclaimed = parts.filter((p) =>
    p.title !== 'Contents' && p.title !== 'Appendix' && p.title !== PRODUCT_HEADING
    && !sectionLabels.has(p.title)
    && !frontMatter.includes(p))

  const contentsRows = meta.sections.map((s, i) => `<tr>
    <td class="n">${String(i + 1).padStart(2, '0')}</td>
    <td class="ic">${icon(s.category, 4.2, TEAL_ON_LIGHT)}</td>
    <td class="t">${esc(CATEGORY_LABEL[s.category])}</td>
    <td class="st">${esc(s.status)}</td>
    <td class="sc">${s.score === null ? 'no score' : s.score}</td>
    <td class="fd">${s.findings}</td>
  </tr>`).join('')

  const ranking = sectionRankingChart(meta.sections.map((s) => ({
    label: CATEGORY_LABEL[s.category], score: s.score, findings: s.findings,
  })))
  const byCategory = severityByCategoryChart(meta.sections.map((s) => ({
    label: CATEGORY_LABEL[s.category], counts: s.counts,
  })))
  // ── Sized to the column it sits in, not to the page ────────────────────────
  //
  // This chart is the second cell of a 60mm + 10mm gap + rest grid, so it has
  // 187mm of the 257mm content box. Rendered at the page width it reached
  // 325mm, and Chromium's print shrink-to-fit is DOCUMENT-WIDE: one element
  // past the printable width scaled every page in the file to 79%, including
  // the cover, which is how a full-bleed cover ended up with white margins on
  // two sides. Any chart placed inside a grid has to be told its real width.
  const EXEC_CHART_W = 187
  const distribution = severityDistribution(meta.severityCounts, EXEC_CHART_W)
  const flow = meta.repoMap ? renderFlowDiagram(meta.repoMap) : ''
  const byArea = meta.repoMap ? findingsByAreaChart(meta.repoMap.areas) : ''

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${font.css}
@page { size: 297mm 210mm; margin: 15mm 20mm 14mm; }
@page cover { margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${BODY_STACK}; color: ${INK}; font-size: 9.9pt; line-height: 1.62;
  background: #fff; }

/* ── Cover ───────────────────────────────────────────────────────────────── */
.cover { page: cover; break-after: page; width: 297mm; height: 210mm;
  background: ${CANVAS}; color: ${TEXT_PRIMARY}; padding: 18mm 22mm;
  position: relative; overflow: hidden; }
.cover::before { content: ''; position: absolute; top: -70mm; right: -50mm;
  width: 190mm; height: 190mm; border-radius: 50%;
  background: radial-gradient(circle, rgba(134,59,255,.30) 0%, rgba(134,59,255,0) 68%); }
.cover > * { position: relative; }
.brandline { display: flex; align-items: center; gap: 3.5mm; }
.brandline .name { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 13pt;
  letter-spacing: -.01em; color: #fff; }
.brandline .sub { font-size: 8pt; color: ${TEXT_TERTIARY}; margin-left: auto;
  letter-spacing: .16em; text-transform: uppercase; }
.hr-dark { height: 1px; background: ${BORDER_DARK}; margin: 5mm 0 0; }
.kicker { font-size: 7.5pt; letter-spacing: .26em; text-transform: uppercase;
  color: ${TEXT_SECONDARY}; font-weight: 600; margin: 24mm 0 5mm; }
.cover h1 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 38pt;
  line-height: 1.04; letter-spacing: -.025em; margin: 0 0 6mm; color: #fff; max-width: 190mm; }
.standfirst { font-size: 10.5pt; line-height: 1.65; color: ${TEXT_SECONDARY};
  max-width: 165mm; margin: 0; }
.score-box { position: absolute; top: 50mm; right: 22mm; width: 62mm;
  border: 1px solid ${BORDER_DARK}; background: rgba(255,255,255,.04); padding: 6mm; }
.score-box .k { font-size: 7.1pt; letter-spacing: .2em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.score-box .v { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 26pt;
  line-height: 1.1; margin-top: 2mm; color: #fff; letter-spacing: -.02em; }
.score-box .v.words { font-size: 13pt; line-height: 1.25; }
.cover .chips { position: absolute; left: 22mm; right: 22mm; bottom: 44mm; }
.cover .meta { position: absolute; left: 22mm; right: 22mm; bottom: 16mm;
  display: grid; grid-template-columns: repeat(4, 1fr); }
.cover .meta > div { border-left: 1px solid ${BORDER_DARK}; padding: 0 4mm; }
.cover .meta > div:first-child { border-left: 0; padding-left: 0; }
.cover .meta .k { font-size: 7.1pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.cover .meta .v { font-size: 9.5pt; margin-top: 1.5mm; color: ${TEXT_PRIMARY};
  word-break: break-word; }

/* ── Severity chips, both polarities ─────────────────────────────────────── */
.chips { display: flex; border-top: 1px solid ${BORDER_LIGHT};
  border-bottom: 1px solid ${BORDER_LIGHT}; margin: 4mm 0; }
.chips.on-dark { border-color: ${BORDER_DARK}; }
.chip { flex: 1; padding: 3.4mm 0 3.4mm 3.5mm; border-left: 1px solid ${BORDER_LIGHT};
  display: flex; align-items: baseline; gap: 1.8mm; }
.chips.on-dark .chip { border-left-color: ${BORDER_DARK}; }
.chip:first-child { border-left: 0; padding-left: 0; }
.chip .dot { width: 2.1mm; height: 2.1mm; border-radius: 50%; display: inline-block;
  align-self: center; }
.chip .n { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 14pt; color: ${INK}; }
.chips.on-dark .chip .n { color: #fff; }
.chip .l { font-size: 7.6pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; }
/* A zero is still printed. Dropping the row would let a reader read "absent"
   as "none found" — the distinction this whole report exists to keep. */
.chip.zero .n { color: ${INK_TERTIARY}; opacity: .55; }

/* ── Contents ────────────────────────────────────────────────────────────── */
.page-break { break-after: page; }
/* A page title and its standfirst travel with what follows. Without this the
   codebase page put its heading and two lines of lede at the foot of the
   previous page and the diagram alone on the next. */
h1.page-title { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 26pt;
  letter-spacing: -.025em; margin: 0 0 2mm; break-after: avoid; }
.page-lede { font-size: 10.5pt; color: ${INK_SECONDARY}; max-width: 170mm; margin: 0 0 8mm;
  break-after: avoid; break-inside: avoid; }
table.toc { border-collapse: collapse; width: 100%; font-size: 10pt; }
table.toc td { padding: 2.6mm 2mm; border-bottom: 1px solid ${BORDER_LIGHT};
  vertical-align: middle; }
table.toc td.n { font-family: ${HEADING_STACK}; font-weight: 600; color: ${INK_TERTIARY};
  width: 12mm; font-size: 11pt; }
table.toc td.ic { width: 8mm; }
table.toc td.t { font-weight: 600; }
table.toc td.st { color: ${INK_SECONDARY}; width: 48mm; }
table.toc td.sc { text-align: right; width: 24mm; font-weight: 600;
  font-family: ${HEADING_STACK}; }
table.toc td.fd { text-align: right; width: 26mm; color: ${INK_SECONDARY}; }
table.toc thead th { font-size: 7.4pt; letter-spacing: .15em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; padding: 2mm; border-bottom: 1.2pt solid ${INK};
  text-align: left; }
table.toc thead th.r { text-align: right; }

/* ── Section divider ─────────────────────────────────────────────────────── */
.divider { break-before: page; break-after: page; position: relative; height: 178mm; }
.d-num { position: absolute; top: -6mm; right: 0; font-family: ${HEADING_STACK};
  font-weight: 600; font-size: 86pt; line-height: 1; color: ${WASH}; letter-spacing: -.04em; }
.d-head { display: flex; align-items: center; gap: 5mm; position: relative;
  padding-top: 14mm; }
.d-icon { width: 16mm; height: 16mm; border: 1px solid ${BORDER_LIGHT};
  display: flex; align-items: center; justify-content: center; flex: none; }
.d-kicker { font-size: 7.5pt; letter-spacing: .24em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; }
h2.d-title { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 30pt;
  letter-spacing: -.025em; margin: 1.5mm 0 0; border: 0; padding: 0; }
/* A fixed measure rather than 1fr. Stretched across the full 257mm the
   label-and-value rows put "Status" and "Completed" a hand's width apart, and
   a reader had to track across the page to pair them up. */
.d-grid { display: grid; grid-template-columns: 62mm 122mm; gap: 14mm; margin-top: 14mm;
  align-items: start; position: relative; justify-content: start; }
.d-gauge { text-align: center; }
.d-word { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 12pt;
  margin-top: -2mm; color: ${INK_SECONDARY}; }
.d-row { display: flex; justify-content: space-between; padding: 2.6mm 0;
  border-bottom: 1px solid ${BORDER_LIGHT}; }
.d-row .k { font-size: 8.1pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; }
.d-row .v { font-weight: 600; }
.d-reason { background: ${WASH}; border-left: 3pt solid ${TEAL_ON_LIGHT};
  padding: 3mm 4mm; margin: 4mm 0 0; color: ${INK_SECONDARY}; }

/* What the section examines, and what it cannot see. */
.d-scope { margin-top: 5mm; padding-top: 3.5mm; border-top: 1px solid ${BORDER_LIGHT}; }
.d-scope p { margin: 0 0 2.6mm; font-size: 8.2pt; line-height: 1.55;
  color: ${INK_SECONDARY}; }
.d-scope p:last-child { margin-bottom: 0; }
.s-k { display: block; font-size: 7pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; margin-bottom: 1mm; }

/* ── Callout figures ─────────────────────────────────────────────────────── */
.stats { display: flex; gap: 7mm; margin: 6mm 0; }
.stat { flex: 1; padding: 0; }

.stat .v { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 20pt;
  letter-spacing: -.02em; color: ${INK}; line-height: 1.05; }
.stat .l { font-size: 8.1pt; letter-spacing: .1em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; margin-top: 1mm; }
/* A figure, its title and its caption are one object. Without these the
   ranking chart broke to the next page and left "Section health, worst first"
   alone at the foot of the previous one, under half a page of white. The
   headings get this from their element; a div has to be told. */
.fig { margin: 4mm 0 3mm; break-inside: avoid; }
.fig svg { display: block; max-width: 100%; }
.fig-empty { background: ${WASH}; padding: 4mm; color: ${INK_SECONDARY}; margin: 4mm 0;
  break-before: avoid; }
.fig-cap { font-size: 8.8pt; color: ${INK_TERTIARY}; margin: 0 0 6mm; max-width: 175mm;
  break-before: avoid; break-inside: avoid; }
.fig-title { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 10.5pt;
  margin: 7mm 0 1mm; break-after: avoid; break-inside: avoid; }

/* ── The flow ────────────────────────────────────────────────────────────── */
.body { column-count: 2; column-gap: 9mm; column-fill: auto; }
/* Things you look at rather than read. Half a chart is not half as useful.
   Headings are deliberately NOT on this list: a spanner splits the column flow
   into a balanced block on each side of it, so a full-width h3 every few lines
   turned the executive summary into a run of two-line fragments stretched
   across the page with the rest of the column empty. */
.body table, .body pre, .body .fig, .body .stats, .body .fig-cap,
.body .fig-title { column-span: all; }

h2 { font-family: ${HEADING_STACK}; font-size: 17pt; font-weight: 600;
  letter-spacing: -.02em; margin: 0 0 3mm; padding-bottom: 2.5mm;
  border-bottom: 1px solid ${BORDER_LIGHT}; break-after: avoid; }
h3 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 12pt; margin: 6mm 0 2mm;
  letter-spacing: -.01em; border-bottom: 1px solid ${BORDER_LIGHT}; padding-bottom: 1.5mm;
  break-after: avoid; }
h4 { font-family: ${HEADING_STACK}; font-weight: 600; font-size: 11pt; margin: 6mm 0 2mm;
  break-after: avoid; break-inside: avoid; }
/* The six parts of a finding. Set as labels rather than headings so the
   finding reads as one block with six named fields, which is what it is. */
h5 { font-size: 8.1pt; letter-spacing: .16em; text-transform: uppercase; font-weight: 600;
  color: ${INK}; margin: 4.5mm 0 1.5mm; padding-bottom: 1mm;
  border-bottom: 1px solid ${BORDER_LIGHT}; break-after: avoid; }
p { margin: 0 0 2.6mm; }
strong { font-weight: 600; }
em { font-style: normal; color: ${INK_SECONDARY}; }

blockquote { margin: 0 0 3.5mm; padding: 2.6mm 4mm; background: ${WASH};
  border-left: 2.5pt solid ${TEAL_ON_LIGHT}; color: ${INK_SECONDARY};
  break-inside: avoid; font-size: 9.4pt; }
blockquote p:last-child { margin-bottom: 0; }

code { font-family: ${MONO_STACK}; font-size: 8.8pt; background: ${WASH};
  padding: .3mm 1.2mm; color: ${INK_SECONDARY}; word-break: break-all; }
hr { border: 0; border-top: 1px solid ${BORDER_LIGHT}; margin: 7mm 0; }
ul, ol { margin: 0 0 3mm; padding-left: 5.5mm; }
li { margin-bottom: 1.4mm; }

table { border-collapse: collapse; width: 100%; margin: 0 0 5mm; font-size: 9pt;
  break-inside: avoid; }
th { text-align: left; font-size: 7.4pt; letter-spacing: .15em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 600; padding: 2mm 2.5mm; border-bottom: 1.2pt solid ${INK}; }
td { padding: 2mm 2.5mm; border-bottom: 1px solid ${BORDER_LIGHT}; vertical-align: top; }
tr:nth-child(even) td { background: ${WASH}; }

/* A prompt is meant to be copied, so it is set apart and never split across a
   page — a prompt broken over a page boundary is one somebody pastes in half.
   Light grey rather than reversed: this document is meant to be printed, and a
   full-width black panel on every third page is what stops that happening. */
pre.prompt { background: ${WASH}; color: ${INK}; padding: 4mm 5mm;
  font-family: ${MONO_STACK}; font-size: 8.4pt; line-height: 1.5;
  white-space: pre-wrap; margin: 0 0 4mm; border-left: 3pt solid ${TEAL_ON_LIGHT};
  border-top: 1px solid ${BORDER_LIGHT}; border-right: 1px solid ${BORDER_LIGHT};
  border-bottom: 1px solid ${BORDER_LIGHT}; break-inside: avoid; }

/* ── Severity is a pill, not the colour of the words ─────────────────────────
   The heading stays in ink. Colour on the type of a heading carries a scale
   badly at 10pt and not at all in a photocopy, and it put a third meaning on
   colour in a document that already uses it for charts and marks.

   A pill carries it properly, the way the other reports in this repository
   badge a yes or a no: small, outlined, and with the word inside it, so the
   colour is a reinforcement of something already written rather than the only
   place the severity appears.

   Confidence never gets one. A reader who sees two colour scales cannot tell
   which one means "urgent", so confidence stays in plain words beside it. */
.sev-pill { display: inline-block; font-size: 7.4pt; font-weight: 600;
  letter-spacing: .08em; text-transform: uppercase; padding: .6mm 1.8mm;
  border: 0.5pt solid currentColor; border-radius: 1mm; margin-right: 2mm;
  vertical-align: baseline; }
${SEVERITY_ORDER.map((s) => `.sev-pill.sev-${s} { color: ${SEVERITY_COLOUR[s].light};
  background: color-mix(in srgb, ${SEVERITY_COLOUR[s].light} 8%, transparent); }`).join('\n')}

/* ── One accent, not ten ─────────────────────────────────────────────────────
   Each section used to carry its own hue from FlowAgent's node-type accents.
   Seven hues on a page, plus a five-colour severity scale, made a document
   about security findings look like a colour chart — and with that many colours
   in play none of them meant anything. Sections are told apart by their number,
   their icon and their name; the colour is free to mean something instead. */
.sec h5, .sec h3 { color: ${INK}; }
</style></head><body>

<div class="cover">
  <div class="brandline">
    ${boltMark(26, BOLT_VIOLET)}
    <div class="name">FlowAgent</div>
    <div class="sub">Personal Intelligence</div>
  </div>
  <div class="hr-dark"></div>

  <div class="kicker">Repository report</div>
  <h1>${esc(meta.projectName)}</h1>
  <p class="standfirst">A reading of one repository: what was found, where it was found, why it
    matters, and what to do about it. Produced by reading files &mdash; nothing was executed, no
    dependency was installed, and no request was made to any host.</p>

  <div class="score-box">
    <div class="k">Overall health</div>
    <div class="v${/^\d/.test(meta.overallScore) ? '' : ' words'}">${esc(meta.overallScore)}</div>
  </div>

  ${severityChips(meta.severityCounts, true)}

  <div class="meta">
    <div><div class="k">Repository</div><div class="v">${esc(meta.repositoryDisplayName)}</div></div>
    <div><div class="k">Generated</div><div class="v">${esc(meta.generatedAt)}</div></div>
    <div><div class="k">Analysis mode</div><div class="v">${esc(meta.analysisMode)}</div></div>
    <div><div class="k">Run status</div><div class="v">${esc(meta.runStatus)}</div></div>
  </div>
</div>

<div class="page-break">
  <h1 class="page-title">Contents</h1>
  <p class="page-lede">Ten sections, every one of them present whether or not it found anything.
    A section that could not be assessed says so here rather than being left out, because a
    missing section and a clean one look identical once a report is printed.</p>
  <table class="toc">
    <thead><tr><th></th><th></th><th>Section</th><th>Status</th>
      <th class="r">Score</th><th class="r">Findings</th></tr></thead>
    <tbody>${contentsRows}</tbody>
  </table>
</div>

<div class="page-break">
  <h1 class="page-title">The picture at a glance</h1>
  <p class="page-lede">What this product is, how it works end to end, and how it scored. The
    description is read from the code; every figure repeats a number stated in words elsewhere in
    the report, and is here because comparing fourteen sections is something a paragraph is bad at.</p>

  ${product ? `<div class="body">${markdownToHtml(product.body)}</div>
  <hr/>` : ''}

  <div class="exec-grid" style="display:grid;grid-template-columns:60mm 1fr;gap:10mm;
    align-items:start;margin-bottom:6mm;">
    <div style="text-align:center;">
      ${overallGauge(meta.overallScoreValue, 56)}
      <div class="d-word">${esc(scoreWord(meta.overallScoreValue))}</div>
    </div>
    <div>
      <div class="fig-title" style="margin-top:0;">How the findings break down by severity</div>
      ${distribution || '<div class="fig-empty">No findings were produced.</div>'}
    </div>
  </div>

  <div class="fig-title">Section health, worst first</div>
  ${ranking}
  <p class="fig-cap">A bar is a section&rsquo;s own score out of 100. Sections marked
    &ldquo;no score&rdquo; produced nothing to score &mdash; they are not zero, and they are left
    out of the overall number rather than counted as failures.</p>
</div>

<div class="page-break">
  <h1 class="page-title">Where this lives in the codebase</h1>
  <p class="page-lede">The areas the project is made of, how they feed each other, and which of
    them the findings landed in &mdash; so a developer can go to the right folder before reading
    a single finding.</p>
  ${flow || '<div class="fig-empty">No files were read, so there is no structure to draw.</div>'}
  <p class="fig-cap">${meta.repoMap ? esc(flowDiagramCaption(meta.repoMap)) : ''}</p>
  ${byArea ? `<div class="fig-title">Findings by area</div>${byArea}` : ''}
  ${byCategory ? `<div class="fig-title">What kind of finding, by section</div>${byCategory}
    <p class="fig-cap">A section scoring badly because of one critical finding and one scoring
      the same because of nine medium ones are different problems with different owners.</p>` : ''}
</div>

${frontMatter.map((p) => `<div class="page-break"><h2>${esc(p.title)}</h2>
  <div class="body">${markdownToHtml(p.body)}</div></div>`).join('\n')}

${meta.sections.map((s, i) => {
    const part = find(CATEGORY_LABEL[s.category])
    // The body carries the section's class so its field labels, rules and
    // finding numbers take the section's accent — the colour set on the
    // divider continues through the pages it introduces.
    return dividerPage(s, i + 1, meta.sections.length)
      + `\n<div class="body sec">${part ? decorate(markdownToHtml(part.body)) : ''}</div>`
  }).join('\n')}

${unclaimed.map((p) => `<div class="page-break"><h2>${esc(p.title)}</h2>
  <div class="body">${markdownToHtml(p.body)}</div></div>`).join('\n')}

${appendix ? `<div class="divider" style="height:auto;break-after:auto;padding-bottom:8mm;">
  <div class="d-head" style="padding-top:0;">
    <div><div class="d-kicker">Reference</div><h2 class="d-title">Appendix</h2></div>
  </div>
</div>
<div class="body">${markdownToHtml(appendix.body)}</div>` : ''}
</body></html>`

  return { html, missingFonts: font.missing }
}

/**
 * Render the report.
 *
 * `stamp` fixes the creation date so two renders of one run produce identical
 * bytes, which is what makes recording a hash against the artifact mean
 * anything.
 */
/**
 * The running header and footer, in the vocabulary the other reports use.
 *
 * ── Drawn by Chromium, not by the document ───────────────────────────────────
 *
 * The sheet-based reports put a header inside every sheet, which works because
 * a sheet is a page. This document flows, so there is no element that maps to
 * a page and nothing to attach a header to — `page.pdf`'s own running templates
 * are the only mechanism that repeats on a page boundary.
 *
 * They render in an isolated context with no access to the document's styles,
 * so every rule here is inline and the type is a system stack: the embedded
 * faces are not available to them, and asking for League Spartan would silently
 * give whatever the machine had.
 */
function runningChrome(meta: PdfMeta): { header: string; footer: string } {
  const bar = 'font-family:-apple-system,Segoe UI,Roboto,sans-serif;width:100%;'
    + 'padding:0 20mm;box-sizing:border-box;display:flex;justify-content:space-between;'
  const caps = `font-size:6.2pt;letter-spacing:.16em;text-transform:uppercase;color:#8b90a0;`

  return {
    header: `<div style="${bar}align-items:flex-end;height:11mm;">
      <span style="${caps}">${esc(meta.repositoryDisplayName)} / FlowAgent repository report</span>
      <span style="${caps}">Internal · derived from source · nothing executed</span>
    </div>`,
    footer: `<div style="${bar}align-items:flex-start;height:9mm;font-size:6.6pt;color:#8b90a0;">
      <span>Prepared by FlowAgent · ${esc(meta.generatedAt)}</span>
      <span>internal · derived from source · page <span class="pageNumber"></span>
        of <span class="totalPages"></span></span>
    </div>`,
  }
}

export async function renderReportPdf(
  markdown: string,
  meta: PdfMeta,
  o: { stamp: Date },
): Promise<RenderedPdf> {
  const { html, missingFonts } = buildReportHtml(markdown, meta)
  const chrome = runningChrome(meta)

  const bytes = await htmlToPdf(html, {
    stamp: o.stamp,
    title: `${meta.projectName} — FlowAgent Report`,
    subject: 'Repository analysis — internal',
    running: {
      ...chrome,
      // Chromium draws the templates INSIDE these margins, so the top and
      // bottom have to hold the chrome AND the space beneath it. Once this is
      // set the CSS `@page` margin no longer applies, which is why the numbers
      // live here rather than in the stylesheet.
      //
      // 18mm put the first line of body text about two millimetres under the
      // header rule, so a section heading and the running header read as one
      // collided block. The header band is 11mm; 23mm leaves a clear 12mm
      // beneath it.
      margin: { top: '23mm', right: '20mm', bottom: '16mm', left: '20mm' },
    },
  })

  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), missingFonts }
}

/**
 * Promote a finding's severity onto its heading, and turn the key-figures line
 * into a callout strip.
 *
 * Done on the HTML rather than in the Markdown, because the Markdown is the
 * artifact a person reads and must not carry presentation. The severity is
 * already written into the finding's first line; this only moves it up one
 * element, so the colour and the word can never say different things.
 */
function decorate(html: string): string {
  // The severity word that opens a finding's second line becomes a pill on that
  // line. The heading above it keeps its ink; the word is not removed, only
  // wrapped, so the severity is still readable as text if the colour is lost.
  let out = html.replace(
    /<h4>(.*?)<\/h4>\s*<p><strong>(Critical|High|Medium|Low|Informational)<\/strong>\s*·\s*/g,
    (_m, title: string, sev: string) => {
      const key = sev === 'Informational' ? 'info' : sev.toLowerCase()
      return `<h4>${title}</h4>\n<p><span class="sev-pill sev-${key}">${sev}</span>`
    })

  // "Key figures. 150 catch blocks · 96 files" becomes a strip of large
  // numbers. The line is left as prose when it does not parse, rather than
  // dropped — losing a number is worse than setting it small.
  out = out.replace(/<p><strong>Key figures\.<\/strong>\s*([^<]*)<\/p>/g, (m, body: string) => {
    const items = body.split('·').map((s) => s.trim()).filter(Boolean)
      .map((s) => {
        const hit = s.match(/^([\d,]+)\s+(.+)$/)
        return hit ? { value: hit[1]!, label: hit[2]! } : null
      })
      .filter((v): v is { value: string; label: string } => v !== null)
    if (items.length === 0) return m
    return statStrip(items)
  })

  return out
}
