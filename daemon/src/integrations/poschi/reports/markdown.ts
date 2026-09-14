// daemon/src/integrations/poschi/reports/markdown.ts
//
// The report as text, for the places a PDF cannot be read.
//
// ── Why this exists beside the PDF ──────────────────────────────────────────
//
// A PDF is the artefact somebody is sent. Markdown is the artefact somebody can
// search, quote, diff and read inside the app — My Documents renders text and
// cannot render a PDF, so a report filed there as bytes alone would be a row
// with a download button and nothing to read.
//
// ── Same content, same gate ─────────────────────────────────────────────────
//
// It renders from the same record and carries the same sections in the same
// order, including the empty-section statements: a reader must be able to tell
// a report that HAS no Critic review from one whose review was dropped, and
// that property cannot hold in one format and not the other.
//
// The PII gate runs here too. Markdown is the easier format to paste somewhere
// else, which makes it the likelier one to leak.

import { createHash } from 'node:crypto'
import { scanValue } from '../pii.js'
import { POSCHI_SCOPE, type PoschiIntelligenceReport } from './types.js'
import { buildHandoffs, handoffStrings, KIND_LABEL } from './handoff.js'
import { renderDecisionLines, decisionStrings, SECTION_TITLE } from '../decisions/render.js'

export interface MarkdownRejection { path: string; detail: string }

export type MarkdownResult =
  | { ok: true; markdown: string; sha256: string }
  | { ok: false; rejections: MarkdownRejection[] }

function value(v: number | string | null | undefined): string {
  if (v === null || v === undefined) return 'not stated'
  if (typeof v === 'number' && v > 0 && v <= 1) return `${Math.round(v * 1000) / 10}%`
  return String(v)
}

/** A section that always renders. An empty one says so rather than vanishing. */
function list(items: string[] | undefined, empty: string): string[] {
  return items?.length ? items.map((i) => `- ${i}`) : [`_${empty}_`]
}

