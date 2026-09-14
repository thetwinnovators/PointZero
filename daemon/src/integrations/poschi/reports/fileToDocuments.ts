// daemon/src/integrations/poschi/reports/fileToDocuments.ts
//
// Filing a finished report where the user actually reads things.
//
// ── Why the document is markdown and not the PDF ────────────────────────────
//
// My Documents renders text. A report filed there as bytes would be a row with
// a download button and nothing to read — unsearchable, unquotable, and
// invisible to anything that looks at document content. So the document holds
// the report as markdown and the PDF sits beside it, linked.
//
// ── Idempotent by report id and version ─────────────────────────────────────
//
// The document id is derived from the report, so re-filing the same version
// overwrites rather than accumulating. A regenerated v2 files separately,
// because it is a different document — the earlier one was read, and possibly
// sent, and deleting it would erase what somebody was shown.

import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { renderReportMarkdown } from './markdown.js'
import { exportReportPdf } from './export.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from './types.js'

/** The folder as it appears in My Documents. Fixed id, so every report lands in
 *  the same one rather than making a folder per run. */
export const POSCHI_FOLDER_ID = 'folder_poschi_intelligence'
export const POSCHI_FOLDER_NAME = 'POSCHI'

/** Where the PDFs live. Outside the repo and outside any web root — the
 *  serving route reads by filename from here and nowhere else. */
export function reportsDir(configDir: string): string {
  return join(configDir, 'poschi-reports')
}

/** Separates the report identity from the delivered filename inside one stored
 *  name. Two underscores, because a report id may contain one. */
const STORED_SEPARATOR = '__'

/** The on-disk name: unique per report AND version, unlike the delivered one.
 *
 *  Dots are stripped from the id rather than kept, so no id can ever put `..`
 *  in a path — the delivered half is already derived, never supplied. A file
 *  that cannot be served is as broken as one written in the wrong place, and
 *  `resolveReportPath` refuses `..` outright. */
export function storedPdfName(reportId: string, version: number, deliveredName: string): string {
  const safeId = String(reportId ?? '').replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80) || 'report'
  const safeVersion = Number.isFinite(version) ? Math.trunc(version) : 0
  return `${safeId}_v${safeVersion}${STORED_SEPARATOR}${deliveredName}`
}

/** The name a browser should save it as — the delivered one, recovered from
 *  the stored name. Falls back to the stored name when there is no separator,
 *  so a file written before this existed still downloads sensibly. */
export function downloadNameFor(storedName: string): string {
  const at = storedName.indexOf(STORED_SEPARATOR)
  return at >= 0 ? storedName.slice(at + STORED_SEPARATOR.length) : storedName
}

/** What the knowledge store needs, narrowed to the three calls this uses. */
export interface DocumentStore {
  listFolders(): Array<{ id: string; name?: string }>
  upsertFolder(folder: { id: string; name: string; [k: string]: unknown }): unknown
  upsertDocument(doc: { id: string; [k: string]: unknown }): unknown
}

export interface FiledReport {
  documentId: string
  folderId: string
  /** The name on disk and in the URL. Unique per report and version. */
  pdfFilename: string
  /** The name a download should carry — what the spec fixes. */
  deliveredFilename: string
  pdfPath: string
  pdfSha256: string
  markdownSha256: string
  /** True when this run created the folder. Empty on every run after the
   *  first, and worth surfacing: a folder that keeps being recreated means
   *  something is deleting it. */
  createdFolder: boolean
}

export type FileResult =
  | { ok: true; filed: FiledReport }
  | { ok: false; rejections: Array<{ path: string; detail: string }> }

/**
 * Render, save and file one report.
 *
 * Both renderings run their own PII gate, and either refusing stops the whole
 * thing — a report unfit for a PDF is unfit for the document store, which is
 * the easier of the two to paste somewhere else.
 */
