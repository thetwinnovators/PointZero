// daemon/src/integrations/poschi/ingest/import.ts
//
// Taking a Poschi report in, however it arrived.
//
// ── One gate, two doors ──────────────────────────────────────────────────────
//
// A hand-uploaded file and an emailed attachment reach this function at exactly
// the same point, and everything after that point is identical: the same schema
// validation, the same refusal of raw records, the same dedupe keys. A manual
// path with its own looser checks would not be a convenience, it would be the
// hole — the way to get a report with customer names into the store is to
// upload it by hand rather than email it.
//
// ── What the two doors do NOT share ──────────────────────────────────────────
//
// Provenance. An emailed report was sent by a verified address, over a
// connection Google authenticated, to a mailbox nobody else writes to. An
// uploaded file was chosen by whoever was sitting at the machine. Those are
// different claims about where a number came from, and the analysis that rests
// on them inherits the difference — so the import record says which, and the
// report carries it through to the PDF.
//
// Stating it is the whole point. A manual import is perfectly legitimate; what
// would not be legitimate is a report that reads as though Poschi sent it when
// somebody dropped a file onto a page.

import { createHash } from 'node:crypto'
import { checkReportInput, type IngestRejection, type PoschiReportInput } from './schema.js'
import { checkAttachment, type ValidatedAttachment } from './attachment.js'
import { duplicateOf, ingestionKey, type DuplicateReason, type SeenKeys } from './envelope.js'
import { POSCHI_SCOPE } from '../reports/types.js'

export type ImportSource =
  | {
      kind: 'gmail'
      messageId: string
      from: string
      receivedAt: string
      /** Whether Google's own DKIM and DMARC verdicts passed. Recorded rather
       *  than assumed — a message that arrived unauthenticated is a different
       *  kind of evidence from one that did not. */
      authenticated: boolean
      labelled: boolean
    }
  | {
      kind: 'manual_upload'
      /** What the uploader called it. Display only; never touches a path. */
      filename: string
      uploadedAt: string
      uploadedBy?: string
    }

export type ImportStatus = 'accepted' | 'rejected' | 'duplicate'

export interface PoschiReportImport {
  id: string
  domainScope: typeof POSCHI_SCOPE

  reportId: string
  schemaVersion: string
  period: { from: string; to: string; timezone: string }

  source: ImportSource
  /** SHA-256 of the bytes as they arrived. The dedupe key, and what an audit
   *  record pins so "the same report" is distinguishable from "a report with
   *  the same id". */
  contentSha256: string
  /** Content-addressed, so the same report arriving by both doors resolves to
   *  one import rather than two analyses of one week. */
  ingestionKey: string

  status: ImportStatus
  duplicateOf?: DuplicateReason
  rejections?: IngestRejection[]

  /** How much the provenance is worth, in a sentence. Travels onto the report
   *  so a reader of the PDF knows which door it came through. */
  provenanceNote: string

  createdAt: string
}

export type ImportResult =
  | { ok: true; record: PoschiReportImport; report: PoschiReportInput; attachment: ValidatedAttachment }
  | { ok: false; record: PoschiReportImport }

/** One sentence a reader of the finished report can act on. */
export function provenanceNoteFor(source: ImportSource): string {
  if (source.kind === 'gmail') {
    const authenticated = source.authenticated
      ? 'and Google confirmed its DKIM and DMARC'
      : 'but Google did NOT confirm its DKIM or DMARC, so the sender is unverified'
    return `Received by email from ${source.from} on ${source.receivedAt}, ${authenticated}.`
  }
  return `Uploaded by hand as "${source.filename}" on ${source.uploadedAt}`
    + `${source.uploadedBy ? ` by ${source.uploadedBy}` : ''}. Nothing verified that Poschi produced this file — `
    + 'the figures are trusted because a person vouched for the file, not because a system did.'
}

