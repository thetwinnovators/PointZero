/**
 * Critique — render it, judge it, fix the worst of it, render again.
 *
 * Spec §4.6. This is the only loop in Build that looks at the result rather
 * than the plan, which is why the rest of the system is arranged to make it
 * possible: a real dev server, real screenshots, a vision model, and a rubric
 * with floors rather than an average.
 *
 * Four iterations at most, and only the top few issues per round (§4.6). Handed
 * everything at once a model makes many shallow edits and the next render is
 * different rather than better; three well-chosen fixes move a score.
 *
 * If it stops without passing, the run pauses at the screenshot review
 * checkpoint rather than failing. The user looks at what it produced and
 * decides — keep iterating, accept it, or give a direction. A design the
 * machine scored 31 is not a build failure; it is a judgement call, and the
 * judgement is the user's.
 */

import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact } from './artifacts.js'
import { askForJson } from '../models/provider.js'
import { CritiqueVerdict, judge, topIssues, formatIssues, CRITERIA, SHIP_TOTAL, MAX_TOTAL } from '../design-engine/rubric.js'
import { renderRoutes, shotAsBase64 } from '../design-engine/renderer.js'
import { lintSource, formatForCoder } from '../design-engine/antiSlop.js'
import { collectSource } from './implementation.js'
import { runAgentLoop } from '../orchestrator/agentLoop.js'
import { Direction } from '../design-engine/directions.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import type { Toolkit } from '../execution/tools.js'
import type { Limiter } from '../execution/limits.js'
import type { ProcessManager } from '../execution/processManager.js'

export interface CritiqueDeps {
  toolkit: Toolkit
  limiter: Limiter
  processes: ProcessManager
}

const MAX_ITERATIONS = 4

/** Widths the design decisions actually live at, one theme unless asked. */
const WIDTHS = [375, 768, 1440]

