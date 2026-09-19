// daemon/src/integrations/poschi/venture/venturePdf.ts
//
// The competitive gap report as a document.
//
// ── The competitor column is printed with its evidence grade attached ────────
//
// Every seeded row names real services and was not fetched from any of them.
// Printing "Booksy has this" without that qualification would turn recalled
// knowledge into a sourced claim, which is the move this whole integration
// exists to refuse. So the cover says it, the table says it per row, and the
// closing page says what would settle it.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import { renderDocMarkdown, cell, type DocMarkdownResult } from '../reports/findingsMarkdown.js'
import type { DocSpec, DocFinding } from '../reports/findingsDoc.js'
import type { VentureReport } from './analyse.js'
import type { CapabilityGap } from './competitors.js'

export interface VenturePdfMeta {
  root: string
  analysedAt: string
}

/** A gap is not a defect, so severity here means how much adopting it would
 *  matter rather than how broken anything is. Both sides of the marketplace
 *  wanting it outranks one. */
function severityOf(g: CapabilityGap): DocFinding['severity'] {
  if (g.side === 'both') return 'high'
  return g.side === 'provider' ? 'medium' : 'low'
}

function gapToFinding(g: CapabilityGap): DocFinding {
  return {
    id: g.id,
    title: g.capability,
    area: g.competitors.join(', '),
    severity: severityOf(g),
    // The grade is about the competitor claim, which is the part that was not
    // researched. Never "verified" on a seeded row.
    confidence: g.evidence === 'confirmed' ? 'verified' : 'unverified',
    detail: `${g.why} The intent behind it: ${g.intent}`,
    files: [],
    because: `${g.because} ${g.source}`,
    next: `${g.recommendation} ${g.next}`,
    isAbsence: true,
    prompt: g.prompt,
    tag: g.side === 'both' ? 'both sides' : g.side,
  }
}

/** What was checked and not reported. A short list is only trustworthy beside
 *  the list of things it considered and dismissed. */
function checkedTable(r: VentureReport): string {
  const rows = [
    ...r.present.map((p) => [p.capability, 'already in the product', p.files[0] ?? ''] as const),
    ...r.unknown.map((u) => [u.capability, 'cannot be detected automatically', ''] as const),
  ]
  if (rows.length === 0) {
    return '<p class="reading">Every capability in the catalogue is reported below as a gap. '
      + 'Nothing was found already present, which is worth confirming before acting.</p>'
  }
  return `<table class="aud">
    <thead><tr><th>Considered and not reported</th><th>Why</th></tr></thead>
    <tbody>${rows.map(([cap, why, where]) => `<tr>
      <td class="stage">${esc(cap)}${where ? `<br /><span class="site">${esc(where)}</span>` : ''}</td>
      <td><span class="ev ${why.startsWith('already') ? 'ok' : 'warn'}">${esc(why)}</span></td>
    </tr>`).join('')}</tbody></table>`
}

function checkedMarkdown(r: VentureReport): string[] {
  if (r.present.length === 0 && r.unknown.length === 0) {
    return ['_Every capability in the catalogue is reported below as a gap._']
  }
  return [
    '| Considered and not reported | Why | Seen in |',
    '| --- | --- | --- |',
    ...r.present.map((p) => `| ${cell(p.capability)} | already in the product | \`${cell(p.files[0] ?? '')}\` |`),
    ...r.unknown.map((u) => `| ${cell(u.capability)} | cannot be detected automatically | — |`),
  ]
}

