/**
 * Implementation — the agent builds the application, layer by layer.
 *
 * Layer by layer rather than all at once (spec §10.2) because each layer is the
 * next one's vocabulary: primitives are what composites are made of, and a
 * model asked for everything in one turn writes a features directory that
 * imports components it never wrote.
 *
 * The anti-slop linter runs after every layer, not at the end. A token
 * violation introduced in the primitives is copied into forty components by the
 * time the views are written, and fixing it then is a rewrite; fixing it at the
 * layer that introduced it is one edit.
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact } from './artifacts.js'
import { Blueprint, ResearchFindings, templateBlueprint, conceptAsFindings } from '../contracts.js'
import { Direction } from '../design-engine/directions.js'
import { lintSource, formatForCoder, type LintFile, type LintResult } from '../design-engine/antiSlop.js'
import { checkStartable } from '../verification/startable.js'
import { checkImports } from '../verification/imports.js'
import { runAgentLoop } from '../orchestrator/agentLoop.js'
import type { TaskStore } from '../orchestrator/tasks.js'
import { WEB_APP_TEMPLATE, validateTemplate, templateTokens } from '../templates/webApp.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import type { Toolkit } from '../execution/tools.js'
import type { Limiter } from '../execution/limits.js'
import type { Workspace } from '../execution/workspace.js'

/**
 * Write the verified scaffold, or say why it could not be written.
 *
 * The template is validated first. It is a constant, so the only way it is
 * wrong is that somebody edited it — and catching that here, before anything
 * is on disk, is the difference between a clear message and a build that fails
 * three layers later for a reason nobody connects to this file.
 */
function writeTemplate(
  ctx: PhaseContext, workspace: Workspace, deps: ImplementationDeps,
): { ok: boolean; detail: string; files: string[] } {
  const template = WEB_APP_TEMPLATE
  const validity = validateTemplate(template)
  if (!validity.ok) {
    return {
      ok: false,
      files: [],
      detail: `the ${template.id} template is not sound: ${validity.problems.join('; ')}`,
    }
  }

  ctx.log(`── scaffold — writing the verified ${template.id} template ──`)
  const written: string[] = []
  for (const file of template.files) {
    try {
      // Through the file service like everything else: snapshotted, recorded
      // against the run and reversible. A deterministic scaffold is still a
      // set of changes somebody may want to undo.
      deps.writeFile?.(ctx.run.id, file.path, file.contents)
      written.push(file.path)
    } catch (e) {
      return {
        ok: false,
        files: written,
        detail: `could not write ${file.path}: ${e instanceof Error ? e.message : String(e)}`,
      }
    }
  }

  ctx.log(`scaffold: ${written.length} files written verbatim, no model involved`)
  return {
    ok: true,
    files: written,
    detail: `${template.id} written verbatim and validated before use`,
  }
}

export interface ImplementationDeps {
  toolkit: Toolkit
  limiter: Limiter
  /**
   * Writes a scaffold file through the governed file service.
   *
   * Passed in rather than reached for, so this phase has no second way to
   * touch a workspace — the one rule the file service exists to keep.
   */
  writeFile?: (runId: string, relPath: string, contents: string) => void
  /** Set false to have the model build the scaffold, as it used to. */
  template?: false
  /**
   * Where layer progress is kept, so a resume starts at the first unfinished
   * one. Optional: without it the phase behaves as it always did and runs
   * every layer from the top, which is what the acceptance harnesses do.
   */
  tasks?: TaskStore
  /** The most recent mutation of a run, used as a task's checkpoint. */
  lastMutationId?: (runId: string) => string | null
}

