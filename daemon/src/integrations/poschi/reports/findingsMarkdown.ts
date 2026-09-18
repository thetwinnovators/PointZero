// daemon/src/integrations/poschi/reports/findingsMarkdown.ts
//
// The same reports, as text.
//
// ── Why a second format ──────────────────────────────────────────────────────
//
// A PDF is what somebody is sent. Markdown is what somebody greps, quotes,
// diffs, and pastes — and most findings here carry a Claude Code prompt, which
// exists to be pasted. A prompt that can only be read off a printed page is a
// prompt somebody retypes, differently.
//
// ── Same spec, so they cannot disagree ───────────────────────────────────────
//
// Both formats render from one `DocSpec`. Neither can report a finding the
// other does not have, print a different severity, or lose the absence marker,
// because there is one object and two views of it.
//
// What two views CAN do is leave different things out, and that is the failure
// this file is written against. A sheet with no text form says so; it does not
// quietly disappear. A reader comparing the two must be able to tell a report
// that HAS no diagram from one whose diagram was dropped on the way out.
//
// ── Where they deliberately differ ───────────────────────────────────────────
//
// Pagination. The PDF groups findings two to a sheet and numbers the sheets,
// because paper has edges. Text does not, so the findings are one section here
// and the sections are unnumbered — numbers that did not match the PDF's would
// be worse than none.
//
// ── Same gate ────────────────────────────────────────────────────────────────
//
// The PII scan runs over everything this prints, including the text forms of
// the diagrams. Markdown is the easier format to paste somewhere else, which
// makes it the likelier one to leak.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { dateLabel } from './reportHtml.js'
import {
  severityLabel, confidenceLabel,
  type DocSpec, type DocSheet, type DocFinding,
} from './findingsDoc.js'

export interface MarkdownRejection {
  path: string
  detail: string
}

export type DocMarkdownResult =
  | { ok: true; markdown: string; sha256: string; findings: number }
  | { ok: false; rejections: MarkdownRejection[] }

/** Markdown has no escape for a pipe inside a table cell, and a newline ends
 *  the row. Both are neutralised rather than allowed to break the table. */
export function cell(s: string): string {
  return String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}

/** A band is an aside in the PDF. A blockquote is the same thing in text. */
export function bandLines(band: { k: string; v: string } | undefined): string[] {
  return band ? ['', `> **${band.k}.** ${band.v}`] : []
}

/**
 * One finding.
 *
 * Severity and confidence stay two labels here exactly as they are on paper. A
 * high-severity absence on a stale checkout may be nothing at all, and a format
 * that collapsed the two into one word would be a second opinion rather than a
 * second view.
 */
export function findingLines(f: DocFinding, n: number, tagLabel?: string): string[] {
  const conf = confidenceLabel(f.confidence)
  const labels = [
    `**Severity: ${severityLabel(f.severity)}**`,
    `**Confidence: ${conf}**`,
    `Area: ${f.area}`,
    ...(f.tag ? [`${tagLabel ?? 'Applies to'}: ${f.tag}`] : []),
    ...(f.isAbsence ? ['**Rests on an absence**'] : []),
  ]

  const out = [
    `### ${n}. ${f.title}`,
    '',
    labels.join(' · '),
    '',
    `**What was found.** ${f.detail}`,
  ]

  // An absence has no file, and that is worth seeing rather than rendering as
  // an empty row: the findings with nothing to open are exactly the ones a
  // stale checkout would invalidate.
  out.push(
    '',
    f.files.length
      ? `**Where.** ${f.files.map((p) => `\`${p}\``).join(', ')}`
      : '**Where.** _Nothing to open — this finding rests on an absence._',
    '',
    `**Why ${conf.toLowerCase()}.** ${f.because}`,
    '',
    `**What to do.** ${f.next}`,
  )

  // In full, never summarised. Fenced as `text` so no viewer tries to colour it
  // and no copy button picks up a language hint that is not true.
  if (f.prompt) {
    out.push('', '**Claude Code prompt**', '', '```text', f.prompt, '```')
  }

  return out
}

/** A sheet, or a statement that this format has no form of it. */
function sheetLines(s: DocSheet): string[] {
  const out = [`## ${s.name}`, '', `**${s.h2}**`]
  if (s.deck) out.push('', s.deck)
  out.push('')
  out.push(...(s.md ?? [
    '_This section is a diagram, and no text form of it was written. It is in the PDF only — '
    + 'which is a gap in this export rather than a section with nothing in it._',
  ]))
  out.push(...bandLines(s.band))
  return out
}