export function ventureDocSpec(report: VentureReport, meta: VenturePdfMeta): DocSpec {
  const n = report.gaps.length
  const both = report.gaps.filter((g) => g.side === 'both').length

  return {
    kicker: 'Competitive gaps',
    h1: n === 0
      ? 'Nothing in the catalogue is missing from this product.'
      : `${n} capabilit${n === 1 ? 'y' : 'ies'} competitors offer and this product does not.`,
    period: meta.root,
    standfirst: `${report.considered} capabilities checked against the source; ${n} not found, `
      + `${report.present.length} already present, ${report.unknown.length} not testable. `
      + 'Availability, discovery, payment collection, link previews and journey gaps are '
      + 'deliberately excluded — they are findings in the other reports, not competitive gaps. '
      + `${report.researched} of ${report.considered} competitor claims have been researched; the `
      + 'rest are category knowledge and are marked unverified.',
    meta: [
      { k: 'Gaps', v: String(n) },
      { k: 'Wanted by both sides', v: String(both) },
      { k: 'Competitor claims researched', v: `${report.researched} of ${report.considered}` },
    ],
    runHead: 'POSCHI / Competitive gaps',
    handling: 'internal business intelligence · read-only · derived from source',
    at: report.ranAt,
    title: 'POSCHI competitive gaps',
    tocDeck: 'What competitors let people do, what this product does not, and what to build.',
    tocBand: {
      k: 'What the competitor column is worth', i: 'info',
      v: 'The services named are real and the capabilities are widely understood. Nothing was '
        + 'fetched from any of them in producing this, so each row is a starting point for '
        + 'research rather than a sourced claim — and is marked unverified until somebody records '
        + 'where they checked.',
    },
    before: [{
      name: 'What was checked and left out',
      h2: 'A short list is only worth having beside what it dismissed.',
      deck: 'Capabilities already in the product, and ones no detector can test for.',
      body: checkedTable(report),
      md: checkedMarkdown(report),
      band: {
        k: 'How absence was established', i: 'triangleAlert',
        v: 'By searching the source for the shapes each capability leaves behind. That means "not '
          + 'in the files read" rather than "not in the product", and the files read are a folder '
          + 'with no commit. Confirm each gap against the running product before building — it '
          + 'takes minutes and this report is worth exactly that step.',
      },
    }],
    findings: report.gaps.map(gapToFinding),
    tagLabel: 'Wanted by',
    findingsDeck: 'Severity is how much adopting it would matter. Confidence is how well the '
      + 'competitor claim is supported. The third label says which side of the marketplace asks '
      + 'for it.',
    findingsBand: {
      k: 'A gap is not a reason', i: 'scale',
      v: 'A competitor having something is not why to build it — competitors ship mistakes, and a '
        + 'gap analysis that treats every gap as a deficiency copies other people\'s bad '
        + 'decisions. Each row names the user intent behind the capability, and that is the test.',
    },
    after: [{
      name: 'What would make this report stronger',
      h2: 'Three things, in order of what they are worth.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('info', 10)} Research the competitor column</div>
          <div class="b"><p>Open each service's pricing page and help centre and record where the
            capability was confirmed. A claim corroborated by three independent sources outranks
            one recalled from category knowledge, and the report grades it accordingly.</p></div></div>
        <div class="rec-item"><div class="k">${icon('users', 10)} Ask ten of your own users</div>
          <div class="b"><p>The intent column is reasoning about what people in this category want.
            Ten conversations replace all of it with evidence, and would reorder this list.</p></div></div>
        <div class="rec-item"><div class="k">${icon('route', 10)} Point the analysis at a clone</div>
          <div class="b"><p>Every absence here says "not in the files read". A commit turns each
            one into a checkable claim about a revision.</p></div></div>
      </div>`,
      md: [
        '- **Research the competitor column.** Open each service\'s pricing page and help centre and',
        '  record where the capability was confirmed. A claim corroborated by three independent',
        '  sources outranks one recalled from category knowledge.',
        '- **Ask ten of your own users.** The intent column is reasoning about what people in this',
        '  category want. Ten conversations replace all of it with evidence, and would reorder this',
        '  list.',
        '- **Point the analysis at a clone.** Every absence here says "not in the files read". A',
        '  commit turns each one into a checkable claim about a revision.',
      ],
      band: {
        k: 'The cheapest of the three', i: 'compass',
        v: 'The user conversations. They cost a week of somebody\'s afternoons and they decide the '
          + 'order of everything above, which no amount of competitor research can.',
      },
    }],
  }
}

export async function renderVentureReportPdf(
  report: VentureReport,
  meta: VenturePdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(ventureDocSpec(report, meta), {
    at: report.ranAt,
    title: 'POSCHI competitive gaps',
    subject: `Capabilities competitors offer, checked against ${meta.root}`,
    what: 'competitive gap report',
  })
}

export function renderVentureReportMarkdown(
  report: VentureReport,
  meta: VenturePdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(ventureDocSpec(report, meta), { what: 'competitive gap report' })
}