/** Spec §10.2's build order. Each entry is one pass of the agent loop. */
const LAYERS: Array<{ id: string; goal: string; maxTurns: number }> = [
  {
    id: 'scaffold',
    maxTurns: 10,
    goal: 'Create the project scaffold: package.json with dev/build/test scripts, the bundler config, '
      + 'index.html, the entry module, and a global stylesheet that imports tokens/tokens.css and sets '
      + 'the page background, text colour, font family and a sensible default line-height from tokens. '
      + 'Do not install dependencies yet.',
  },
  {
    id: 'dependencies',
    maxTurns: 6,
    goal: 'Install the dependencies the scaffold declares, then confirm the dev server starts and stop it again.',
  },
  {
    id: 'primitives',
    maxTurns: 14,
    goal: 'Build the primitives from the component taxonomy — the token-bound building blocks with no domain '
      + 'knowledge. Each one takes its colours, spacing, radius, type and motion from tokens, and has a visible '
      + 'focus-visible style. Include their loading and disabled states where they have them.',
  },
  {
    id: 'patterns',
    maxTurns: 12,
    goal: 'Build the state patterns: EmptyState, ErrorState, Skeleton and an async view wrapper. These are what '
      + 'every data view uses for its empty, loading, error and partial states, so they must be genuinely designed — '
      + 'an empty state explains why it is empty and offers the next action.',
  },
  {
    id: 'contracts',
    maxTurns: 12,
    goal: 'Write the typed data contracts from the blueprint with runtime validation at the boundary, and a local '
      + 'data layer backed by realistic domain fixtures. This is a real implementation behind the same interface a '
      + 'server would satisfy, not a stub: name it so the swap point is obvious.',
  },
  {
    id: 'features',
    maxTurns: 18,
    goal: 'Build the feature modules that carry the core flows, using the primitives, patterns and contracts. '
      + 'Every data-driven view renders loading, empty, error, partial and success.',
  },
  {
    id: 'views',
    maxTurns: 14,
    goal: 'Build the routes and page layouts that compose the features, and wire the entry module to them. '
      + 'The primary screen must do the job the brief names, and the signature element must actually be present.',
  },
  {
    id: 'polish',
    maxTurns: 10,
    goal: 'Cross-cutting pass: focus management, keyboard order, motion from the motion tokens only, '
      + 'and the reduced-motion path. Then run the tests and the build and fix what fails.',
  },
]

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.flow', 'coverage'])

/** Everything the linter should see: the app's own source, not its packages. */
export function collectSource(workspace: Workspace): LintFile[] {
  const out: LintFile[] = []
  const walk = (dir: string): void => {
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (SKIP_DIRS.has(e.name)) continue
      const full = join(dir, e.name)
      if (e.isDirectory()) { walk(full); continue }
      if (!/\.(css|scss|html|jsx|tsx|vue|svelte|ts|js)$/i.test(e.name)) continue
      try {
        if (statSync(full).size > 400_000) continue
        out.push({ path: relative(workspace.root, full).split(sep).join('/'), content: readFileSync(full, 'utf8') })
      } catch { /* unreadable; nothing to lint */ }
    }
  }
  walk(workspace.root)
  return out
}

function context(workspace: Workspace): { blueprint: string; tokens: string; direction: Direction | null; research: string } {
  const read = (rel: string): string => {
    try { return readFileSync(workspace.resolve(rel), 'utf8') } catch { return '' }
  }
  let direction: Direction | null = null
  try {
    direction = Direction.parse(JSON.parse(read('.flow/build/chosen-direction.json')))
  } catch { direction = null }
  return {
    blueprint: read('.flow/build/blueprint.json'),
    tokens: read('tokens/tokens.css'),
    research: read('.flow/build/research.json'),
    direction,
  }
}

/**
 * The instruction a person could send, when the checks know it exactly.
 *
 * Deliberately narrow. It is assembled from package names the import check
 * read out of the source and from the dev script the startability check read
 * out of package.json — never from anything a model said. Where there is no
 * precise answer it returns null and the interface says nothing, which is the
 * honest outcome and keeps the ones it does offer worth reading.
 */