export function renderReportMarkdown(report: PoschiIntelligenceReport): MarkdownResult {
  const rejections: MarkdownRejection[] = []
  if (report.domainScope !== POSCHI_SCOPE) {
    rejections.push({ path: 'domainScope', detail: `report is scoped "${report.domainScope}"` })
  }

  const handoffs = buildHandoffs(report, { constraints: report.decisionConstraints ?? [] })
  const scanned: Array<[string, string]> = [
    ['title', report.title],
    ['executiveSummary', report.executiveSummary],
    ...report.observations.flatMap((o, i) => [
      [`observations[${i}].title`, o.title], [`observations[${i}].summary`, o.summary],
    ] as Array<[string, string]>),
    ...report.recommendations.map((r, i) => [`recommendations[${i}]`, r.action] as [string, string]),
    ...report.limitations.map((l, i) => [`limitations[${i}]`, l] as [string, string]),
    ...report.possibleConfounders.map((c, i) => [`possibleConfounders[${i}]`, c] as [string, string]),
    ...(report.dataQuality ?? []).map((d, i) => [`dataQuality[${i}]`, d] as [string, string]),
    ...(report.affectedGroups ?? []).map((g, i) => [`affectedGroups[${i}]`, g] as [string, string]),
    ...(report.evidenceSummary ?? []).map((e, i) => [`evidenceSummary[${i}]`, e] as [string, string]),
    ...handoffStrings(handoffs),
    ...decisionStrings(report.decisions ?? []),
    ...(report.decisionContextNote ?? []).map((n, i) => [`decisionContextNote[${i}]`, n] as [string, string]),
    ...(report.decisionConstraints ?? []).map((c, i) => [`decisionConstraints[${i}]`, c] as [string, string]),
  ]
  for (const [path, text] of scanned) {
    for (const hit of scanValue(text)) {
      rejections.push({ path, detail: `contains what looks like ${hit.label}` })
    }
  }
  if (rejections.length > 0) return { ok: false, rejections }

  const review = report.criticReview
  const out: string[] = [
    `# ${report.title}`,
    '',
    `**${report.classification.replace(/_/g, ' ')} — ${report.privacyLevel.replace(/_/g, ' ')}**`,
    '',
    `| | |`,
    `|---|---|`,
    `| Report | \`${report.id}\` version ${report.version} |`,
    `| Period | ${report.period.start} to ${report.period.end} (${report.period.timezone}) |`,
    `| State | ${report.state.replace(/_/g, ' ')} |`,
    '',
    '## Executive summary',
    '',
    report.executiveSummary || '_No executive summary was recorded for this version._',
    '',
    '## Claim strength',
    '',
  ]

  if (review) {
    out.push(
      `- **Evidence design:** ${review.causalConfidence}`,
      `- **Strongest wording earned:** ${review.framing.replace(/_/g, ' ')}`,
      `- **Critic verdict:** ${review.recommendation.replace(/_/g, ' ')}`,
      `- **Review confidence:** ${Math.round(review.confidence * 100)}%`,
    )
    if (review.causalConfidence !== 'controlled') {
      out.push(
        '',
        '> Nobody intervened in the data behind this report, so every explanation that fits the same',
        '> numbers is still open. Nothing here may be read as showing that one thing caused another.',
      )
    }
  } else {
    out.push(
      '> **No Critic review is recorded for this report version.** Nothing below has been checked for',
      '> sample size, source diversity, confounders or causal strength.',
    )
  }

  out.push('', '## Key observations', '')
  if (report.observations.length === 0) out.push('_No observations were recorded for this version._')
  for (const o of report.observations) {
    out.push(
      `### ${o.title}`,
      '',
      o.summary,
      '',
      `- metric: ${o.metric ?? 'not stated'}`,
      `- current: ${value(o.currentValue)} · baseline: ${value(o.comparisonValue)} · trend: ${o.trend ?? 'unknown'}`,
      `- sample size: ${o.sampleSize === null || o.sampleSize === undefined ? 'not stated' : o.sampleSize}`,
      `- claim: ${o.evidenceLevel} · confidence: ${Math.round(o.confidence * 100)}%`,
      '',
    )
  }

  out.push(
    '## Affected aggregate groups',
    '',
    ...list(report.affectedGroups, 'No affected groups were recorded. A finding without a population is not yet a finding about anyone.'),
    '',
    '## Evidence summary',
    '',
    ...list(report.evidenceSummary, 'No evidence summary was recorded for this version.'),
    '',
    '## Data quality',
    '',
    ...list(report.dataQuality, 'No data-quality notes were recorded. Absence of a note is not evidence that the data is complete.'),
    '',
    '## Flow Critic review',
    '',
  )

  if (review) {
    for (const c of review.checks) {
      out.push(`- ${c.passed ? '**pass**' : '**FAIL**'} — ${c.name}: ${c.detail}`)
    }
    if (review.checks.length === 0) out.push('_The review recorded no individual checks._')
    if (review.nextBestTest) out.push('', `**Next best test:** ${review.nextBestTest}`)
  } else {
    out.push('_No review is recorded for this report version._')
  }

  out.push(
    '',
    '## Possible confounders',
    '',
    '_Raised as prompts to answer, not as detected facts._',
    '',
    ...list(report.possibleConfounders, 'No confounders were raised for this report.'),
    '',
    '## Limitations',
    '',
    ...list(report.limitations, 'No limitations were recorded. That is unusual and worth questioning.'),
    '',
    '## Recommendations',
    '',
  )
  if (report.recommendations.length === 0) out.push('_No recommendations were made._')
  for (const r of report.recommendations) {
    out.push(
      `- ${r.action}`,
      `  - priority: ${r.priority} · ${r.requiresApproval ? 'requires approval before anything acts on it' : 'no approval required'}`,
    )
  }

  out.push('', `## ${SECTION_TITLE}`, '')
  if (!report.decisions || report.decisions.length === 0) {
    out.push('_No decisions were derived for this report version._')
  } else {
    // The note came off the record, written when the context file was read at
    // draft time. Nothing is re-read here — a renderer that opened the file
    // could describe a different file from the one these decisions came from.
    out.push(...renderDecisionLines(report.decisions, report.decisionContextNote ?? []))
  }

  out.push('', '## Claude Code implementation handoff', '')
  if (handoffs.length === 0) {
    out.push('_No recommendations were made, so there is nothing to hand off._')
  } else {
    const ready = handoffs.filter((h) => h.readiness.kind !== 'not_ready').length
    out.push(
      `${handoffs.length} recommendation(s). ${ready} produced a handoff; ${handoffs.length - ready} did not.`,
      '',
    )
    for (const [i, h] of handoffs.entries()) {
      out.push(
        `### ${i + 1}. ${h.recommendation}`,
        '',
        `**${KIND_LABEL[h.readiness.kind]}** — ${h.readiness.reason}`,
        '',
        '```text',
        h.prompt,
        '```',
        '',
      )
    }
  }

  out.push(
    '## Provenance',
    '',
    `- Produced by FlowAgent agent \`${report.createdByAgentId}\``,
    `- Domain scope: \`${report.domainScope}\``,
    `- Built from: ${report.sourceResourceKeys.join(', ') || 'no source resources recorded'}`,
    `- Created: ${report.createdAt}`,
    `- Last updated: ${report.updatedAt}`,
    '',
  )

  const markdown = out.join('\n')
  return { ok: true, markdown, sha256: createHash('sha256').update(markdown, 'utf8').digest('hex') }
}
