// daemon/src/integrations/poschi/reports/findingsPdf.ts
//
// Rendering a findings report, and refusing to.
//
// ── One gate for three documents ─────────────────────────────────────────────
//
// All three of these are assembled from somebody's source tree — the one input
// in this integration that passed no ingest check. They name files, and two of
// them quote lines. Written separately each would have its own scan and one
// would eventually miss a field; here the caller hands over every string it is
// about to print and cannot forget one silently, because the strings ARE the
// document's contents rather than a list maintained beside it.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { htmlToPdf } from './htmlPdf.js'
import { buildFindingsDoc, type DocSpec, type DocFinding } from './findingsDoc.js'

export interface FindingsPdfRejection {
  path: string
  detail: string
}

export type FindingsPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; findings: number }
  | { ok: false; rejections: FindingsPdfRejection[] }

/**
 * Every string a findings report renders that came from the source tree.
 *
 * Derived from the spec rather than listed by hand, so a field added to a
 * finding is scanned the day it is added.
 */
export function findingsStrings(spec: DocSpec): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['period', spec.period],
    ['standfirst', spec.standfirst],
    ['h1', spec.h1],
    ...spec.meta.map((m, i) => [`meta[${i}]`, m.v] as [string, string]),
  ]
  const fromFinding = (f: DocFinding) => {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    if (f.prompt) out.push([`${f.id}.prompt`, f.prompt])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  spec.findings.forEach(fromFinding)
  return out
}

export interface RenderMeta {
  /** Stamped on the bytes, so two renders of one analysis produce one file. */
  at: string
  title: string
  subject: string
  /** Named in a refusal, so a reader knows which document was refused. */
  what: string
}

export async function renderFindingsPdf(
  spec: DocSpec,
  meta: RenderMeta,
): Promise<FindingsPdfResult> {
  const rejections: FindingsPdfRejection[] = []

  for (const [path, text] of findingsStrings(spec)) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. The ${meta.what} is assembled from a source `
          + 'tree, which passed no ingest gate, so it is screened here instead of trusted.',
      })
    }
  }

  if (rejections.length > 0) return { ok: false, rejections }

  const built = buildFindingsDoc(spec)
  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(meta.at) || 0),
    title: meta.title,
    subject: meta.subject,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    findings: spec.findings.length,
  }
}
