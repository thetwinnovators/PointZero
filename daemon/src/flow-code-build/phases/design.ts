/**
 * Design — brief, three directions, the user's pick, compiled tokens.
 *
 * The phase runs twice for most builds. The first time it produces directions
 * and stops at `awaiting_user`, because §4.2 makes the pick a checkpoint and a
 * build that chose its own look would be answering a question nobody asked. The
 * second time — after `directionDecision` has recorded a choice — it compiles
 * the tokens and completes.
 *
 * Both halves are driven from files on disk rather than memory, so the pick can
 * arrive days later, through a restarted daemon.
 */

import { readFileSync, existsSync } from 'node:fs'
import { z } from 'zod'
import { askForJson } from '../models/provider.js'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact, writeWorkspaceFile, bullets } from './artifacts.js'
import { ResearchFindings, conceptAsFindings } from '../contracts.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import {
  Brief, Direction, DirectionSet, checkDistinctness, describeProblems, spacingFor,
  paletteTemperature, contrastStrategy,
} from '../design-engine/directions.js'
import { compileTokens } from '../design-engine/tokenCompiler.js'
import { ingestTokens } from '../design-engine/tokenIngest.js'
import { recordDirections, recentlyUsedSummary } from '../design-engine/memory.js'
import type { Workspace } from '../execution/workspace.js'

const MAX_DIRECTION_ATTEMPTS = 3

// Generic over the schema: `z.ZodType<T>` infers T from the schema's input,
// where every `.default()` field is optional. What comes back has been parsed.
function readJson<S extends z.ZodTypeAny>(workspace: Workspace, rel: string, schema: S): S['_output'] | null {
  try {
    const abs = workspace.resolve(`.flow/build/${rel}`)
    if (!existsSync(abs)) return null
    return schema.parse(JSON.parse(readFileSync(abs, 'utf8')))
  } catch {
    return null
  }
}

function renderBrief(brief: Brief): string {
  return `# Design brief

**Subject** — ${brief.subject}

**Audience** — ${brief.audience}

**Primary job** — ${brief.primaryJob}

## Vernacular

The materials and language of this domain. Every design choice must point at
something here.

${bullets(brief.vernacular)}
`
}

function renderDirections(directions: Direction[]): string {
  return `# Design directions

${directions.map((d) => `## ${d.name}

${d.concept}

- **Palette** — surface \`${d.palette.surface}\`, text \`${d.palette.text}\`, accent \`${d.palette.accent}\`
  (${paletteTemperature(d.palette.accent)}, ${contrastStrategy(d.palette.surface, d.palette.text)}). ${d.palette.logic}
- **Type** — ${d.type.sans}${d.type.display ? ` with ${d.type.display} for display` : ''},
  ${d.type.basePx}px base on a ${d.type.ratio} scale. ${d.type.logic}
- **Layout** — ${d.layout.concept} (${d.layout.density}, ${d.layout.alignment})
- **Signature** — ${d.signature.kind}: ${d.signature.what}
- **Motion** — ${d.motion.stance}: ${d.motion.what}

\`\`\`
${d.layout.wireframe}
\`\`\`
`).join('\n')}`
}

function renderComponentMap(direction: Direction, tokenNames: string[]): string {
  const has = (prefix: string): string[] => tokenNames.filter((n) => n.startsWith(prefix))
  return `# Component ↔ token map

Every component's states and the tokens they consume. A property not listed
here has no token behind it, which is a gap to fix rather than a value to inline.

Direction: **${direction.name}** — signature is ${direction.signature.kind}.

## Available tokens

- colour: ${has('--color').join(', ')}
- type: ${has('--font').join(', ')}
- space: ${has('--space').join(', ')}
- radius: ${has('--radius').join(', ')}
- elevation: ${has('--shadow').join(', ')}, ${has('--z').join(', ')}
- motion: ${has('--duration').join(', ')}, ${has('--ease').join(', ')}

## Bindings

| Component | Property | Token | States |
|---|---|---|---|
| Button (primary) | background | \`--color-accent\` | hover: same at 92% via opacity; focus-visible: 2px \`--color-accent\` outline; disabled: \`--color-text-muted\` |
| Button (primary) | color | \`--color-accent-contrast\` | — |
| Button | padding | \`--space-2\` / \`--space-4\` | — |
| Button | radius | \`--radius-md\` | — |
| Input | background | \`--color-surface-sunken\` | focus-visible: \`--color-accent\` border |
| Input | border | \`--color-border\` | invalid: \`--color-danger\` |
| Card | background | \`--color-surface-raised\` | — |
| Card | shadow | \`--shadow-raised\` | — |
| Dialog | shadow / z | \`--shadow-modal\` / \`--z-modal\` | — |
| Body text | size / measure | \`--font-size-base\` / \`--measure\` | — |
| Heading | size | \`--font-size-2xl\`+ | — |
| Any transition | duration / ease | \`--duration-base\` / \`--ease\` | reduced-motion: 0ms |
`
}

