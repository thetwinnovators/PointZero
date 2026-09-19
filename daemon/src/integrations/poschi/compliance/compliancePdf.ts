// daemon/src/integrations/poschi/compliance/compliancePdf.ts
//
// The compliance exposure report as a document.
//
// ── The caveat is the cover, not a footnote ──────────────────────────────────
//
// A document titled "compliance" that opens with findings reads as a verdict,
// and a verdict from software is exactly what nobody should act on here. So the
// first thing on the page says this is not legal advice, the second says what
// it actually did — found the shapes in the code that attract a federal rule —
// and only then the exposures.
//
// ── Why the exposure table comes before the findings ─────────────────────────
//
// Which regimes apply at all is decided by what the product does: a product
// that takes no payment has no PCI scope, one that sends no SMS has no TCPA
// exposure. Printing findings without that map invites somebody to read every
// row as equally applicable.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import { renderDocMarkdown, cell, type DocMarkdownResult } from '../reports/findingsMarkdown.js'
import type { DocSpec } from '../reports/findingsDoc.js'
import type { ComplianceReport } from './analyse.js'

export interface CompliancePdfMeta {
  root: string
  analysedAt: string
}

/** What the product does, and therefore which rules attach. */
function exposureRows(r: ComplianceReport): Array<[string, string, boolean]> {
  const e = r.exposure
  return [
    ['Sells subscriptions', e.subscriptions ? 'yes' : 'no', e.subscriptions],
    ['Has a cancellation path in code', e.cancelPath ? 'yes' : 'no', e.cancelPath],
    ['Sends email', e.sendsEmail ? 'yes' : 'no', e.sendsEmail],
    ['Sends SMS', e.sendsSms ? 'yes' : 'no', e.sendsSms],
    ['Takes payment', e.collectsPayment ? 'yes' : 'no', e.collectsPayment],
    ['Pays providers', e.paysProviders ? 'yes' : 'no', e.paysProviders],
    ['Presents a privacy notice', e.hasPrivacyNotice ? 'yes' : 'no', e.hasPrivacyNotice],
    ['Presents terms', e.hasTerms ? 'yes' : 'no', e.hasTerms],
    ['Establishes age at signup', e.ageGate ? 'yes' : 'no', e.ageGate],
    ['Route-level access control', e.routeGuards ? 'yes' : 'no', e.routeGuards],
  ]
}

function exposureTable(r: ComplianceReport): string {
  return `<table class="aud">
    <thead><tr><th>What the code shows this product doing</th><th>Found</th></tr></thead>
    <tbody>${exposureRows(r).map(([k, v, ok]) => `<tr>
      <td class="stage">${esc(k)}</td>
      <td><span class="ev ${ok ? 'ok' : 'bad'}">${esc(v)}</span></td>
    </tr>`).join('')}</tbody></table>`
}

function exposureMarkdown(r: ComplianceReport): string[] {
  return [
    '| What the code shows this product doing | Found |',
    '| --- | --- |',
    ...exposureRows(r).map(([k, v]) => `| ${cell(k)} | ${cell(v)} |`),
  ]
}

