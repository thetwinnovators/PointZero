// daemon/src/integrations/poschi/reports/export.ts
//
// The record of a report having been turned into a file.
//
// ── Why an export is a record and not just a buffer ──────────────────────────
//
// Everything downstream refers to "the approved PDF". That phrase only means
// something if there is a row saying which bytes those were. The hash is what
// turns a description into a thing: the file uploaded to Drive can be checked
// against the file that was approved, and a re-render that differs by a byte
// stops being the same document.
//
// ── The filename is derived, never supplied ──────────────────────────────────
//
// A filename reaches a filesystem, a Content-Disposition header and a Drive
// object name. Built from anything a sender or a user typed it is a path
// traversal and a header injection at once, for no benefit whatsoever — nobody
// needs to choose this name.

import { createHash } from 'node:crypto'
import { renderReportPdf, type PdfRejection } from './pdf.js'
import {
  POSCHI_SCOPE, isDeliverable,
  type ExportFormat, type PoschiIntelligenceReport, type PoschiReportExport,
} from './types.js'

export type ExportRejectionCode =
  | 'report_not_exportable'
  | 'wrong_scope'
  | 'restricted_content'
  | 'render_failed'

export interface ExportRejection {
  code: ExportRejectionCode
  path?: string
  detail: string
}

export type ExportResult =
  | { ok: true; record: PoschiReportExport; bytes: Buffer }
  | { ok: false; rejections: ExportRejection[] }

/** The period end rather than today's date.
 *
 *  Deterministic is the point: rendering the same report version twice must
 *  produce the same filename, and "today" would rename a file simply for having
 *  been exported on a different day. The period is also what a reader is
 *  actually looking for when they scan a folder. */
export function exportFilename(report: Pick<PoschiIntelligenceReport, 'period' | 'version'>, format: ExportFormat): string {
  const day = String(report.period?.end ?? '').slice(0, 10)
  const safeDay = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : 'undated'
  const version = Number.isFinite(report.version) ? Math.trunc(report.version) : 0
  return `poschi-intelligence-report-${safeDay}-v${version}.${format === 'pdf' ? 'pdf' : 'md'}`
}

/**
 * Render a report and record the result.
 *
 * Only a report the owner has reviewed may be exported. Exporting a draft
 * produces a document indistinguishable from a finished one the moment it
 * leaves this process — the state is on the record, not on the file.
 */
export async function exportReportPdf(input: {
  report: PoschiIntelligenceReport
  requestedByUserId?: string
  now?: Date
  id?: string
}): Promise<ExportResult> {
  const { report } = input
  const now = input.now ?? new Date()
  const rejections: ExportRejection[] = []

  if (report.domainScope !== POSCHI_SCOPE) {
    rejections.push({
      code: 'wrong_scope',
      path: 'domainScope',
      detail: `report is scoped "${report.domainScope}", not "${POSCHI_SCOPE}"`,
    })
  }
  if (!isDeliverable(report.state)) {
    rejections.push({
      code: 'report_not_exportable',
      detail: `report is "${report.state}" — only a reviewed report may be exported, because a PDF of a draft `
        + 'is indistinguishable from a PDF of a finished report once it leaves here',
    })
  }
  if (rejections.length > 0) return { ok: false, rejections }

  const rendered = await renderReportPdf(report)
  if (!rendered.ok) {
    return {
      ok: false,
      rejections: rendered.rejections.map((r: PdfRejection) => ({
        code: 'restricted_content' as const,
        path: r.path,
        detail: r.detail,
      })),
    }
  }

  const iso = now.toISOString()
  const record: PoschiReportExport = {
    id: input.id ?? `pexp_${now.getTime().toString(36)}_${createHash('sha256')
      .update(rendered.sha256).digest('hex').slice(0, 6)}`,
    domainScope: POSCHI_SCOPE,
    reportId: report.id,
    reportVersion: report.version,
    format: 'pdf',
    status: 'generated',
    classification: report.classification,
    privacyLevel: report.privacyLevel,
    generatedBy: 'poschi-report-export',
    requestedByUserId: input.requestedByUserId,
    filename: exportFilename(report, 'pdf'),
    sha256: rendered.sha256,
    bytes: rendered.bytes.length,
    generatedAt: iso,
    createdAt: iso,
  }

  return { ok: true, record, bytes: rendered.bytes }
}

/**
 * Whether a file still matches the export it claims to be.
 *
 * Called before an upload and before a send. The export record is what an
 * approval binds to, so a buffer that no longer hashes to it is a different
 * document however it got that way — a re-render, a truncated read, a swap.
 */
export function exportMatches(record: Pick<PoschiReportExport, 'sha256' | 'bytes'>, bytes: Buffer): boolean {
  if (!record.sha256) return false
  if (typeof record.bytes === 'number' && record.bytes !== bytes.length) return false
  return createHash('sha256').update(bytes).digest('hex') === record.sha256
}
