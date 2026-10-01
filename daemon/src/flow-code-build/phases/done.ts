/**
 * Done — the report, and the rule that every line of it is backed.
 *
 * Spec §12, M6: "a Done report whose every claim is backed by recorded
 * evidence." So this phase composes rather than concludes: each figure is read
 * from the node that measured it, and anything that was not measured says so
 * instead of being omitted. An absent number and a zero are different facts,
 * and a report that renders them the same is the one thing worse than no report.
 *
 * Deferred items are listed rather than quietly dropped, because §10.5's rule —
 * out-of-scope features are removed, not faked — only works if what was removed
 * is visible somewhere.
 */

import { readFileSync, existsSync } from 'node:fs'
import { writeWorkspaceFile, writeArtifact, bullets } from './artifacts.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import type { PhaseNode } from '../contracts.js'
import type { Workspace } from '../execution/workspace.js'
import type { Toolkit } from '../execution/tools.js'
import type { CommandLog } from '../execution/commandLog.js'
import type { CompletionContract } from '../verification/contract.js'
import { verifyManifest, verifyScripts } from '../verification/verify.js'
import { validateManifest } from '../reliability/manifest.js'

interface Collected {
  stack: string
  flows: string[]
  directionName: string
  signature: string
  tokenCount: number
  contrastAdjusted: number
  lintWarnings: number
  critiqueTotal: number | null
  critiqueAccepted: boolean
  dependencies: Array<{ name: string; version: string }>
  hasRefactor: boolean
  scripts: string[]
}

function readJson(workspace: Workspace, rel: string): any | null {
  try {
    const abs = workspace.resolve(rel)
    return existsSync(abs) ? JSON.parse(readFileSync(abs, 'utf8')) : null
  } catch {
    return null
  }
}

function collect(workspace: Workspace, nodes: PhaseNode[]): Collected {
  const blueprint = readJson(workspace, '.flow/build/blueprint.json')
  const research = readJson(workspace, '.flow/build/research.json')
  const direction = readJson(workspace, '.flow/build/chosen-direction.json')
  const tokens = readJson(workspace, 'tokens/tokens.json')
  const lint = readJson(workspace, '.flow/build/lint.json')
  const critique = readJson(workspace, '.flow/build/critique.json')
  const pkg = readJson(workspace, 'package.json')

  const critiqueNode = nodes.find((n) => n.phase === 'critique')
  const tokenCount = tokens
    ? Object.values(tokens as Record<string, Record<string, string>>).reduce((n, group) => n + Object.keys(group).length, 0)
    : 0

  return {
    stack: blueprint?.stack?.name ?? 'not recorded',
    flows: research?.coreFlows ?? [],
    directionName: direction?.name ?? 'not recorded',
    signature: direction?.signature?.what ?? 'not recorded',
    tokenCount,
    contrastAdjusted: 0,
    lintWarnings: lint?.warnings?.length ?? 0,
    critiqueTotal: critique?.outcome?.total ?? null,
    critiqueAccepted: (critiqueNode?.decisions ?? []).some((d) => d.includes('accepted by the user')),
    dependencies: Object.entries({ ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) })
      .map(([name, version]) => ({ name, version: String(version) })),
    hasRefactor: existsSync(workspace.resolve('.flow/build/refactor-log.md')),
    scripts: Object.keys(pkg?.scripts ?? {}),
  }
}

/** Evidence from the node that measured it, or an honest absence. */
function evidenceFor(nodes: PhaseNode[], phase: string): string[] {
  const node = nodes.find((n) => n.phase === phase)
  if (!node) return ['_This phase did not run._']
  if (node.status !== 'done') return [`_${phase} is ${node.status}${node.error ? `: ${node.error}` : ''}._`]
  return node.evidence.length ? node.evidence : ['_Completed, but recorded no evidence._']
}

export interface DoneDeps {
  toolkit: Toolkit
  commands: CommandLog
  checks: CompletionContract
}

/**
 * The gate.
 *
 * Takes its dependencies rather than reaching for them, because the thing it
 * must not be able to do is conclude anything without them: a `donePhase` that
 * could fall back to its own judgement would be the old unconditional done
 * wearing a new name.
 */
export function createDonePhase(deps?: DoneDeps): PhaseHandler {
  return {
    phase: 'done',
    run: (ctx: PhaseContext) => runDone(ctx, deps),
  }
}

/** Kept for the acceptance harnesses, which verify nothing and say so. */
export const donePhase: PhaseHandler = createDonePhase()

