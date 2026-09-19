// daemon/src/integrations/poschi/venture/venturePdf.ts
//
// The venture report as a document.
//
// ── The ceiling goes on the cover ────────────────────────────────────────────
//
// A reader who meets four weak candidates before they meet the reason will
// conclude the product is fine and the loop found nothing. The truth is
// usually that one kind of source is connected and the ladder cannot promote
// anything past its second rung, whatever arrives.
//
// So the cover states the ceiling, and the first sheet is the evidence for it:
// which source families are feeding the loop, which are not, and what each
// missing one would make answerable. That page is the actionable part of an
// early run — more than any candidate on it.

import { esc } from '../reports/reportHtml.js'
import { icon } from '../reports/icons.js'
import { renderFindingsPdf, type FindingsPdfResult } from '../reports/findingsPdf.js'
import { renderDocMarkdown, cell, type DocMarkdownResult } from '../reports/findingsMarkdown.js'
import type { DocSpec, DocFinding, Severity } from '../reports/findingsDoc.js'
import type { VentureCandidate, VentureReport } from './analyse.js'

export interface VenturePdfMeta {
  root: string
  analysedAt: string
}

const RUNG_LABEL: Record<string, string> = {
  single_observation: 'Single observation',
  recurring_signal: 'Recurring',
  validated_pain_point: 'Validated',
  high_confidence_problem: 'High confidence',
  confirmed_opportunity: 'Confirmed opportunity',
}

/** Opportunity score decides how much it would matter; the rung decides how
 *  sure we are. They stay two labels, as everywhere else in these reports. */
function severityOf(c: VentureCandidate): Severity {
  if (c.opportunityScore >= 70) return 'high'
  if (c.opportunityScore >= 40) return 'medium'
  if (c.opportunityScore > 0) return 'low'
  return 'info'
}

/** What is feeding the loop and what is not. The table a reader acts on. */
function familyTable(r: VentureReport): string {
  const rows = [
    ...r.familiesPresent.map((f) => [f, 'feeding', ''] as const),
    ...r.familiesMissing.map((f) => [f.family, 'nothing feeds it', f.why] as const),
  ]
  return `<table class="aud">
    <thead><tr><th>Source family</th><th>State</th></tr></thead>
    <tbody>${rows.map(([f, state, why]) => `<tr>
      <td class="stage">${esc(f)}${why ? `<br /><span class="site">${esc(why)}</span>` : ''}</td>
      <td><span class="ev ${state === 'feeding' ? 'ok' : 'bad'}">${esc(state)}</span></td>
    </tr>`).join('')}</tbody></table>`
}

function familyMarkdown(r: VentureReport): string[] {
  return [
    '| Source family | State | Why it matters |',
    '| --- | --- | --- |',
    ...r.familiesPresent.map((f) => `| ${cell(f)} | feeding | — |`),
    ...r.familiesMissing.map((f) => `| ${cell(f.family)} | **nothing feeds it** | ${cell(f.why)} |`),
  ]
}

function candidateToFinding(c: VentureCandidate): DocFinding {
  const because = [
    `${c.signalCount} signal${c.signalCount === 1 ? '' : 's'} across ${c.distinctDays} `
      + `day${c.distinctDays === 1 ? '' : 's'}, from ${c.sourceFamilies.length} independent `
      + `source famil${c.sourceFamilies.length === 1 ? 'y' : 'ies'} (${c.sourceFamilies.join(', ') || 'none'}).`,
    c.contradictionSearched
      ? c.contradictions.length
        ? `Somebody looked for evidence against it and found ${c.contradictions.length}.`
        : 'Somebody looked for evidence against it and found none.'
      : 'Nobody has looked for evidence against it, which caps confidence regardless of volume.',
    c.confidence.explanation,
  ].join(' ')

  const next = c.next
    ? `To reach ${RUNG_LABEL[c.next] ?? c.next} it needs ${c.missing.join('; ')}.`
    : 'It is at the top of the ladder. The next step is a decision, not more evidence.'

  return {
    id: c.clusterId,
    title: c.label,
    area: RUNG_LABEL[c.maturity] ?? c.maturity,
    severity: severityOf(c),
    confidence: c.confidence.level.replace(/_/g, ' '),
    detail: c.sample.length
      ? `Observed as: ${c.sample.map((s) => `"${s}"`).join(' · ')}`
      : 'No raw observation was retained for this cluster.',
    files: [],
    because,
    next: c.surfaceable ? next : `${c.surfaceReason} ${next}`,
    // Every candidate here rests on how much was NOT seen rather than on
    // something found in a file, so the absence marker applies to all of them.
    isAbsence: c.sourceFamilies.length < 2,
    prompt: null,
    tag: `score ${c.opportunityScore}`,
  }
}