function suggestFix(health: {
  start: { ok: boolean; devScript?: string }
  imports: { ok: boolean; missing: Array<{ pkg: string }> }
}): string | null {
  const parts: string[] = []
  if (!health.imports.ok && health.imports.missing.length > 0) {
    const names = health.imports.missing.map((m) => m.pkg)
    parts.push(
      /*
       * This is the sentence that caused the incident.
       *
       * "Add the ones this project needs to dependencies" was read as "write
       * the dependencies block", and the model wrote the whole file: a list of
       * names with no versions, no name, no version, no scripts. The
       * instruction was not wrong, it was simply open about *how*, and the
       * cheapest how was a rewrite.
       *
       * It now names the tool that cannot do that. The write is refused either
       * way — but a refusal the model walked into after following its
       * instructions is a round trip spent on something that should never have
       * been suggested.
       */
      `package.json does not declare ${names.join(', ')}, but the source imports them. `
      + 'Add the ones this project actually needs with edit_package_manifest, one add_dependency '
      + 'operation each, and remove the imports for any it does not need. Then run npm install. '
      + 'Do not rewrite package.json as a whole; that is refused, and it would lose the scripts.',
    )
  }
  if (!health.start.ok) {
    parts.push(
      `The "dev" script is \`${health.start.devScript ?? '(none)'}\`, which does not serve the application. `
      + "Set it with edit_package_manifest — one set_script operation — to this project's own dev server.",
    )
  }
  return parts.length > 0 ? parts.join('\n\n') : null
}

