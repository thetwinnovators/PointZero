// daemon/src/integrations/poschi/quality/qualityPdf.ts
//
// The engineering review as a file that leaves the building.
//
// ── The gate matters more here than anywhere else in this integration ────────
//
// This document names files that were flagged for containing something shaped
// like a private credential. It prints the PATH and never the value, and the
// analyser is built that way — but the path itself is the thing most likely to
// carry a name, and a review that quoted the secret it was warning about would
// be the joke that writes itself.
//
// So every string is scanned before a byte is written, the same as every other
// export here, and a document that trips the scan is refused rather than
// redacted: a redacted security review is one somebody reads around.

import { createHash } from 'node:crypto'
import { htmlToPdf } from '../reports/htmlPdf.js'
import { documentStrings, screen } from '../reports/documentGate.js'
import { buildQualityReportHtml, type QualityReportMeta } from './qualityReportHtml.js'
import type { QualityReport } from './analyse.js'

export interface QualityPdfRejection {
  path: string
  detail: string
}

export type QualityPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; findings: number; high: number }
  | { ok: false; rejections: QualityPdfRejection[] }

/** Every string this document renders that came from the source tree. */
export function qualityStrings(
  report: QualityReport,
  meta: QualityReportMeta,
): Array<[string, string]> {
  const out: Array<[string, string]> = [['root', meta.root]]
  for (const f of report.findings) {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    // Printed by the finding block and, until now, not listed. The reason a
    // credential finding is only "indicated" quotes where it was seen.
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    out.push([`${f.id}.area`, f.area])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  for (const o of report.metrics.outliers) out.push([`outlier:${o.path}`, o.path])
  if (report.metrics.largestFile) {
    out.push(['largestFile', report.metrics.largestFile.path])
  }
  for (const s of report.staleness) {
    out.push([`staleness:${s.expected}`, s.expected], [`staleness:${s.expected}.from`, s.knownFrom])
  }
  return out
}

export async function renderQualityReportPdf(
  report: QualityReport,
  meta: QualityReportMeta,
): Promise<QualityPdfResult> {
  // The staleness table and the metric strip carry file paths that reach the
  // page without passing through the list above, so the document is screened
  // with it.
  const built = buildQualityReportHtml(report, meta)

  const rejections = screen(
    [...qualityStrings(report, meta), ...documentStrings(built.html)],
    (label) => `contains what looks like ${label}. This review is assembled from a source tree `
      + 'and names files it flagged — the path is exactly where a name tends to be.',
  )

  if (rejections.length > 0) return { ok: false, rejections }

  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(meta.analysedAt) || 0),
    title: 'POSCHI engineering quality',
    subject: `Engineering review derived from ${meta.root}`,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    findings: report.findings.length,
    high: report.findings.filter((f) => f.severity === 'high').length,
  }
}
