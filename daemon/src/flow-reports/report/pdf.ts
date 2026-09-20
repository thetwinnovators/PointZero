// daemon/src/flow-reports/report/pdf.ts
//
// The PDF, rendered from the Markdown rather than from the run.
//
// ── Why it converts a string instead of reading the model ────────────────────
//
// If this walked the run object it would be a second implementation of the
// report, and the two would disagree the first time one changed. Converting the
// exact Markdown that gets written to disk means the PDF cannot claim a
// different severity count from its own .md. The cover is the one exception —
// it is drawn — so its numbers come in through `meta`, built by the same caller
// in the same breath as the Markdown, and a test asserts the two agree.
//
// ── It wears FlowAgent's style guide ─────────────────────────────────────────
//
// Not an approximation of it. The tokens in `../brand.ts` are transcribed from
// `src/index.css`, which is what the application itself renders from: the
// violet bolt, the magenta accent, the #05070f canvas, Plus Jakarta Sans over
// Manrope. A report that looks like a generic document undersells the tool that
// produced it, and one that invents its own palette is a third brand nobody
// asked for.
//
// ── Dark cover, light body ───────────────────────────────────────────────────
//
// The application is dark and the cover matches it. The body is not: thirty
// pages of reversed 10pt type is unreadable on paper and punishing on screen,
// and a flowing dark section breaks across a page boundary leaving a white
// margin frame around it. So the canvas gets the cover, where it is a full
// bleed and cannot fragment, and the pages that carry the argument are set on
// white with the same accents.
//
// ── It must not go through `repaginate` ──────────────────────────────────────
//
// `htmlToPdf` runs a pass that finds `.sheet` elements taller than a page and
// shrinks them with `zoom` down to 72%. That is right for the Poschi reports,
// which are authored one sheet per page. This document FLOWS — its body is one
// element many pages tall — so a `.sheet` here would be scaled to 72% in its
// entirety and still overflow. Nothing below carries that class, which is why
// the pass finds nothing and the print engine paginates normally.

import { createHash } from 'node:crypto'
import { markdownToHtml } from '../../integrations/poschi/security/securityPdf.js'
import { htmlToPdf } from '../../integrations/poschi/reports/htmlPdf.js'
import {
  flowAgentFontFace, boltMark,
  ACCENT, ACCENT_ON_LIGHT, BOLT_VIOLET, CANVAS, DEEP,
  TEXT_PRIMARY, TEXT_SECONDARY, TEXT_TERTIARY,
  INK, INK_SECONDARY, INK_TERTIARY,
  BORDER_DARK, BORDER_LIGHT, WASH,
  HEADING_STACK, BODY_STACK, MONO_STACK,
  SEVERITY_COLOUR,
} from '../brand.js'
import { CATEGORY_LABEL, REPORT_CATEGORIES, type Severity } from '../types.js'

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low', info: 'Info',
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
  /** Drawn on the cover. Must come from the same run object that produced the
   *  Markdown, because the Markdown's own table is the authority. */
  severityCounts: Record<Severity, number>
}

export interface RenderedPdf {
  bytes: Buffer
  sha256: string
  /** Brand faces that were not on disk. The document still renders; it just
   *  renders in something else, and a caller that wants to say so can. */
  missingFonts: string[]
}

/**
 * The document, as HTML.
 *
 * Separated from the render so the layout can be opened in a browser and looked
 * at without producing a PDF. A stylesheet nobody has seen rendered is a
 * stylesheet nobody has checked.
 */
