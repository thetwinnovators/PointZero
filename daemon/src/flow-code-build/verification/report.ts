/**
 * The final report, written from the record rather than about it.
 *
 * ── Why this is generated and not asked for ──────────────────────────────
 *
 * The obvious way to write a summary of a build is to ask the model that did
 * it. That produces the document this system exists to not produce: fluent,
 * confident, and describing a project nobody checked. "The webpack-dev-server
 * has been installed successfully" was a sentence of exactly that kind.
 *
 * Every line below comes from a row. A check that passed says so and names the
 * command whose exit code shows it; a check nobody ran says nobody ran it. The
 * model contributes nothing, which is why the report can be trusted in the one
 * situation it matters — when it disagrees with what the model said.
 *
 * ── Known limitations are part of the report, not an appendix ────────────
 *
 * A run that could not take screenshots because no browser is installed has a
 * real limitation, and burying it would make the report read better and be
 * worth less. They go in the body, in the order they would matter to somebody
 * deciding whether to trust the thing.
 */

import type { CheckKind, CheckRecord, CheckState, Verdict } from './contract.js'
import type { CommandRecord } from '../execution/commandLog.js'
import type { BuildTask } from '../orchestrator/tasks.js'

export interface ReportInput {
  runId: string
  concept: string
  workspacePath: string
  verdict: Verdict
  checks: CheckRecord[]
  commands: CommandRecord[]
  tasks: BuildTask[]
  /** Files this run changed, from the mutation record. */
  files: Array<{ path: string; operation: string }>
  /** Scripts the manifest declares, for the launch instructions. */
  scripts: Record<string, string>
}

const STATE_WORD: Record<CheckState, string> = {
  passed: 'passed',
  passed_with_warnings: 'passed, with warnings',
  failed: 'FAILED',
  blocked: 'could not run',
  skipped: 'skipped',
  not_run: 'not run',
}

const CHECK_LABEL: Record<CheckKind, string> = {
  preflight: 'Runtime preflight',
  manifest: 'package.json',
  typecheck: 'Typecheck',
  lint: 'Lint',
  tests: 'Tests',
  build: 'Production build',
  preview: 'Dev server starts and serves',
  accessibility: 'Accessibility',
  screenshots: 'Screenshots',
  report: 'Final report',
}

const CONCLUSION_HEADING: Record<Verdict['conclusion'], string> = {
  done: 'Done',
  done_with_warnings: 'Done, with warnings',
  awaiting_user: 'Not finished',
  blocked: 'Blocked',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

/** How a check's evidence is cited, by kind. */
function citationFor(check: CheckRecord, commands: CommandRecord[]): string {
  if (check.evidenceKind === 'command') {
    const cmd = commands.find((c) => c.id === check.evidenceId)
    if (!cmd) return '(evidence row missing)'
    return `\`${cmd.command} ${cmd.argv.join(' ')}\` exited ${cmd.exitCode}`
      + (cmd.durationMs != null ? ` in ${cmd.durationMs}ms` : '')
  }
  if (check.evidenceKind === 'artifact') return `\`${check.evidenceId}\``
  if (check.evidenceKind === 'mutation') return `change ${check.evidenceId}`
  return '—'
}

export function renderReport(input: ReportInput): string {
  const { verdict } = input
  const byKind = new Map<CheckKind, CheckRecord>()
  for (const c of input.checks) byKind.set(c.kind, c)

  const lines: string[] = []

  lines.push(`# ${CONCLUSION_HEADING[verdict.conclusion]}`, '')
  lines.push(verdict.summary, '')
  lines.push(`**What was asked for:** ${input.concept}`, '')
  lines.push(`**Workspace:** \`${input.workspacePath}\``, '')

  // ── The gate ──────────────────────────────────────────────────────────
  lines.push('## Required checks', '')
  lines.push('| Check | Result | Evidence |', '| --- | --- | --- |')
  for (const row of verdict.required) {
    const record = byKind.get(row.kind)
    lines.push(
      `| ${CHECK_LABEL[row.kind]} | ${STATE_WORD[row.state]} | `
      + `${record ? citationFor(record, input.commands) : 'nothing recorded'} |`,
    )
  }
  lines.push('')

  if (verdict.advisory.length > 0) {
    lines.push('## Measured, not required', '')
    lines.push('| Check | Result | Evidence |', '| --- | --- | --- |')
    for (const row of verdict.advisory) {
      const record = byKind.get(row.kind)
      lines.push(
        `| ${CHECK_LABEL[row.kind]} | ${STATE_WORD[row.state]} | `
        + `${record ? citationFor(record, input.commands) : 'nothing recorded'} |`,
      )
    }
    lines.push('')
  }

  // ── What is not known ─────────────────────────────────────────────────
  const unknowns = [...verdict.required, ...verdict.advisory]
    .filter((r) => r.state === 'not_run' || r.state === 'skipped' || r.state === 'blocked')
  if (unknowns.length > 0) {
    lines.push('## What this report does not tell you', '')
    for (const row of unknowns) {
      const record = byKind.get(row.kind)
      lines.push(
        `- **${CHECK_LABEL[row.kind]}** — ${STATE_WORD[row.state]}`
        + (record?.detail ? `: ${record.detail}` : '.'),
      )
    }
    lines.push('')
  }

  // ── How to run it ─────────────────────────────────────────────────────
  lines.push('## Running it', '')
  if (input.scripts.dev) {
    lines.push('```bash', `cd "${input.workspacePath}"`, 'npm install', 'npm run dev', '```', '')
  } else {
    lines.push(
      '_No `dev` script is declared, so there is no instruction here that would work._',
      '',
    )
  }
  const other = Object.keys(input.scripts).filter((s) => s !== 'dev')
  if (other.length > 0) {
    lines.push(`Also declared: ${other.map((s) => `\`npm run ${s}\``).join(', ')}.`, '')
  }

  // ── What it did ───────────────────────────────────────────────────────
  if (input.tasks.length > 0) {
    lines.push('## Tasks', '')
    for (const t of input.tasks) {
      const files = t.actualFiles.length > 0 ? ` — ${t.actualFiles.length} file(s)` : ''
      lines.push(
        `- **${t.key}**: ${t.status}${files}`
        + (t.validationDetail ? ` (${t.validationDetail})` : ''),
      )
    }
    lines.push('')
  }

  if (input.files.length > 0) {
    lines.push(`## Files changed (${input.files.length})`, '')
    for (const f of input.files.slice(0, 60)) lines.push(`- \`${f.path}\` (${f.operation})`)
    if (input.files.length > 60) lines.push(`- …and ${input.files.length - 60} more`)
    lines.push('')
  }

  const failedCommands = input.commands.filter((c) => c.status !== 'ok' && c.status !== 'running')
  if (failedCommands.length > 0) {
    lines.push(`## Commands that did not succeed (${failedCommands.length})`, '')
    for (const c of failedCommands.slice(0, 20)) {
      lines.push(`- \`${c.command} ${c.argv.join(' ')}\` — ${c.status}, exit ${c.exitCode}`)
    }
    lines.push('')
  }

  if (verdict.nextAction) {
    lines.push('## Next', '', verdict.nextAction, '')
  }

  lines.push(
    '---',
    '',
    '_Every line above is generated from recorded results — command exit codes, files on disk, '
    + 'and check rows. Nothing here is taken from what a model said about its own work._',
  )

  return `${lines.join('\n')}\n`
}