export function createImplementationPhase(deps: ImplementationDeps): PhaseHandler {
  return {
    phase: 'implementation',

    async run(ctx: PhaseContext): Promise<PhaseOutcome> {
      const { run, workspace, store, router } = ctx
      const provider = router.providerFor('coder')
      const model = router.configFor('coder').model

      const caps = await provider.capabilities(model)
      if (caps.source === 'reported' && !caps.tools) {
        return {
          status: 'blocked',
          reason: `${model} does not support tool calling, so the coder cannot touch the workspace. `
            + 'Choose a tool-capable model for the coder role in Build settings.',
          model,
        }
      }

      const { blueprint, tokens: compiledTokens, direction, research } = context(workspace)

      /*
       * The fourth guard of the same kind.
       *
       * Design compiles tokens.css, so a run that skipped Design arrives
       * without one and this refused — correctly, while skipping was
       * impossible. The template carries its own stylesheet of custom
       * properties, which is a real token set rather than a stand-in, so a
       * run without Design has something to build against and the anti-slop
       * linter still has something to check source against.
       */
      const tokens = compiledTokens
        || ((run.input.skipPhases ?? []).includes('design') ? templateTokens() : '')

      if (!tokens) {
        return { status: 'blocked', reason: 'tokens/tokens.css is missing; Design has not compiled a direction' }
      }

      /*
       * ── The third phase that read an upstream file and refused without it ──
       *
       * Design and Architecture had the same guard and the same fix. This one
       * reads both, so a run that skipped either arrived here with an empty
       * string and "Unexpected end of JSON input" — a parser's complaint
       * standing in for "Architecture did not run", which it does not resemble.
       *
       * Skipped on purpose, the concept stands in for the research and the
       * template stands in for the blueprint: the scaffold is deterministic,
       * so a run without Architecture still knows what it is building into.
       * Missing for any other reason, something broke and this still refuses.
       */
      const skipped = run.input.skipPhases ?? []
      let bp: Blueprint
      let findings: ResearchFindings
      try {
        bp = blueprint
          ? Blueprint.parse(JSON.parse(blueprint))
          : (skipped.includes('architecture') ? templateBlueprint(run.input) : Blueprint.parse(JSON.parse('')))
        findings = research
          ? ResearchFindings.parse(JSON.parse(research))
          : (skipped.includes('research') ? conceptAsFindings(run.input.concept) : ResearchFindings.parse(JSON.parse('')))
      } catch (e) {
        return { status: 'blocked', reason: `the blueprint or research could not be read: ${e instanceof Error ? e.message : String(e)}` }
      }

      const system = loadPrompt('implement').text
      const execCtx = { runId: run.id, projectId: run.projectId, phase: 'implementation', workspace, signal: ctx.signal }
      const whitelist = [...run.input.lintWhitelist, ...(direction?.allowedPatterns ?? [])]

      const sharedContext = [
        asData('BLUEPRINT', JSON.stringify(bp, null, 2)),
        asData('TOKENS', tokens),
        direction ? asData('DIRECTION', JSON.stringify(direction, null, 2)) : '',
        asData('FLOWS', findings.coreFlows.map((f, i) => `${i + 1}. ${f}`).join('\n')),
      ].filter(Boolean).join('\n\n')

      const layersDone: string[] = []
      let lastLint: LintResult | null = null

      /*
       * ── The layers, as rows that survive this process ─────────────────────
       *
       * `plan` keeps whatever is already there, so a resume meets the tasks it
       * left rather than a second copy of them. A layer that finished stays
       * finished: the loop below skips it instead of asking a model to build,
       * for the second time, something that is already on disk — which is how
       * a timeout on the seventh layer used to cost all seven, and how the
       * second attempt came back subtly different from the first.
       */
      const tasks = deps.tasks?.plan(run.id, 'implementation', LAYERS.map((l) => ({
        key: l.id,
        goal: l.goal,
        validationPlan: 'the anti-slop linter passes over the source this layer wrote',
      })))

      for (const layer of LAYERS) {
        const task = tasks?.find((t) => t.key === layer.id)

        if (task && task.status === 'done') {
          ctx.log(`── ${layer.id} — already done, skipping ──`)
          layersDone.push(layer.id)
          continue
        }

        /*
         * ── The scaffold is written, not asked for ────────────────────────
         *
         * Every file in it has one right answer for a Vite React project, and
         * none of them varies by what the app does. Asking a 7B model to
         * reproduce that boilerplate from memory under a turn budget produced
         * the same failures every time — a dependency with no version, a
         * config importing a plugin that was never declared — and they
         * surfaced three layers later as "cannot find module", by which point
         * the model was debugging its own typo with no memory of making it.
         *
         * The template is validated before it is written, so a fault in it is
         * caught at its source. What the model is asked for is the
         * application, which is the part that varies.
         */
        if (layer.id === 'scaffold' && deps.template !== false) {
          const outcome = writeTemplate(ctx, workspace, deps)
          if (!outcome.ok) {
            if (task) {
              deps.tasks?.finish(task.id, {
                status: 'failed', validationState: 'failed', validationDetail: outcome.detail,
              })
            }
            return { status: 'blocked', reason: `scaffold: ${outcome.detail}`, model }
          }
          layersDone.push(layer.id)
          if (task) {
            deps.tasks?.finish(task.id, {
              status: 'done', actualFiles: outcome.files,
              validationState: 'passed', validationDetail: outcome.detail,
            })
          }
          continue
        }

        ctx.log(`── ${layer.id} ──`)
        if (task) {
          // The checkpoint is the last mutation before this layer touched
          // anything, so undoing exactly this layer is a question with an
          // answer rather than a guess at where it started.
          deps.tasks?.start(task.id, deps.lastMutationId?.(run.id) ?? null)
        }
        const result = await runAgentLoop({
          provider, model, toolkit: deps.toolkit, signal: ctx.signal, limiter: deps.limiter,
          // Each layer is its own task: a command recorded against
          // 'implementation' says nothing about which of eight passes ran it.
          execCtx: { ...execCtx, task: layer.id },
          system,
          task: `${sharedContext}\n\n## This pass: ${layer.id}\n\n${layer.goal}`,
          maxTurns: layer.maxTurns,
          // Its own purse, so one layer cannot starve the seven after it.
          budgetKey: `implementation:${layer.id}`,
          log: (line) => ctx.log(line),
          onToolCall: (call) => store.recordToolCall({
            runId: run.id, phase: 'implementation', tool: call.tool,
            args: call.args, error: call.error, durationMs: call.durationMs,
          }),
        })

        // The reason, not just the verdict. `blocked` on its own sends the
        // reader to the run record to find out what happened, and the terminal
        // is where they are already looking.
        ctx.log(`${layer.id}: ${result.stop} after ${result.turns} turn(s), `
          + `${result.toolCalls} tool call(s)${result.reason ? ` — ${result.reason}` : ''}`)
        /*
         * ── A layer that did nothing is not a layer that is done ──────────
         *
         * Only `blocked` used to stop the phase, so `no_progress` — which the
         * agent loop returns for "the model described the work instead of
         * doing it, twice running, and wrote no files" — was pushed onto
         * layersDone and the phase carried on building on nothing.
         *
         * That is how a run reached Critique with empty dependency lists: the
         * dependencies layer reported no_progress, the phase recorded it as
         * built, and seven more layers were written against packages that were
         * never going to be installed. Watched again on 2026-09-30 in its pure
         * form — all eight layers no_progress in eighty seconds, zero tool
         * calls in the database, and the phase still reached the end.
         *
         * A phase that says it built eight layers when it built none is the
         * one failure this system exists to not have.
         */
        /*
         * Cancelled stops the phase here rather than at the next layer.
         *
         * Without it the loop would push this layer onto layersDone as though
         * it had been built, lint it, and start the next one — where the first
         * model call throws and the whole thing repeats. The engine turns this
         * into a cancelled run; what matters is not claiming a layer was built
         * on the way out.
         */
        if (result.stop === 'cancelled') {
          if (task) {
            deps.tasks?.finish(task.id, {
              status: 'pending', actualFiles: result.filesTouched,
              validationDetail: 'cancelled before it finished',
            })
          }
          return { status: 'blocked', reason: `${layer.id}: cancelled`, model }
        }

        if (result.stop === 'blocked' || result.stop === 'no_progress') {
          // Recorded as failed with what it touched, so a resume knows where
          // it stopped and what it had already changed when it did.
          if (task) {
            deps.tasks?.finish(task.id, {
              status: 'failed', actualFiles: result.filesTouched,
              validationState: 'failed',
              validationDetail: result.reason ?? 'the agent could not continue',
            })
          }
          return {
            status: 'blocked',
            reason: `${layer.id}: ${result.reason ?? 'the agent could not continue'}`,
            model,
          }
        }
        // `max_turns` wrote something but did not finish. Recorded as what it
        // is rather than promoted to complete or treated as a failure.
        layersDone.push(result.stop === 'max_turns' ? `${layer.id} (incomplete)` : layer.id)
        if (task) {
          deps.tasks?.finish(task.id, {
            status: 'done',
            actualFiles: result.filesTouched,
            validationDetail: result.stop === 'max_turns'
              ? 'ran out of turns; what it wrote is kept'
              : null,
          })
        }

        // ── Lint this layer before building on it ──────────────────────────
        lastLint = lintSource(collectSource(workspace), {
          tokenFiles: ['tokens/tokens.css', 'tokens/tokens.json'],
          whitelist,
        })

        if (lastLint.errors.length > 0 || lastLint.escalated) {
          ctx.log(`linter: ${lastLint.errors.length} error(s), ${lastLint.warnings.length} warning(s)${lastLint.escalated ? ' — escalated' : ''}`)
          const fix = await runAgentLoop({
            provider, model, toolkit: deps.toolkit, signal: ctx.signal, execCtx, limiter: deps.limiter,
            system,
            task: `The design linter rejected what was just written. Fix every item, then stop.\n\n${formatForCoder(lastLint)}`,
            maxTurns: 10,
            budgetKey: `implementation:${layer.id}:lint`,
            log: (line) => ctx.log(line),
          })
          if (fix.stop === 'blocked') {
            return { status: 'blocked', reason: `${layer.id} lint fixes: ${fix.reason ?? 'the agent could not continue'}`, model }
          }
          lastLint = lintSource(collectSource(workspace), {
            tokenFiles: ['tokens/tokens.css', 'tokens/tokens.json'],
            whitelist,
          })
        }
      }

      /*
       * ── Can it start? ──────────────────────────────────────────────────
       *
       * The linter says the code is on the design system. It says nothing
       * about whether the thing runs, and a pass that produced a package.json
       * reading `"dev": "next dev"` — no dependencies declared, no next
       * installed, not a Next.js project — went out of here marked done.
       * Critique found it a minute later by trying to photograph a server that
       * could not start, which is a phase failing at something that is not its
       * job.
       *
       * One repair pass, in the same shape as the lint repair above, because
       * this is usually a one-line disagreement between the scaffold and the
       * dependency layer rather than a rethink.
       */
      /*
       * ── Can it start, and does it import what it declared? ──────────────
       *
       * Two deterministic questions, asked together because they fail
       * together and a model repairing one should see both.
       *
       * The startability check passes a project whose dev script resolves.
       * That is not the same as one that runs: a coherent React application
       * came out of here with `vite` installed, a `dev` script that resolved,
       * and package.json declaring exactly one dependency — no react, no
       * react-dom, no plugin. Critique found it by trying to start the thing
       * and reading MODULE_NOT_FOUND out of a stack trace.
       *
       * Reading an import statement needs no model at all.
       */
      const assess = () => {
        const start = checkStartable(workspace)
        const imports = checkImports(workspace)
        const problems = [start.problem, imports.problem].filter(Boolean) as string[]
        return { start, imports, ok: start.ok && imports.ok, problems }
      }

      let health = assess()
      if (!health.ok) {
        for (const problem of health.problems) ctx.log(`cannot run: ${problem}`)
        const fix = await runAgentLoop({
          provider, model, toolkit: deps.toolkit, signal: ctx.signal, execCtx, limiter: deps.limiter,
          system,
          task: 'The application cannot be started, so nothing can look at it.\n\n'
            + `${health.problems.join('\n\n')}\n\n`
            + 'Fix it and stop. Read package.json first, and make the dev script and the dependency list '
            + 'match what this project actually is rather than adding a framework it does not use.',
          maxTurns: 10,
          budgetKey: 'implementation:startable',
          log: (line) => ctx.log(line),
        })
        health = assess()
        ctx.log(`cannot run: ${health.ok ? 'fixed' : 'still broken'}${fix.reason ? ` (${fix.reason})` : ''}`)
      }

      // Imported, installed, but never declared: works here, breaks on a fresh
      // install. Worth saying, not worth stopping a build over.
      for (const u of health.imports.undeclared) {
        ctx.log(`undeclared dependency: ${u.pkg} is imported by ${u.file} and installed, but not in package.json`)
      }

      const report = lastLint ?? lintSource(collectSource(workspace), { tokenFiles: ['tokens/tokens.css'], whitelist })
      writeArtifact(workspace, 'lint.json', `${JSON.stringify(report, null, 2)}\n`)

      if (!health.ok) {
        /*
         * ── Write down what is wrong, in a form something can act on ──────
         *
         * The reason also goes in the run record as prose, which is right for
         * reading and useless for anything else. These checks already know the
         * answer exactly — six package names and the files that import them —
         * and a screen that has to parse that back out of a sentence will get
         * it wrong.
         *
         * So it is written as data, and the interface can offer the fix
         * instead of an empty box and the words "ask for the next change".
         * Only what a deterministic check found goes in here. A proposed next
         * step that is sometimes invented is worse than none, because then the
         * real ones stop being trusted too.
         */
        writeArtifact(workspace, 'blockers.json', `${JSON.stringify({
          phase: 'implementation',
          at: new Date().toISOString(),
          startable: health.start.ok ? null : { problem: health.start.problem, devScript: health.start.devScript },
          imports: health.imports.ok ? null : { missing: health.imports.missing },
          undeclared: health.imports.undeclared,
          /** A prompt a person can send as-is, when there is an obvious one. */
          suggestedFix: suggestFix(health),
        }, null, 2)}
`)

        // A blocked outcome carries no `outputs` — the artifact is on disk and
        // the UI fetches it by path, like every other checkpoint file.
        return {
          status: 'blocked',
          reason: `the application cannot be started, so there is nothing to look at: ${health.problems.join(' ')}`,
          model,
        }
      }

      if (report.errors.length > 0) {
        return {
          status: 'blocked',
          reason: `${report.errors.length} token violation(s) survived the fix pass — `
            + `${report.errors.slice(0, 3).map((e) => `${e.file}:${e.line} ${e.rule}`).join(', ')}`,
          model,
        }
      }

      return {
        status: 'done',
        outputs: ['.flow/build/lint.json'],
        evidence: [
          `${layersDone.length} layers built: ${layersDone.join(', ')}`,
          `anti-slop linter: 0 errors, ${report.warnings.length} warning(s)`
          + (report.distinctGenericRules.length ? ` (${report.distinctGenericRules.join(', ')})` : ''),
          `dev script resolves: ${health.start.devScript ?? 'none'}`,
          `every import is declared (${health.imports.scanned} file(s) scanned)`,
        ],
        decisions: whitelist.length ? [`linter rules allowed by the direction: ${whitelist.join(', ')}`] : [],
        model,
      }
    },
  }
}

export const __testing = { LAYERS }
