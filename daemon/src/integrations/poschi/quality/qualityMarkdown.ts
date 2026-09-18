// daemon/src/integrations/poschi/quality/qualityMarkdown.ts
//
// The engineering quality review, as text.
//
// ── The page order survives the format change ────────────────────────────────
//
// Staleness comes first here for the same reason it comes first on paper: most
// of what this report says is an absence, and an absence read from a checkout
// that is behind the deployed product is a statement about history. A reader
// who meets the findings before that caveat has already formed the wrong view,
// and a format that reordered them would be making a different argument.
//
// ── The prompts are in both formats ──────────────────────────────────────────
//
// They were in this one first, on the grounds that Markdown is what somebody
// pastes from. That left the two artefacts disagreeing about what the review
// contained, which is the thing neither is allowed to do, so the PDF prints
// them too. What differs between the formats is pagination and nothing else.

import { createHash } from 'node:crypto'
import {
  findingLines, docHeader, bandLines, markdownGate, cell,
  type DocMarkdownResult,
} from '../reports/findingsMarkdown.js'
import { qualityCover, type QualityReportMeta } from './qualityReportHtml.js'
import type { QualityReport, QualityFinding } from './analyse.js'

/** Everything this document prints that came from the source tree. */
function qualityStrings(report: QualityReport, meta: QualityReportMeta): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ['root', meta.root],
    ...report.metrics.outliers.map((o, i) => [`outliers[${i}]`, o.path] as [string, string]),
    ...report.staleness.flatMap((s, i) => ([
      [`staleness[${i}].expected`, s.expected],
      [`staleness[${i}].knownFrom`, s.knownFrom],
    ] as Array<[string, string]>)),
  ]
  if (report.metrics.largestFile) out.push(['largestFile', report.metrics.largestFile.path])
  for (const f of report.findings) {
    out.push([`${f.id}.title`, f.title], [`${f.id}.detail`, f.detail])
    out.push([`${f.id}.because`, f.because], [`${f.id}.next`, f.next])
    if (f.prompt) out.push([`${f.id}.prompt`, f.prompt])
    f.files.forEach((p, i) => out.push([`${f.id}.files[${i}]`, p]))
  }
  return out
}

/** A `QualityFinding` is a `DocFinding` with a narrower confidence type, so the
 *  shared block renders it without a translation table. */
const asDoc = (f: QualityFinding) => ({ ...f, prompt: f.prompt ?? null })

