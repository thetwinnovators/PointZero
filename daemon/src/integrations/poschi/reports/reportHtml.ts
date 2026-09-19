// daemon/src/integrations/poschi/reports/reportHtml.ts
//
// The report as a page, so it can be a document.
//
// ── Why HTML and not the PDF library ─────────────────────────────────────────
//
// The previous export placed every word by coordinate. That is workable for a
// memo and hopeless for a designed document: a three-column scorecard, a band
// pinned to the foot of every page, and a dark cover are all trivial in CSS and
// all hand-arithmetic in a drawing API. The first attempt at this format in
// pdf-lib silently dropped the charts and two content sections while I was
// moving boxes around, which is the honest argument against it — the layout was
// taking attention the content needed.
//
// Chromium renders this and prints it to PDF. The daemon already carries
// Playwright and the venture-flow print route was built on the same idea, so
// this is the path this codebase already chose.
//
// ── Escaping is not optional here ────────────────────────────────────────────
//
// Every string in this document came from an LLM or from an inbound report. An
// unescaped angle bracket in an executive summary would silently eat the rest
// of a section, and the reader would never know a sentence was missing. `esc`
// is applied at every interpolation without exception; the only raw HTML is
// what this file writes itself.
//
// ── The content contract survives the redesign ───────────────────────────────
//
// Every named section the old renderer carried is still here, including the
// ones that are empty — an empty section states its absence in words rather
// than vanishing, because a heading that disappears when it has nothing tells
// the reader nothing was missing. That rule is what the layout is in service
// of, not the other way round.

import type { PoschiIntelligenceReport } from './types.js'
import type { MetricDecision } from '../decisions/decide.js'
import {
  POSCHI_GREEN, POSCHI_GREEN_ON_DARK, COVER_INK, INK, SURFACE_DARK,
  BORDER_DARK, BORDER_LIGHT, MUTED, boltSvg, poschiFontFace,
  DISPLAY_STACK, BODY_STACK, RADIUS,
} from './brand.js'
import { chartSvg, CHART_CSS } from './chartSvg.js'
import { funnelSvg, surfaceSvg, deltaSvg, USABILITY_CSS, type DeltaPair } from './usabilitySvg.js'
import { buildActionPlan } from './actionPlan.js'
import { icon, type IconName } from './icons.js'
import { SECTION_TITLE } from '../decisions/render.js'
import { buildHandoffs, KIND_LABEL } from './handoff.js'
import type { ChartSpec } from '../charts/eligibility.js'

export const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

/**
 * The text of a rendered document, one element's worth at a time.
 *
 * The inverse of `esc`, and it lives here so a change to one is made next to
 * the other. It exists for the PII gate: every other string a report prints is
 * a field somebody remembered to add to a list, but a diagram is one string
 * assembled from a dozen of them, and the lists drifted.
 *
 * ── Why runs, and not one flattened string ───────────────────────────────────
 *
 * Because flattening invents people. The phone heuristic treats digit groups
 * separated by whitespace as a number somebody wrote down to be called, so a
 * metric strip reading 148 / 24,123 / 0 becomes "148 24,123 0" — nine digits
 * with punctuation — and the review refuses itself over a statistic. Each
 * element is therefore scanned as its own string, which is also how a reader
 * sees it: a number in one box is not adjacent to the number in the next.
 *
 * ── The three details that were wrong first ──────────────────────────────────
 *
 * `<style>` and `<script>` go entirely, content included. These documents embed
 * their fonts as base64, and base64 carries long digit runs between non-word
 * characters, which is the shape of a card number.
 *
 * Entities decode AFTER the tags are split out, or an escaped `&lt;script&gt;`
 * in somebody's source would become a tag and take the text after it away.
 *
 * And `&amp;` decodes LAST, because `esc` escapes `&` FIRST. Reversing in the
 * same order turns a literal `&lt;` that somebody typed into a `<`.
 */
export function htmlTextRuns(html: string): string[] {
  return String(html ?? '')
    .replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '<>')
    .split(/<[^>]*>/)
    .map((run) => run
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim())
    .filter((run) => run.length > 0)
}

/** Lines of monospaced prompt that fit under a section header on one sheet.
 *  210mm tall, less ~46mm of header and ~22mm of footer, over a 7pt line at
 *  1.45 leading. Rounded down: spare white space is free, a dropped line is not. */
const PROMPT_LINES_PER_PAGE = 30

// ── The record's height budget, in millimetres ──
//
// Counting "lines" got this wrong by a factor of nearly two, because the space
// BETWEEN items is most of the height when the items are short: 120 one-line
// limitations carry 120 paragraph margins. Working in mm keeps the estimate
// checkable against the CSS above rather than being a number that was tuned
// until it looked right.
//
// 210mm sheet, less 15mm and 13mm padding, less ~41mm of section header and
// ~12mm of footer, over two columns.
const COLUMN_MM = 129
const RECORD_BUDGET_MM = COLUMN_MM * 2
const LINE_MM = 5.5          // 9pt at 1.72 leading
const PARA_GAP_MM = 2.2      // .record .b p margin-bottom
const BLOCK_CHROME_MM = 12.5 // heading, its rule, and the block's own margin
/** Characters that fit on one line of an ~80mm column at 9pt. */
const CHARS_PER_LINE = 58

/** A drawn movement under a line. Its own height plus the gap it opens up. */
const VISUAL_MM = 13

const itemMm = (text: string, visual?: string | null) =>
  Math.max(1, Math.ceil(String(text ?? '').length / CHARS_PER_LINE)) * LINE_MM + PARA_GAP_MM
  + (visual ? VISUAL_MM : 0)

/** Pack blocks into sheets against a line budget, splitting a block that is
 *  taller than a sheet on its own. A split block keeps its heading, marked
 *  "(continued)", because a run of items under no heading says nothing about
 *  what they are. */
function packBlocks(blocks: Block[], budgetMm: number): Block[][] {
  const sheets: Block[][] = []
  let current: Block[] = []
  let used = 0
  const flush = () => { if (current.length) { sheets.push(current); current = []; used = 0 } }

  for (const b of blocks) {
    const costs = b.lines.length
      ? b.lines.map((l, i) => itemMm(l, b.visuals?.[i]))
      : [itemMm(b.empty)]
    let i = 0
    let part = 0
    while (i < costs.length) {
      let room = budgetMm - used - BLOCK_CHROME_MM
      if (room < LINE_MM && current.length) { flush(); room = budgetMm - BLOCK_CHROME_MM }

      let cost = 0
      let take = 0
      while (i + take < costs.length && cost + costs[i + take]! <= room) { cost += costs[i + take]!; take++ }
      // One item taller than a whole sheet still has to land somewhere; it
      // spills rather than disappearing, which is the trade the sheet's
      // min-height exists to make.
      if (take === 0) { take = 1; cost = costs[i]! }

      current.push({
        heading: part === 0 ? b.heading : `${b.heading} (continued)`,
        lines: b.lines.length ? b.lines.slice(i, i + take) : [],
        empty: b.empty,
        icon: b.icon,
        visuals: b.visuals?.slice(i, i + take),
      })
      used += cost + BLOCK_CHROME_MM
      i += take
      part++
      if (i < costs.length) flush()
    }
  }
  flush()
  return sheets.length ? sheets : [[]]
}

/** Split on line boundaries, never mid-line: a prompt is meant to be copied,
 *  and a line broken across a page break comes back broken. */