export const designPhase: PhaseHandler = {
  phase: 'design',

  async run(ctx: PhaseContext): Promise<PhaseOutcome> {
    const { run, workspace, store, router } = ctx
    const provider = router.providerFor('designer')
    const model = router.configFor('designer').model

    /*
     * ── Design when Research was left out ────────────────────────────────
     *
     * This refused outright, which was right while every run did every
     * phase and research.json could only be absent because something had
     * gone wrong. Now that a run may skip Research deliberately, absence
     * has two meanings and they need different answers — the first build
     * to skip it blocked here with "there is nothing to design against",
     * which was not true: there was a concept.
     *
     * So the distinction is whether the phase was skipped or simply has no
     * output. Skipped, the concept is the brief and Design works from it;
     * absent without being skipped, something broke and this still refuses.
     */
    const findings = readJson(workspace, 'research.json', ResearchFindings)
      ?? (run.input.skipPhases?.includes('research') ? conceptAsFindings(run.input.concept) : null)

    if (!findings) {
      return { status: 'blocked', reason: 'research.json is missing; there is nothing to design against' }
    }

    // ── Second pass: a direction has been chosen, compile it ──────────────
    const chosenId = run.input.chosenDirectionId
    const existing = readJson(workspace, 'directions.json', DirectionSet)

    if (chosenId && existing) {
      const direction = existing.directions.find((d) => d.id === chosenId)
      if (!direction) {
        return { status: 'blocked', reason: `no direction with id '${chosenId}' in directions.json` }
      }
      return compileAndFinish(ctx, direction, model)
    }

    if (!(await provider.available())) {
      return { status: 'blocked', reason: 'the designer provider is not reachable' }
    }

    // ── First pass: brief, then three directions ─────────────────────────
    const briefPrompt = loadPrompt('brief')
    const { value: brief } = await askForJson(
      provider,
      [
        { role: 'system', content: briefPrompt.text },
        { role: 'user', content: asData('RESEARCH', JSON.stringify(findings, null, 2)) },
      ],
      Brief,
      { signal: ctx.signal, model, temperature: 0.4, numCtx: 8192 },
    )
    const briefPath = writeArtifact(workspace, 'brief.md', renderBrief(brief))
    writeArtifact(workspace, 'brief.json', `${JSON.stringify(brief, null, 2)}\n`)
    ctx.log(`Brief: ${brief.subject}`)

    const dirPrompt = loadPrompt('directions')
    const memoryNote = recentlyUsedSummary(store, run.projectId)

    // One at a time, each told what it must differ from.
    //
    // Asking for all three in a single object produced one reliable failure on
    // a 7B model — the JSON is large and nested and it simply stopped emitting
    // one. It is also further from the spec, which says to regenerate *the
    // duplicates*: generating singly makes that natural, so a third direction
    // that collides with the first is replaced on its own rather than throwing
    // away two good ones with it.
    const directions: Direction[] = []
    const rejected: string[] = []

    for (const slot of ['a', 'b', 'c']) {
      let accepted: Direction | null = null

      for (let attempt = 1; attempt <= MAX_DIRECTION_ATTEMPTS && !accepted; attempt++) {
        const already = directions.length
          ? asData('ALREADY_PROPOSED', JSON.stringify(directions.map((d) => ({
            name: d.name, concept: d.concept, type: d.type.sans, density: d.layout.density,
            layout: d.layout.concept, signature: d.signature.kind, accent: d.palette.accent,
          })), null, 2))
          : ''

        const { value } = await askForJson(
          provider,
          [
            { role: 'system', content: dirPrompt.text },
            {
              role: 'user',
              content: [
                asData('BRIEF', JSON.stringify(brief, null, 2)),
                asData('RESEARCH', JSON.stringify(findings, null, 2)),
                already,
                memoryNote ? `Already proposed on this project before, which this must not repeat:
${memoryNote}` : '',
                rejected.length ? `The previous attempt at this slot was rejected:
${rejected[rejected.length - 1]}` : '',
                `Produce direction "${slot}".`,
              ].filter(Boolean).join('\n\n'),
            },
          ],
          Direction,
          { signal: ctx.signal, model, temperature: attempt === 1 ? 0.75 : 0.95, numCtx: 8192 },
        )

        const candidate = { ...value, id: slot }
        const report = checkDistinctness([...directions, candidate])
        if (report.distinct) {
          accepted = candidate
          break
        }
        rejected.push(describeProblems(report))
        ctx.log(`direction ${slot}, attempt ${attempt}: too close to an earlier one`)
      }

      if (!accepted) {
        return {
          status: 'blocked',
          reason: `the designer could not produce a direction distinct from the others after `
            + `${MAX_DIRECTION_ATTEMPTS} attempts at slot ${slot}. Last rejection: ${rejected[rejected.length - 1] ?? 'unknown'}`,
          model,
        }
      }
      directions.push(accepted)
      ctx.log(`direction ${slot}: ${accepted.name} — ${accepted.signature.kind}, ${accepted.layout.density}`)
    }

    const dirPath = writeArtifact(workspace, 'directions.md', renderDirections(directions))
    writeArtifact(workspace, 'directions.json', `${JSON.stringify({ directions }, null, 2)}\n`)
    recordDirections(store, run.projectId, run.id, directions)
    store.recordArtifact(run.id, 'design', 'brief', briefPath)
    store.recordArtifact(run.id, 'design', 'directions', dirPath)

    /*
     * ── Asking is a choice, and it was not being made ────────────────────
     *
     * This halted every build. That is worth doing when the three directions
     * genuinely differ, and worth nothing when they do not — and whether they
     * do is not something a person should have to discover by being asked.
     *
     * With `autoDirection` the first is taken and the run carries on. The
     * three are still written to directions.json and still shown, so the
     * decision is available to anybody who wants it; it is simply no longer
     * a toll on the way past.
     */
    if (run.input.autoDirection) {
      const chosen = directions[0]
      if (!chosen) {
        return { status: 'blocked', reason: 'no directions were produced, so none could be chosen', model }
      }
      ctx.log(`Direction chosen automatically: ${chosen.name}. The other ${directions.length - 1} are in directions.md.`)
      store.updateRunInput(run.id, { chosenDirectionId: chosen.id })
      return compileAndFinish(ctx, chosen, model)
    }

    ctx.log('Waiting for a direction to be chosen.')
    return { status: 'awaiting_user', reason: 'three directions are ready; pick one, blend two, or ask for three more', model }
  },
}

