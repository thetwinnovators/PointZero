// daemon/src/integrations/poschi/instrumentation/auditPdf.ts
//
// The audit as a file that leaves the building.
//
// ── The same gate, for a payload nobody expects to need it ───────────────────
//
// This document is assembled from source code, which is the one input in this
// integration that was never screened. The error digest's contents passed the
// ingest gate; a repository's contents passed nothing. And source is full of
// exactly what the gate exists to catch: a seeded email in a fixture, a real
// customer id in a comment above the bug it explains, a support address in a
// string three lines from the event name this quotes.
//
// So the file paths and the source excerpts are scanned before a byte is
// written, the same way every other export here is. A PDF is the artefact
// hardest to recall once it has been sent.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { htmlToPdf } from '../reports/htmlPdf.js'
import { buildAuditReportHtml, type AuditReportMeta } from './auditReportHtml.js'
import { auditSummary } from './fromRepo.js'
import type { AuditResult } from './audit.js'

export interface AuditPdfRejection {
  path: string
  detail: string
}

export type AuditPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; stages: number; measurable: number }
  | { ok: false; rejections: AuditPdfRejection[] }

/** Every string this document renders that did not come from our own copy. */
export function auditStrings(audit: AuditResult, meta: AuditReportMeta): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['repo', meta.repo],
    ['ref', meta.ref],
    ['summary', auditSummary(audit)],
    ['caveat', audit.caveat],
    ...audit.emitters.map((e, i) => [`emitters[${i}]`, e] as [string, string]),
    ...audit.vendors.map((v, i) => [`vendors[${i}]`, v] as [string, string]),
  ]
  for (const f of audit.funnels) {
    out.push([`${f.resource}.reading`, f.reading])
    for (const e of f.events) {
      if (e.event) out.push([`${f.resource}.${e.stage}.event`, e.event])
      if (e.blockedBy) out.push([`${f.resource}.${e.stage}.blockedBy`, e.blockedBy])
      // The file paths are the part most likely to carry something: a fixture
      // named for the customer whose bug it reproduces is a real convention.
      for (const s of e.sites) out.push([`${f.resource}.${e.stage}.site`, s.path])
    }
  }
  return out
}

/**
 * The audit as a PDF, or a refusal.
 *
 * Stamped from `auditedAt` rather than the clock, so two renders of one audit
 * produce one file and a reader can be shown that the document they have is the
 * document that was approved.
 */
export async function renderAuditReportPdf(
  audit: AuditResult,
  meta: AuditReportMeta,
): Promise<AuditPdfResult> {
  const rejections: AuditPdfRejection[] = []

  for (const [path, text] of auditStrings(audit, meta)) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. This document is assembled from source code, `
          + 'which passed no ingest gate — so it is screened here instead of being trusted.',
      })
    }
  }

  if (rejections.length > 0) return { ok: false, rejections }

  const built = buildAuditReportHtml(audit, meta)
  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(meta.auditedAt) || 0),
    title: `POSCHI instrumentation audit ${meta.repo}`,
    subject: `Which requested events exist in ${meta.repo} at ${meta.ref}`,
  })

  const stages = audit.funnels.reduce((n, f) => n + f.events.length, 0)
  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    stages,
    measurable: audit.funnels.reduce((n, f) => n + f.measurable, 0),
  }
}