export function complianceDocSpec(report: ComplianceReport, meta: CompliancePdfMeta): DocSpec {
  const high = report.findings.filter((f) => f.severity === 'high').length
  const absences = report.findings.filter((f) => f.isAbsence).length

  return {
    kicker: 'Compliance exposure',
    h1: high > 0
      ? `${high} exposure${high === 1 ? '' : 's'} worth a lawyer's afternoon.`
      : 'No high exposure was found in the code.',
    period: meta.root,
    standfirst: report.caveat,
    meta: [
      { k: 'Findings', v: String(report.findings.length) },
      { k: 'High', v: String(high) },
      { k: 'Resting on an absence', v: String(absences) },
    ],
    runHead: 'POSCHI / Compliance exposure',
    handling: 'internal · not legal advice · derived from source',
    at: meta.analysedAt,
    title: 'POSCHI compliance exposure',
    tocDeck: 'Which federal rules this product\'s own code attracts, and what the code would need '
      + 'to show.',
    tocBand: {
      k: 'Read this as a list of questions', i: 'triangleAlert',
      v: 'Nobody producing this is a lawyer, and nothing in it is a legal opinion. It finds the '
        + 'shapes in the code that a rule attaches to. Whether POSCHI complies depends on how the '
        + 'business actually runs, and several findings turn entirely on facts no repository holds.',
    },
    before: [{
      name: 'What the product does',
      h2: 'Which rules apply at all is decided here.',
      deck: 'A product that takes no payment has no card-data scope. The map comes before the list.',
      body: exposureTable(report),
      md: exposureMarkdown(report),
      band: {
        k: 'Absence is weaker in this report than in any other', i: 'info',
        v: 'An unsubscribe link is usually added by the mail provider; terms are often served as a '
          + 'static page outside the application; consent is frequently recorded by a third party. '
          + 'Every finding below that rests on something not being in the files says what would '
          + 'innocently explain it.',
      },
    }],
    findings: report.findings.map((f) => ({
      id: f.id,
      title: f.title,
      area: f.area,
      severity: f.severity,
      confidence: f.confidence,
      detail: f.detail,
      files: f.files,
      because: f.because,
      next: f.next,
      isAbsence: f.isAbsence,
      prompt: f.prompt ?? null,
    })),
    findingsDeck: 'Severity is what it would cost. Confidence is how well the code supports it. '
      + 'Several of the most expensive items carry the lowest confidence, because the code cannot '
      + 'answer them.',
    findingsBand: {
      k: 'The two worth a lawyer before a developer', i: 'scale',
      v: 'Provider classification and anything involving minors. Both turn on how the business '
        + 'operates rather than on what the code does, both are expensive to get wrong, and '
        + 'neither has an implementation prompt here for that reason.',
    },
    after: [{
      name: 'What this cannot tell you',
      h2: 'Most of what a claim would actually be about.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('users', 10)} How the business operates</div>
          <div class="b"><p>Provider classification turns on control: who sets the price, who sets
            the hours, who sets the standards. Every one of those is a business decision that no
            repository records, and each moves the answer.</p></div></div>
        <div class="rec-item"><div class="k">${icon('fileText', 10)} What the documents say</div>
          <div class="b"><p>A privacy notice describing practices the product does not follow is
            itself an exposure. Whether the words match the data model needs a person reading both
            side by side.</p></div></div>
        <div class="rec-item"><div class="k">${icon('scale', 10)} Which jurisdictions apply</div>
          <div class="b"><p>State privacy laws, gift card rules and auto-renewal statutes vary and
            attach by where customers are, not by where the company is. Nothing in the code says
            where anybody is.</p></div></div>
      </div>`,
      md: [
        '- **How the business operates.** Provider classification turns on control: who sets the',
        '  price, the hours, the standards. None of that is in a repository, and each moves the',
        '  answer.',
        '- **What the documents say.** A privacy notice describing practices the product does not',
        '  follow is itself an exposure. Whether the words match the data model needs a person',
        '  reading both side by side.',
        '- **Which jurisdictions apply.** State privacy laws, gift card rules and auto-renewal',
        '  statutes attach by where customers are, not where the company is. Nothing in the code',
        '  says where anybody is.',
      ],
      band: {
        k: 'The cheapest way to use this', i: 'compass',
        v: 'Take the high-severity rows to counsel as a list of questions rather than as findings. '
          + 'An hour spent on provider classification and subscription disclosure is worth more '
          + 'than any code change on this page.',
      },
    }],
  }
}

export async function renderComplianceReportPdf(
  report: ComplianceReport,
  meta: CompliancePdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(complianceDocSpec(report, meta), {
    at: meta.analysedAt,
    title: 'POSCHI compliance exposure',
    subject: `Compliance exposure derived from ${meta.root}`,
    what: 'compliance report',
  })
}

export function renderComplianceReportMarkdown(
  report: ComplianceReport,
  meta: CompliancePdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(complianceDocSpec(report, meta), { what: 'compliance report' })
}
