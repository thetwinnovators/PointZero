/**
 * M2 acceptance, run for real:
 *
 *   npx tsx src/flow-code-build/acceptance/m2.ts
 *
 * "A run reaches the Design phase with correct artifacts; restarting the app
 * mid-run resumes; a generic prompt ('make a dashboard with cards') triggers a
 * Gate 0 halt with domain-specific upgrades."
 *
 * Needs a reachable Ollama, so it is not part of the test suite. The database
 * is a real file rather than :memory:, because the resume check reopens it
 * through a fresh connection — resuming from objects still held in memory would
 * pass even if nothing had been persisted at all.
 */

import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../db.js'
import { createRunStore } from '../orchestrator/store.js'
import { createEngine } from '../orchestrator/engine.js'
import { createEventBus } from '../events.js'
import { createModelRouter } from '../models/router.js'
import { createOllamaProvider } from '../models/ollamaProvider.js'
import { ensureWorkspace } from '../execution/workspace.js'
import { gate0Phase } from '../phases/gate0.js'
import { createResearchPhase } from '../phases/research.js'
import { architecturePhase } from '../phases/architecture.js'
import { SearxngClient } from '../../producers/searxng.js'
import { PHASES } from '../contracts.js'

const PLANNER_MODEL = process.env.FCB_PLANNER_MODEL ?? 'qwen2.5:7b-instruct'

const step = (n: string): void => console.log(`\n── ${n} ${'─'.repeat(Math.max(0, 56 - n.length))}`)
const ok = (m: string): void => console.log(`  PASS  ${m}`)
let failures = 0
const fail = (m: string): void => { failures++; console.log(`  FAIL  ${m}`) }