export function buildQualityMarkdown(report: QualityReport, meta: QualityReportMeta): string {
  const m = report.metrics
  const cover = qualityCover(report, meta)

  const out = [
    ...docHeader({ ...cover, at: meta.analysedAt }),
    '',
    '## Contents',
    '',
    'Read from source only. Nothing was run, deployed, or changed.',
    '',
    '- What this was read from',
    '- The shape of the codebase',
    '- Findings',
    '- What to do next',
    '',
    '> **Scope.** Architecture, tests, error handling, security-sensitive shapes and dependencies, '
      + 'as they appear in source. Nothing here judges style, and nothing was executed — a review '
      + 'that spent its pages on naming conventions would bury the findings that decide whether this '
      + 'product can be changed safely.',
    '',

    // ── Staleness, before anything else ──
    '## What this was read from',
    '',
    `**${report.stale
      ? 'This checkout is behind the deployed product.'
      : 'What was read, and what it cannot prove.'}**`,
    '',
    'Most findings in this report are absences. An absence read from old files is a statement about '
      + 'history.',
    '',
  ]

  if (report.staleness.length > 0) {
    out.push(
      '| The live product has | Known from | In this checkout |',
      '| --- | --- | --- |',
      ...report.staleness.map((s) => `| ${cell(s.expected)} | ${cell(s.knownFrom)} | `
        + `${s.missing ? '**absent**' : 'present'} |`),
      '',
    )
  } else {
    out.push('_Nothing was supplied to test this checkout against, so its age is unestablished — '
      + 'which is not the same as current._', '')
  }

  out.push(
    `- **The checkout.** \`${meta.root}\` — a folder, not a clone. It has no commit and no branch, `
      + 'so nothing here can say which version of the product it describes.',
    `- **What that changes.** ${report.stale
      ? 'At least one capability the deployed product demonstrably has is missing from these files. '
        + 'So "no error boundary" and "no tests" mean "not in this copy" — and the first action on '
        + 'any of them is to read the current code rather than to start building.'
      : 'Nothing proves this copy is behind, and nothing proves it is current. Absences are reported '
        + 'as what these files contain, not as facts about what is deployed.'}`,
    ...bandLines({
      k: 'The fix for this is not in the code',
      v: 'Point the analysis at a clone rather than a folder. A commit turns every finding here from '
        + '"as of some files" into "as of a revision", which is the difference between a review and '
        + 'an impression.',
    }),
    '',

    // ── The numbers ──
    '## The shape of the codebase',
    '',
    '**Counted, before anything is argued.**',
    '',
    'Every number here is exact. What they mean is the rest of the report.',
    '',
    '| | |',
    '| --- | --- |',
    `| Source files | ${m.sourceFiles} |`,
    `| Lines of source | ${m.sourceLines.toLocaleString('en-US')} |`,
    `| Test files | ${m.testFiles === 0 ? '**none**' : m.testFiles} |`,
    `| Test runner | ${m.hasTestRunner ? 'configured' : '**none**'} |`,
    `| CI | ${m.hasCi ? 'configured' : '**none**'} |`,
    `| Dependencies | ${m.dependencies} + ${m.devDependencies} dev |`,
    '',
  )

  if (m.outliers.length > 0) {
    out.push(
      `The largest files: ${m.outliers.slice(0, 5)
        .map((o) => `\`${o.path}\` (${o.lines.toLocaleString('en-US')})`).join(', ')}. `
        + `Together the ${m.outliers.length} files over 800 lines hold `
        + `${Math.round(m.outlierShare * 100)}% of all source.`,
    )
  } else {
    out.push('_No file is over 800 lines._')
  }

  out.push(...bandLines({
    k: 'What a line count is not',
    v: 'Length is a signal about how much one person has to hold at once. It is not a defect, and a '
      + 'long file nobody changes costs nothing — the question is whether the longest file is one '
      + 'somebody edits often.',
  }))

  // ── Findings ──
  out.push('', '## Findings', '')
  if (report.findings.length === 0) {
    out.push('_This review produced no findings. On a checkout of this size that is more likely to '
      + 'mean the analysis could not read it than that there is nothing to say._')
  } else {
    out.push(
      `**${report.findings.length} finding${report.findings.length === 1 ? '' : 's'}.** `
        + 'Severity is how bad it would be. Confidence is how sure we are. They are different.',
      ...bandLines({
        k: 'Reading the two labels together',
        v: 'A high-severity absence on a stale checkout may be nothing at all. Marked "rests on an '
          + 'absence" means the finding rests on something NOT being in these files — discount those '
          + 'as a group if the checkout turns out to be old.',
      }),
      '',
    )
    report.findings.forEach((f, i) => out.push(...findingLines(asDoc(f), i + 1), ''))
  }

  // ── What to do ──
  out.push(
    '',
    '## What to do next',
    '',
    '**In the order that removes the most doubt.**',
    '',
    'The first two cost an afternoon between them and change what every later finding means.',
    '',
    '1. **Point this at a clone, not a folder.** '
      + (report.stale
        ? 'Proven necessary: something the deployed product has is missing here. Until that is '
          + 'fixed, every absence in this report is unfalsifiable — nobody can tell a real gap from '
          + 'an old copy.'
        : 'A folder has no commit, so no finding here can be tied to a revision. With a clone, every '
          + 'one of them becomes checkable by somebody else.'),
  )
  if (m.testFiles === 0) {
    out.push('1. **Two tests, on the two flows that would hurt most.** Not coverage. The goal is '
      + 'being able to change the booking flow without opening the app to find out what broke — and '
      + 'the first two tests deliver most of that.')
  }
  if (report.findings.some((f) => f.id === 'possible-secrets')) {
    out.push('1. **Check the credential-shaped strings.** If any is real, rotate it before anything '
      + 'else here: a key in source is a key in every clone and every backup of that repository.')
  }
  if (report.findings.some((f) => f.id === 'no-error-capture')) {
    out.push('1. **Confirm the error boundary in the deployed code.** The admin panel describes '
      + 'errors captured by a global boundary, and this checkout has none. One of those two is out '
      + 'of date, and knowing which takes minutes.')
  }
  out.push(
    '1. **Run the package manager audit.** Whether a dependency is outdated or vulnerable cannot be '
      + 'read from a manifest. It needs the registry, and it answers in seconds what reading never '
      + 'will.',
    ...bandLines({
      k: 'Why this order',
      v: 'The first item is not engineering work, and it decides whether the rest of this report is '
        + 'describing your product or its history. Everything else is cheaper to do once.',
    }),
  )

  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`
}

export function renderQualityReportMarkdown(
  report: QualityReport,
  meta: QualityReportMeta,
): DocMarkdownResult {
  const rejections = markdownGate(qualityStrings(report, meta), 'engineering quality review')
  if (rejections.length > 0) return { ok: false, rejections }

  const markdown = buildQualityMarkdown(report, meta)
  return {
    ok: true,
    markdown,
    sha256: createHash('sha256').update(markdown, 'utf8').digest('hex'),
    findings: report.findings.length,
  }
}