export function ventureDocSpec(report: VentureReport, meta: VenturePdfMeta): DocSpec {
  const ceiling = RUNG_LABEL[report.ceiling.rung] ?? report.ceiling.rung
  const n = report.candidates.length

  return {
    kicker: 'Venture loop',
    h1: report.familiesPresent.length === 0
      ? 'Nothing is feeding the loop yet.'
      : report.familiesPresent.length === 1
        ? `Nothing can climb past ${ceiling.toLowerCase()} until a second kind of source is connected.`
        : `${n} candidate${n === 1 ? '' : 's'}, and a ceiling at ${ceiling.toLowerCase()}.`,
    period: meta.root,
    standfirst: `${report.ingested.accepted} signal${report.ingested.accepted === 1 ? '' : 's'} `
      + `ingested from ${Object.keys(report.ingested.bySource).length} source`
      + `${Object.keys(report.ingested.bySource).length === 1 ? '' : 's'}, clustered into ${n} `
      + `candidate${n === 1 ? '' : 's'}. ${report.ceiling.because}`,
    meta: [
      { k: 'Candidates', v: String(n) },
      { k: 'Ceiling', v: ceiling },
      { k: 'Source families', v: `${report.familiesPresent.length} of ${report.familiesPresent.length + report.familiesMissing.length}` },
    ],
    runHead: 'POSCHI / Venture loop',
    handling: 'internal business intelligence · read-only · derived from signals',
    at: report.ranAt,
    title: 'POSCHI venture loop',
    tocDeck: 'What people are struggling with, how sure we are, and what would make us surer.',
    tocBand: {
      k: 'What a rung means', i: 'info',
      v: 'A signal is not a problem. A candidate climbs only when the same subject is seen again, '
        + 'over more days, from sources that are genuinely independent of each other — and the top '
        + 'rung also needs somebody to have searched for evidence against it.',
    },
    before: [{
      name: 'What is feeding the loop',
      h2: report.familiesMissing.length > 0
        ? 'The ceiling is set by what is missing, not by what was found.'
        : 'Every source family is connected.',
      deck: 'Rungs are counts of independent families. More volume from one family promotes nothing.',
      body: familyTable(report),
      md: familyMarkdown(report),
      band: {
        k: 'The cheapest way to raise the ceiling', i: 'compass',
        v: report.familiesMissing.length > 0
          ? `Connect ${report.familiesMissing[0]!.family} — ${report.familiesMissing[0]!.from}. `
            + 'One more independent family moves every candidate on this page up a rung at once, '
            + 'which no amount of additional telemetry can do.'
          : 'Nothing is missing. The limit is now volume and time rather than breadth.',
      },
    }],
    findings: report.candidates.map(candidateToFinding),
    tagLabel: 'Opportunity',
    findingsDeck: 'Severity is how much it would matter. Confidence is how sure we are. The third '
      + 'label is the opportunity score, and the area is the rung it reached.',
    findingsBand: {
      k: 'Why so few reach the top', i: 'scale',
      v: 'By design. The cost of a missed opportunity is a delay; the cost of a fabricated one is '
        + 'wasted capacity and a loop nobody believes again. Every rung has an entry test and '
        + 'nothing skips one.',
    },
    after: [{
      name: 'What this cannot tell you',
      h2: 'Everything about what people want.',
      body: `<div class="rec-grid">
        <div class="rec-item"><div class="k">${icon('users', 10)} What users actually want</div>
          <div class="b"><p>Nothing here comes from a user. Errors say what broke, not what was
            wanted instead — and a product improved only from its error log converges on being
            unbroken rather than on being good.</p></div></div>
        <div class="rec-item"><div class="k">${icon('chartColumn', 10)} What competitors offer</div>
          <div class="b"><p>No market source is connected, so no candidate here is a competitive
            gap. A gap analysis needs both a competitor set and a confirmed inventory of what this
            product has, and the second is the harder half.</p></div></div>
        <div class="rec-item"><div class="k">${icon('scale', 10)} Whether any of it is worth doing</div>
          <div class="b"><p>The opportunity score ranks candidates against each other. It says
            nothing about whether the best of them clears the bar for being built.</p></div></div>
      </div>`,
      md: [
        '- **What users actually want.** Nothing here comes from a user. Errors say what broke, not',
        '  what was wanted instead — and a product improved only from its error log converges on',
        '  being unbroken rather than on being good.',
        '- **What competitors offer.** No market source is connected, so no candidate here is a',
        '  competitive gap. That needs both a competitor set and a confirmed inventory of what this',
        '  product has, and the second is the harder half.',
        '- **Whether any of it is worth doing.** The opportunity score ranks candidates against each',
        '  other. It says nothing about whether the best of them clears the bar for being built.',
      ],
      band: {
        k: 'The next run is worth more than this one', i: 'compass',
        v: 'This loop compounds: every signal added makes the clustering sharper and every new '
          + 'family raises the ceiling for everything already in it. An early run is thin by '
          + 'construction, and saying so is the difference between a loop that earns trust and one '
          + 'that spends it.',
      },
    }],
  }
}

export async function renderVentureReportPdf(
  report: VentureReport,
  meta: VenturePdfMeta,
): Promise<FindingsPdfResult> {
  return renderFindingsPdf(ventureDocSpec(report, meta), {
    at: report.ranAt,
    title: 'POSCHI venture loop',
    subject: `Venture candidates derived from signals about ${meta.root}`,
    what: 'venture report',
  })
}

export function renderVentureReportMarkdown(
  report: VentureReport,
  meta: VenturePdfMeta,
): DocMarkdownResult {
  return renderDocMarkdown(ventureDocSpec(report, meta), { what: 'venture report' })
}
