// daemon/src/integrations/poschi/reports/pdf.ts
//
// The report as a document somebody receives.
//
// ── Rendered from the finished record, never from the inbound JSON ───────────
//
// The spec is explicit and the reason is worth stating: the inbound JSON is
// what Poschi measured, and the report record is what FlowAgent concluded after
// the Critic qualified it. Rendering the PDF from the former would produce a
// document carrying FlowAgent's letterhead and none of its review — the numbers
// without the caveats that decide what they mean.
//
// ── A missing section says so ────────────────────────────────────────────────
//
// Every section renders, always. One with nothing in it prints a line saying
// nothing was recorded, rather than disappearing. This is the whole honesty
// property of the document: a reader must be able to tell a report that HAS no
// Critic review from one whose review section was quietly dropped. Silently
// omitting a heading makes an unreviewed report look identical to a clean one,
// and this PDF is the artefact that leaves the building.
//
// ── The gate runs on the rendered text, not on the record ────────────────────
//
// checkPublicationPayload already guards the admin publication. This guards the
// PDF, over the actual strings about to be drawn — which is a different set,
// because the PDF flattens observations and recommendations into prose that no
// field-name check would see. A PDF is the artefact hardest to recall once
// sent: it is attached, downloaded, forwarded, and lives in somebody's Drive.
//
// ── WinAnsi ─────────────────────────────────────────────────────────────────
//
// pdf-lib's standard fonts encode WinAnsi (CP1252) and THROW on anything
// outside it. Report prose comes from people and models, and both produce
// arrows, bullets and box-drawing characters routinely. An unsanitised draw
// would not render badly — it would crash the export, at the last step, after
// the analysis and the review had already happened.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from './types.js'
import { buildHandoffs, handoffStrings, KIND_LABEL, type Handoff } from './handoff.js'
import { renderDecisionLines, decisionStrings, SECTION_TITLE } from '../decisions/render.js'
import { chartStrings } from '../charts/eligibility.js'
import { drawChart, provenanceLines } from './chartsPdf.js'
import { usabilityStrings } from '../charts/usability.js'
import { buildActionPlan, actionPlanStrings } from './actionPlan.js'
import { buildReportHtml } from './reportHtml.js'
import { htmlToPdf } from './htmlPdf.js'

// ── Page geometry ────────────────────────────────────────────────────────────

const PAGE = { width: 595.28, height: 841.89 }  // A4 portrait, points
const MARGIN = { top: 56, bottom: 64, left: 56, right: 56 }
const CONTENT_WIDTH = PAGE.width - MARGIN.left - MARGIN.right

const SIZE = { title: 18, heading: 12, body: 9.5, small: 8, footer: 7.5 }
const LEADING = { title: 22, heading: 16, body: 13, small: 11 }

const INK = {
  text: rgb(0.11, 0.13, 0.18),
  muted: rgb(0.42, 0.45, 0.52),
  rule: rgb(0.82, 0.84, 0.88),
  warn: rgb(0.65, 0.25, 0.12),
}

// ── Text safety ──────────────────────────────────────────────────────────────

/**
 * Characters that appear in real report prose and are not in CP1252.
 *
 * Mapped rather than dropped: an arrow carries meaning in "42% -> 61%", and
 * replacing it with nothing changes the sentence. Anything not listed and not
 * encodable becomes "?" — visible, so a gap in the mapping shows up in the
 * document instead of hiding.
 */
const SUBSTITUTIONS: Array<[RegExp, string]> = [
  [/[→➡➔]/g, '->'],
  [/[←]/g, '<-'],
  [/[↔]/g, '<->'],
  [/[•●▪·]/g, '-'],
  [/[─-╿]/g, '-'],
  [/[‘’‛]/g, "'"],
  [/[“”‟]/g, '"'],
  [/[–]/g, '-'],
  [/[—]/g, '--'],
  [/[…]/g, '...'],
  [/[   ]/g, ' '],
  [/[≤]/g, '<='],
  [/[≥]/g, '>='],
  [/[≠]/g, '!='],
  [/[×]/g, 'x'],
  [/[✓✔]/g, 'yes'],
  [/[✗✘⊘]/g, 'no'],
]

/** CP1252 is Latin-1 plus a block at 0x80-0x9F. Everything else has to go. */
function isWinAnsiEncodable(code: number): boolean {
  if (code >= 0x20 && code <= 0x7e) return true
  if (code >= 0xa0 && code <= 0xff) return true
  // The CP1252 upper block, as the characters rather than the byte values.
  return '€‚ƒ„…†‡ˆ‰Š‹ŒŽ'
    .includes(String.fromCharCode(code))
}

