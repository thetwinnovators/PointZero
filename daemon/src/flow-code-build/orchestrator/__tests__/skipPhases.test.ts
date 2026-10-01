/**
 * Leaving phases out.
 *
 * The eight phases were a conveyor belt: every build sat through viability
 * scoring, web research and a design critique whether or not any of it applied.
 * Somebody arriving with a specification already written should be able to say
 * "just build it".
 *
 * ── The guarantee being protected ────────────────────────────────────────
 *
 * A skipped phase must never look like a phase that ran. That is the whole
 * risk of an opt-out: the cheap implementation marks it `done` so the walk
 * carries on, and then the run claims work it never did — which is the one
 * failure this system exists to not have. Every test here checks the status
 * as well as the behaviour.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createRunStore, type RunStore } from '../store.js'
import { createEngine, type PhaseHandler } from '../engine.js'
import { createEventBus, type BuildEvent } from '../../events.js'
import { createModelRouter, DEFAULT_ROLES } from '../../models/router.js'
import { ensureWorkspace } from '../../execution/workspace.js'
import { PHASES, type Phase } from '../../contracts.js'

let db: Database.Database
let dataDir: string
let store: RunStore
let events: ReturnType<typeof createEventBus>
let seen: BuildEvent[]
let ran: Phase[]

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'fcb-skip-'))
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  store = createRunStore(db)
  events = createEventBus()
  seen = []
  ran = []
})
afterEach(() => { db.close(); rmSync(dataDir, { recursive: true, force: true }) })

/** Handlers that record which phases actually executed. */
const handlers = (): PhaseHandler[] => PHASES.map((phase) => ({
  phase,
  async run() { ran.push(phase); return { status: 'done' as const } },
}))

const engineWith = () => createEngine({
  store,
  router: createModelRouter({ providers: {}, defaults: DEFAULT_ROLES }),
  events,
  handlers: handlers(),
  workspaceFor: (project) => ensureWorkspace(dataDir, project.slug),
})

const seedRun = (skipPhases: Phase[] = []) => {
  const project = store.createProject({ slug: 'proj', name: 'Proj', workspacePath: 'x' })
  return store.createRun(project.id, {
    concept: 'c', htmlFiles: [], tokenFiles: [], references: [], gateApproved: false, skipPhases,
  })
}

describe('a phase that was asked to be left out', () => {
  it('does not run', async () => {
    const run = seedRun(['research', 'critique'])
    events.subscribe(run.id, (e) => seen.push(e))
    await engineWith().advance(run.id)

    expect(ran).not.toContain('research')
    expect(ran).not.toContain('critique')
    expect(ran, 'and everything else still does').toContain('implementation')
  })

  it('is recorded as skipped, not as done', async () => {
    // The cheap implementation marks it done so the walk carries on, and then
    // the run claims work it never did. This is the assertion that forbids it.
    const run = seedRun(['research'])
    await engineWith().advance(run.id)

    expect(store.node(run.id, 'research')?.status).toBe('skipped')
    expect(store.node(run.id, 'architecture')?.status).toBe('done')
  })

  it('does not block the phases that depend on it', async () => {
    // Architecture depends on research. Without treating skipped as
    // satisfying a dependency, opting out would be a way of breaking the run.
    const run = seedRun(['research'])
    await engineWith().advance(run.id)

    expect(store.node(run.id, 'architecture')?.status).toBe('done')
    expect(store.getRun(run.id)?.status).toBe('done')
  })

  it('says so, rather than passing over in silence', async () => {
    const run = seedRun(['critique'])
    events.subscribe(run.id, (e) => seen.push(e))
    await engineWith().advance(run.id)

    const statuses = seen.filter((e) => e.type === 'phase.status')
    expect(statuses.some((e) => 'phase' in e && e.phase === 'critique' && 'status' in e && e.status === 'skipped'))
      .toBe(true)
    expect(seen.some((e) => e.type === 'log.line' && /critique.*skipped/i.test((e as { line: string }).line)))
      .toBe(true)
  })

  it('carries no error, because nothing went wrong', async () => {
    const run = seedRun(['research'])
    await engineWith().advance(run.id)
    expect(store.node(run.id, 'research')?.error).toBeFalsy()
  })
})

