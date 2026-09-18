// daemon/src/integrations/poschi/reports/findingsPdf.ts
//
// Rendering a findings report, and refusing to.
//
// ── One gate for three documents ─────────────────────────────────────────────
//
// All three of these are assembled from somebody's source tree — the one input
// in this integration that passed no ingest check. They name files, and two of
// them quote lines. Written separately each would have its own scan and one
// would eventually miss a field.
//
// ── Twice, because a list of fields is a claim about a document ──────────────
//
// The spec is walked field by field, which is what makes a refusal useful: it
// names the finding and the field, and somebody can go and look. That walk used
// to be the whole gate, and it missed every diagram — a sheet's body is one
// string built from a dozen values, and the SEO audit prints the title and
// description read straight out of somebody's index.html inside one.
//
// So the built document is scanned too. The walk says WHERE; the document scan
// is what makes "every string it is about to print" true rather than intended.

import { createHash } from 'node:crypto'
import { htmlToPdf } from './htmlPdf.js'
import { htmlTextRuns } from './reportHtml.js'
import { documentStrings, screen } from './documentGate.js'
import { buildFindingsDoc, type DocSpec, type DocFinding, type DocSheet } from './findingsDoc.js'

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
 * finding is scanned the day it is added. Every field of `DocSpec` is walked,
 * including the ones that read like our own prose: a band on the journey report
 * counts roles and a heading names stages, so "this one is ours" is a judgement
 * that would have to be made again for each new field, and made right.
 */
export function findingsStrings(spec: DocSpec): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['period', spec.period],
    ['standfirst', spec.standfirst],
    ['h1', spec.h1],
    ['kicker', spec.kicker],
    ['title', spec.title],
    ['runHead', spec.runHead],
    ['tocDeck', spec.tocDeck],
    ['tocBand', `${spec.tocBand.k} ${spec.tocBand.v}`],
    ...spec.meta.flatMap((m, i) => ([
      [`meta[${i}].k`, m.k], [`meta[${i}].v`, m.v],
    ] as Array<[string, string]>)),
  ]
  if (spec.findingsDeck) out.push(['findingsDeck', spec.findingsDeck])
  if (spec.findingsBand) {
    out.push(['findingsBand', `${spec.findingsBand.k} ${spec.findingsBand.v}`])
  }
  if (spec.tagLabel) out.push(['tagLabel', spec.tagLabel])

  // A sheet's body is HTML, and the text inside it is the diagram. Scanned as
  // separate runs for the reason `htmlTextRuns` gives — one flattened string
  // makes a phone number out of two chart labels.
  const fromSheet = (s: DocSheet, where: string) => {
    out.push([`${where}.name`, s.name], [`${where}.h2`, s.h2])
    if (s.deck) out.push([`${where}.deck`, s.deck])
    if (s.band) out.push([`${where}.band`, `${s.band.k} ${s.band.v}`])
    htmlTextRuns(s.body).forEach((t, i) => out.push([`${where}.body[${i}]`, t]))
    // The Markdown export renders these in place of the body. Both are listed
    // here and this one walk serves both gates: the alternative is two lists
    // over one spec, which is the arrangement that produced the gap this
    // function was just widened to close. Each format therefore screens a
    // little more than it prints, which is the safe direction — and since both
    // forms are built from the same report, a value in one is in the other.
    ;(s.md ?? []).forEach((t, i) => out.push([`${where}.md[${i}]`, t]))
  }
  ;(spec.before ?? []).forEach((s, i) => fromSheet(s, `before[${i}]`))
  ;(spec.after ?? []).forEach((s, i) => fromSheet(s, `after[${i}]`))

  const fromFinding = (f: DocFinding) => {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    out.push([`${f.id}.area`, f.area])
    if (f.tag) out.push([`${f.id}.tag`, f.tag])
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
  // Built before the gate rather than after it, so the document itself can be
  // screened. Assembling the HTML is string work; the browser that turns it
  // into a file still runs only once nothing has been refused.
  const built = buildFindingsDoc(spec)

  const rejections = screen(
    [...findingsStrings(spec), ...documentStrings(built.html)],
    (label) => `contains what looks like ${label}. The ${meta.what} is assembled from a source `
      + 'tree, which passed no ingest gate, so it is screened here instead of trusted.',
  )

  if (rejections.length > 0) return { ok: false, rejections }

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
