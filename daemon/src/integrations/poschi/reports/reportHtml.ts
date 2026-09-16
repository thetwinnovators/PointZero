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
} from './brand.js'
import { chartSvg, CHART_CSS } from './chartSvg.js'
import { icon, type IconName } from './icons.js'
import { renderDecisionLines, SECTION_TITLE } from '../decisions/render.js'
import { buildHandoffs, KIND_LABEL } from './handoff.js'
import type { ChartSpec } from '../charts/eligibility.js'

const esc = (v: unknown): string =>
  String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dateLabel(iso: string): string {
  const d = new Date(Date.parse(iso) || 0)
  if (!d.getTime()) return iso
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

const words = (s: string) => esc(String(s ?? '').replace(/_/g, ' '))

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

const CSS = (fontFace: string) => `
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

/* Poschi's own stack: Inter for everything, Nanum Myeongjo for display.
   Square and flat throughout — their Admin cards carry a 1px border, no
   radius and no shadow, and copying that is what makes this look like their
   product rather than like a template with their colour in it. */
body { font-family: 'Inter', system-ui, sans-serif; color: ${INK}; font-size: 9.5pt; line-height: 1.7; }
h1, h2, .display { font-family: 'Nanum Myeongjo', Georgia, serif; font-weight: 700; }

.sheet { width: 297mm; height: 210mm; padding: 15mm 17mm 13mm; position: relative;
  page-break-after: always; overflow: hidden; background: #fff; }
.sheet:last-child { page-break-after: auto; }

/* ── Cover ── */
.cover { background: ${COVER_INK}; color: #fff; padding: 17mm; }
.cover .mark { font-family: 'League Spartan', sans-serif; font-weight: 700;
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
.tile .v { font-family: 'Nanum Myeongjo', Georgia, serif; font-size: 24pt; font-weight: 700;
  margin: 2.5mm 0 1mm; color: ${INK}; line-height: 1; }
.tile .n { font-size: 8pt; color: ${MUTED}; }

.finding { display: flex; gap: 4.5mm; margin-bottom: 7mm; }
.finding .num { font-family: 'Nanum Myeongjo', serif; color: ${POSCHI_GREEN}; font-weight: 700;
  font-size: 11pt; padding-top: .5mm; }
.finding h3 { font-family: 'Nanum Myeongjo', serif; margin: 0 0 1.5mm; font-size: 11.5pt; font-weight: 700; }
.finding p { margin: 0; font-size: 9.5pt; color: #2C313B; line-height: 1.7; max-width: 200mm; }
.sev { display:inline-flex; align-items:center; gap:1mm; font-size: 6.5pt; letter-spacing: .16em; font-weight: 700; margin-left: 3mm;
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
.blk .none { font-size: 9pt; color: ${MUTED}; font-style: italic; line-height: 1.7; margin: 0; }

.rows .r { display: flex; gap: 4.5mm; margin-bottom: 6.5mm; }
.rows .when { display:flex; align-items:center; gap:1.4mm; font-size: 7pt; letter-spacing: .16em; font-weight: 700; color: ${POSCHI_GREEN};
  white-space: nowrap; padding-top: 1mm; min-width: 21mm; }
.rows h3 { font-family: 'Nanum Myeongjo', serif; margin: 0 0 1mm; font-size: 10.5pt; font-weight: 700; }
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
.record .k { font-size: 7pt; letter-spacing: 0; text-transform: uppercase;
  color: ${POSCHI_GREEN}; font-weight: 700; margin: 0 0 2mm; padding-bottom: 1.5mm;
  border-bottom: 1px solid ${BORDER_LIGHT}; }
.record .b { margin: 0; font-size: 9pt; color: #2C313B; line-height: 1.72; }
.record .b p { margin: 0 0 2.2mm; }
.record .b p:last-child { margin-bottom: 0; }
.record .b.none { color: ${MUTED}; font-style: italic; }
/* A prompt is meant to be copied, so it is set as one: monospaced, boxed, and
   visibly not prose. */
.prompt { font-family: 'Courier New', monospace; font-size: 7pt; line-height: 1.45;
  white-space: pre-wrap; margin: 2.5mm 0 0; padding: 3mm; background: #FAFAFA;
  border: 1px solid ${BORDER_LIGHT}; color: #2C313B; }
${CHART_CSS}
`

interface Block { heading: string; lines: string[]; empty: string }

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

  const foot = () => `<div class="foot">
      <span class="who">${boltSvg(9)}<span>Prepared by FlowAgent</span></span>
      <span>${handling} · page ${++folio}</span>
    </div>`

  const sheet = (o: { n: string; name: string; h2: string; deck?: string; body: string; band?: { k: string; v: string; i?: IconName } }) =>
    `<section class="sheet">
      <div class="head"><span>${runHead}</span><span>${handling}</span></div>
      <div class="head-rule"></div>
      <div class="sec"><span class="n">${esc(o.n)}</span>/ ${esc(o.name)}</div>
      <h2>${esc(o.h2)}</h2>
      ${o.deck ? `<p class="deck">${esc(o.deck)}</p>` : ''}
      ${o.body}
      ${o.band ? `<div class="band"><span class="k">${icon(o.band.i ?? 'compass', 10)} ${esc(o.band.k)}</span>`
        + `<span class="v">${esc(o.band.v)}</span></div>` : ''}
      ${foot()}
    </section>`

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

  // ── 01 Executive readout ──
  pages.push(sheet({
    n: '01', name: 'Executive readout',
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
      n: '02', name: 'Scorecard',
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
      n: String(i + 3).padStart(2, '0'), name: words(d.metric).replace(/&amp;/g, '&'),
      h2: d.headline,
      deck: expsOf(d)[0]?.reason,
      body: `<div class="${chartFor(report, d) ? 'two-wide' : 'two'}">
        ${chartFor(report, d) ?? ''}
        <div>
        <div class="blk"><div class="k">${icon('listChecks', 10)} What could explain it</div>${
          expsOf(d).length
            ? `<ul>${expsOf(d).slice(0, 5).map((e) => `<li>${esc(e.reason)}</li>`).join('')}</ul>`
            : '<p class="none">No explanation branch stayed live once the data was checked.</p>'
        }</div>
        <div class="blk ${gaps.length ? 'warn' : ''}" style="margin-top:5mm"><div class="k">${
          gaps.length ? `${icon('eyeOff', 10)} What cannot be seen` : `${icon('info', 10)} Context`}</div>${
          gaps.length
            ? `<ul>${gaps.slice(0, 5).map((g) => `<li>${esc(g)}</li>`).join('')}</ul>`
            : `<p class="none">${esc(d.leverGapNote ?? 'No measurement gaps were declared for this metric.')}</p>`
        }</div></div></div>`,
      band: d.bestDiagnostic
        ? { k: 'Cheapest next check', i: 'search', v: d.bestDiagnostic.text }
        : { k: 'Status', i: 'info', v: 'No single check separates the remaining explanations. Instrument before testing.' },
    }))
  })

  // ── Action plan ──
  pages.push(sheet({
    n: String(Math.min(decisions.length, 6) + 3).padStart(2, '0'), name: 'Action plan',
    h2: 'Stabilise, measure, then test.',
    deck: 'A response sequence with clear ownership.',
    body: recs.length
      ? `<div class="rows">${recs.slice(0, 4).map((r, i) => `<div class="r">
          <span class="when">${icon('clock', 9)} ${['0–3 DAYS', '1 WEEK', '2 WEEKS', '4 WEEKS'][i] ?? 'LATER'}</span>
          <div><h3>${esc(r.action ?? r.title ?? '')}</h3><p>${esc(r.rationale ?? r.detail ?? '')}</p>${
            r.owner || r.executor ? `<div class="owner">${esc(r.owner ?? r.executor)}</div>` : ''}</div>
        </div>`).join('')}</div>`
      : '<p class="none" style="font-size:10pt;color:#8A909C;font-style:italic">No recommendations were made for this period.</p>',
    band: {
      k: 'Decision frame', i: 'compass',
      v: (report.decisionConstraints ?? [])[0] ?? 'Repair and measurement come before broad new work.',
    },
  }))

  // ── What to consider next ──
  //
  // Restored from the renderer this replaced. It is the section that turns
  // observations into candidate actions, and losing it in a redesign would have
  // been losing the part of the report that is worth acting on.
  {
    const lines = renderDecisionLines(decisions, report.decisionContextNote ?? [])
    pages.push(sheet({
      n: String(Math.min(decisions.length, 6) + 4).padStart(2, '0'),
      name: SECTION_TITLE,
      h2: decisions.length ? 'What the numbers support doing.' : 'Nothing here to decide about yet.',
      deck: 'Each branch, what would settle it, and the cheapest check that does.',
      body: `<div class="record">${
        lines.filter((l) => l.trim()).map((l) => `<div class="rec-item"><p class="b">${esc(l)}</p></div>`).join('')
      }</div>`,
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
    pages.push(sheet({
      n: String(Math.min(decisions.length, 6) + 5).padStart(2, '0'),
      name: 'Claude Code implementation handoff',
      h2: handoffs.length ? 'What can be handed over, and what cannot.' : 'Nothing is ready to hand over.',
      deck: 'One block per recommendation, with the reason it is or is not ready.',
      body: handoffs.length
        ? `<div class="record">${handoffs.map((h) => `<div class="rec-item">`
            + `<div class="k">${esc(h.recommendation)} — ${esc(KIND_LABEL[h.readiness.kind] ?? h.readiness.kind)}</div>`
            + `<p class="b">${esc(h.readiness.reason)}</p>`
            + `<pre class="prompt">${esc(h.prompt)}</pre>`
            + `</div>`).join('')}</div>`
        : '<p class="deck">No recommendation reached a handoff this period.</p>',
    }))
  }

  // ── The record ──
  //
  // Every named section, including the empty ones. Split across sheets by count
  // rather than by measuring, because a block that would overflow is better
  // moved whole than broken with its heading orphaned on the page before.
  const blocks: Block[] = [
    { heading: 'Executive summary', lines: report.executiveSummary ? [report.executiveSummary] : [],
      empty: 'No executive summary was recorded for this version.' },
    { heading: 'Claim strength',
      lines: critic ? [
        `Evidence design: ${CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence}`,
        `Strongest wording earned: ${FRAMING_LABEL[critic.framing] ?? critic.framing}`,
        `Critic verdict: ${String(critic.recommendation).replace(/_/g, ' ')}`,
        `Review confidence: ${Math.round((critic.confidence ?? 0) * 100)}%`,
        ...(critic.causalConfidence !== 'controlled' ? [CAUSAL_CAVEAT] : []),
      ] : [],
      empty: 'No Critic review is recorded for this report version. Nothing below has been checked for '
        + 'sample size, confounding or the strength of wording it can support.' },
    { heading: 'Key observations',
      lines: (report.observations ?? []).map((o: any) => {
        const n = o.sampleSize === null || o.sampleSize === undefined ? 'not stated' : String(o.sampleSize)
        const said = [o.title, o.summary].filter(Boolean).join(' — ')
          || o.statement || o.observation || 'No statement was recorded for this observation.'
        return `${said} (sample size: ${n})`
      }),
      empty: 'No observations were recorded.' },
    { heading: 'Affected aggregate groups', lines: report.affectedGroups ?? [],
      empty: 'No affected groups were recorded. A finding without a population is not yet a finding about anyone.' },
    { heading: 'Evidence summary', lines: report.evidenceSummary ?? [],
      empty: 'No evidence summary was recorded.' },
    { heading: 'Data quality', lines: report.dataQuality ?? [],
      empty: 'No data-quality notes were recorded. Absence of a note is not evidence that the data is complete.' },
    { heading: 'Flow Critic review',
      lines: critic ? [`Verdict: ${String(critic.recommendation).replace(/_/g, ' ')}. `
        + `Evidence design: ${CAUSAL_LABEL[critic.causalConfidence] ?? critic.causalConfidence}.`] : [],
      empty: 'No Critic review is recorded for this report version.' },
    { heading: 'Possible confounders', lines: report.possibleConfounders ?? [],
      empty: 'No confounders were recorded.' },
    { heading: 'Limitations', lines: report.limitations ?? [],
      empty: 'No limitations were recorded. That is unusual and worth questioning.' },
    { heading: 'Recommendations', lines: recs.map((r: any) => String(r.action ?? r.title ?? '')),
      empty: 'No recommendations were made for this period.' },
    { heading: 'Provenance',
      lines: [
        `Report ${report.id}, version ${report.version}.`,
        `Period ${report.period.start} to ${report.period.end} (${report.period.timezone}).`,
        `Classification ${String(report.classification).replace(/_/g, ' ')}; ${String(report.privacyLevel).replace(/_/g, ' ')}.`,
        `Produced by ${report.createdByAgentId}. Sources: ${(report.sourceResourceKeys ?? []).join(', ') || 'not recorded'}.`,
        ...(report.decisionContextNote ?? []),
      ],
      empty: 'No provenance was recorded.' },
  ]

  const PER_SHEET = 4
  let sectionNo = Math.min(decisions.length, 6) + 6
  for (let i = 0; i < blocks.length; i += PER_SHEET) {
    const slice = blocks.slice(i, i + PER_SHEET)
    pages.push(sheet({
      n: String(sectionNo).padStart(2, '0'),
      name: i === 0 ? 'Method notes' : 'Method notes (continued)',
      h2: i === 0 ? 'What this report can — and cannot — say.' : 'The record, continued.',
      deck: i === 0 ? 'Definitions, evidence and limits keep the conclusions at the right confidence.' : undefined,
      // One element per block. They were flat siblings, so `break-inside:
      // avoid` protected only the heading and a paragraph could split across
      // the column boundary — leaving its tail stranded at the top of column
      // two under no heading at all, which is how "Nothing here may be read as
      // showing that one thing caused another" ended up looking like the start
      // of a new section.
      body: `<div class="record">${slice.map((b) => `<div class="rec-item">`
        + `<div class="k">${esc(b.heading)}</div>`
        + (b.lines.length
          ? `<div class="b">${b.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</div>`
          : `<p class="b none">${esc(b.empty)}</p>`)
        + `</div>`).join('')}</div>`,
    }))
    sectionNo++
  }

  return {
    markAuthentic: face.authentic,
    html: `<!doctype html><html><head><meta charset="utf-8"><title>${esc(report.title)}</title>
      <style>${CSS(face.css)}</style></head><body>${pages.join('')}</body></html>`,
  }
}