export function toWinAnsi(text: string): string {
  let s = String(text ?? '')
  for (const [re, to] of SUBSTITUTIONS) s = s.replace(re, to)
  return [...s].map((ch) => (isWinAnsiEncodable(ch.charCodeAt(0)) ? ch : '?')).join('')
}

// ── Layout ───────────────────────────────────────────────────────────────────

/**
 * Break text to a width. pdf-lib has no layout engine, so this measures with
 * the font itself rather than guessing at an average character width.
 *
 * `preserveIndent` keeps leading whitespace and re-applies it to every
 * continuation line. The handoff prompts are meant to be copied out and pasted,
 * and their numbered steps and nested bullets carry meaning in their
 * indentation — collapsing it would turn an instruction list into a paragraph.
 */
export function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  preserveIndent = false,
): string[] {
  const raw = toWinAnsi(text)
  const indent = preserveIndent ? (raw.match(/^ */)?.[0] ?? '') : ''
  const clean = raw.replace(/\s+/g, ' ').trim()
  if (!clean) return ['']
  if (indent) {
    const wrapped = wrapText(clean, font, size, maxWidth - font.widthOfTextAtSize(indent, size))
    return wrapped.map((l) => indent + l)
  }
  const lines: string[] = []
  let line = ''
  for (const word of clean.split(' ')) {
    const candidate = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    // A single word wider than the column — an id or a URL. Hard-break it
    // rather than letting it run off the page edge.
    if (font.widthOfTextAtSize(word, size) > maxWidth) {
      let chunk = ''
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth) { lines.push(chunk); chunk = ch }
        else chunk += ch
      }
      line = chunk
    } else {
      line = word
    }
  }
  if (line) lines.push(line)
  return lines
}

interface Fonts { regular: PDFFont; bold: PDFFont; italic: PDFFont; mono: PDFFont }

/** A cursor that adds pages when it runs out of room, so no caller has to
 *  track pagination. */
class Writer {
  page: PDFPage
  y: number
  readonly pages: PDFPage[] = []

  constructor(private readonly doc: PDFDocument, private readonly fonts: Fonts) {
    this.page = this.newPage()
    this.y = PAGE.height - MARGIN.top
  }

  private newPage(): PDFPage {
    const p = this.doc.addPage([PAGE.width, PAGE.height])
    this.pages.push(p)
    return p
  }

  /** Public because the chart renderer draws into this writer and has to be
   *  able to keep a plot and its table on one page. */
  ensure(space: number): void {
    if (this.y - space >= MARGIN.bottom) return
    this.page = this.newPage()
    this.y = PAGE.height - MARGIN.top
  }

  text(value: string, opts: {
    size?: number; leading?: number; font?: PDFFont; colour?: ReturnType<typeof rgb>
    indent?: number; gapAfter?: number; preserveIndent?: boolean
  } = {}): void {
    const size = opts.size ?? SIZE.body
    const leading = opts.leading ?? LEADING.body
    const font = opts.font ?? this.fonts.regular
    const indent = opts.indent ?? 0
    const lines = wrapText(value, font, size, CONTENT_WIDTH - indent, opts.preserveIndent)
    for (const line of lines) {
      this.ensure(leading)
      this.page.drawText(line, {
        x: MARGIN.left + indent,
        y: this.y - size,
        size,
        font,
        color: opts.colour ?? INK.text,
      })
      this.y -= leading
    }
    if (opts.gapAfter) this.y -= opts.gapAfter
  }

  heading(value: string): void {
    // Keep a heading with at least one line under it — a heading alone at the
    // foot of a page reads as a section with nothing in it.
    this.ensure(LEADING.heading + LEADING.body + 10)
    this.y -= 8
    this.text(value.toUpperCase(), { size: SIZE.heading, leading: LEADING.heading, font: this.fonts.bold })
    this.rule()
    this.y -= 4
  }

  rule(): void {
    this.ensure(6)
    this.page.drawLine({
      start: { x: MARGIN.left, y: this.y + 2 },
      end: { x: PAGE.width - MARGIN.right, y: this.y + 2 },
      thickness: 0.6,
      color: INK.rule,
    })
    this.y -= 6
  }