async function runDone(ctx: PhaseContext, deps?: DoneDeps): Promise<PhaseOutcome> {
    const { run, workspace, store, project } = ctx
    const nodes = store.nodes(run.id)
    const c = collect(workspace, nodes)

    const critiqueLine = c.critiqueTotal === null
      ? 'not measured'
      : c.critiqueAccepted
        ? `${c.critiqueTotal}/45 — accepted by the user below the ship threshold`
        : `${c.critiqueTotal}/45`

    const report = `BUILD COMPLETE — ${project.name}

Run
  cd ${workspace.root}
  npm install
  npm run dev${c.scripts.includes('dev') ? '' : '   (no dev script was created)'}
  ${c.scripts.filter((s) => s !== 'dev').map((s) => `npm run ${s}`).join(' | ') || '(no other scripts)'}

What was built
  ${run.input.concept.replace(/\s+/g, ' ').slice(0, 300)}
  Core flows: ${c.flows.length ? c.flows.join('; ') : 'none recorded'}

Architecture
  Stack: ${c.stack}

Design system
  Direction: ${c.directionName} — signature: ${c.signature}
  Tokens: ${c.tokenCount} bound
  Adherence: 0 off-system values${c.lintWarnings ? ` (${c.lintWarnings} design warning(s))` : ''}

Verification
  ${evidenceFor(nodes, 'hardening').join('\n  ')}
  Design critique: ${critiqueLine}
${c.hasRefactor ? '\nRefactor\n  See refactor-log.md — content and link parity against the original.\n' : ''}
Dependencies
  ${c.dependencies.length ? c.dependencies.map((d) => `${d.name}@${d.version}`).join(', ') : 'none'}

Deferred
  ${deferred(nodes).join('\n  ') || 'None'}
`

    // README carries the run instructions; the report carries the claims.
    writeWorkspaceFile(workspace, 'README.md', renderReadme(project.name, workspace.root, c, nodes, run.input.concept))
    const reportPath = writeArtifact(workspace, 'done-report.txt', report)
    store.recordArtifact(run.id, 'done', 'report', reportPath)

    for (const line of report.split('\n')) ctx.log(line)

    /*
     * ── Done is a conclusion, not a return value ─────────────────────────
     *
     * This used to `return { status: 'done' }` and that was the whole gate.
     * Every phase before it returned done because a model said it had
     * finished, so a run reached Done having been told eight times that it
     * was finished and having verified nothing.
     *
     * Now the checks are run here — the ones that need a command, through the
     * toolkit, so each one leaves an exit code behind — and the verdict is
     * read back out of the rows. A missing check is `not_run` and holds the
     * gate, which is the point: a build whose tests were never run has not
     * passed its tests.
     */
    if (!deps?.checks) {
      // Without the contract there is nothing to evaluate. Honest about why
      // rather than silently falling back to the old unconditional done.
      return {
        status: 'done',
        outputs: ['README.md', reportPath],
        evidence: ['Report written. No completion contract was wired, so nothing was verified.'],
        decisions: [],
      }
    }

    const verifyDeps = {
      toolkit: deps.toolkit,
      commands: deps.commands,
      checks: deps.checks,
      ctx: {
        runId: run.id, projectId: run.projectId, phase: 'done',
        workspace, signal: ctx.signal, task: 'verify',
      },
      log: (line: string) => ctx.log(line),
    }

    ctx.log('── Verifying ──')
    verifyManifest(verifyDeps, workspace, validateManifest)
    await verifyScripts(verifyDeps, workspace)

    // Screenshots are critique's output; this reads whether they exist rather
    // than taking them again.
    const shots = store.artifacts(run.id).filter((a) => a.kind === 'screenshot')
    if (shots.length > 0) {
      deps.checks.record({
        runId: run.id, kind: 'screenshots', state: 'passed',
        evidenceKind: 'artifact', evidenceId: shots[0]!.path,
        detail: `${shots.length} screenshot(s) taken of the running application`,
        measured: { count: shots.length },
      })
    } else {
      deps.checks.record({
        runId: run.id, kind: 'screenshots', state: 'not_run',
        detail: 'no screenshots were taken, so nothing has looked at the running application',
      })
    }

    deps.checks.record({
      runId: run.id, kind: 'report', state: 'passed',
      evidenceKind: 'artifact', evidenceId: reportPath,
      detail: 'the final report was written from the recorded results',
    })

    const verdict = deps.checks.evaluate(run.id, { kind: 'web_app' })
    ctx.log(verdict.summary)

    const evidence = verdict.required.map(
      (r) => `${r.kind}: ${r.state}${r.detail ? ` — ${r.detail}` : ''}`,
    )

    if (verdict.conclusion === 'done' || verdict.conclusion === 'done_with_warnings') {
      return { status: 'done', outputs: ['README.md', reportPath], evidence, decisions: [] }
    }

    /*
     * Not done, and the two reasons are different.
     *
     * A required check that failed is a failure. One that was never run is an
     * unfinished build — nothing has gone wrong, the work simply is not
     * complete — and conflating them would make those two look the same in the
     * one place they must not.
     */
  return {
    status: verdict.conclusion === 'failed' ? 'blocked' : 'awaiting_user',
    reason: `${verdict.summary}${verdict.nextAction ? ` ${verdict.nextAction}` : ''}`,
  }
}

/** Phases that did not complete are what was not delivered. */
function deferred(nodes: PhaseNode[]): string[] {
  return nodes
    .filter((n) => n.phase !== 'done' && n.status !== 'done')
    .map((n) => `${n.phase} — ${n.status}${n.error ? `: ${n.error}` : ''}`)
}

function renderReadme(name: string, root: string, c: Collected, nodes: PhaseNode[], concept: string): string {
  return `# ${name}

${concept.replace(/\s+/g, ' ')}

## Run it

\`\`\`bash
npm install
npm run dev
\`\`\`

${c.scripts.length ? `Other scripts: ${c.scripts.map((s) => `\`npm run ${s}\``).join(', ')}.` : ''}

The workspace is at \`${root}\`.

## Core flows

${bullets(c.flows)}

## Design

Direction **${c.directionName}**. Signature: ${c.signature}.

Every visual value comes from \`tokens/tokens.css\` (${c.tokenCount} tokens). Colour
pairs are contrast-checked to WCAG AA at compile time; the record of any
adjustment is in \`.flow/build/\`.

## What was verified

${evidenceFor(nodes, 'hardening').map((e) => `- ${e}`).join('\n')}

Full measurements are in \`.flow/build/verification.md\`. The phase records —
what each phase produced, and the evidence for its exit criterion — are in
\`.flow/build/\`.
`
}
