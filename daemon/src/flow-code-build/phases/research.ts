/**
 * Research — what is being built, for whom, under which constraints.
 *
 * The part worth being careful about is the external research loop. Spec §5 is
 * explicit: if SearXNG is unavailable, say so and proceed from the prompt
 * alone — never fabricate findings. So the absence of a search tool is recorded
 * in `research.md` as a stated limitation rather than being papered over, and
 * the phase still completes, because a grounded-in-the-prompt requirement set
 * is genuinely useful and a pretend-researched one is not.
 *
 * Multi-query rather than one search (§5): several angles, deduplicated by URL,
 * because one query returns one opinion of the domain.
 */

import { ResearchFindings } from '../contracts.js'
import { askForJson } from '../models/provider.js'
import { loadPrompt, asData } from '../prompts/index.js'
import { writeArtifact, bullets } from './artifacts.js'
import type { PhaseHandler, PhaseContext, PhaseOutcome } from '../orchestrator/engine.js'
import { SearxngClient, type SearxResult } from '../../producers/searxng.js'
import { takeInventory, renderInventory } from '../refactor/inventory.js'

const MAX_QUERIES = 6
const MAX_SOURCES = 18

export interface ResearchDeps {
  /** Absent or unreachable is a normal state, not an error. */
  searx?: SearxngClient | null
}

/** A few angles on the domain rather than one. Derived, not model-generated —
 *  this is cheap and deterministic, and spending a model call to produce six
 *  search strings is spending it in the wrong place. */
export function buildQueries(concept: string): string[] {
  const subject = concept.trim().replace(/\s+/g, ' ').slice(0, 120)
  if (!subject) return []
  return [
    subject,
    `${subject} software`,
    `${subject} user pain points`,
    `${subject} app features comparison`,
    `${subject} workflow`,
    `${subject} accessibility requirements`,
  ].slice(0, MAX_QUERIES)
}

function dedupe(results: SearxResult[]): SearxResult[] {
  const seen = new Set<string>()
  const out: SearxResult[] = []
  for (const r of results) {
    const key = (r.url ?? '').replace(/[#?].*$/, '').toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(r)
    if (out.length >= MAX_SOURCES) break
  }
  return out
}

function renderResearch(
  findings: ResearchFindings,
  sources: SearxResult[],
  searchNote: string,
  model: string,
): string {
  return `# Research

_Model: ${model}. ${searchNote}_

## Target state

${findings.targetState}

## Users

${bullets(findings.users)}

## Jobs to be done

${bullets(findings.jobsToBeDone)}

## Core flows

${bullets(findings.coreFlows)}

## Non-goals

${bullets(findings.nonGoals)}

## Success criteria

Each of these must be checkable in Hardening.

${bullets(findings.successCriteria)}

## Constraints

${bullets(findings.constraints)}

## Sources

${sources.length
    ? sources.map((s) => `- [${s.title || s.url}](${s.url}) — ${s.engine}`).join('\n')
    : '_No external sources. Findings are derived from the supplied concept alone._'}
`
}

export function createResearchPhase(deps: ResearchDeps = {}): PhaseHandler {
  return {
    phase: 'research',

    async run(ctx: PhaseContext): Promise<PhaseOutcome> {
      const { run, workspace, store, router } = ctx
      const prompt = loadPrompt('research')
      const provider = router.providerFor('planner')
      const model = router.configFor('planner').model

      if (!(await provider.available())) {
        return { status: 'blocked', reason: 'the planner provider is not reachable' }
      }

      // ── External research, when there is a tool for it ──────────────────
      let sources: SearxResult[] = []
      let searchNote: string
      const queries = buildQueries(run.input.concept)

      if (!deps.searx) {
        searchNote = 'No research tool is configured, so nothing external was consulted.'
        ctx.log('No SearXNG instance configured — proceeding from the concept alone.')
      } else if (queries.length === 0) {
        searchNote = 'No concept text to search on.'
      } else {
        const health = await deps.searx.health()
        if (!health.ok || !health.jsonApi) {
          searchNote = `The research tool did not answer usefully (${health.detail}). Nothing external was consulted.`
          ctx.log(`SearXNG unavailable: ${health.detail}`)
        } else {
          const collected: SearxResult[] = []
          for (const q of queries) {
            try {
              const res = await deps.searx.search(q)
              collected.push(...res.results)
              ctx.log(`searched "${q}" — ${res.results.length} result(s)`)
            } catch (e) {
              ctx.log(`search failed for "${q}": ${e instanceof Error ? e.message : String(e)}`)
            }
          }
          sources = dedupe(collected)
          searchNote = `${queries.length} queries, ${sources.length} unique sources after deduplication.`
        }
      }

      // ── Synthesis ──────────────────────────────────────────────────────
      const sourceBlock = sources.length
        ? asData('SOURCES', sources.map((s) => `${s.title}\n${s.url}\n${(s.content ?? '').slice(0, 400)}`).join('\n\n---\n\n'))
        : '(no external sources were available)'

      const { value: findings } = await askForJson(
        provider,
        [
          { role: 'system', content: prompt.text },
          { role: 'user', content: `${asData('CONCEPT', run.input.concept)}\n\n${sourceBlock}` },
        ],
        ResearchFindings,
        { signal: ctx.signal, model, temperature: 0.3, numCtx: 8192 },
      )

      // R1 — snapshot and inventory the originals before anything touches them.
      // Done here because Research is the first phase that deep-reads assets,
      // and the inventory must be taken from the untouched files.
      const inventoryNotes: string[] = []
      if (run.input.htmlFiles.length > 0) {
        try {
          const inventories = await takeInventory(workspace, run.input.htmlFiles)
          writeArtifact(workspace, 'inventory.json', `${JSON.stringify(inventories, null, 2)}
`)
          writeArtifact(workspace, 'inventory.md', renderInventory(inventories))
          const totals = inventories.reduce((a, i) => ({
            blocks: a.blocks + i.counts.blocks, links: a.links + i.counts.links,
            fields: a.fields + i.counts.fields, images: a.images + i.counts.images,
          }), { blocks: 0, links: 0, fields: 0, images: 0 })
          inventoryNotes.push(`inventoried ${inventories.length} page(s): ${totals.blocks} text blocks, `
            + `${totals.links} links, ${totals.fields} form fields, ${totals.images} images`)
          ctx.log(inventoryNotes[0] as string)
        } catch (e) {
          // A refactor that cannot read its originals must not proceed to
          // rebuild them: there would be nothing to check parity against.
          return {
            status: 'blocked',
            reason: `the supplied HTML could not be inventoried, so a refactor could not be verified: `
              + `${e instanceof Error ? e.message : String(e)}`,
          }
        }
      }

      const path = writeArtifact(workspace, 'research.md', renderResearch(findings, sources, searchNote, model))
      store.recordArtifact(run.id, 'research', 'research', path)
      writeArtifact(workspace, 'research.json', `${JSON.stringify(findings, null, 2)}\n`)

      return {
        status: 'done',
        outputs: [path, '.flow/build/research.json'],
        evidence: [
          `${findings.coreFlows.length} core flow(s), ${findings.successCriteria.length} success criteria`,
          sources.length ? `${sources.length} sources cited` : 'no external sources — stated in research.md',
          ...inventoryNotes,
        ],
        decisions: [searchNote],
        model,
      }
    },
  }
}