export function createCritiquePhase(deps: CritiqueDeps): PhaseHandler {
  return {
    phase: 'critique',

    async run(ctx: PhaseContext): Promise<PhaseOutcome> {
      const { run, workspace, store, router } = ctx
      const criticProvider = router.providerFor('critic')
      const criticModel = router.configFor('critic').model
      const coderProvider = router.providerFor('coder')
      const coderModel = router.configFor('coder').model

      const caps = await criticProvider.capabilities(criticModel)
      if (caps.source === 'reported' && !caps.vision) {
        // Not skipped quietly (§3). The run stops and says what is missing,
        // because a build that never had its design looked at should not be
        // handed over as though it had.
        return {
          status: 'awaiting_user',
          reason: `Visual critique unavailable: ${criticModel} does not accept images. `
            + 'Design quality will be significantly lower. Choose a vision model for the critic role, or accept the build as it is.',
          model: criticModel,
        }
      }

      const direction = (() => {
        try { return Direction.parse(JSON.parse(readFileSync(workspace.resolve('.flow/build/chosen-direction.json'), 'utf8'))) } catch { return null }
      })()
      const brief = (() => {
        try { return readFileSync(workspace.resolve('.flow/build/brief.json'), 'utf8') } catch { return '' }
      })()

      // ── Start the app ──────────────────────────────────────────────────
      let server
      try {
        server = await deps.processes.start({
          runId: run.id, cwd: workspace.root, command: 'npm', args: ['run', 'dev'],
        })
      } catch (e) {
        return { status: 'blocked', reason: `the dev server would not start, so there is nothing to critique: ${e instanceof Error ? e.message : String(e)}` }
      }
      if (!server.url) {
        const tail = deps.processes.logs(server.id, 15).join('\n')
        await deps.processes.stop(server.id)
        return { status: 'blocked', reason: `the dev server started but announced no URL. It printed:\n${tail}` }
      }
      ctx.log(`dev server on ${server.url}`)

      const prompt = loadPrompt('critique')
      const rounds: Array<{ iteration: number; total: number; passed: boolean; reason: string; shots: string[] }> = []
      let lastOutcome: ReturnType<typeof judge> | null = null
      let lastVerdict: CritiqueVerdict | null = null

      try {
        for (let iteration = 1; iteration <= MAX_ITERATIONS; iteration++) {
          const outDir = join(workspace.root, '.flow', 'build', 'screenshots', String(iteration))
          const shots = await renderRoutes({
            baseUrl: server.url,
            routes: ['/'],
            outDir,
            widths: WIDTHS,
            themes: ['light'],
          })

          const broken = shots.filter((s) => s.problem)
          for (const s of broken) ctx.log(`render problem at ${s.width}px: ${s.problem}`)

          const images: string[] = []
          for (const s of shots) {
            const b64 = await shotAsBase64(s.path)
            if (b64) images.push(b64)
          }
          if (images.length === 0) {
            await deps.processes.stop(server.id)
            return { status: 'blocked', reason: 'no screenshot could be captured, so the design cannot be judged' }
          }

          const lint = lintSource(collectSource(workspace), {
            tokenFiles: ['tokens/tokens.css', 'tokens/tokens.json'],
            whitelist: [...run.input.lintWhitelist, ...(direction?.allowedPatterns ?? [])],
          })

          const { value: verdict } = await askForJson(
            criticProvider,
            [
              { role: 'system', content: prompt.text },
              {
                role: 'user',
                content: [
                  brief ? asData('BRIEF', brief) : '',
                  direction ? asData('DIRECTION', JSON.stringify(direction, null, 2)) : '',
                  lint.warnings.length ? asData('LINTER', formatForCoder(lint)) : '',
                  broken.length ? asData('RENDER_PROBLEMS', broken.map((b) => `${b.width}px: ${b.problem}`).join('\n')) : '',
                  `Screenshots at ${shots.map((s) => `${s.width}px`).join(', ')}, in order.`,
                ].filter(Boolean).join('\n\n'),
                images,
              },
            ],
            CritiqueVerdict,
            { signal: ctx.signal, model: criticModel, temperature: 0.2, numCtx: 8192 },
          )

          const outcome = judge(verdict)
          lastOutcome = outcome
          lastVerdict = verdict
          rounds.push({ iteration, total: outcome.total, passed: outcome.passed, reason: outcome.reason, shots: shots.map((s) => s.path) })

          store.__db?.prepare(
            `INSERT INTO fcb_critique_rounds (id, run_id, iteration, scores_json, issues_json, shots_json, total, verdict, created_at)
             VALUES (?,?,?,?,?,?,?,?,?)`,
          ).run(
            randomUUID(), run.id, iteration, JSON.stringify(verdict.scores), JSON.stringify(verdict.issues),
            JSON.stringify(shots.map((s) => s.path)), outcome.total, outcome.passed ? 'pass' : 'fail',
            new Date().toISOString(),
          )

          ctx.log(`critique ${iteration}: ${outcome.reason}`)
          for (const c of CRITERIA) ctx.log(`  ${c.key}: ${verdict.scores[c.key]}/5`)

          if (outcome.passed) break
          if (iteration === MAX_ITERATIONS) break

          const issues = topIssues(verdict, outcome, 5)
          if (issues.length === 0) {
            ctx.log('the critic scored it below the bar but named nothing to change; stopping the loop.')
            break
          }

          ctx.log(`fixing ${issues.length} issue(s)`)
          const fix = await runAgentLoop({
            provider: coderProvider, model: coderModel, toolkit: deps.toolkit, signal: ctx.signal, limiter: deps.limiter,
            execCtx: { runId: run.id, projectId: run.projectId, phase: 'critique', workspace, signal: ctx.signal },
            system: loadPrompt('implement').text,
            task: `A design review of the running application found these. Fix them, then stop.\n\n`
              + `${formatIssues(issues)}\n\n`
              + (direction ? `The chosen direction is "${direction.name}": ${direction.concept}. `
                + `Its signature is ${direction.signature.kind} — ${direction.signature.what}.` : ''),
            maxTurns: 12,
            log: (line) => ctx.log(line),
            onToolCall: (call) => store.recordToolCall({
              runId: run.id, phase: 'critique', tool: call.tool, args: call.args,
              error: call.error, durationMs: call.durationMs,
            }),
          })
          if (fix.stop === 'blocked') {
            ctx.log(`the fix pass could not continue: ${fix.reason ?? 'unknown'}`)
            break
          }
        }
      } finally {
        await deps.processes.stop(server.id)
      }

      writeArtifact(workspace, 'critique.json', `${JSON.stringify({ rounds, final: lastVerdict, outcome: lastOutcome }, null, 2)}\n`)

      if (!lastOutcome) return { status: 'blocked', reason: 'the critic returned nothing usable' }

      if (lastOutcome.passed) {
        return {
          status: 'done',
          outputs: ['.flow/build/critique.json', '.flow/build/screenshots/'],
          evidence: [
            `design critique ${lastOutcome.total}/${MAX_TOTAL} (ship threshold ${SHIP_TOTAL}), every floor met`,
            `${rounds.length} iteration(s), judged by ${criticModel}`,
          ],
          decisions: [lastOutcome.reason],
          model: criticModel,
        }
      }

      // The screenshot review checkpoint (§4.6, step 4).
      return {
        status: 'awaiting_user',
        reason: `${rounds.length} iterations reached ${lastOutcome.total}/${MAX_TOTAL} — ${lastOutcome.reason}. `
          + 'The screenshots and scores are in .flow/build/. Continue iterating, accept it, or give a direction.',
        model: criticModel,
      }
    },
  }
}

export const __testing = { MAX_ITERATIONS, WIDTHS }
