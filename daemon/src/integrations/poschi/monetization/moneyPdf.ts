// daemon/src/integrations/poschi/monetization/moneyPdf.ts
//
// The monetization inventory as a file that leaves the building.
//
// ── This one quotes source lines, which raises the stakes ────────────────────
//
// The other reports name files. This prints SNIPPETS — the lines an author
// marked as unfinished, taken from code that handles payments. Payment code is
// where a test card number, a support address or a customer reference is most
// likely to be sitting on the line next to the comment.
//
// So the snippets go through the same scan as everything else, and a document
// that trips it is refused rather than redacted.

import { createHash } from 'node:crypto'
import { htmlToPdf } from '../reports/htmlPdf.js'
import { documentStrings, screen } from '../reports/documentGate.js'
import { buildMoneyReportHtml, type MoneyReportMeta } from './moneyReportHtml.js'
import type { MonetizationReport } from './analyse.js'

export interface MoneyPdfRejection {
  path: string
  detail: string
}

export type MoneyPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; findings: number; collects: boolean }
  | { ok: false; rejections: MoneyPdfRejection[] }

/** Every string this document renders that came from the source tree. */
export function moneyStrings(
  report: MonetizationReport,
  meta: MoneyReportMeta,
): Array<[string, string]> {
  const out: Array<[string, string]> = [['root', meta.root]]
  for (const f of report.findings) {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    // Printed by the finding block and, until now, not listed.
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    out.push([`${f.id}.area`, f.area])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  const s = report.surfaces
  s.named.forEach((n, i) => out.push([`named[${i}]`, n]))
  s.processors.forEach((p, i) => out.push([`processors[${i}]`, p]))
  s.priceSites.forEach((p, i) => out.push([`priceSites[${i}]`, p]))
  s.webhooks.forEach((p, i) => out.push([`webhooks[${i}]`, p]))
  s.revenueAggregation.forEach((p, i) => out.push([`revenueAggregation[${i}]`, p]))
  // The snippets, which is the part most likely to carry something.
  s.chargeSites.forEach((c, i) => {
    out.push([`chargeSites[${i}].path`, c.path], [`chargeSites[${i}].snippet`, c.snippet])
  })
  s.placeholders.forEach((p, i) => {
    out.push([`placeholders[${i}].path`, p.path], [`placeholders[${i}].snippet`, p.snippet])
  })
  return out
}

export async function renderMoneyReportPdf(
  report: MonetizationReport,
  meta: MoneyReportMeta,
): Promise<MoneyPdfResult> {
  const built = buildMoneyReportHtml(report, meta)

  const rejections = screen(
    [...moneyStrings(report, meta), ...documentStrings(built.html)],
    (label) => `contains what looks like ${label}. This inventory quotes lines from payment `
      + 'code, which is where a test card, a support address or a customer reference tends to '
      + 'sit next to the comment being quoted.',
  )

  if (rejections.length > 0) return { ok: false, rejections }

  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(meta.analysedAt) || 0),
    title: 'POSCHI monetization inventory',
    subject: `What the product does about money, derived from ${meta.root}`,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    findings: report.findings.length,
    collects: report.surfaces.processors.length > 0 || report.surfaces.chargeSites.length > 0,
  }
}
