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
import { htmlToPdf } from '../reports/htmlPdf.js'
import { documentStrings, screen } from '../reports/documentGate.js'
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

/**
 * Everything rendered that did not come from our own copy.
 *
 * This list had drifted from the document in five places before the rendered
 * document was scanned alongside it: the role each screen was assigned and the
 * reason for it, the funnel names and stage labels drawn into the journey
 * charts, an opportunity's area, its reason for its grade and its dependencies,
 * the roadmap's placement sentences, and every concept sketch. All of them are
 * derived from somebody else's source and all of them are printed.
 *
 * They are listed here because a refusal that names `o3.statusBecause` is a
 * place to go. The guarantee, though, comes from the document scan.
 */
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
    // The role is inferred from a component name or a path prefix, and the
    // reason prints both. Drawn into the map, never listed until now.
    ...Object.entries(analysis.map.roles).flatMap(([route, r]) => ([
      [`roles[${route}].role`, r.role],
      [`roles[${route}].because`, r.because],
    ] as Array<[string, string]>)),
  ]
  for (const f of analysis.audit.funnels) {
    out.push([`${f.resource}.reading`, f.reading])
    out.push([`${f.resource}.name`, f.name], [`${f.resource}.resource`, f.resource])
    for (const e of f.events) {
      out.push([`${f.resource}.${e.stage}.stage`, e.stage])
      if (e.event) out.push([`${f.resource}.${e.stage}.event`, e.event])
      if (e.blockedBy) out.push([`${f.resource}.${e.stage}.blockedBy`, e.blockedBy])
      for (const s of e.sites) out.push([`${f.resource}.${e.stage}.site`, s.path])
    }
  }
  for (const o of opportunities) {
    out.push([`${o.id}.title`, o.title], [`${o.id}.need`, o.need], [`${o.id}.evidence`, o.evidence])
    out.push([`${o.id}.validation`, o.validation], [`${o.id}.measure`, o.measure])
    out.push([`${o.id}.area`, o.area], [`${o.id}.statusBecause`, o.statusBecause])
    o.dependencies.forEach((d, i) => out.push([`${o.id}.dependencies[${i}]`, d]))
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
  // Built first so the document can be screened alongside the field list. The
  // roadmap's placement sentences and the concept sketches reach the page
  // through this call and through no field anybody was listing.
  const built = buildProductReportHtml(analysis, opportunities, roadmap, opts)

  const rejections = screen(
    [...productStrings(analysis, opportunities), ...documentStrings(built.html)],
    (label) => `contains what looks like ${label}. This document is assembled from a source `
      + 'tree, which passed no ingest gate, so it is screened here instead of trusted.',
  )

  if (rejections.length > 0) return { ok: false, rejections }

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