export interface ImportInput {
  /** The raw bytes exactly as they arrived. Hashed before anything parses
   *  them, so the dedupe key describes what was received rather than what
   *  survived a round trip through JSON. */
  content: Buffer
  filename: string
  declaredMime: string
  source: ImportSource
  seen: SeenKeys
  now?: Date
  id?: string
}

/**
 * Validate and record one inbound report.
 *
 * Always produces a record, including on refusal. A rejected import that leaves
 * no trace is indistinguishable from one that never happened, and the question
 * somebody actually asks is "did last Monday's report arrive?" — which an
 * absence cannot answer.
 */
export function importPoschiReport(input: ImportInput): ImportResult {
  const now = input.now ?? new Date()
  const iso = now.toISOString()
  const contentSha256 = createHash('sha256').update(input.content).digest('hex')

  const base = {
    id: input.id ?? `pimp_${now.getTime().toString(36)}_${contentSha256.slice(0, 6)}`,
    domainScope: POSCHI_SCOPE,
    source: input.source,
    contentSha256,
    provenanceNote: provenanceNoteFor(input.source),
    createdAt: iso,
  } as const

  const unknown = { reportId: '', schemaVersion: '', period: { from: '', to: '', timezone: '' } }

  // The file first. Parsing something that turned out to be an executable is
  // not a mistake worth making even once.
  const file = checkAttachment({
    filename: input.filename,
    declaredMime: input.declaredMime,
    content: input.content,
  })
  if (!file.ok) {
    return {
      ok: false,
      record: {
        ...base, ...unknown,
        ingestionKey: `poschi:unparsed:${contentSha256.slice(0, 32)}`,
        status: 'rejected',
        rejections: file.rejections.map((r) => ({ code: 'not_an_object' as const, path: '', detail: r.detail })),
      },
    }
  }
  if (file.attachment.role !== 'structured') {
    return {
      ok: false,
      record: {
        ...base, ...unknown,
        ingestionKey: `poschi:unparsed:${contentSha256.slice(0, 32)}`,
        status: 'rejected',
        rejections: [{
          code: 'not_an_object',
          path: '',
          detail: `${file.attachment.mime} is a preview format. A report is read from its structured data, `
            + 'never from a rendering of it.',
        }],
      },
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.content.toString('utf8'))
  } catch (e) {
    return {
      ok: false,
      record: {
        ...base, ...unknown,
        ingestionKey: `poschi:unparsed:${contentSha256.slice(0, 32)}`,
        status: 'rejected',
        rejections: [{
          code: 'not_an_object', path: '',
          detail: `the file is not valid JSON: ${String((e as Error).message).slice(0, 120)}`,
        }],
      },
    }
  }

  const check = checkReportInput(parsed, input.content.length)
  if (!check.ok) {
    // The report id is pulled out even on refusal, where there is one, so the
    // record can answer "did this week's report arrive and get turned away".
    const claimedId = String((parsed as any)?.report_id ?? '')
    return {
      ok: false,
      record: {
        ...base,
        reportId: claimedId,
        schemaVersion: String((parsed as any)?.schema_version ?? ''),
        period: unknown.period,
        ingestionKey: claimedId
          ? ingestionKey({ reportId: claimedId, attachmentHash: contentSha256 })
          : `poschi:unparsed:${contentSha256.slice(0, 32)}`,
        status: 'rejected',
        rejections: check.rejections,
      },
    }
  }

  const report = check.report
  const key = ingestionKey({ reportId: report.reportId, attachmentHash: contentSha256 })

  // Dedupe last, because a duplicate of something invalid is simply invalid,
  // and reporting it as "already seen" would hide the reason.
  const duplicate = duplicateOf(
    {
      messageId: input.source.kind === 'gmail' ? input.source.messageId : key,
      reportId: report.reportId,
      attachmentHash: contentSha256,
    },
    input.seen,
  )
  if (duplicate) {
    return {
      ok: false,
      record: {
        ...base,
        reportId: report.reportId,
        schemaVersion: report.schemaVersion,
        period: report.period,
        ingestionKey: key,
        status: 'duplicate',
        duplicateOf: duplicate,
      },
    }
  }

  return {
    ok: true,
    report,
    attachment: file.attachment,
    record: {
      ...base,
      reportId: report.reportId,
      schemaVersion: report.schemaVersion,
      period: report.period,
      ingestionKey: key,
      status: 'accepted',
    },
  }
}

