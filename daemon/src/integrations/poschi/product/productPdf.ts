// daemon/src/integrations/poschi/product/productPdf.ts
//
// The product report as a file that leaves the building.
//
// ── The gate, on the input that never had one ────────────────────────────────
//
// This document is assembled from somebody's source tree. Source is full of
// what the gate exists to catch — a seeded address in a fixture, a real record
// id in a comment above the bug it explains, a support inbox three lines from
// the code being quoted — and none of it passed an ingest check on the way in.
// File paths especially: a fixture named for the customer whose bug it
// reproduces is a real convention, and the path is what gets printed.
//
// So every string this document renders is scanned before a byte is written.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { htmlToPdf } from '../reports/htmlPdf.js'
import { buildProductReportHtml } from './productReportHtml.js'
import type { Opportunity } from './opportunities.js'
import type { Roadmap } from './roadmap.js'
import type { LocalAnalysis } from './fromLocal.js'

export interface ProductPdfRejection {
  path: string
  detail: string
}

export type ProductPdfResult =
  | { ok: true; bytes: Buffer; sha256: string; screens: number; opportunities: number }
  | { ok: false; rejections: ProductPdfRejection[] }

/** Everything rendered that did not come from our own copy. */
export function productStrings(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['root', analysis.root],
    ...analysis.routerSources.map((r, i) => [`routerSources[${i}]`, r.path] as [string, string]),
    ...analysis.map.sitemap.flatMap((s, i) => ([
      [`sitemap[${i}].route`, s.route],
      [`sitemap[${i}].name`, s.name],
      [`sitemap[${i}].section`, s.section ?? ''],
    ] as Array<[string, string]>)),
  ]
  for (const f of analysis.audit.funnels) {
    out.push([`${f.resource}.reading`, f.reading])
    for (const e of f.events) {
      if (e.event) out.push([`${f.resource}.${e.stage}.event`, e.event])
      for (const s of e.sites) out.push([`${f.resource}.${e.stage}.site`, s.path])
    }
  }
  for (const o of opportunities) {
    out.push([`${o.id}.title`, o.title], [`${o.id}.need`, o.need], [`${o.id}.evidence`, o.evidence])
    out.push([`${o.id}.validation`, o.validation], [`${o.id}.measure`, o.measure])
    if (o.prompt) out.push([`${o.id}.prompt`, o.prompt])
    o.files.forEach((f, i) => out.push([`${o.id}.files[${i}]`, f]))
  }
  return out
}

/**
 * The report, or a refusal.
 *
 * Stamped from `analysedAt` rather than the clock, so two renders of one
 * analysis produce one file and a reader can be shown that the document in
 * their hand is the one that was approved.
 */
export async function renderProductReportPdf(
  analysis: LocalAnalysis,
  opportunities: Opportunity[],
  roadmap: Roadmap,
  opts: Parameters<typeof buildProductReportHtml>[3] = {},
): Promise<ProductPdfResult> {
  const rejections: ProductPdfRejection[] = []

  for (const [path, text] of productStrings(analysis, opportunities)) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. This document is assembled from a source `
          + 'tree, which passed no ingest gate, so it is screened here instead of trusted.',
      })
    }
  }

  if (rejections.length > 0) return { ok: false, rejections }

  const built = buildProductReportHtml(analysis, opportunities, roadmap, opts)
  const bytes = await htmlToPdf(built.html, {
    stamp: new Date(Date.parse(analysis.analysedAt) || 0),
    title: 'POSCHI product intelligence',
    subject: `Derived from ${analysis.root}`,
  })

  return {
    ok: true,
    bytes,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    screens: analysis.map.sitemap.length,
    opportunities: opportunities.length,
  }
}
