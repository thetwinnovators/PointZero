/**
 * Architecture — a plan concrete enough that implementation is execution.
 *
 * This phase has the one exit criterion in M2 that is actually enforced rather
 * than asserted: every core flow from Research must map to named features,
 * components and contracts. The model states the mapping, and `unmappedFlows`
 * checks it. A blueprint that forgets a flow blocks here, where it costs a
 * re-run, rather than in Implementation, where it costs a rebuild.
 */

import { readFileSync } from 'node:fs'
import { Blueprint, ResearchFindings, unmappedFlows, conceptAsFindings } from '../contracts.js'
import { askForJson } from '../models/provider.js'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact, bullets } from './artifacts.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'

function renderBlueprint(bp: Blueprint, model: string): string {
  return `# Architectural blueprint

_Model: ${model}._

## Stack

**${bp.stack.name}** — ${bp.stack.rationale}

## Data contracts

${bp.contracts.length
    ? bp.contracts.map((c) => `### ${c.name}\n\n${bullets(c.fields)}\n\n${c.notes}`).join('\n\n')
    : '_None defined._'}

## State model

${bp.stateModel.length
    ? bp.stateModel.map((s) => `- **${s.concern}** — ${s.kind}${s.notes ? `. ${s.notes}` : ''}`).join('\n')
    : '_None defined._'}

## Component taxonomy

Dependencies point downward only.

- **primitives** — ${bp.components.primitives.join(', ') || '—'}
- **composites** — ${bp.components.composites.join(', ') || '—'}
- **patterns** — ${bp.components.patterns.join(', ') || '—'}
- **features** — ${bp.components.features.join(', ') || '—'}
- **views** — ${bp.components.views.join(', ') || '—'}

## Flow mapping

Every core flow, and what carries it.

${bp.flowMapping.length
    ? bp.flowMapping.map((m) =>
      `- **${m.flow}**\n  - features: ${m.features.join(', ') || '—'}\n`
      + `  - components: ${m.components.join(', ') || '—'}\n  - contracts: ${m.contracts.join(', ') || '—'}`).join('\n')
    : '_None recorded._'}

## Directory plan

${bullets(bp.directories)}

## Risks

${bp.risks.length ? bp.risks.map((r) => `- **${r.risk}** — ${r.mitigation}`).join('\n') : '_None recorded._'}
`
}

function renderStackAdr(bp: Blueprint, pinned: string | undefined): string {
  return `# 0001 — Stack: ${bp.stack.name}

**Status:** accepted

## Context

${pinned
    ? `The stack was pinned to \`${pinned}\` in the build input, so this was not an open choice.`
    : 'No stack was pinned, so the Architecture phase chose one.'}

## Decision

${bp.stack.name}

## Rationale

${bp.stack.rationale}
`
}

export const architecturePhase: PhaseHandler = {
  phase: 'architecture',

  async run(ctx: PhaseContext): Promise<PhaseOutcome> {
    const { run, workspace, store, router } = ctx
    const provider = router.providerFor('planner')
    const model = router.configFor('planner').model

    if (!(await provider.available())) {
      return { status: 'blocked', reason: 'the planner provider is not reachable' }
    }

    // Read back what Research actually wrote rather than passing it in memory:
    // a resumed run has no memory, and this way both paths read the same file.
    let findings: ResearchFindings
    try {
      const raw = readFileSync(workspace.resolve('.flow/build/research.json'), 'utf8')
      findings = ResearchFindings.parse(JSON.parse(raw))
    } catch (e) {
      /*
       * Absent for two different reasons, needing two different answers.
       *
       * This refused outright, which was right while every run did every
       * phase: research.json could only be missing because something had
       * broken. A run may now skip Research deliberately, and then there is
       * still a concept to plan against — refusing would make the opt-out a
       * way of breaking your own run, which is exactly what it must not be.
       */
      if (run.input.skipPhases?.includes('research')) {
        findings = conceptAsFindings(run.input.concept)
      } else {
        return {
          status: 'blocked',
          reason: `research.json is missing or unreadable, so there is nothing to plan against: ${e instanceof Error ? e.message : String(e)}`,
        }
      }
    }

    const prompt = loadPrompt('architecture')
    const pinned = run.input.stack

    const { value: blueprint } = await askForJson(
      provider,
      [
        { role: 'system', content: prompt.text },
        {
          role: 'user',
          content: `${asData('RESEARCH', JSON.stringify(findings, null, 2))}`
            + (pinned ? `\n\nThe stack is pinned to: ${pinned}. Use it.` : ''),
        },
      ],
      Blueprint,
      { signal: ctx.signal, model, temperature: 0.2, numCtx: 8192 },
    )

    // The exit criterion, checked.
    const missing = unmappedFlows(findings.coreFlows, blueprint)
    if (missing.length > 0) {
      return {
        status: 'blocked',
        reason: `the blueprint does not account for ${missing.length} core flow(s): ${missing.join('; ')}`,
        model,
      }
    }

    const bpPath = writeArtifact(workspace, 'blueprint.md', renderBlueprint(blueprint, model))
    writeArtifact(workspace, 'blueprint.json', `${JSON.stringify(blueprint, null, 2)}\n`)
    const adrPath = writeArtifact(workspace, 'adr/0001-stack.md', renderStackAdr(blueprint, pinned))
    store.recordArtifact(run.id, 'architecture', 'blueprint', bpPath)
    store.recordArtifact(run.id, 'architecture', 'adr', adrPath)

    const componentCount = Object.values(blueprint.components).reduce((n, list) => n + list.length, 0)

    return {
      status: 'done',
      outputs: [bpPath, '.flow/build/blueprint.json', adrPath],
      evidence: [
        `all ${findings.coreFlows.length} core flow(s) map to named features and components`,
        `${blueprint.contracts.length} contract(s), ${componentCount} component(s), ${blueprint.risks.length} risk(s)`,
      ],
      decisions: [`stack: ${blueprint.stack.name}${pinned ? ' (pinned)' : ''}`],
      model,
    }
  },
}