/** The task that analyses an accepted import. Shaped so the Poschi Intelligence
 *  agent finds the report where it looks for it, and so the provenance travels
 *  with the work rather than being left behind in the import record. */
/**
 * The analysis task for a validated report.
 *
 * `opts` exists for regeneration. Re-running the analysis on the same payload
 * after the analysis itself has changed produces a DIFFERENT document, and
 * without a version to build it at, that document would carry the same
 * `report.id` and the same `version: 1` as the one it differs from. Two
 * documents claiming to be the same version of the same report is the exact
 * failure the version field exists to prevent — the approval binds to a hash of
 * the bytes, so the older approval would silently come to refer to a file
 * nobody had read.
 */
export function analysisTaskFor(
  record: PoschiReportImport,
  report: PoschiReportInput,
  opts: { version?: number; regeneratedFromTaskId?: string; reason?: string } = {},
) {
  return {
    title: opts.regeneratedFromTaskId
      ? `Regenerate Poschi report ${record.reportId} at v${opts.version ?? 1}`
      : `Analyse Poschi report ${record.reportId}`,
    objective: `analyse the poschi intelligence report for ${report.period.from} to ${report.period.to}`,
    type: 'poschi_report_analysis',
    inputs: {
      // Read by the intelligence agent, which builds the draft at this version
      // rather than always at 1. Absent for a first analysis, which is 1.
      ...(opts.version ? { reportVersion: opts.version } : {}),
      ...(opts.regeneratedFromTaskId
        ? { regeneratedFromTaskId: opts.regeneratedFromTaskId, regenerationReason: opts.reason ?? null }
        : {}),
      poschiReport: {
        schema_version: report.schemaVersion,
        report_type: report.reportType,
        report_id: report.reportId,
        generated_at: report.generatedAt,
        period: { from: report.period.from, to: report.period.to, timezone: report.period.timezone },
        privacy_level: report.privacyLevel,
        source_system: report.sourceSystem,
        metrics: report.metrics.map((m) => ({
          resource: m.resource,
          metric_definition: m.metricDefinition,
          sample_size: m.sampleSize,
          validity: m.validity,
          overall: m.overall,
          comparison: m.comparison,
          segments: m.segments,
          // Carried in the shape the schema reads back, because the agent
          // re-validates this payload rather than trusting it. A field listed
          // here and not in that parser, or the reverse, is a field that
          // silently does not exist by the time anything reasons about it —
          // which is how the funnel stages arrived parsed and left dropped.
          stages: m.stages.map((s) => ({
            id: s.id, name: s.name, reached: s.reached,
            instrumented: s.instrumented, event: s.event, note: s.note,
          })),
          pages: m.pages.map((p) => ({
            path: p.path, name: p.name, visits: p.visits, exits: p.exits,
            stalls: p.stalls, median_dwell_ms: p.medianDwellMs,
            click_through_rate: p.clickThroughRate, note: p.note,
          })),
          stall_definition: m.stallDefinition,
          data_quality: {
            missing_data_notes: m.dataQuality.missingDataNotes,
            tracking_notes: m.dataQuality.trackingNotes,
            privacy_level: m.dataQuality.privacyLevel,
          },
        })),
      },
      poschiImportId: record.id,
      poschiProvenance: record.provenanceNote,
      domainScope: POSCHI_SCOPE,
    },
  }
}
