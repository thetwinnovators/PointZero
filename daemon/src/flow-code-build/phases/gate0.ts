/**
 * Gate 0 — would this come out generic?
 *
 * Runs before anything is explored or written, and its job is to cost nothing
 * when it passes and to stop the run when it does not. Spec §5.
 *
 * Two things it is careful about:
 *
 *  · A halt is not a rejection. `awaiting_user` means the run is intact and
 *    wants an answer — proceed as-is is a valid answer, and the gate is not
 *    re-litigated afterwards.
 *  · The scores come from a model, so they are bounded at the schema (0–2) and
 *    the pass/fail arithmetic is done here in code. A model that returns 9/10
 *    on a 0–2 scale fails to parse rather than waving a build through.
 */

import {
  Gate0Verdict, scoreGate0, GATE0_DIMENSIONS,
  type Gate0Result,
} from '../contracts.js'
import { askForJson } from '../models/provider.js'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact } from './artifacts.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'

function describe(input: { concept: string; htmlFiles: string[]; tokenFiles: string[]; references: string[]; stack?: string }): string {
  const lines = [asData('CONCEPT', input.concept || '(no concept text supplied)')]
  // Filenames and counts only. Gate 0 runs before assets are deep-read (§5.1);
  // reading them here would spend exactly the tokens the gate exists to save.
  if (input.htmlFiles.length) lines.push(`Supplied HTML: ${input.htmlFiles.join(', ')}`)
  if (input.tokenFiles.length) lines.push(`Supplied token/CSS files: ${input.tokenFiles.join(', ')}`)
  if (input.references.length) lines.push(`Design references supplied: ${input.references.length}`)
  if (input.stack) lines.push(`Stack pinned to: ${input.stack}`)
  return lines.join('\n\n')
}

function renderGate0Json(result: Gate0Result, promptVersion: string, model: string): string {
  return `${JSON.stringify({ ...result, promptVersion, model, at: new Date().toISOString() }, null, 2)}\n`
}

export const gate0Phase: PhaseHandler = {
  phase: 'gate0',

  async run(ctx: PhaseContext): Promise<PhaseOutcome> {
    const { run, workspace, store, router } = ctx

    if (run.input.gateApproved) {
      // The user has already seen a critique and said go. Recorded as a
      // decision, and never revisited (spec §5.3).
      const path = writeArtifact(workspace, 'gate0.json', `${JSON.stringify({
        passed: true, reason: 'the user approved the direction before this run', at: new Date().toISOString(),
      }, null, 2)}\n`)
      store.recordArtifact(run.id, 'gate0', 'gate0', path)
      return { status: 'done', outputs: [path], evidence: ['gate approved by the user'], decisions: ['proceed as-is'] }
    }

    const prompt = loadPrompt('gate0')
    const provider = router.providerFor('planner')
    const model = router.configFor('planner').model

    if (!(await provider.available())) {
      return {
        status: 'blocked',
        reason: `the ${router.configFor('planner').provider} provider is not reachable, so the viability gate cannot run`,
      }
    }

    const { value, ms } = await askForJson(
      provider,
      [
        { role: 'system', content: prompt.text },
        { role: 'user', content: describe(run.input) },
      ],
      Gate0Verdict,
      { signal: ctx.signal, model, temperature: 0.2 },
    )

    const scored = scoreGate0(value)
    const result: Gate0Result = { ...value, ...scored }
    const path = writeArtifact(workspace, 'gate0.json', renderGate0Json(result, prompt.version, model))
    store.recordArtifact(run.id, 'gate0', 'gate0', path)

    const breakdown = GATE0_DIMENSIONS.map((d) => `${d} ${value.scores[d]}`).join(', ')

    if (scored.passed) {
      ctx.log(`Gate 0 passed — ${scored.reason} (${breakdown})`)
      return {
        status: 'done',
        outputs: [path],
        evidence: [`gate 0 ${scored.total}/10 — ${breakdown}`, `judged in ${ms}ms by ${model}`],
        decisions: [scored.reason],
        model,
      }
    }

    ctx.events.emit({ type: 'gate.halted', runId: run.id, total: scored.total, reason: scored.reason })
    ctx.log(`Gate 0 halted — ${scored.reason} (${breakdown})`)
    for (const line of value.critique) ctx.log(`  · ${line}`)
    for (const u of value.upgrades) ctx.log(`  ${u.name} (${u.cost}) — ${u.what}`)

    return {
      status: 'awaiting_user',
      reason: scored.reason,
      model,
    }
  },
}