describe('what cannot be skipped', () => {
  it('runs done anyway, because that is where the verdict comes from', async () => {
    // A run that skipped its own ending would have no conclusion at all.
    const run = seedRun(['done'])
    await engineWith().advance(run.id)

    expect(ran).toContain('done')
    expect(store.node(run.id, 'done')?.status).toBe('done')
  })
})

describe('the spec-execution case', () => {
  it('leaves out everything before implementation and still finishes', async () => {
    // "I have a .md and a .json; just execute it."
    const run = seedRun(['gate0', 'research', 'architecture', 'design', 'critique'])
    await engineWith().advance(run.id)

    expect(ran).toEqual(['implementation', 'hardening', 'done'])
    expect(store.getRun(run.id)?.status).toBe('done')

    const nodes = store.nodes(run.id)
    expect(nodes.filter((n) => n.status === 'skipped').map((n) => n.phase))
      .toEqual(['gate0', 'research', 'architecture', 'design', 'critique'])
  })

  it('leaves the run honest about what it did not do', async () => {
    const run = seedRun(['research', 'critique'])
    await engineWith().advance(run.id)

    const nodes = store.nodes(run.id)
    const done = nodes.filter((n) => n.status === 'done').map((n) => n.phase)
    const skipped = nodes.filter((n) => n.status === 'skipped').map((n) => n.phase)

    expect(skipped).toEqual(['research', 'critique'])
    expect(done, 'nothing skipped is also reported as done').not.toContain('research')
    expect(done).not.toContain('critique')
  })
})

describe('skipping nothing', () => {
  it('runs every phase, as it always did', async () => {
    const run = seedRun()
    await engineWith().advance(run.id)
    expect(ran).toEqual([...PHASES])
    expect(store.nodes(run.id).every((n) => n.status === 'done')).toBe(true)
  })
})

/*
 * ── The guards that read an upstream file ────────────────────────────────
 *
 * Four phases refused outright when a file they read was absent, which was
 * right while skipping was impossible: absence could only mean something had
 * broken. The first real use of the opt-out hit three of them one after
 * another — Design, then Architecture, then Implementation twice — each time
 * reporting a parser's complaint in place of "the phase was skipped".
 *
 * These assert the fallbacks exist and are honest about themselves, so the
 * next person to find a fifth finds it here rather than in a blocked run.
 */
describe('the stand-ins for a phase that was left out', () => {
  it('turns a concept into findings without inventing research', async () => {
    const { conceptAsFindings } = await import('../../contracts.js')
    const f = conceptAsFindings('A local-first personal scheduler.')

    expect(f.jobsToBeDone[0]).toContain('scheduler')
    expect(f.users, 'nobody named a user, so it does not name one').toEqual(['the person who asked for this'])
    expect(f.constraints.join(' '), 'and it says where it came from').toMatch(/Research was skipped/)
    expect(f.nonGoals, 'nothing is invented to fill the shape').toEqual([])
  })

  it('still parses as the schema the phases expect', async () => {
    const { conceptAsFindings, ResearchFindings } = await import('../../contracts.js')
    expect(() => ResearchFindings.parse(conceptAsFindings('x'))).not.toThrow()
    expect(() => ResearchFindings.parse(conceptAsFindings(''))).not.toThrow()
  })

  it('gives a blueprint that admits nobody planned it', async () => {
    const { templateBlueprint, Blueprint } = await import('../../contracts.js')
    const bp = templateBlueprint({ concept: 'a scheduler' })

    expect(() => Blueprint.parse(bp)).not.toThrow()
    expect(bp.stack.rationale).toMatch(/skipped/)
    expect(bp.contracts, 'what Architecture would have decided is left empty').toEqual([])
    expect(bp.components.features).toEqual([])
    expect(bp.risks[0]?.risk).toMatch(/Nothing planned/)
  })

  it('honours a pinned stack rather than overriding it', async () => {
    const { templateBlueprint } = await import('../../contracts.js')
    expect(templateBlueprint({ stack: 'vite-svelte' }).stack.name).toBe('vite-svelte')
    expect(templateBlueprint({}).stack.name).toBe('vite-react-ts')
  })

  it('supplies real tokens from the template, not a placeholder', async () => {
    const { templateTokens } = await import('../../templates/webApp.js')
    const css = templateTokens()

    expect(css).toContain('--bg')
    expect(css).toContain('--fg')
    expect(css, 'and a dark-mode block, because the scaffold has one').toContain('prefers-color-scheme')
  })
})