export async function fileReportToDocuments(input: {
  report: PoschiIntelligenceReport
  store: DocumentStore
  configDir: string
  now?: Date
}): Promise<FileResult> {
  const { report, store, configDir } = input
  const now = input.now ?? new Date()

  if (report.domainScope !== POSCHI_SCOPE) {
    return { ok: false, rejections: [{ path: 'domainScope', detail: `report is scoped "${report.domainScope}"` }] }
  }

  const md = renderReportMarkdown(report)
  if (!md.ok) return { ok: false, rejections: md.rejections }

  const pdf = await exportReportPdf({ report, now })
  if (!pdf.ok) {
    return { ok: false, rejections: pdf.rejections.map((r) => ({ path: r.path ?? '', detail: r.detail })) }
  }

  const dir = reportsDir(configDir)
  mkdirSync(dir, { recursive: true })
  // The stored name is NOT the delivered name, and it has to differ.
  //
  // `exportFilename` derives from the period end and version, which is right
  // for a file somebody is sent — it is what they want to see in a download —
  // and wrong for a shared directory, because two different reports can cover
  // periods ending on the same day. Filing three reports produced two files:
  // one overwrote another, and its document then linked to a different
  // report's PDF. Found by counting the files against the documents.
  //
  // So the report id goes in the stored name, and the route puts the delivered
  // name back in the Content-Disposition, which is what the browser saves as.
  const storedName = storedPdfName(report.id, report.version, pdf.record.filename)
  const pdfPath = join(dir, storedName)
  writeFileSync(pdfPath, pdf.bytes)

  const existing = store.listFolders().some((f) => f.id === POSCHI_FOLDER_ID)
  if (!existing) {
    store.upsertFolder({
      id: POSCHI_FOLDER_ID,
      name: POSCHI_FOLDER_NAME,
      createdAt: now.toISOString(),
      // Not shared. A folder of a client's business intelligence is not
      // something to hand round by default.
      shared: false,
    })
  }

  // Derived from the report, so re-filing the same version overwrites and a
  // regenerated version files beside it rather than replacing what was read.
  const documentId = `doc_poschi_${report.id}_v${report.version}`

  store.upsertDocument({
    id: documentId,
    title: `${report.title} (${report.period.start} to ${report.period.end})`,
    folderId: POSCHI_FOLDER_ID,
    tags: ['poschi', 'intelligence report', report.criticReview?.recommendation ?? 'unreviewed'],
    excerpt: report.executiveSummary.slice(0, 280),
    sourceType: 'poschi_report',
    // The PDF, served by the daemon from the directory above. A path rather
    // than the bytes: the document store is for things that are read, and a
    // 13KB base64 blob in a text column is neither read nor searchable.
    url: `/poschi/reports/${encodeURIComponent(storedName)}`,
    createdAt: report.createdAt,
    updatedAt: now.toISOString(),
    content: {
      plainText: md.markdown,
      normalizedMarkdown: md.markdown,
      raw: null,
    },
    // Kept on the document so a reader can check the file they downloaded is
    // the file this record describes.
    poschi: {
      domainScope: POSCHI_SCOPE,
      reportId: report.id,
      reportVersion: report.version,
      pdfFilename: pdf.record.filename,
      storedFilename: storedName,
      pdfSha256: pdf.record.sha256,
      criticRecommendation: report.criticReview?.recommendation ?? null,
      causalConfidence: report.criticReview?.causalConfidence ?? null,
    },
  })

  return {
    ok: true,
    filed: {
      documentId,
      folderId: POSCHI_FOLDER_ID,
      pdfFilename: storedName,
      deliveredFilename: pdf.record.filename,
      pdfPath,
      pdfSha256: pdf.record.sha256!,
      markdownSha256: md.sha256,
      createdFolder: !existing,
    },
  }
}

/** Resolve a requested filename inside the reports directory.
 *
 *  Returns null for anything that escapes it. The filename arrives from a URL,
 *  which makes it attacker-controlled text, and `../` is the whole attack. */
export function resolveReportPath(configDir: string, filename: string): string | null {
  const name = String(filename ?? '')
  if (!/^[A-Za-z0-9._-]+\.pdf$/.test(name)) return null
  if (name.includes('..')) return null
  const path = join(reportsDir(configDir), name)
  return existsSync(path) ? path : null
}