  bullets(items: string[], emptyNote: string): void {
    if (items.length === 0) {
      // The honesty rule: nothing recorded is a statement, not an absence.
      this.text(emptyNote, { font: this.fonts.italic, colour: INK.muted, gapAfter: 2 })
      return
    }
    for (const item of items) {
      this.text(`- ${item}`, { indent: 6, gapAfter: 2 })
    }
  }

  keyValue(key: string, value: string): void {
    this.ensure(LEADING.body)
    const keyText = toWinAnsi(`${key}  `)
    this.page.drawText(keyText, {
      x: MARGIN.left, y: this.y - SIZE.body, size: SIZE.body, font: this.fonts.bold, color: INK.muted,
    })
    const offset = this.fonts.bold.widthOfTextAtSize(keyText, SIZE.body)
    const lines = wrapText(value, this.fonts.regular, SIZE.body, CONTENT_WIDTH - offset)
    this.page.drawText(lines[0] ?? '', {
      x: MARGIN.left + offset, y: this.y - SIZE.body, size: SIZE.body, font: this.fonts.regular, color: INK.text,
    })
    this.y -= LEADING.body
    for (const line of lines.slice(1)) {
      this.ensure(LEADING.body)
      this.page.drawText(line, {
        x: MARGIN.left + offset, y: this.y - SIZE.body, size: SIZE.body, font: this.fonts.regular, color: INK.text,
      })
      this.y -= LEADING.body
    }
  }
}

// ── The refusal gate ─────────────────────────────────────────────────────────

export interface PdfRejection { path: string; detail: string }

export type PdfResult =
  | { ok: true; bytes: Buffer; sha256: string; pages: number }
  | { ok: false; rejections: PdfRejection[] }

/** Every string the document would contain, with where it came from. Built
 *  before anything is drawn, so a refusal costs nothing and a leak cannot be
 *  half-rendered. */
function renderableStrings(report: PoschiIntelligenceReport): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['title', report.title],
    ['executiveSummary', report.executiveSummary],
  ]
  report.observations.forEach((o, i) => {
    out.push([`observations[${i}].title`, o.title], [`observations[${i}].summary`, o.summary])
    if (o.metric) out.push([`observations[${i}].metric`, o.metric])
  })
  report.recommendations.forEach((r, i) => out.push([`recommendations[${i}].action`, r.action]))
  report.limitations.forEach((l, i) => out.push([`limitations[${i}]`, l]))
  report.possibleConfounders.forEach((c, i) => out.push([`possibleConfounders[${i}]`, c]))
  ;(report.affectedGroups ?? []).forEach((g, i) => out.push([`affectedGroups[${i}]`, g]))
  ;(report.evidenceSummary ?? []).forEach((e, i) => out.push([`evidenceSummary[${i}]`, e]))
  ;(report.dataQuality ?? []).forEach((d, i) => out.push([`dataQuality[${i}]`, d]))
  ;(report.criticReview?.checks ?? []).forEach((c, i) => {
    out.push([`criticReview.checks[${i}].detail`, c.detail])
  })
  if (report.criticReview?.nextBestTest) {
    out.push(['criticReview.nextBestTest', report.criticReview.nextBestTest])
  }
  // The handoff text is generated here and goes onto the page like everything
  // else, so it passes the same gate. A handoff that quoted an address would
  // otherwise be the one section that reached the document unchecked.
  out.push(...handoffStrings(buildHandoffs(report, { constraints: report.decisionConstraints ?? [] })))
  // The decision section and the owner's context both reach this document, so
  // both get scanned here as well as at load. A lever name in a PDF is the same
  // exposure however it arrived.
  out.push(...decisionStrings(report.decisions ?? []))
  out.push(...(report.decisionContextNote ?? [])
    .map((n, i) => [`decisionContextNote[${i}]`, n] as [string, string]))
  out.push(...(report.decisionConstraints ?? [])
    .map((c, i) => [`decisionConstraints[${i}]`, c] as [string, string]))
  // A chart is drawn from sender-supplied labels. Nothing else stops a segment
  // called "someone@example.com" reaching a document that gets emailed, so the
  // charts pass the gate every other section passes.
  out.push(...chartStrings(report.charts ?? []))
  // The funnel steps and the screen list arrive from the sender and are printed
  // verbatim, and a route is the field most likely to carry an identifier. The
  // plan is assembled from those same strings, so it is scanned as well —
  // derived text is not safe text.
  out.push(...usabilityStrings(report.usability ?? []))
  out.push(...actionPlanStrings(buildActionPlan(report)))
  return out
}

