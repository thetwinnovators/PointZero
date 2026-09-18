// daemon/src/integrations/poschi/errors/errorPdf.ts
//
// The error digest as a file that leaves the building.
//
// ── The same gate, for a payload that needs it more ──────────────────────────
//
// The weekly report's export scans every renderable string before a byte is
// written, because a PDF is the hardest artefact to recall: it gets attached,
// forwarded, and sits in somebody's Drive long after the record it came from
// was superseded. An error digest needs that more, not less. Its content was
// written by code capturing whatever was in scope at the moment something
// broke, which is precisely when a query parameter, an address or a record id
// ends up in a string.
//
// The ingest gate already refused those at the door. This is the second one,
// and it exists because the two guard different things: ingest decides what may
// be stored, this decides what may be sent. A group assembled here from stored
// parts — a derived fingerprint, a prompt built from stage names — never passed
// through the first gate in the shape it has now.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { htmlToPdf } from '../reports/htmlPdf.js'
import { buildErrorReportHtml } from './errorReportHtml.js'
import { errorGroupStrings } from './triage.js'
import { errorPromptStrings } from './errorPrompts.js'
import { REQUIRED_PRIVACY_LEVEL } from '../ingest/schema.js'
import type { PoschiErrorReportInput } from '../ingest/errorSchema.js'

export interface ErrorPdfRejection {
  path: string
  detail: string
}

export type ErrorPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; groups: number; prompts: number }
  | { ok: false; rejections: ErrorPdfRejection[] }

/**
 * A digest as a PDF, or a refusal.
 *
 * The stamp is the digest's own `generatedAt`, never the clock: two renders of
 * one digest have to produce one file, or nothing downstream could ever show
 * that a document is the one somebody read.
 */
export async function renderErrorReportPdf(
  report: PoschiErrorReportInput,
): Promise<ErrorPdfResult> {
  const rejections: ErrorPdfRejection[] = []

  if (report.privacyLevel !== REQUIRED_PRIVACY_LEVEL) {
    rejections.push({
      path: 'privacyLevel',
      detail: `digest is "${report.privacyLevel}", not "${REQUIRED_PRIVACY_LEVEL}" — an error report `
        + 'carries groups of failures, never the sessions they happened in',
    })
  }

  // Built first, then scanned: the groups and the prompts are assembled here
  // from stored parts, so scanning the inbound payload alone would check a
  // shape that no longer exists by the time anything is printed.
  const built = buildErrorReportHtml(report)

  const strings: Array<[string, string]> = [
    ['reportId', report.reportId],
    ['sourceSystem', report.sourceSystem],
    ...errorGroupStrings(built.groups),
    ...errorPromptStrings(built.prompts),
  ]
  for (const [path, text] of strings) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. An error digest is aggregate-only, and a PDF is `
          + 'the artefact hardest to recall once it has been sent.',
      })
    }
  }

  if (rejections.length > 0) return { ok: false, rejections }

  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(report.generatedAt) || 0),
    title: `POSCHI error digest ${report.reportId}`,
    subject: `Errors reported ${report.period.from} to ${report.period.to}`,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    groups: built.groups.length,
    prompts: built.prompts.length,
  }
}
