/**
 * M3 acceptance — the golden-prompt benchmark (spec §12, M3).
 *
 *   npx tsx src/flow-code-build/acceptance/m3.ts            # all five
 *   npx tsx src/flow-code-build/acceptance/m3.ts --only 3   # one
 *
 * Five briefs, each run end to end. For each: zero T* linter errors, at most
 * two G* warnings, a critic total of 34/45 with every floor met, and three
 * directions that pass the distinctness check.
 *
 * ── What this script cannot do ───────────────────────────────────────────
 *
 * Pass the milestone. Spec §12 is explicit: "a human looking at the
 * screenshots and saying 'this looks generic' fails the milestone regardless of
 * scores." Everything below is the measurable half. The screenshots are written
 * to docs/flow-code-build/benchmark/<model>/ for the half that is not.
 *
 * The user checkpoints are answered automatically here — proceed at the gate,
 * take the first direction — because a benchmark that waited for a person is
 * not a benchmark. That is the one way this differs from a real run.
 */

import { mkdtempSync, mkdirSync, copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../db.js'
import { createRunStore } from '../orchestrator/store.js'
import { createEngine } from '../orchestrator/engine.js'
import { createEventBus } from '../events.js'
import { createModelRouter } from '../models/router.js'
import { createOllamaProvider } from '../models/ollamaProvider.js'
import { createApprovalService } from '../execution/approvals.js'
import { createProcessManager } from '../execution/processManager.js'
import { createLimiter } from '../execution/limits.js'
import { createToolkit } from '../execution/tools.js'
import { ensureWorkspace } from '../execution/workspace.js'
import { gate0Phase } from '../phases/gate0.js'
import { createResearchPhase } from '../phases/research.js'
import { architecturePhase } from '../phases/architecture.js'
import { designPhase } from '../phases/design.js'
import { createImplementationPhase } from '../phases/implementation.js'
import { createCritiquePhase } from '../phases/critique.js'
import { DirectionSet, checkDistinctness } from '../design-engine/directions.js'
import { SHIP_TOTAL, MAX_TOTAL } from '../design-engine/rubric.js'

const PLANNER = process.env.FCB_PLANNER_MODEL ?? 'qwen2.5:7b-instruct'
const CODER = process.env.FCB_CODER_MODEL ?? PLANNER
const CRITIC = process.env.FCB_CRITIC_MODEL ?? 'llava:latest'

const BRIEFS: Array<{ slug: string; concept: string }> = [
  {
    slug: 'climbing-gym',
    concept: 'A booking tool for an independent climbing gym. Members book induction sessions, belay tests and '
      + 'coached classes; staff see who is in the building, which routes are set, and which sessions are short of an instructor.',
  },
  {
    slug: 'restaurant-inventory',
    concept: 'An internal inventory dashboard for a restaurant group with six sites. Kitchen managers count stock, '
      + 'flag short-dated items and raise transfers between sites; the ops lead sees which site is about to run out of what.',
  },
  {
    slug: 'notes-landing',
    concept: 'A landing page for a local-first note-taking app. It has to explain that notes live on your own machine '
      + 'and sync without a server account, to people who have been burned by a notes app shutting down.',
  },
  {
    slug: 'div-soup-refactor',
    concept: 'Refactor the supplied marketing page. Keep every word and every link; replace the div soup with real '
      + 'semantics and rebuild the layout.',
  },
  {
    slug: 'revenue-opportunities',
    concept: 'A revenue-opportunity finder for a small business. It reads the business\'s own numbers and surfaces the '
      + 'three changes most likely to earn money this quarter, each with what it would take and what it might return.',
  },
]

const ok = (m: string): void => console.log(`  PASS  ${m}`)
const bad = (m: string): void => console.log(`  FAIL  ${m}`)

interface Outcome {
  slug: string
  reachedPhase: string
  status: string
  distinct: boolean | null
  lintErrors: number | null
  lintWarnings: number | null
  critiqueTotal: number | null
  floorsMet: boolean | null
  screenshots: number
  note: string
}

async function runBrief(brief: { slug: string; concept: string }, benchDir: string): Promise<Outcome> {
  const dataDir = mkdtempSync(join(tmpdir(), `fcb-bench-${brief.slug}-`))
  const db = new Database(join(dataDir, 'build.db'))
  migrateFlowCodeBuild(db)

  const provider = createOllamaProvider({ defaultModel: PLANNER })
  const router = createModelRouter({
    providers: { ollama: provider },
    defaults: {
      planner: { provider: 'ollama', model: PLANNER },
      designer: { provider: 'ollama', model: PLANNER },
      coder: { provider: 'ollama', model: CODER },
      critic: { provider: 'ollama', model: CRITIC },
    },
  })

  const events = createEventBus()
  const store = createRunStore(db)
  const approvals = createApprovalService({
    db,
    // A benchmark cannot stop for a dialog. Every install is allowed, and that
    // is stated rather than hidden — it is the one place this differs from a
    // real run's policy.
    onRequested: (r) => { approvals.decide(r.id, 'allowed_project') },
  })
  const processes = createProcessManager()
  const limiter = createLimiter({ maxToolCallsPerPhase: 400 })
  const toolkit = createToolkit({ approvals, processes, limiter, db })

  const engine = createEngine({
    store, router, events,
    handlers: [
      gate0Phase, createResearchPhase({ searx: null }), architecturePhase, designPhase,
      createImplementationPhase({ toolkit, limiter }),
      createCritiquePhase({ toolkit, limiter, processes }),
    ],
    workspaceFor: (p) => ensureWorkspace(dataDir, p.slug),
  })

  const project = store.createProject({ slug: brief.slug, name: brief.slug, workspacePath: dataDir })
  const run = store.createRun(project.id, { concept: brief.concept })
  events.subscribe(run.id, (e) => {
    if (e.type === 'log.line') console.log(`    ${e.line}`)
    if (e.type === 'phase.started') console.log(`  → ${e.phase}`)
    if (e.type === 'phase.blocked') console.log(`  ✗ ${e.phase}: ${e.reason}`)
  })

  const outcome: Outcome = {
    slug: brief.slug, reachedPhase: 'gate0', status: 'unknown',
    distinct: null, lintErrors: null, lintWarnings: null,
    critiqueTotal: null, floorsMet: null, screenshots: 0, note: '',
  }

  try {
    let state = await engine.advance(run.id)

    // Gate 0: proceed as-is, whatever it said.
    if (state.status === 'awaiting_user' && state.currentPhase === 'gate0') {
      state = await engine.gateDecision(run.id, { choice: 'proceed' })
    }

    // Direction: take the first.
    if (state.status === 'awaiting_user' && state.currentPhase === 'design') {
      const ws = ensureWorkspace(dataDir, brief.slug)
      const raw = readFileSync(join(ws.root, '.flow/build/directions.json'), 'utf8')
      const set = DirectionSet.parse(JSON.parse(raw))
      outcome.distinct = checkDistinctness(set.directions).distinct
      state = await engine.directionDecision(run.id, { choice: 'pick', directionId: set.directions[0]!.id })
    }

    outcome.reachedPhase = state.currentPhase ?? 'done'
    outcome.status = state.status
    if (state.error) outcome.note = state.error

    const ws = ensureWorkspace(dataDir, brief.slug)
    const lintPath = join(ws.root, '.flow/build/lint.json')
    if (existsSync(lintPath)) {
      const lint = JSON.parse(readFileSync(lintPath, 'utf8'))
      outcome.lintErrors = lint.errors?.length ?? 0
      outcome.lintWarnings = lint.warnings?.length ?? 0
    }

    const critPath = join(ws.root, '.flow/build/critique.json')
    if (existsSync(critPath)) {
      const crit = JSON.parse(readFileSync(critPath, 'utf8'))
      outcome.critiqueTotal = crit.outcome?.total ?? null
      outcome.floorsMet = (crit.outcome?.belowFloor?.length ?? 1) === 0
    }

    // Screenshots out to where a human will look at them.
    const shotRoot = join(ws.root, '.flow/build/screenshots')
    if (existsSync(shotRoot)) {
      const dest = join(benchDir, brief.slug)
      mkdirSync(dest, { recursive: true })
      for (const iter of readdirSync(shotRoot)) {
        const dir = join(shotRoot, iter)
        for (const f of readdirSync(dir)) {
          copyFileSync(join(dir, f), join(dest, `${iter}-${basename(f)}`))
          outcome.screenshots++
        }
      }
    }
  } catch (err) {
    outcome.status = 'threw'
    outcome.note = err instanceof Error ? err.message : String(err)
  } finally {
    await processes.stopAll()
    db.close()
  }

  return outcome
}

async function main(): Promise<void> {
  const onlyArg = process.argv.indexOf('--only')
  const only = onlyArg !== -1 ? Number(process.argv[onlyArg + 1]) : null
  const briefs = only ? [BRIEFS[only - 1]!] : BRIEFS

  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
  const benchDir = join(repoRoot, 'docs', 'flow-code-build', 'benchmark', `${CODER.replace(/[^\w.-]/g, '_')}`)
  mkdirSync(benchDir, { recursive: true })

  console.log(`planner ${PLANNER} · coder ${CODER} · critic ${CRITIC}`)
  console.log(`screenshots → ${benchDir}\n`)

  const results: Outcome[] = []
  for (const brief of briefs) {
    console.log(`\n══ ${brief.slug} ${'═'.repeat(Math.max(0, 50 - brief.slug.length))}`)
    const started = Date.now()
    const outcome = await runBrief(brief, benchDir)
    console.log(`  (${Math.round((Date.now() - started) / 1000)}s)`)
    results.push(outcome)

    const pass = outcome.lintErrors === 0
      && (outcome.lintWarnings ?? 99) <= 2
      && (outcome.critiqueTotal ?? 0) >= SHIP_TOTAL
      && outcome.floorsMet === true
      && outcome.distinct === true
    if (pass) ok(`${brief.slug}: every measurable bar met`)
    else {
      bad(`${brief.slug}: reached ${outcome.reachedPhase} (${outcome.status})`
        + ` · distinct ${outcome.distinct} · lint ${outcome.lintErrors}E/${outcome.lintWarnings}W`
        + ` · critique ${outcome.critiqueTotal ?? '—'}/${MAX_TOTAL} floors=${outcome.floorsMet}`)
      if (outcome.note) console.log(`        ${outcome.note.slice(0, 300)}`)
    }
  }

  const report = [
    `# Golden-prompt benchmark — ${CODER}`,
    '',
    `planner \`${PLANNER}\` · coder \`${CODER}\` · critic \`${CRITIC}\``,
    `Run ${new Date().toISOString()}.`,
    '',
    '| brief | reached | distinct | lint E/W | critique | floors | shots |',
    '|---|---|---|---|---|---|---|',
    ...results.map((r) =>
      `| ${r.slug} | ${r.reachedPhase} (${r.status}) | ${r.distinct ?? '—'} | ${r.lintErrors ?? '—'}/${r.lintWarnings ?? '—'}`
      + ` | ${r.critiqueTotal ?? '—'}/${MAX_TOTAL} | ${r.floorsMet ?? '—'} | ${r.screenshots} |`),
    '',
    '## The half this table cannot measure',
    '',
    'Spec §12: *a human looking at the screenshots and saying "this looks generic" fails the',
    'milestone regardless of scores.* The screenshots beside this file are that half.',
    '',
    ...results.filter((r) => r.note).map((r) => `- **${r.slug}** — ${r.note}`),
  ].join('\n')
  writeFileSync(join(benchDir, 'README.md'), `${report}\n`)
  console.log(`\nwrote ${join(benchDir, 'README.md')}`)
}

void main()