// ── Rendering ────────────────────────────────────────────────────────────────

const FRAMING_LABEL: Record<string, string> = {
  no_claim: 'Not supported by evidence',
  observation: 'Single observation, not a pattern',
  association: 'Observed association -- not shown to cause',
  likely_cause: 'Likely cause (controlled comparison)',
}

const CAUSAL_LABEL: Record<string, string> = {
  none: 'None',
  anecdotal: 'Anecdotal',
  correlational: 'Correlational',
  quasi_experimental: 'Quasi-experimental',
  controlled: 'Controlled',
}

function valueText(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return 'not stated'
  return typeof v === 'number' ? String(v) : v
}

const KIND_TONE: Record<string, ReturnType<typeof rgb>> = {
  not_ready: INK.warn,
  validation_experiment: rgb(0.55, 0.42, 0.05),
  implementation_planning: rgb(0.13, 0.35, 0.55),
  approved_implementation: rgb(0.08, 0.42, 0.28),
}

/**
 * One handoff, as a copy-ready block.
 *
 * The prompt is drawn line by line, preserving its own line breaks, because it
 * is meant to be copied out of the PDF and pasted somewhere. Reflowing it as
 * prose would destroy the numbered steps and the indentation the instructions
 * depend on.
 */
function writeHandoff(w: Writer, fonts: Fonts, h: Handoff, index: number): void {
  const tone = KIND_TONE[h.readiness.kind] ?? INK.text
  w.y -= 4
  w.text(`${index}. ${h.recommendation}`, { font: fonts.bold, gapAfter: 1 })
  w.text(KIND_LABEL[h.readiness.kind].toUpperCase(), {
    size: SIZE.small, leading: LEADING.small, font: fonts.bold, colour: tone, indent: 6,
  })
  w.text(h.readiness.reason, {
    size: SIZE.small, leading: LEADING.small, colour: INK.muted, indent: 6, gapAfter: 3,
  })

  // Monospaced, so the copied block looks like what it is: a prompt, not prose.
  for (const line of h.prompt.split('\n')) {
    if (!line.trim()) { w.y -= 4; continue }
    w.text(line, {
      size: 7.5,
      leading: 10,
      font: fonts.mono,
      colour: INK.text,
      indent: 6,
      preserveIndent: true,
    })
  }
  w.y -= 8
  w.rule()
}

/**
 * Render a finalised report to PDF bytes.
 *
 * Refuses rather than redacts, for the same reason the publication gate does:
 * a silently stripped PDF and the report that was reviewed are different
 * documents, and only one of them exists afterwards.
 */
export async function renderReportPdf(report: PoschiIntelligenceReport): Promise<PdfResult> {
  // Scope first. A document carrying the Poschi letterhead that came from
  // somewhere else is the one mistake no later check would catch.
  const rejections: PdfRejection[] = []
  if (report.domainScope !== POSCHI_SCOPE) {
    rejections.push({
      path: 'domainScope',
      detail: `report is scoped "${report.domainScope}", not "${POSCHI_SCOPE}"`,
    })
  }

  for (const [path, text] of renderableStrings(report)) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. A report PDF carries aggregates only, `
          + 'and a PDF is the artefact hardest to recall once it has been sent.',
      })
    }
  }
  if (rejections.length > 0) return { ok: false, rejections }

  // ── The document ──
  //
  // Composed as HTML and printed by Chromium. The guards above stay here
  // because they decide whether a document may exist at all; the layout decides
  // only what it looks like, and the two must not be able to drift into each
  // other.
  //
  // The stamp is the report's own `updatedAt`, never the clock. The approval
  // binds to a hash of these bytes, so a document that re-renders differently
  // every second could never be shown to be the one that was approved.
  const { html } = buildReportHtml(report)
  const bytes = await htmlToPdf(html, {
    stamp: new Date(Date.parse(report.updatedAt) || 0),
    title: report.title,
    subject: `Poschi intelligence, ${report.period.start} to ${report.period.end}`,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    pages: await pageCountOf(bytes),
  }
}

/** How many pages the finished file has. Read back from the bytes rather than
 *  counted while composing: the page count belongs to the artefact, and a
 *  number carried along from the layout could disagree with it after a break
 *  landed somewhere unexpected. */
async function pageCountOf(bytes: Buffer): Promise<number> {
  try { return (await PDFDocument.load(bytes)).getPageCount() } catch { return 0 }
}