async function main(): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), 'fcb-m2-'))
  const dbPath = join(dataDir, 'build.db')

  const provider = createOllamaProvider({ defaultModel: PLANNER_MODEL })
  if (!(await provider.available())) {
    console.log(`Ollama is not reachable, or ${PLANNER_MODEL} is not pulled. Nothing to accept against.`)
    process.exitCode = 1
    return
  }

  const roles = {
    planner: { provider: 'ollama', model: PLANNER_MODEL },
    designer: { provider: 'ollama', model: PLANNER_MODEL },
    coder: { provider: 'ollama', model: PLANNER_MODEL },
    critic: { provider: 'ollama', model: process.env.FCB_CRITIC_MODEL ?? 'llava:latest' },
  }
  const router = createModelRouter({ providers: { ollama: provider }, defaults: roles })
  const events = createEventBus()

  const searxUrl = process.env.SEARXNG_URL
  const searx = searxUrl ? new SearxngClient(searxUrl) : null

  const handlers = [gate0Phase, createResearchPhase({ searx }), architecturePhase]
  const open = (db: Database.Database) => {
    const store = createRunStore(db)
    return {
      store,
      engine: createEngine({
        store, router, events, handlers,
        workspaceFor: (p) => ensureWorkspace(dataDir, p.slug),
      }),
    }
  }

  let db = new Database(dbPath)
  migrateFlowCodeBuild(db)
  let { store, engine } = open(db)

  try {
    step('0. capability check (spec §3)')
    const reports = await router.check()
    for (const r of reports) {
      const state = r.problems.length ? r.problems.join(' ') : `${r.capabilities.source}: tools=${r.capabilities.tools} vision=${r.capabilities.vision}`
      console.log(`  ${r.role.padEnd(9)} ${r.model.padEnd(22)} ${state}`)
    }
    ok('every role reported, with its gaps named')

    // ── 1. A generic prompt must halt ────────────────────────────────────
    step('1. a generic prompt triggers a Gate 0 halt')
    const genericProject = store.createProject({ slug: 'generic-dash', name: 'Generic', workspacePath: dataDir })
    const generic = store.createRun(genericProject.id, { concept: 'make a dashboard with cards' } as never)
    events.subscribe(generic.id, (e) => {
      if (e.type === 'gate.halted') console.log(`  HALTED   ${e.total}/10 — ${e.reason}`)
    })

    const afterGate = await engine.advance(generic.id)
    if (afterGate.status !== 'awaiting_user') fail(`expected awaiting_user, got '${afterGate.status}' (${afterGate.error ?? 'no error'})`)
    else ok('the run halted rather than building it')

    const gwPath = join(ensureWorkspace(dataDir, 'generic-dash').root, '.flow/build/gate0.json')
    if (!existsSync(gwPath)) fail('gate0.json was not written')
    else {
      const g = JSON.parse(readFileSync(gwPath, 'utf8'))
      console.log(`  scores   ${JSON.stringify(g.scores)}  total ${g.total}`)
      if (g.passed) fail('gate0.json says it passed, but the run halted')
      else ok(`gate0.json records the failure: ${g.reason}`)

      if (!Array.isArray(g.upgrades) || g.upgrades.length < 2) fail(`expected 2+ upgrades, got ${g.upgrades?.length ?? 0}`)
      else ok(`${g.upgrades.length} upgrades proposed`)
      for (const u of g.upgrades ?? []) console.log(`    · ${u.name} (${u.cost}) — ${u.what}`)
      console.log('  critique:')
      for (const c of g.critique ?? []) console.log(`    · ${c}`)
      console.log('  ^ read these: they must be about THIS request, not generic advice.')
    }

    // ── 2. Proceeding, then reaching Design ──────────────────────────────
    step('2. the user proceeds; the run reaches Design')
    const project = store.createProject({ slug: 'climbing-gym', name: 'Climbing gym', workspacePath: dataDir })
    const run = store.createRun(project.id, {
      concept: 'A booking tool for an independent climbing gym. Members book '
        + 'induction sessions, belay tests and coached classes; staff see who is '
        + 'in the building, which routes are set, and which sessions are short of '
        + 'an instructor.',
    } as never)

    let state = await engine.advance(run.id)
    if (state.status === 'awaiting_user' && state.currentPhase === 'gate0') {
      console.log('  the gate halted this one too; answering "proceed as-is"')
      state = await engine.gateDecision(run.id, { choice: 'proceed' })
    }

    if (state.currentPhase !== 'design') fail(`expected to stop at design, stopped at '${state.currentPhase}' (${state.status}: ${state.error ?? '—'})`)
    else ok(`reached the Design phase (run status: ${state.status})`)

    for (const phase of ['gate0', 'research', 'architecture'] as const) {
      const node = store.node(run.id, phase)
      if (node?.status !== 'done') fail(`${phase} is '${node?.status}' — ${node?.error ?? 'no reason recorded'}`)
      else ok(`${phase} done by ${node.model} — ${node.evidence.join('; ')}`)
    }

    const ws = ensureWorkspace(dataDir, 'climbing-gym')
    for (const rel of ['gate0.json', 'research.md', 'research.json', 'blueprint.md', 'adr/0001-stack.md']) {
      const p = join(ws.root, '.flow/build', rel)
      if (!existsSync(p)) fail(`missing artifact: ${rel}`)
      else ok(`${rel} — ${readFileSync(p, 'utf8').length} bytes`)
    }

    const blueprint = JSON.parse(readFileSync(join(ws.root, '.flow/build/blueprint.json'), 'utf8'))
    const research = JSON.parse(readFileSync(join(ws.root, '.flow/build/research.json'), 'utf8'))
    console.log(`  stack: ${blueprint.stack?.name}`)
    console.log(`  flows: ${research.coreFlows?.length}, mapped: ${blueprint.flowMapping?.length}`)

    // ── 3. Resume across a restart ───────────────────────────────────────
    step('3. restarting resumes rather than redoing')
    const before = store.nodes(run.id).map((n) => `${n.phase}:${n.status}`)
    const completedBefore = store.node(run.id, 'research')?.completedAt

    db.close()
    db = new Database(dbPath)
    const reopened = open(db)
    store = reopened.store
    engine = reopened.engine

    const after = store.nodes(run.id).map((n) => `${n.phase}:${n.status}`)
    if (JSON.stringify(before) !== JSON.stringify(after)) fail(`state changed across the restart:\n    ${before}\n    ${after}`)
    else ok('every phase status survived the restart')

    const resumed = await engine.advance(run.id)
    if (store.node(run.id, 'research')?.completedAt !== completedBefore) {
      fail('research ran again — a resumed run must not redo finished work')
    } else ok('finished phases were not re-run')
    if (resumed.currentPhase !== 'design') fail(`after resume, expected design, got '${resumed.currentPhase}'`)
    else ok('the resumed run stops in the same place')

    const stillPending = store.nodes(run.id).filter((n) => n.status === 'pending').map((n) => n.phase)
    console.log(`  not yet implemented: ${stillPending.join(', ')}`)
    if (stillPending.length !== PHASES.length - 3) fail(`expected ${PHASES.length - 3} pending phases, got ${stillPending.length}`)
    else ok('the phases after Architecture are still pending, not invented')
  } catch (err) {
    fail(`threw: ${err instanceof Error ? err.message : String(err)}`)
    console.error(err)
  } finally {
    try { db.close() } catch { /* already closed */ }
    try { rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }

  console.log(`\n${failures === 0 ? 'M2 ACCEPTANCE: PASSED' : `M2 ACCEPTANCE: FAILED (${failures})`}`)
  process.exitCode = failures === 0 ? 0 : 1
}

void main()