export function buildReportHtml(markdown: string, meta: PdfMeta): {
  html: string
  missingFonts: string[]
} {
  const font = flowAgentFontFace()

  // The cover repeats the title block, so the Markdown's own cover is dropped
  // rather than printed twice. Everything from the executive summary onward is
  // the document. Split on the heading rather than on a rule: a `---` can
  // appear inside a prompt, and a heading at column zero cannot.
  const body = fromHeading(markdown, '## Executive Summary')

  // Section headings carry their severity-free accent; findings inside them
  // take the ramp. Marking the ten section headings lets the body distinguish
  // a section from the sub-headings under it without inventing a heading level.
  //
  // Escaped, because that is the form they arrive in. "Error log & reports"
  // reaches the matcher as "Error log &amp; reports", and comparing against the
  // unescaped label silently matched nothing — every section heading rendered
  // as front matter and the difference was invisible until the page was looked
  // at.
  const sectionTitles = new Set(REPORT_CATEGORIES.map((c) => esc(CATEGORY_LABEL[c])))

  const chips = SEVERITY_ORDER
    .map((s) => {
      const n = meta.severityCounts[s] ?? 0
      return `<div class="chip${n === 0 ? ' zero' : ''}">`
        + `<span class="dot" style="background:${SEVERITY_COLOUR[s].dark}"></span>`
        + `<span class="n">${n}</span><span class="l">${SEVERITY_LABEL[s]}</span></div>`
    })
    .join('')

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
${font.css}
@page { size: 297mm 210mm; margin: 16mm 22mm 15mm; }
@page cover { margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: ${BODY_STACK}; color: ${INK}; font-size: 10pt; line-height: 1.62;
  background: #fff; }

/* ── Cover ─────────────────────────────────────────────────────────────────
   Full bleed, so it takes a page of its own with no margin box. It is fixed
   height and cannot flow, which is the only reason a dark panel is safe here. */
.cover { page: cover; break-after: page; width: 297mm; height: 210mm;
  background: ${CANVAS}; color: ${TEXT_PRIMARY}; padding: 18mm 22mm;
  position: relative; overflow: hidden; }
/* One wash of the brand violet, low enough not to tint the type. */
.cover::before { content: ''; position: absolute; top: -70mm; right: -50mm;
  width: 190mm; height: 190mm; border-radius: 50%;
  background: radial-gradient(circle, rgba(134,59,255,.30) 0%, rgba(134,59,255,0) 68%); }
.cover > * { position: relative; }
.brandline { display: flex; align-items: center; gap: 3.5mm; }
.brandline .name { font-family: ${HEADING_STACK}; font-weight: 800; font-size: 13pt;
  letter-spacing: -.01em; color: #fff; }
.brandline .sub { font-size: 8pt; color: ${TEXT_TERTIARY}; margin-left: auto;
  letter-spacing: .16em; text-transform: uppercase; }
.hr-dark { height: 1px; background: ${BORDER_DARK}; margin: 5mm 0 0; }

.kicker { font-size: 7.5pt; letter-spacing: .26em; text-transform: uppercase;
  color: ${ACCENT}; font-weight: 700; margin: 26mm 0 5mm; }
.cover h1 { font-family: ${HEADING_STACK}; font-weight: 800; font-size: 38pt;
  line-height: 1.04; letter-spacing: -.025em; margin: 0 0 6mm; color: #fff; max-width: 210mm; }
.standfirst { font-size: 11pt; line-height: 1.66; color: ${TEXT_SECONDARY};
  max-width: 175mm; margin: 0; }

.score { position: absolute; top: 52mm; right: 22mm; width: 62mm;
  border: 1px solid ${BORDER_DARK}; background: rgba(255,255,255,.04); padding: 7mm; }
.score .k { font-size: 6.5pt; letter-spacing: .2em; text-transform: uppercase;
  color: ${ACCENT}; font-weight: 700; }
.score .v { font-family: ${HEADING_STACK}; font-weight: 800; font-size: 26pt;
  line-height: 1.1; margin-top: 2mm; color: #fff; letter-spacing: -.02em; }
/* "Insufficient evidence" is a sentence, not a number, and must not be set at
   26pt as though it were one. */
.score .v.words { font-size: 13pt; line-height: 1.25; }

.chips { position: absolute; left: 22mm; right: 22mm; bottom: 44mm;
  display: flex; gap: 0; border-top: 1px solid ${BORDER_DARK};
  border-bottom: 1px solid ${BORDER_DARK}; }
.chip { flex: 1; padding: 4.5mm 0 4.5mm 4mm; border-left: 1px solid ${BORDER_DARK};
  display: flex; align-items: baseline; gap: 2mm; }
.chip:first-child { border-left: 0; padding-left: 0; }
.chip .dot { width: 2.2mm; height: 2.2mm; border-radius: 50%; display: inline-block;
  align-self: center; }
.chip .n { font-family: ${HEADING_STACK}; font-weight: 800; font-size: 16pt; color: #fff; }
.chip .l { font-size: 7.5pt; letter-spacing: .14em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; }
/* A zero is still printed. Dropping the row would let a reader read "absent"
   as "none found" — the distinction this whole report exists to keep. */
.chip.zero .n { color: ${TEXT_TERTIARY}; }

.meta { position: absolute; left: 22mm; right: 22mm; bottom: 16mm;
  display: grid; grid-template-columns: repeat(4, 1fr); }
.meta > div { border-left: 1px solid ${BORDER_DARK}; padding: 0 4mm; }
.meta > div:first-child { border-left: 0; padding-left: 0; }
.meta .k { font-size: 6.5pt; letter-spacing: .18em; text-transform: uppercase;
  color: ${TEXT_TERTIARY}; font-weight: 600; }
.meta .v { font-size: 9.5pt; margin-top: 1.5mm; color: ${TEXT_PRIMARY}; word-break: break-word; }

/* ── The document ──────────────────────────────────────────────────────────
   A measure, not the full 297mm. Ninety-odd characters is the top of what
   anybody reads comfortably, and a landscape page without this constraint is
   half again past it. */
.flow { max-width: 205mm; }

h2 { font-family: ${HEADING_STACK}; font-weight: 800; font-size: 18pt;
  letter-spacing: -.02em; margin: 11mm 0 3mm; padding-bottom: 2.5mm;
  border-bottom: 2px solid ${ACCENT_ON_LIGHT}; break-after: avoid; }
h2:first-child { margin-top: 0; }
/* A section of the ten, as opposed to the front matter. */
h2.section { border-bottom-color: ${INK}; }
h2.section::before { content: ''; display: block; width: 14mm; height: 2.5mm;
  background: ${ACCENT_ON_LIGHT}; margin-bottom: 3mm; }
h3 { font-family: ${HEADING_STACK}; font-weight: 700; font-size: 11.5pt; margin: 6mm 0 2mm;
  color: ${ACCENT_ON_LIGHT}; letter-spacing: -.01em; break-after: avoid; }
/* A finding heading must never be the last thing on a page. */
h4 { font-family: ${HEADING_STACK}; font-weight: 700; font-size: 10.5pt; margin: 6mm 0 1.5mm;
  break-after: avoid; break-inside: avoid; }
p { margin: 0 0 3mm; }
strong { font-weight: 700; }
em { font-style: normal; color: ${INK_SECONDARY}; }
a { color: ${ACCENT_ON_LIGHT}; }

blockquote { margin: 0 0 4mm; padding: 3mm 5mm; background: ${WASH};
  border-left: 3pt solid ${ACCENT_ON_LIGHT}; color: ${INK_SECONDARY}; break-inside: avoid; }
blockquote p:last-child { margin-bottom: 0; }

code { font-family: ${MONO_STACK}; font-size: 8.6pt; background: ${WASH};
  padding: .3mm 1.2mm; color: ${INK}; }
hr { border: 0; border-top: 1px solid ${BORDER_LIGHT}; margin: 9mm 0; }
ul, ol { margin: 0 0 3.5mm; padding-left: 6mm; }
li { margin-bottom: 1.4mm; }

table { border-collapse: collapse; width: 100%; margin: 0 0 5mm; font-size: 8.8pt;
  break-inside: avoid; }
th { text-align: left; font-size: 6.8pt; letter-spacing: .15em; text-transform: uppercase;
  color: ${INK_TERTIARY}; font-weight: 700; padding: 2mm 2.5mm; border-bottom: 1.2pt solid ${INK}; }
td { padding: 2mm 2.5mm; border-bottom: 1px solid ${BORDER_LIGHT}; vertical-align: top; }
tr:nth-child(even) td { background: ${WASH}; }

/* A prompt is meant to be copied, so it is set apart and never split across a
   page — a prompt broken over a page boundary is one somebody pastes in half. */
pre.prompt { background: ${DEEP}; color: ${TEXT_PRIMARY}; padding: 5mm 6mm;
  font-family: ${MONO_STACK}; font-size: 7.6pt; line-height: 1.55;
  white-space: pre-wrap; margin: 0 0 5mm; border-left: 3pt solid ${ACCENT};
  break-inside: avoid; }

/* Severity marks the finding heading. Confidence never gets a colour: it is
   set in words beside it, because a reader who sees two colour scales cannot
   tell which one means "urgent". */
${SEVERITY_ORDER.map((s) => `h4.sev-${s} { color: ${SEVERITY_COLOUR[s].light}; }
h4.sev-${s}::before { content: ''; display: inline-block; width: 2.4mm; height: 2.4mm;
  background: ${SEVERITY_COLOUR[s].light}; margin-right: 2.2mm; vertical-align: middle; }`).join('\n')}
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
  <p class="standfirst">A reading of one repository: what was found, why it matters, and what to
    do about it. Produced by reading files &mdash; nothing was executed, no dependency was
    installed, and no request was made to any host.</p>

  <div class="score">
    <div class="k">Overall health</div>
    <div class="v${/^\d/.test(meta.overallScore) ? '' : ' words'}">${esc(meta.overallScore)}</div>
  </div>

  <div class="chips">${chips}</div>

  <div class="meta">
    <div><div class="k">Repository</div><div class="v">${esc(meta.repositoryDisplayName)}</div></div>
    <div><div class="k">Generated</div><div class="v">${esc(meta.generatedAt)}</div></div>
    <div><div class="k">Analysis mode</div><div class="v">${esc(meta.analysisMode)}</div></div>
    <div><div class="k">Run status</div><div class="v">${esc(meta.runStatus)}</div></div>
  </div>
</div>

<main class="flow">${decorate(markdownToHtml(body), sectionTitles)}</main>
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
export async function renderReportPdf(
  markdown: string,
  meta: PdfMeta,
  o: { stamp: Date },
): Promise<RenderedPdf> {
  const { html, missingFonts } = buildReportHtml(markdown, meta)

  const bytes = await htmlToPdf(html, {
    stamp: o.stamp,
    title: `${meta.projectName} — FlowAgent Report`,
    subject: 'Repository analysis — internal',
  })

  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), missingFonts }
}

/**
 * Everything from a heading onward.
 *
 * Fenced blocks are skipped rather than searched, so a prompt that happens to
 * contain the heading text cannot cut the document in the wrong place. Falls
 * back to the whole string: losing the cover duplication is worse than losing
 * the report.
 */
function fromHeading(markdown: string, heading: string): string {
  const lines = markdown.split('\n')
  let fenced = false
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]!
    if (/^```/.test(ln)) { fenced = !fenced; continue }
    if (!fenced && ln.startsWith(heading)) return lines.slice(i).join('\n')
  }
  return markdown
}

/**
 * Add the two classes the stylesheet needs but the converter cannot know.
 *
 * Done on the HTML rather than in the Markdown, because the Markdown is the
 * artifact a person reads and must not carry presentation. The severity is
 * already written into the finding's first line; this only promotes it to the
 * heading above it, so the colour and the word always say the same thing.
 */
function decorate(html: string, sectionTitles: Set<string>): string {
  // A finding heading, then the severity line that follows it.
  let out = html.replace(
    /<h4>(.*?)<\/h4>\s*<p><strong>(Critical|High|Medium|Low|Informational)<\/strong>/g,
    (_m, title: string, sev: string) => {
      const key = sev === 'Informational' ? 'info' : sev.toLowerCase()
      return `<h4 class="sev-${key}">${title}</h4>\n<p><strong>${sev}</strong>`
    })

  out = out.replace(/<h2>(.*?)<\/h2>/g, (m, title: string) =>
    sectionTitles.has(title) ? `<h2 class="section">${title}</h2>` : m)

  return out
}