async function compileAndFinish(ctx: PhaseContext, direction: Direction, model: string): Promise<PhaseOutcome> {
  const { run, workspace, store } = ctx

  // Ingestion wins over generation when the user supplied a system (§4.3).
  const supplied = run.input.tokenFiles
    .map((rel) => {
      try { return { path: rel, content: readFileSync(workspace.resolve(rel), 'utf8') } } catch { return null }
    })
    .filter((s): s is { path: string; content: string } => s !== null)

  const compiled = supplied.length
    ? ingestTokens(supplied)
    : compileTokens({
      name: direction.name,
      palette: direction.palette,
      type: direction.type,
      ...spacingFor(direction.layout.density),
      spacingBasePx: spacingFor(direction.layout.density).basePx,
      spacingRatio: spacingFor(direction.layout.density).ratio,
      radiusPx: direction.radiusPx,
      motion: direction.motion.stance,
      dark: contrastStrategy(direction.palette.surface, direction.palette.text) === 'dark',
    })

  const cssPath = writeWorkspaceFile(workspace, 'tokens/tokens.css', compiled.css)
  const jsonPath = writeArtifact(workspace, '../../tokens/tokens.json', `${JSON.stringify(compiled.json, null, 2)}\n`)
  const mapPath = writeArtifact(workspace, 'component-map.md', renderComponentMap(direction, compiled.tokens.map((t) => t.name)))
  writeArtifact(workspace, 'chosen-direction.json', `${JSON.stringify(direction, null, 2)}\n`)

  store.recordArtifact(run.id, 'design', 'tokens', cssPath)
  store.recordArtifact(run.id, 'design', 'component-map', mapPath)

  for (const a of compiled.adjustments) ctx.log(`contrast: ${a.pair} — ${a.note}`)
  for (const f of compiled.failures) ctx.log(`contrast NOT met: ${f}`)

  const gaps = 'gaps' in compiled ? (compiled as { gaps: string[] }).gaps : []
  if (gaps.length) ctx.log(`the supplied token system has no ${gaps.join(', ')}; components needing those will extend the existing scales`)

  return {
    status: 'done',
    outputs: [cssPath, jsonPath, mapPath, '.flow/build/chosen-direction.json'],
    evidence: [
      `direction "${direction.name}" compiled to ${compiled.tokens.length} tokens`,
      compiled.failures.length
        ? `${compiled.failures.length} contrast pair(s) could NOT reach AA — ${compiled.failures.join('; ')}`
        : `every semantic pair meets WCAG AA (${compiled.adjustments.length} adjusted automatically)`,
      supplied.length ? `ingested from ${supplied.length} supplied file(s)` : 'generated from the direction',
    ],
    decisions: [`direction: ${direction.name}`, `signature: ${direction.signature.kind}`],
    model,
  }
}