function chunkLines(text: string, perPage: number): string[] {
  const lines = String(text ?? '').split('\n')
  if (lines.length <= perPage) return [text]
  const out: string[] = []
  for (let i = 0; i < lines.length; i += perPage) out.push(lines.slice(i, i + perPage).join('\n'))
  return out
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function dateLabel(iso: string): string {
  const d = new Date(Date.parse(iso) || 0)
  if (!d.getTime()) return iso
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export const words = (s: string) => esc(String(s ?? '').replace(/_/g, ' '))

/** A metric id as a section name: underscores out, first letter up. Metric ids
 *  are lower_snake_case, and left alone they sat in the contents beside
 *  "Executive readout" looking like a different kind of thing. */
const titled = (s: string) => {
  const t = String(s ?? '').replace(/_/g, ' ').trim()
  return esc(t.charAt(0).toUpperCase() + t.slice(1))
}

/** Kept verbatim from the renderer this replaces. These phrases govern how
 *  every finding may be read, and paraphrasing them would change what the
 *  report claims — "observed association" and "likely cause" are different
 *  documents. */
const FRAMING_LABEL: Record<string, string> = {
  no_claim: 'Not supported by evidence',
  observation: 'Single observation, not a pattern',
  association: 'Observed association — not shown to cause',
  likely_cause: 'Likely cause (controlled comparison)',
}
const CAUSAL_LABEL: Record<string, string> = {
  none: 'None', anecdotal: 'Anecdotal', correlational: 'Correlational',
  quasi_experimental: 'Quasi-experimental', controlled: 'Controlled',
}
const CAUSAL_CAVEAT = 'Nobody intervened in the data behind this report, so every explanation that fits '
  + 'the same numbers is still open. Nothing here may be read as showing that one thing caused another.'

/**
 * The chart the eligibility layer approved for this metric, if any.
 *
 * Matched rather than generated: a renderer that decided for itself what to
 * draw would be a second opinion about the strongest claim in the document, and
 * only one of the two gets tested.
 */
function chartFor(report: PoschiIntelligenceReport, d: MetricDecision): string | null {
  const specs: ChartSpec[] = report.charts ?? []
  const spec = specs.find((c) => c.metric?.metricId === d.metric || c.chartId.includes(d.metric))
  return spec ? chartSvg(spec, { width: 470 }) : null
}

/**
 * The two figures to draw for a metric, with what they actually are.
 *
 * Taken from the chart spec first, because the chart layer is the only place
 * that knows whether a pair is two dates or two segments — and it carries the
 * real point labels, the unit and the directionality with it. The observation
 * is the fallback, and it is drawn with `overTime: null`: its two fields are
 * named "comparison" and "current" and that is not the same as knowing they are
 * two moments in time.
 */
function pairFor(report: PoschiIntelligenceReport, metric: string): DeltaPair | null {
  const spec = (report.charts ?? []).find(
    (c) => c.metric?.metricId === metric || c.chartId.includes(metric))
  const pts = spec?.points ?? []
  if (spec && pts.length >= 2) {
    const [a, b] = [pts[0]!, pts[1]!]
    return {
      aLabel: a.label, a: a.value, bLabel: b.label, b: b.value, n: b.n,
      overTime: spec.metric.comparisonDesign === 'same_population_over_time',
      isRate: spec.metric.unit === 'rate',
      direction: spec.metric.directionality,
    }
  }

  const o: any = (report.observations ?? []).find((x: any) => x.metric === metric)
  const cur = typeof o?.currentValue === 'number' && Number.isFinite(o.currentValue) ? o.currentValue : null
  const was = typeof o?.comparisonValue === 'number' && Number.isFinite(o.comparisonValue) ? o.comparisonValue : null
  if (cur === null || was === null) return null
  return {
    aLabel: 'comparison', a: was, bLabel: 'current', b: cur, n: o.sampleSize ?? null,
    overTime: null, isRate: Math.abs(cur) <= 1 && Math.abs(was) <= 1, direction: 'neutral',
  }
}

/** Stored decisions outlive the shape they were written against: a report
 *  filed before `measurementGaps` existed must still render, and an absent list
 *  means none were declared rather than a crash. */
const gapsOf = (d: MetricDecision): string[] => (Array.isArray(d?.measurementGaps) ? d.measurementGaps : [])
const expsOf = (d: MetricDecision) => (Array.isArray(d?.explanations) ? d.explanations : [])

function severityOf(r: any): { word: string; cls: string } | null {
  const p = String(r?.priority ?? r?.severity ?? '').toLowerCase()
  if (p.includes('high') || p.includes('critical')) return { word: 'HIGH', cls: 'sev-high' }
  if (p.includes('medium') || p.includes('moderate')) return { word: 'MEDIUM', cls: 'sev-med' }
  if (p.includes('low')) return { word: 'LOW', cls: 'sev-low' }
  return null
}

/** The first number-looking token in a sentence, for a scorecard tile. Null
 *  when there is none, and the tile then shows a dash rather than inventing a
 *  figure to fill the space. */
function firstNumber(s: string): string | null {
  const m = String(s ?? '').match(/-?\d[\d,]*\.?\d*\s?%?/)
  return m ? m[0].trim() : null
}

export const CSS = (fontFace: string) => `
${fontFace}
@page { size: A4 landscape; margin: 0; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; }

/* On screen the sheets sit on a grey ground with a gap between them, so you
   can see where one page ends and the next begins — the thing a continuous
   scroll of white hides completely, and the reason a layout looks fine in the
   browser and breaks in the PDF. In print the ground is irrelevant and the
   gaps must not exist, so both are confined to the screen media query. */
@media screen {
  body { background: #E8E9EB; padding: 10mm 0; }
  .sheet { margin: 0 auto 10mm; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
}
@media print {
  body { background: #fff; }
  .sheet { margin: 0; box-shadow: none; }
}

/* Poschi's own stack: Inter for everything, League Spartan for display.
   Square and flat throughout — their --radius token is literally 0 and their
   cards carry a 1px hairline, no radius and no shadow, and copying that is what
   makes this look like their product rather than like a template with their
   colour in it.

   No letter-spacing here, though Poschi track their wordmark wherever they draw
   it: tracking a heading makes the print engine emit one glyph per text run, so
   "PRODUCT INTELLIGENCE" comes out of a text layer as "P R O D U C T" and stops
   matching a search. The mark below can afford that and a section heading
   cannot. */
body { font-family: ${BODY_STACK}; color: ${INK}; font-size: 9.5pt; line-height: 1.7; }
h1, h2, .display { font-family: ${DISPLAY_STACK}; font-weight: 700; }
* { border-radius: ${RADIUS} !important; }

/* A fixed height with overflow hidden silently threw away anything that did
   not fit. A handoff prompt runs to several pages, so the section rendered,
   looked finished, and lost most of itself — the worst failure a report can
   have, because nothing on the page says content is missing.

   min-height keeps a short section a full page while letting a long one grow,
   and visible overflow lets the print engine paginate it instead of clipping. */
.sheet { width: 297mm; min-height: 210mm; padding: 15mm 17mm 13mm; position: relative;
  page-break-after: always; overflow: visible; background: #fff; }
.sheet:last-child { page-break-after: auto; }
/* A sheet that is expected to run long: its conclusion sits in the flow rather
   than pinned, because "the bottom" of a three-page block is not a place a
   reader looks. */
.sheet.flow { display: flow-root; }
.sheet.flow .band { position: static; margin-top: 8mm; }
.sheet.flow .foot { position: static; margin-top: 6mm; padding-top: 3mm;
  border-top: 1px solid ${BORDER_LIGHT}; }

/* ── Cover ── */
.cover { background: ${COVER_INK}; color: #fff; padding: 17mm; }
.cover .mark { font-family: ${DISPLAY_STACK}; font-weight: 700;
  letter-spacing: .12em; font-size: 13pt; color: ${POSCHI_GREEN_ON_DARK}; }
.cover .mark-rule { height: 1px; background: ${BORDER_DARK}; margin: 6mm 0 0; }
.cover .kicker { font-size: 7.5pt; letter-spacing: .24em; text-transform: uppercase;
  color: ${POSCHI_GREEN_ON_DARK}; margin: 30mm 0 5mm; font-weight: 600; }
.cover h1 { font-size: 42pt; line-height: 1.04; margin: 0 0 5mm; letter-spacing: -.01em; color: #fff; }
.cover .period { font-size: 11.5pt; color: rgba(255,255,255,.55); margin: 0 0 8mm; }
.cover .standfirst { font-size: 11pt; line-height: 1.75; color: rgba(255,255,255,.80); max-width: 168mm; }
.cover .meta { position: absolute; left: 17mm; right: 17mm; bottom: 25mm;
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; }
.cover .meta > div { border: 1px solid ${BORDER_DARK}; background: ${SURFACE_DARK};
  padding: 5mm 6mm; margin-right: -1px; }
.cover .meta .k { font-size: 6.5pt; letter-spacing: .18em; text-transform: uppercase;
  color: rgba(255,255,255,.45); font-weight: 600; }
.cover .meta .v { font-size: 10pt; margin-top: 2mm; color: #fff; }
.cover .byline { position: absolute; left: 17mm; right: 17mm; bottom: 11mm;
  display: flex; align-items: center; justify-content: space-between;
  font-size: 8pt; color: rgba(255,255,255,.45); }
.cover .byline .who { display: flex; align-items: center; gap: 2.5mm; }

/* ── Interior ── */
.head { display: flex; justify-content: space-between; font-size: 6.5pt;
  letter-spacing: .14em; text-transform: uppercase; color: ${MUTED}; font-weight: 600; }
.head-rule { height: 1px; background: ${BORDER_LIGHT}; margin: 3mm 0 8mm; }
.sec { font-size: 8pt; letter-spacing: .04em; text-transform: uppercase; font-weight: 700; color: ${INK}; }
.sec .n { color: ${POSCHI_GREEN}; margin-right: 2.5mm; }
h2 { font-size: 21pt; line-height: 1.16; margin: 5mm 0 2.5mm; letter-spacing: -.005em;
  max-width: 195mm; color: ${INK}; }
.deck { font-size: 10.5pt; color: ${MUTED}; margin: 0 0 9mm; max-width: 175mm; line-height: 1.6; }

/* Their card: 1px border, no radius, no shadow. */
.card { border: 1px solid ${BORDER_LIGHT}; background: #fff; padding: 5mm 6mm; }
.card.invert { background: ${INK}; color: #fff; border-color: ${INK}; }
.card.invert .k, .card.invert .n { color: rgba(255,255,255,.55); }
.card.invert .v { color: #fff; }

.band { position: absolute; left: 17mm; right: 17mm; bottom: 19mm;
  border: 1px solid ${BORDER_LIGHT}; border-left: 3pt solid ${POSCHI_GREEN};
  background: #FAFAFA; padding: 4mm 5mm; display: flex; gap: 5mm; align-items: flex-start; }
.band .k { display:flex; align-items:center; gap:1.6mm; font-size: 6.5pt; letter-spacing: 0; text-transform: uppercase;
  font-weight: 700; color: ${POSCHI_GREEN}; white-space: nowrap; padding-top: .8mm; }
.band .v { font-size: 9.5pt; color: ${INK}; line-height: 1.65; }

.foot { position: absolute; left: 17mm; right: 17mm; bottom: 8mm;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 6.5pt; color: ${MUTED}; }
.foot .who { display: flex; align-items: center; gap: 2mm; }

/* ── Blocks ── */
.tiles { display: grid; gap: 0; }
.tiles > .card { margin-right: -1px; }
.tile .k { font-size: 6.5pt; letter-spacing: .16em; text-transform: uppercase; color: ${MUTED}; font-weight: 600; }
.tile .v { font-family: ${DISPLAY_STACK}; font-size: 24pt; font-weight: 700;
  margin: 2.5mm 0 1mm; color: ${INK}; line-height: 1; }
.tile .n { font-size: 8pt; color: ${MUTED}; }

.finding { display: flex; gap: 4.5mm; margin-bottom: 7mm; }
.finding .num { font-family: ${DISPLAY_STACK}; color: ${POSCHI_GREEN}; font-weight: 700;
  font-size: 11pt; padding-top: .5mm; }
.finding h3 { font-family: ${DISPLAY_STACK}; margin: 0 0 1.5mm; font-size: 11.5pt; font-weight: 700; }
.finding p { margin: 0; font-size: 9.5pt; color: #2C313B; line-height: 1.7; max-width: 200mm; }
.sev { display:inline-flex; align-items:center; gap:1mm; font-size: 6.5pt; letter-spacing: 0; font-weight: 700; margin-left: 3mm;
  border: 1px solid currentColor; padding: .4mm 1.6mm; vertical-align: middle; }
.sev-high { color: #B8352E; } .sev-med { color: #B87A1F; } .sev-low { color: ${MUTED}; }

/* Two columns wherever the content is two things side by side rather than one
   list. A single 260mm-wide column on a landscape page gives a line length
   nobody can track back from. */
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 9mm; align-items: start; }
.two-wide { display: grid; grid-template-columns: 1.25fr 1fr; gap: 9mm; align-items: start; }
.blk .k { display:flex; align-items:center; gap:1.6mm; font-size: 7pt; letter-spacing: 0;
  text-transform: uppercase; color: ${POSCHI_GREEN}; font-weight: 700;
  margin-bottom: 3mm; padding-bottom: 1.5mm; border-bottom: 1px solid ${BORDER_LIGHT}; }
.blk.warn .k { color: #B8352E; }
.blk ul { margin: 0; padding-left: 4mm; }
.blk li { font-size: 9pt; color: #2C313B; margin-bottom: 3mm; line-height: 1.7; padding-left: 1mm; }
/* A count of what did not fit here, and where the rest of it is. Never a
   silent truncation: a list that stops at five looks complete. */
.blk li.more { font-size: 8pt; color: ${MUTED}; font-style: italic; }
.blk .none { font-size: 9pt; color: ${MUTED}; font-style: italic; line-height: 1.7; margin: 0; }

.rows .r { display: flex; gap: 4.5mm; margin-bottom: 6.5mm; }
.rows .when { display:flex; align-items:center; gap:1.4mm; font-size: 7pt; letter-spacing: .16em; font-weight: 700; color: ${POSCHI_GREEN};
  white-space: nowrap; padding-top: 1mm; min-width: 21mm; }
.rows h3 { font-family: ${DISPLAY_STACK}; margin: 0 0 1mm; font-size: 10.5pt; font-weight: 700; }
.rows p { margin: 0; font-size: 9.5pt; color: #2C313B; line-height: 1.7; max-width: 195mm; }
.rows .owner { font-size: 7.5pt; color: ${MUTED}; margin-top: 1mm; }

.record { column-count: 2; column-gap: 11mm; }
/* The whole block moves together or not at all. */
.record .rec-item { break-inside: avoid; page-break-inside: avoid; margin: 0 0 6.5mm; }
/* A rule under the heading, not just space: at this size a label and its body
   are the same grey mass otherwise, and the eye has nothing to catch. */
/* No tracking on a content heading. Chromium writes letter-spaced text as one
   positioned glyph at a time, and every PDF reader then extracts it with a
   space between the letters — so Ctrl-F for "LIMITATIONS" finds nothing, and a
   screen reader says it a letter at a time. Tracking stays on the wordmark,
   the kicker and the running head, which nobody searches for. */
.record .k { display: flex; align-items: center; gap: 1.6mm;
  font-size: 7pt; letter-spacing: 0; text-transform: uppercase;
  color: ${POSCHI_GREEN}; font-weight: 700; margin: 0 0 2mm; padding-bottom: 1.5mm;
  border-bottom: 1px solid ${BORDER_LIGHT}; }
.record .b { margin: 0; font-size: 9pt; color: #2C313B; line-height: 1.72; }
.record .b p { margin: 0 0 2.2mm; }
.record .b p:last-child { margin-bottom: 0; }
/* A qualification and a next step are not the same kind of sentence as the
   record around them, and at 9pt in two columns they read as one grey mass
   unless they are marked. The icon reinforces the word; it never replaces it,
   and the colour never carries the meaning on its own. */
.record .b p.flag { color: #B8352E; }
.record .b p.lede { color: ${POSCHI_GREEN}; }
.record .b svg { vertical-align: -1px; }

/* Contents. Two columns, because twenty-odd lines down one side of a landscape
   page is a column of white with a list in it. */
.toc { column-count: 2; column-gap: 14mm; margin-top: 2mm; }
.toc-r { display: flex; align-items: baseline; gap: 2mm; break-inside: avoid;
  padding: 1.6mm 0; border-bottom: 1px solid #EDEFF2; }
.toc-n { font-size: 7.5pt; font-weight: 700; color: ${POSCHI_GREEN}; min-width: 7mm; }
.toc-name { font-size: 9.5pt; color: #2C313B; }
.toc-dots { flex: 1; border-bottom: 1px dotted #CFD4DB; transform: translateY(-1px); }
.toc-p { font-size: 9pt; font-weight: 700; color: ${INK}; }

/* Priorities. The rank is a word in a box, never a colour on its own — this is
   the page most likely to be photocopied or read in greyscale. */
.rec-lede { margin: 0; font-size: 10.5pt; line-height: 1.75; color: ${INK}; }
.prios .prio { display: flex; gap: 5mm; margin-bottom: 7mm; break-inside: avoid; }
.prios .rank { display: inline-flex; align-items: center; gap: 1.2mm; font-size: 7pt; font-weight: 700;
  letter-spacing: 0; padding: 1mm 2mm; border: 1px solid currentColor; white-space: nowrap;
  height: fit-content; min-width: 13mm; justify-content: center; }
.rank-P0 { color: #B8352E; } .rank-P1 { color: #B87A1F; } .rank-P2 { color: ${MUTED}; }
.prios h3 { font-family: ${DISPLAY_STACK}; margin: 0 0 1.5mm; font-size: 11pt; font-weight: 700; }
.prios p { margin: 0 0 1.8mm; font-size: 9.5pt; line-height: 1.7; color: #2C313B; }
.prios .out { color: ${POSCHI_GREEN}; }
.prios .why { color: ${MUTED}; font-size: 9pt; }
.prios .owner { font-size: 7.5pt; color: ${MUTED}; display: flex; align-items: center; gap: 1.2mm; }

/* The thirty days. */
.phase .when { display: flex; align-items: center; gap: 1.4mm; font-size: 7pt; letter-spacing: .16em;
  font-weight: 700; color: ${POSCHI_GREEN}; margin-bottom: 2mm; }
.phase h3 { font-family: ${DISPLAY_STACK}; margin: 0 0 3mm; font-size: 12pt; font-weight: 700;
  padding-bottom: 2mm; border-bottom: 1px solid ${BORDER_LIGHT}; }
.phase ul { margin: 0 0 3mm; padding-left: 4mm; }
.phase li { font-size: 9pt; line-height: 1.7; color: #2C313B; margin-bottom: 2.5mm; }
.phase .deliv { margin: 0; font-size: 9pt; line-height: 1.7; color: ${POSCHI_GREEN}; }
.phase .none { font-size: 9pt; line-height: 1.7; color: ${MUTED}; font-style: italic; margin: 0 0 3mm; }

/* Measures. A target is a claim, so the basis for it sits under the metric it
   belongs to rather than in a footnote three inches away. */
.measures { width: 100%; border-collapse: collapse; }
.measures th { text-align: left; font-size: 7pt; letter-spacing: .12em; text-transform: uppercase;
  color: ${POSCHI_GREEN}; font-weight: 700; padding: 0 3mm 1.5mm 0; border-bottom: 1px solid ${BORDER_LIGHT}; }
.measures td { vertical-align: top; padding: 2.5mm 3mm 2.5mm 0; font-size: 9.5pt; color: #2C313B;
  border-bottom: 1px solid #EDEFF2; }
.measures .basis { display: block; font-size: 7.5pt; color: ${MUTED}; line-height: 1.5; margin-top: .8mm; }
.measures .nowrap { white-space: nowrap; font-weight: 700; }
.measures .tgt { color: ${POSCHI_GREEN}; }
.record .b.none { color: ${MUTED}; font-style: italic; }
/* A prompt is meant to be copied, so it is set as one: monospaced, boxed, and
   visibly not prose. */
.prompt { font-family: 'Courier New', monospace; font-size: 7pt; line-height: 1.45;
  white-space: pre-wrap; margin: 2.5mm 0 0; padding: 3mm; background: #FAFAFA;
  border: 1px solid ${BORDER_LIGHT}; color: #2C313B; }
${CHART_CSS}
${USABILITY_CSS}
`

interface Block {
  heading: string
  lines: string[]
  empty: string
  /** Beside the heading, never instead of it. */
  icon?: IconName
  /** Drawn under the line at the same index — a movement the sentence states in
   *  words. Aligned by position, so a split block carries each line's picture
   *  with it and a reader never meets a chart belonging to a different fact. */
  visuals?: Array<string | null>
}

export interface ReportHtmlResult { html: string; markAuthentic: boolean }

export function buildReportHtml(report: PoschiIntelligenceReport): ReportHtmlResult {
  const face = poschiFontFace()
  const decisions: MetricDecision[] = report.decisions ?? []
  const recs: any[] = report.recommendations ?? []
  const critic = report.criticReview

  const period = `${dateLabel(report.period.start)} – ${dateLabel(report.period.end)}`
  const handling = `${words(report.classification)} · ${words(report.privacyLevel)} · ${esc(report.id)} v${esc(report.version)}`
  const runHead = `POSCHI / ${esc(report.title)} · ${esc(period)}`

  let folio = 1
  const pages: string[] = []

  // ── Section numbers run in document order ──
  //
  // They were arithmetic against `decisions.length` at five separate sites, so
  // adding a section anywhere in the middle silently renumbered every one after
  // it — and the reader has no way to tell a renumbering from a missing
  // section. A counter cannot drift from the order the sheets are pushed in.
  let section = 0
  const secNo = () => String(++section).padStart(2, '0')

  const foot = (p: number) => `<div class="foot">
      <span class="who">${boltSvg(9)}<span>Prepared by FlowAgent</span></span>
      <span>${handling} · page ${p}</span>
    </div>`

  // ── What is in this document, and on which page ──
  //
  // Collected as the sheets are built rather than written by hand, so a section
  // that is added, renamed or dropped cannot leave the contents describing a
  // document that no longer exists. Every sheet that opens a new numbered
  // section adds a line; continuation sheets do not.
  const toc: Array<{ n: string; name: string; page: number }> = []

  const sheet = (
    o: { n: string; name: string; h2: string; deck?: string; body: string; flow?: boolean; band?: { k: string; v: string; i?: IconName } },
    page = ++folio,
  ) => {
    if (!toc.some((t) => t.n === o.n)) toc.push({ n: o.n, name: o.name, page })
    return `<section class="sheet${o.flow ? ' flow' : ''}">
      <div class="head"><span>${runHead}</span><span>${handling}</span></div>
      <div class="head-rule"></div>
      <div class="sec"><span class="n">${esc(o.n)}</span>/ ${esc(o.name)}</div>
      <h2>${esc(o.h2)}</h2>
      ${o.deck ? `<p class="deck">${esc(o.deck)}</p>` : ''}
      ${o.body}
      ${o.band ? `<div class="band"><span class="k">${icon(o.band.i ?? 'compass', 10)} ${esc(o.band.k)}</span>`
        + `<span class="v">${esc(o.band.v)}</span></div>` : ''}
      ${foot(page)}
    </section>`
  }

  // ── Cover ──
  pages.push(`<section class="sheet cover">
    <div class="mark">POSCHI</div><div class="mark-rule"></div>
    <div class="kicker">Weekly intelligence</div>
    <h1>${esc(report.title)}</h1>
    <div class="period">${esc(period)}</div>
    <p class="standfirst">${esc(report.executiveSummary || 'No executive summary was recorded for this version.')}</p>
    <div class="meta">
      <div><div class="k">Reporting window</div><div class="v">${esc(period)}</div></div>
      <div><div class="k">Data status</div><div class="v">${words(report.privacyLevel)} · ${words(report.classification)}</div></div>
      <div><div class="k">Claim strength</div><div class="v">${
        critic ? esc(CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence) : 'Not reviewed'
      }</div></div>
    </div>
    <div class="byline">
      <span class="who">${boltSvg(11, '#A98BFF')}<span>Prepared by FlowAgent</span></span>
      <span>Prepared ${esc(dateLabel(report.updatedAt))} · ${handling} · page 1</span>
    </div>
  </section>`)

  // ── Contents ──
  //
  // Its slot and its page number are reserved here so the folio it prints is
  // the one it sits on; the lines themselves are written at the end, when every
  // section has been built. An executive told "I don't see the recommendations"
  // in a twenty-six page document is describing a navigation failure, and a
  // hand-maintained list would have been the next thing to go stale.
  const tocIndex = pages.length
  const tocPage = ++folio
  pages.push('')

  // ── 01 Executive readout ──
  pages.push(sheet({
    n: secNo(), name: 'Executive readout',
    h2: recs.length
      ? `${recs.length} signal${recs.length === 1 ? '' : 's'} need${recs.length === 1 ? 's' : ''} action.`
      : 'No action is recommended this period.',
    deck: 'The priority order for the next two weeks.',
    body: recs.length
      ? recs.slice(0, 3).map((r, i) => {
        const s = severityOf(r)
        return `<div class="finding"><span class="num">${String(i + 1).padStart(2, '0')}</span><div>
            <h3>${esc(r.action ?? r.title ?? 'Recommendation')}${s
              ? `<span class="sev ${s.cls}">${icon(s.cls === 'sev-high' ? 'triangleAlert' : 'circleAlert', 9)} ${s.word}</span>`
              : ''}</h3>
            <p>${esc(r.rationale ?? r.detail ?? r.why ?? '')}</p></div></div>`
      }).join('')
      : `<p class="deck">Nothing this period met the bar for a recommendation. That is a result, not an
         empty section — the metrics and their limits follow.</p>`,
    band: {
      k: 'Decision frame', i: 'compass',
      v: critic
        ? `Critic verdict: ${String(critic.recommendation).replace(/_/g, ' ')}. Claim strength: `
          + `${CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence}.`
        : 'This report describes what the data shows. Nothing in it establishes a cause.',
    },
  }))

  // ── 02 Scorecard ──
  if (decisions.length) {
    const tiles = decisions.slice(0, 5)
    pages.push(sheet({
      n: secNo(), name: 'Scorecard',
      h2: `${tiles.length} signal${tiles.length === 1 ? '' : 's'}, one operational story.`,
      deck: 'Each number beside what it was measured against.',
      body: `<div class="tiles" style="grid-template-columns:repeat(${tiles.length},1fr)">${
        tiles.map((d, i) => `<div class="card tile${i === 0 ? ' invert' : ''}">
            <div class="k">${words(d.metric)}</div>
            <div class="v">${esc(firstNumber(d.headline) ?? '—')}</div>
            <div class="n">${gapsOf(d).length
              ? `${gapsOf(d).length} measurement gap${gapsOf(d).length === 1 ? '' : 's'}`
              : 'no declared gaps'}</div>
          </div>`).join('')
      }</div>
      <div class="two" style="margin-top:8mm">
        <div class="blk"><div class="k">${icon('chartColumn', 10)} Readout</div>
          <p style="font-size:9pt;color:#3C424E;margin:0">${
            esc(decisions.map((d) => d.headline).join(' '))}</p></div>
        <div class="blk ${decisions.some((d) => gapsOf(d).length) ? 'warn' : ''}">
          <div class="k">${decisions.some((d) => gapsOf(d).length)
            ? `${icon('eyeOff', 10)} What cannot be seen` : `${icon('info', 10)} Declared gaps`}</div>${
            decisions.some((d) => gapsOf(d).length)
              ? `<ul>${decisions.flatMap((d) => gapsOf(d)).slice(0, 4)
                  .map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`
              : '<p class="none">No measurement gaps were declared for these metrics.</p>'}</div>
      </div>`,
      band: {
        k: 'Interpretation caution', i: 'circleAlert',
        v: (report.limitations ?? [])[0]
          ?? 'Comparisons are directional. Use these findings to prioritise work, then validate them.',
      },
    }))
  }

  // ── One page per metric ──
  decisions.slice(0, 6).forEach((d, i) => {
    const gaps = gapsOf(d)
    pages.push(sheet({
      n: secNo(), name: titled(d.metric).replace(/&amp;/g, '&'),
      h2: d.headline,
      deck: expsOf(d)[0]?.reason,
      body: `<div class="${chartFor(report, d) ? 'two-wide' : 'two'}">
        ${chartFor(report, d) ?? ''}
        <div>
        <div class="blk"><div class="k">${icon('listChecks', 10)} What could explain it</div>${
          expsOf(d).length
            ? `<ul>${expsOf(d).slice(0, 3).map((e) => `<li>${esc(e.reason)}</li>`).join('')}${
                expsOf(d).length > 3
                  ? `<li class="more">${expsOf(d).length - 3} further explanation`
                    + `${expsOf(d).length - 3 === 1 ? '' : 's'} for this metric are listed in full under `
                    + '&#8220;What the numbers support doing&#8221;.</li>'
                  : ''}</ul>`
            : '<p class="none">No explanation branch stayed live once the data was checked.</p>'
        }</div>
        <div class="blk ${gaps.length ? 'warn' : ''}" style="margin-top:5mm"><div class="k">${
          gaps.length ? `${icon('eyeOff', 10)} What cannot be seen` : `${icon('info', 10)} Context`}</div>${
          gaps.length
            ? `<ul>${gaps.slice(0, 2).map((g) => `<li>${esc(g)}</li>`).join('')}${
                gaps.length > 2
                  ? `<li class="more">${gaps.length - 2} further gap`
                    + `${gaps.length - 2 === 1 ? '' : 's'} in this metric are listed in the record at the `
                    + 'back. None of them is drawn as a zero anywhere in this report.</li>'
                  : ''}</ul>`
            : `<p class="none">${esc(d.leverGapNote ?? 'No measurement gaps were declared for this metric.')}</p>`
        }</div></div></div>`,
      band: d.bestDiagnostic
        ? { k: 'Cheapest next check', i: 'search', v: d.bestDiagnostic.text }
        : { k: 'Status', i: 'info', v: 'No single check separates the remaining explanations. Instrument before testing.' },
    }))
  })

  // ── Where people stop, and where they stall ──
  //
  // The ordered stages and the per-surface aggregates were ingested, validated
  // and scanned for personal fields, and then read by nothing. They answer the
  // two questions an owner actually asks about their product, so they are
  // drawn here rather than left in the payload.
  //
  // A funnel section appears only for a metric that carries one. An empty
  // frame under a "Where people stop" heading would say there was nothing to
  // see, which is a different claim from nobody having sent it.
  for (const u of report.usability ?? []) {
    if (u.steps.length > 0) {
      const big = u.reading.largestDrop
      const blind = u.reading.blindSegments
      pages.push(sheet({
        n: secNo(), name: `${titled(u.metricId)} · funnel`.slice(0, 48),
        h2: big
          ? `Most of the drop-off happens between ${big.fromName} and ${big.toName}.`
          : 'Nothing in this funnel can be measured yet.',
        deck: 'How many people reach each step, how many fall away in between, and which steps nobody is '
          + 'currently counting.',
        body: `<div class="two">
          ${funnelSvg(u, { width: 470 })}
          <div>
            <div class="blk"><div class="k">${icon('trendingDown', 10)} Biggest drop we can measure</div>${
              big
                ? `<ul><li><b>${esc(big.fromName)} &#8594; ${esc(big.toName)}.</b> `
                  + `${esc(big.fromReached.toLocaleString('en-US'))} people reached this step, and `
                  + `${esc(big.lost.toLocaleString('en-US'))} of them never went on to the next one. `
                  + `That is ${esc((big.dropRate * 100).toFixed(1))}% of everyone who got that far.</li>`
                  + `<li>This figure comes from the ${u.reading.drops.length} place`
                  + `${u.reading.drops.length === 1 ? '' : 's'} in the funnel where the step before and `
                  + 'the step after both send back data. Everywhere else, there is no way to tell how '
                  + 'many people were lost.</li></ul>'
                : '<p class="none">No two steps in a row both send back data, so there is nowhere in '
                  + 'this funnel where we can say how many people dropped off. Until the missing steps '
                  + 'start reporting, this chart can show who arrived but not where anyone gave up.</p>'
            }</div>
            <div class="blk ${blind.length ? 'warn' : ''}" style="margin-top:5mm"><div class="k">${
              blind.length ? `${icon('eyeOff', 10)} What cannot be seen` : `${icon('shieldCheck', 10)} Coverage`}</div>${
              blind.length
                ? `<ul>${blind.slice(0, 2).map((b: any) => `<li><b>${esc(b.stageNames.join(', '))}</b> `
                    + `send${b.stageNames.length === 1 ? 's' : ''} back no data at all`
                    + `${b.afterName
                      ? `. It sits between &#8220;${esc(b.afterName)}&#8221; and `
                        + `&#8220;${esc(b.beforeName ?? 'the end of the flow')}&#8221;, so anyone who gives `
                        + `up there is still counted in the total for &#8220;${esc(b.afterName)}&#8221;, `
                        + 'which makes that step look better than it is'
                      : ''}.</li>`).join('')}`
                  + (blind.length > 2 ? `<li>${blind.length - 2} further gap`
                    + `${blind.length - 2 === 1 ? '' : 's'} in this funnel are listed in the record at `
                    + 'the back.</li>' : '')
                  + '<li>So the drop above is the biggest one <b>among the steps being watched</b>. The '
                  + 'worst step here could easily be an untracked one, and it would never appear.</li></ul>'
                : `<p class="none">All ${u.reading.stageCount} steps send back their own numbers, so every `
                  + 'drop in this funnel is measured rather than estimated.</p>'
            }</div>
          </div>
        </div>`,
        band: blind.length
          ? { k: 'Before acting on this', i: 'triangleAlert',
              v: 'Add tracking to the untracked steps before acting on any of these numbers. As things '
                + 'stand, a decision taken from this funnel is really a decision about the handful of '
                + 'steps that happen to be watched.' }
          : { k: 'Cheapest next check', i: 'search',
              v: big
                ? `Watch &#8220;${big.toName}&#8221; for a week and check the loss really is where these `
                  + 'counts put it, before spending anything on fixing it.'
                : 'Add tracking to two steps that sit next to each other, so a drop-off figure becomes '
                  + 'possible at all.' },
      }))
    }

    if (u.surfaces.length > 0) {
      const worst = [...u.surfaces].filter((x: any) => x.exitRate !== null)
        .sort((a: any, b: any) => (b.exitRate ?? 0) - (a.exitRate ?? 0))[0]
      const unmeasured = u.surfaces.filter((x: any) => x.exitRate === null).length
      pages.push(sheet({
        n: secNo(), name: `${titled(u.metricId)} · surfaces`.slice(0, 48),
        h2: worst
          ? `More people leave from ${worst.name} than from any other screen.`
          : 'No screen reports enough for an exit rate.',
        deck: 'For each screen: how many people did the thing it exists for, how many left the site from it, '
          + 'and how long a typical visit lasted.',
        body: `<div class="two">
          ${surfaceSvg(u, { width: 470 })}
          <div>
            <div class="blk"><div class="k">${icon('mousePointerClick', 10)} Where people are leaving</div>${
              worst
                ? `<ul><li><b>${esc(worst.name)}.</b> ${worst.visits !== null
                      ? `Of the ${esc(worst.visits.toLocaleString('en-US'))} visits to this screen, `
                        + `${esc(Math.round(worst.exits ?? 0).toLocaleString('en-US'))} `
                        + `(${esc(((worst.exitRate ?? 0) * 100).toFixed(1))}%) ended the session right `
                        + 'there. Those people left the site from this screen rather than moving on to '
                        + 'another one.'
                      : `${esc(((worst.exitRate ?? 0) * 100).toFixed(1))}% of visits ended the session `
                        + 'here, although the visit count behind that percentage was never supplied.'}</li>`
                  + (worst.clickThroughRate !== null
                    ? `<li>Only ${esc((worst.clickThroughRate * 100).toFixed(1))}% of the people who saw `
                      + 'this screen did the main thing it is there for. The rest looked at it and went '
                      + 'somewhere else.</li>'
                    : '<li>Nobody is tracking whether people take the main action on this screen, so '
                      + 'there is no way to tell whether they tried and failed or never tried.</li>')
                  + '</ul>'
                : '<p class="none">Not one screen reports both a visit count and an exit count, so there '
                  + 'is no exit rate to compare. A percentage needs a total underneath it, and these '
                  + 'screens have not supplied one.</p>'
            }</div>
            <div class="blk ${unmeasured || !u.stallDefinition ? 'warn' : ''}" style="margin-top:5mm"><div class="k">${
              unmeasured || !u.stallDefinition
                ? `${icon('eyeOff', 10)} What cannot be seen`
                : `${icon('info', 10)} Definitions`}</div><ul>${
              unmeasured
                ? `<li>${unmeasured} of the ${u.surfaces.length} screens do not report how many people `
                  + 'left from them, so those rows are drawn as untracked rather than as 0%. An empty '
                  + 'bar would read as "nobody leaves here".</li>'
                : ''
            }${
              u.stallDefinition
                ? ''
                : '<li>Nobody said how long someone has to sit on a screen before it counts as a stall, '
                  + 'so stall figures are left out of this page completely.</li>'
            }<li>Each row is a type of screen &#8212; every provider&#8217;s page, for instance &#8212; never one person&#8217;s.</li></ul></div>
          </div>
        </div>`,
        band: { k: 'Decision frame', i: 'compass',
          v: 'A high exit rate tells you where people leave, not why. Someone who finished what they came '
            + 'to do and someone who gave up in frustration both show up here as an exit.' },
      }))
    }
  }

  // ── Business recommendations ──
  //
  // Two defects lived here. The section was headed "Action plan", so the word
  // the reader was looking for — recommendations — appeared nowhere on it; and
  // `recs.slice(0, 4)` threw away every recommendation after the fourth without
  // saying so, which is the same failure as a sheet with `overflow: hidden`.
  // Four at a time is a page, not a limit: the rest flow onto further sheets.
  //
  // Each one now carries its priority in a word, its owner, and the movement it
  // responds to drawn beside the sentence that states it.
  {
    const WHEN = ['0–3 DAYS', '1 WEEK', '2 WEEKS', '4 WEEKS']
    const PER_SHEET = 4
    const groups: any[][] = []
    for (let i = 0; i < recs.length; i += PER_SHEET) groups.push(recs.slice(i, i + PER_SHEET))
    if (groups.length === 0) groups.push([])

    groups.forEach((group, gi) => {
      pages.push(sheet({
        n: secNo(),
        name: gi === 0 ? 'Business recommendations' : 'Business recommendations (continued)',
        h2: recs.length
          ? (gi === 0 ? 'Stabilize first, measure second, test third.' : 'The rest of the sequence.')
          : 'No recommendations were made for this period.',
        deck: gi === 0
          ? `${recs.length} recommendation${recs.length === 1 ? '' : 's'}, listed in the order they should `
            + 'be tackled. Each one names the team that would own it and the timeframe it belongs in.'
          : undefined,
        body: group.length
          ? `<div class="rows">${group.map((r: any, i: number) => {
              const at = gi * PER_SHEET + i
              const sev = severityOf(r)
              const pair = r.metric ? pairFor(report, String(r.metric)) : null
              return `<div class="r">
                <span class="when">${icon('clock', 9)} ${esc(WHEN[at] ?? 'LATER')}</span>
                <div>
                  <h3>${esc(r.action ?? r.title ?? '')}${sev
                    ? `<span class="sev ${sev.cls}">${
                        icon(sev.cls === 'sev-high' ? 'triangleAlert' : 'circleAlert', 9)} ${sev.word}</span>`
                    : ''}</h3>
                  <p>${esc(r.rationale ?? r.detail ?? '')}</p>
                  ${pair ? deltaSvg(pair, { width: 208 }) : ''}
                  <div class="owner">${icon('users', 9)} ${
                    r.owner || r.executor
                      ? esc(r.owner ?? r.executor)
                      : 'No owner was recorded for this one, and a recommendation with nobody&#8217;s '
                        + 'name on it tends to stay a suggestion.'}</div>
                </div>
              </div>`
            }).join('')}</div>`
          : `<p class="none" style="font-size:10pt;color:${MUTED};font-style:italic">`
            + 'No recommendations were made for this period. That says something about how much the '
            + 'evidence supports, not that everything is fine &#8212; read the limitations at the back '
            + 'before treating it as good news.</p>',
        band: gi === groups.length - 1
          ? {
            k: 'Decision frame', i: 'compass',
            v: (report.decisionConstraints ?? [])[0] ?? 'Repair and measurement come before broad new work.',
          }
          : undefined,
      }))
    })
  }

  // ── Recommended actions ──
  //
  // The report had findings and no plan. Every part of this was already on the
  // record — the cheapest diagnostic per metric, the remedial actions, the
  // measurement gaps, the effort on each, and the baseline each figure moved
  // away from — and it was printed as a flat list with no order to work in, no
  // window for any of it, and nothing to check at the end.
  //
  // The ranking rule is printed beside the ranking, so a reader can disagree
  // with the order rather than having to guess at it.
  {
    const plan = buildActionPlan(report)
    const RANK_ICON: Record<string, IconName> = {
      P0: 'triangleAlert', P1: 'circleAlert', P2: 'info',
    }

    pages.push(sheet({
      n: secNo(), name: 'Recommended actions',
      h2: 'What to do about this week.',
      deck: 'One recommendation, then the work behind it in priority order.',
      body: `<div class="two">
        <div>
          <div class="blk"><div class="k">${icon('flag', 10)} The recommendation</div>
            <p class="rec-lede">${esc(plan.recommendation)}</p>
          </div>
          <div class="blk warn" style="margin-top:6mm"><div class="k">${
            icon('circleAlert', 10)} What this is, and is not</div>
            <p class="none">${esc(plan.caveat)}</p>
          </div>
        </div>
        <div>
          <div class="blk"><div class="k">${icon('listChecks', 10)} How these are ranked</div>
            <ul>
              <li><b>P0</b> — a tracking gap, or a repair everything else depends on. It goes first
                because until it is done, the numbers under it cannot be acted on. Not because it is the
                biggest number.</li>
              <li><b>P1</b> — the metrics that moved worst against the direction they are supposed to
                move.</li>
              <li><b>P2</b> — everything else that has an action attached to it.</li>
            </ul>
          </div>
        </div>
      </div>`,
      band: { k: 'Bottom line', i: 'target', v: plan.bottomLine },
    }))

    // Priorities, flowed rather than truncated.
    const PER = 3
    const groups: typeof plan.priorities[] = []
    for (let i = 0; i < plan.priorities.length; i += PER) groups.push(plan.priorities.slice(i, i + PER))
    if (groups.length === 0) groups.push([])

    groups.forEach((group, gi) => {
      pages.push(sheet({
        n: gi === 0 ? secNo() : String(section).padStart(2, '0'),
        name: gi === 0 ? 'Priorities' : 'Priorities (continued)',
        h2: gi === 0
          ? (plan.priorities.length
            ? `${plan.priorities.length} piece${plan.priorities.length === 1 ? '' : 's'} of work, in the order they should be done.`
            : 'No priority work came out of this period.')
          : 'The rest of the list.',
        deck: gi === 0
          ? 'Each one says what it is, what the business gets, and why it sits where it does.'
          : undefined,
        body: group.length
          ? `<div class="prios">${group.map((pr) => `<div class="prio">
              <span class="rank rank-${esc(pr.rank)}">${icon(RANK_ICON[pr.rank] ?? 'info', 10)} ${esc(pr.rank)}</span>
              <div>
                <h3>${esc(pr.title)}</h3>
                <p>${esc(pr.detail)}</p>
                <p class="out">${icon('target', 9)} <b>What the business gets:</b> ${esc(pr.outcome)}</p>
                <p class="why">${icon('info', 9)} <b>Why here:</b> ${esc(pr.because)}</p>
                ${pr.owner ? `<div class="owner">${icon('users', 9)} ${esc(pr.owner)}</div>` : ''}
              </div>
            </div>`).join('')}</div>`
          : `<p class="none" style="font-size:10pt;color:${MUTED};font-style:italic">`
            + 'No metric in this period carries both a movement and an action, so there is no priority '
            + 'list to give. That is a statement about this week\u2019s evidence, not a finding that '
            + 'nothing needs doing.</p>',
      }))
    })

    // ── The next thirty days ──
    const half = Math.ceil(plan.phases.length / 2)
    const phaseHtml = (ph: typeof plan.phases[number]) => `<div class="phase">
      <div class="when">${icon('clock', 9)} ${esc(ph.window)}</div>
      <h3>${esc(ph.title)}</h3>
      ${ph.emptyReason
        ? `<p class="none">${esc(ph.emptyReason)}</p>`
        : `<ul>${ph.steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`}
      <p class="deliv">${icon('fileText', 9)} <b>By the end of it:</b> ${esc(ph.deliverable)}</p>
    </div>`

    ;[plan.phases.slice(0, half), plan.phases.slice(half)].forEach((chunk, ci) => {
      if (chunk.length === 0) return
      pages.push(sheet({
        n: ci === 0 ? secNo() : String(section).padStart(2, '0'),
        name: ci === 0 ? 'The next thirty days' : 'The next thirty days (continued)',
        h2: ci === 0 ? 'Diagnose, fix, test, then measure.' : 'And then check whether it worked.',
        deck: ci === 0
          ? 'A sequence rather than a schedule. A window with nothing in it says why, instead of being '
            + 'filled to look busy.'
          : undefined,
        body: `<div class="two">${chunk.map(phaseHtml).join('')}</div>`,
        band: ci === 1
          ? { k: 'One owner', i: 'users',
              v: 'This needs a single accountable owner and a weekly check against the measures on the '
                + 'next page. Split across three teams with no one answerable, a thirty-day plan becomes '
                + 'three separate backlogs.' }
          : undefined,
      }))
    })

    // ── Success measures, and what to ask for ──
    pages.push(sheet({
      n: secNo(), name: 'How you would know it worked',
      h2: 'The numbers to check in thirty days.',
      deck: 'Targets, not forecasts: each one is a level this business has already reached.',
      body: `<div class="two">
        <div>
          ${plan.measures.length
            ? `<table class="measures">
                <thead><tr><th>Metric</th><th>Today</th><th>Target</th></tr></thead>
                <tbody>${plan.measures.map((m) => `<tr>
                  <td>${esc(m.metric)}<span class="basis">${esc(m.basis)}</span></td>
                  <td class="nowrap">${esc(m.current)}</td>
                  <td class="nowrap tgt">${esc(m.target)}</td>
                </tr>`).join('')}</tbody>
              </table>`
            : '<p class="none">No metric in this report has a comparable figure from a previous period, '
              + 'so there is no target to set. A target invented without a baseline would be a forecast, '
              + 'and a forecast from one period of aggregates is a guess with a decimal point on it.</p>'}
        </div>
        <div>
          <div class="blk"><div class="k">${icon('bookOpen', 10)} What to ask for before funding this</div>
            <ul>${plan.asks.slice(0, 5).map((a) => `<li><b>${esc(a.title)}.</b> ${esc(a.detail)}</li>`).join('')}</ul>
          </div>
        </div>
      </div>`,
      band: { k: 'Read the targets this way', i: 'info',
        v: 'Compare on the same population and the same length of window. Activation and retention need '
          + 'cohorts old enough to have had the chance to convert, or a target will be met by measuring '
          + 'a younger group.' },
    }))
  }

  // ── What to consider next ──
  //
  // Restored from the renderer this replaced. It is the section that turns
  // observations into candidate actions, and losing it in a redesign would have
  // been losing the part of the report that is worth acting on.
  //
  // ── Built as blocks rather than printed as lines ──
  //
  // It was a flat run of sentences, one `.rec-item` per line, which is how the
  // page ended up as a wall of text with the movement it is about — "fell to
  // 46.9% from 59.5%" — left for the reader to picture. The same facts are laid
  // out as one block per metric here, with that movement drawn beside its
  // headline. `renderDecisionLines` still produces the text form for the
  // Markdown export, so the two carry the same record.
  {
    const notes = (report.decisionContextNote ?? []).filter((l: string) => l.trim())

    const body = decisions.length
      ? `<div class="record">${notes.length
          ? `<div class="rec-item"><div class="k">${icon('info', 10)} About this section</div>`
            + `<div class="b">${notes.map((l: string) => `<p>${esc(l)}</p>`).join('')}</div></div>`
          : ''
        }${decisions.map((d) => {
          const live = expsOf(d).filter((e: any) => e.liveness === 'live')
          const gaps = gapsOf(d)
          const delta = deltaSvg(pairFor(report, d.metric), { width: 208 })
          return `<div class="rec-item">
            <div class="k">${icon('target', 10)} ${titled(d.metric)}</div>
            <div class="b">
              <p><b>${esc(d.headline)}</b>${delta}</p>
              <p>${live.length > 1
                ? `${icon('listChecks', 9)} <b>There are ${live.length} different explanations for this, `
                  + 'and the data fits all of them just as well.</b> Nothing measured this period tells '
                  + 'you which one is right, so treat the list below as open questions rather than '
                  + 'as findings:'
                : live.length === 1
                  ? `${icon('listChecks', 9)} <b>One explanation is still on the table.</b> Nothing `
                    + 'measured this period confirms or rules it out:'
                  : `${icon('circleSlash', 9)} <b>Every explanation for this has been ruled out by the `
                    + 'data.</b> That usually means something outside these numbers changed.'}</p>
              ${live.map((e: any) => `<p>&#8226; ${esc(e.reason)}</p>`).join('')}
              ${gaps.map((g: string) => `<p class="flag">${icon('eyeOff', 9)} ${esc(g)}</p>`).join('')}
              ${d.leverGapNote ? `<p class="flag">${icon('info', 9)} ${esc(d.leverGapNote)}</p>` : ''}
              ${d.bestDiagnostic
                ? `<p class="lede">${icon('search', 9)} <b>Cheapest way to find out which one it is:</b> `
                  + `${esc(d.bestDiagnostic.text)}${live.length > 1
                    ? ' Doing this first is what stops the team from paying to fix the wrong cause.'
                    : ''}</p>`
                : `<p class="flag">${icon('triangleAlert', 9)} <b>There is no single check that would `
                  + 'tell these explanations apart.</b> Adding the missing tracking has to come before '
                  + 'any experiment, because until then a test cannot show which explanation it '
                  + 'supported.</p>'}
              ${(d.actionsByBranch ?? []).flatMap((g: any) => (g.actions ?? []).slice(0, 2)
                .map((a: any) => `<p>${icon('wrench', 9)} <b>If it turns out to be `
                  + `${esc(String(g.branch).replace(/_/g, ' '))}:</b> ${esc(a.text)}</p>`)).join('')}
            </div>
          </div>`
        }).join('')}</div>`
      : `<p class="none" style="font-size:10pt;color:${MUTED};font-style:italic">`
        + 'This report carries no metrics, so there is nothing to decide about.</p>'

    pages.push(sheet({
      n: secNo(),
      name: SECTION_TITLE,
      h2: decisions.length
        ? 'What these numbers do and do not support doing.'
        : 'There is nothing here to decide about yet.',
      deck: 'For each number that moved: every explanation that still fits, and the cheapest way to '
        + 'find out which one is actually true.',
      body,
    }))
  }

  // ── Claude Code implementation handoff ──
  //
  // Restored from the renderer this replaced. A `not_ready` handoff carries the
  // fixed refusal rather than a prompt, and it is printed as such: the readiness
  // is the finding, and a reader who sees only prompts cannot tell which
  // recommendations were judged unsafe to hand over.
  {
    const handoffs = buildHandoffs(report)
    const n0 = secNo()
    if (handoffs.length === 0) {
      pages.push(sheet({
        n: n0, name: 'Claude Code implementation handoff',
        h2: 'Nothing is ready to hand over.',
        deck: 'One block per recommendation, with the reason it is or is not ready.',
        body: '<p class="deck">No recommendation reached a handoff this period.</p>',
      }))
    }
    // ── One sheet is one printed page, always ──
    //
    // Letting a sheet grow stops content being destroyed, but a sheet that
    // spans two printed pages carries its classification and version on only
    // the first — and a page separated from the others then says nothing about
    // what it is. So a long prompt is split here rather than left to the print
    // engine: chunked by line, each chunk a sheet, each sheet a page with its
    // own marking.
    //
    // The prompt is monospaced at a known size, so lines per page is arithmetic
    // rather than a guess. Erring low costs a little white space; erring high
    // costs a lost line.
    handoffs.forEach((h, hi) => {
      const chunks = chunkLines(h.prompt, PROMPT_LINES_PER_PAGE)
      chunks.forEach((chunk, ci) => {
        pages.push(sheet({
          n: n0,
          name: hi === 0 && ci === 0 ? 'Claude Code implementation handoff' : 'Handoff (continued)',
          h2: ci === 0 ? h.recommendation : `${h.recommendation} (continued)`,
          deck: ci === 0
            ? `${KIND_LABEL[h.readiness.kind] ?? h.readiness.kind} — ${h.readiness.reason}`
            : undefined,
          body: `<div class="blk"><div class="k">${icon('fileText', 10)} Prompt${
              chunks.length > 1 ? ` — part ${ci + 1} of ${chunks.length}` : ''}</div>`
            + `<pre class="prompt">${esc(chunk)}</pre></div>`
            + (ci === chunks.length - 1
              ? `<p class="deck" style="margin-top:5mm">Next step: ${esc(h.readiness.nextStep)}</p>`
              : ''),
        }))
      })
    })
  }

  // ── The record ──
  //
  // Every named section, including the empty ones. Split across sheets by count
  // rather than by measuring, because a block that would overflow is better
  // moved whole than broken with its heading orphaned on the page before.
  const blocks: Block[] = [
    { heading: 'Executive summary', icon: 'fileText', lines: report.executiveSummary ? [report.executiveSummary] : [],
      empty: 'No executive summary was recorded for this version.' },
    { heading: 'Claim strength', icon: 'shieldCheck',
      lines: critic ? [
        `Evidence design: ${CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence}`,
        `Strongest wording earned: ${FRAMING_LABEL[critic.framing] ?? critic.framing}`,
        `Critic verdict: ${String(critic.recommendation).replace(/_/g, ' ')}`,
        `Review confidence: ${Math.round((critic.confidence ?? 0) * 100)}%`,
        ...(critic.causalConfidence !== 'controlled' ? [CAUSAL_CAVEAT] : []),
      ] : [],
      empty: 'No Critic review is recorded for this report version. Nothing below has been checked for '
        + 'sample size, confounding or the strength of wording it can support.' },
    // The one block where the sentence has a picture. Each observation states a
    // movement in words; the bars beside it are the same movement drawn, so a
    // reader does not have to hold "59.5% to 46.9%" in their head to see how
    // far it fell. An observation with no pair to compare gets no chart rather
    // than a single bar against an axis, which would imply a comparison.
    { heading: 'Key observations', icon: 'chartColumn',
      lines: (report.observations ?? []).map((o: any) => {
        const n = o.sampleSize === null || o.sampleSize === undefined ? 'not stated' : String(o.sampleSize)
        const said = [o.title, o.summary].filter(Boolean).join(' — ')
          || o.statement || o.observation || 'No statement was recorded for this observation.'
        return `${said} (sample size: ${n})`
      }),
      visuals: (report.observations ?? []).map((o: any) => deltaSvg(pairFor(report, o.metric)) || null),
      empty: 'No observations were recorded.' },
    { heading: 'Affected aggregate groups', icon: 'users', lines: report.affectedGroups ?? [],
      empty: 'No affected groups were recorded. A finding without a population is not yet a finding about anyone.' },
    { heading: 'Evidence summary', icon: 'bookOpen', lines: report.evidenceSummary ?? [],
      empty: 'No evidence summary was recorded.' },
    { heading: 'Data quality', icon: 'database', lines: report.dataQuality ?? [],
      empty: 'No data-quality notes were recorded. Absence of a note is not evidence that the data is complete.' },
    { heading: 'Flow Critic review', icon: 'scale',
      lines: critic ? [`Verdict: ${String(critic.recommendation).replace(/_/g, ' ')}. `
        + `Evidence design: ${CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence}.`] : [],
      empty: 'No Critic review is recorded for this report version.' },
    { heading: 'Possible confounders', icon: 'shuffle', lines: report.possibleConfounders ?? [],
      empty: 'No confounders were recorded.' },
    { heading: 'Limitations', icon: 'circleSlash', lines: report.limitations ?? [],
      empty: 'No limitations were recorded. That is unusual and worth questioning.' },
    { heading: 'Recommendations', icon: 'listTodo', lines: recs.map((r: any) => String(r.action ?? r.title ?? '')),
      empty: 'No recommendations were made for this period.' },
    { heading: 'Provenance', icon: 'route',
      lines: [
        `Report ${report.id}, version ${report.version}.`,
        `Period ${report.period.start} to ${report.period.end} (${report.period.timezone}).`,
        `Classification ${String(report.classification).replace(/_/g, ' ')}; ${String(report.privacyLevel).replace(/_/g, ' ')}.`,
        `Produced by ${report.createdByAgentId}. Sources: ${(report.sourceResourceKeys ?? []).join(', ') || 'not recorded'}.`,
        ...(report.decisionContextNote ?? []),
      ],
      empty: 'No provenance was recorded.' },
  ]

  // ── Packed by height, not by count ──
  //
  // Four blocks a sheet was fine until a report carried 120 limitations, and
  // then one block was several pages tall on a sheet that is one page. With
  // overflow visible it spilled; with overflow hidden it vanished. Neither is
  // acceptable for the section that records what the report cannot say.
  //
  // So blocks are packed against a line budget and split when one exceeds it.
  // One sheet stays one printed page, which is what keeps the classification
  // and the version on every page of the document.
  let first = true
  for (const slice of packBlocks(blocks, RECORD_BUDGET_MM)) {
    pages.push(sheet({
      n: secNo(),
      name: first ? 'Method notes' : 'Method notes (continued)',
      h2: first ? 'What this report can — and cannot — say.' : 'The record, continued.',
      deck: first ? 'Definitions, evidence and limits keep the conclusions at the right confidence.' : undefined,
      // One element per block. They were flat siblings, so `break-inside:
      // avoid` protected only the heading and a paragraph could split across
      // the column boundary — leaving its tail stranded at the top of column
      // two under no heading at all.
      body: `<div class="record">${slice.map((b) => `<div class="rec-item">`
        + `<div class="k">${b.icon ? icon(b.icon, 10) : ''} ${esc(b.heading)}</div>`
        + (b.lines.length
          ? `<div class="b">${b.lines.map((l, i) =>
              `<p>${esc(l)}${b.visuals?.[i] ?? ''}</p>`).join('')}</div>`
          : `<p class="b none">${esc(b.empty)}</p>`)
        + `</div>`).join('')}</div>`,
    }))
    first = false
  }

  pages[tocIndex] = sheet({
    n: '—', name: 'Contents',
    h2: 'What is in this report.',
    deck: 'Every section in this report, including the ones that record what the data cannot tell you.',
    body: `<div class="toc">${toc.map((t) => `<div class="toc-r">`
      + `<span class="toc-n">${esc(t.n)}</span>`
      + `<span class="toc-name">${esc(t.name)}</span>`
      + `<span class="toc-dots"></span>`
      + `<span class="toc-p">${t.page}</span></div>`).join('')}</div>`,
    band: {
      k: 'How to read it', i: 'info',
      v: 'A section that found nothing still appears, and says so in words. If a heading looks empty, it '
        + 'means the evidence was missing — not that the section was left out of your copy.',
    },
  }, tocPage)

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8"><title>${esc(report.title)}</title>
      <style>${CSS(face.css)}</style></head><body>${pages.join('')}</body></html>`,
  }
}