/** Every string this document prints that came from the source tree. */
export function docMarkdownStrings(spec: DocSpec): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['period', spec.period],
    ['standfirst', spec.standfirst],
    ['h1', spec.h1],
    ...spec.meta.map((m, i) => [`meta[${i}]`, m.v] as [string, string]),
  ]

  // The diagrams' text forms carry route paths, file names and primitive names
  // — the same source-derived material as a finding, and the reason this scan
  // is not simply the PDF's.
  for (const [i, s] of [...(spec.before ?? []), ...(spec.after ?? [])].entries()) {
    for (const [j, line] of (s.md ?? []).entries()) {
      out.push([`sheet[${i}].md[${j}]`, line])
    }
  }

  for (const f of spec.findings) {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    if (f.prompt) out.push([`${f.id}.prompt`, f.prompt])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  return out
}

export interface MarkdownMeta {
  /** Named in a refusal, so a reader knows which document was refused. */
  what: string
}

/**
 * Screen the strings a document is about to print.
 *
 * Shared with the reports that do not build a `DocSpec`, so all six are refused
 * on the same grounds and in the same words.
 */
export function markdownGate(
  strings: Array<[string, string]>,
  what: string,
): MarkdownRejection[] {
  const rejections: MarkdownRejection[] = []
  for (const [path, text] of strings) {
    for (const hit of scanValue(text)) {
      rejections.push({
        path,
        detail: `contains what looks like ${hit.label}. The ${what} is assembled from a source tree, `
          + 'which passed no ingest gate, so it is screened here instead of trusted. Markdown is the '
          + 'easier format to paste elsewhere, so it is screened before it is written.',
      })
    }
  }
  return rejections
}

/**
 * What a report says about itself before any finding.
 *
 * The three reports that do not build a `DocSpec` return one of these from a
 * single function used by BOTH their HTML builder and their Markdown module.
 * Written twice, the cover sentence is the first thing to drift — and it is the
 * sentence a reader quotes.
 */
export interface DocCover {
  kicker: string
  title: string
  handling: string
  h1: string
  period: string
  standfirst: string
  meta: Array<{ k: string; v: string }>
}

/** The header every one of these documents opens with. */
export function docHeader(o: DocCover & { at: string }): string[] {
  return [
    `# ${o.title}`,
    '',
    `_${o.kicker} · ${o.handling}_`,
    '',
    `**${o.h1}**`,
    '',
    o.standfirst,
    '',
    '| | |',
    '| --- | --- |',
    `| Source | ${cell(o.period)} |`,
    `| Prepared | ${cell(dateLabel(o.at))} |`,
    ...o.meta.map((m) => `| ${cell(m.k)} | ${cell(m.v)} |`),
    '',
    '_Prepared by FlowAgent. Read-only: nothing in this analysis writes to the POSCHI codebase._',
  ]
}

export function buildDocMarkdown(spec: DocSpec): string {
  const before = spec.before ?? []
  const after = spec.after ?? []
  const contents = [
    ...before.map((s) => s.name),
    ...(spec.findings.length > 0 ? ['Findings'] : []),
    ...after.map((s) => s.name),
  ]

  const out = [
    ...docHeader({
      title: spec.title,
      kicker: spec.kicker,
      handling: spec.handling,
      h1: spec.h1,
      standfirst: spec.standfirst,
      period: spec.period,
      at: spec.at,
      meta: spec.meta,
    }),
    '',
    '## Contents',
    '',
    spec.tocDeck,
    '',
    ...contents.map((n) => `- ${n}`),
    ...bandLines(spec.tocBand),
    '',
  ]

  for (const s of before) out.push(...sheetLines(s), '')

  // One section rather than the PDF's sheets of two. Nothing is dropped; the
  // grouping was a property of the page.
  out.push('## Findings', '')
  if (spec.findings.length === 0) {
    out.push('_This analysis produced no findings. That is a statement about what was read, not a '
      + 'clean bill of health — the closing section says what it could not look at._')
  } else {
    out.push(`**${spec.findings.length} finding${spec.findings.length === 1 ? '' : 's'}.**`)
    if (spec.findingsDeck) out.push('', spec.findingsDeck)
    out.push(...bandLines(spec.findingsBand))
    out.push('')
    spec.findings.forEach((f, i) => {
      out.push(...findingLines(f, i + 1, spec.tagLabel), '')
    })
  }

  out.push('')
  for (const s of after) out.push(...sheetLines(s), '')

  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
}

export function renderDocMarkdown(spec: DocSpec, meta: MarkdownMeta): DocMarkdownResult {
  const rejections = markdownGate(docMarkdownStrings(spec), meta.what)
  if (rejections.length > 0) return { ok: false, rejections }

  const markdown = buildDocMarkdown(spec)
  return {
    ok: true,
    markdown,
    sha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
    findings: spec.findings.length,
  }
}
