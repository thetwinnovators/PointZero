/**
 * The phase engine and the run store.
 *
 * Driven with stub handlers rather than real phases, because what is under test
 * is the walk itself: order, dependency enforcement, the three ways it stops,
 * invalidation, and resume. A test that needed a model to check that
 * `blocked` propagates would be testing the model.
 *
 * The resume tests build a *second* engine and store over the same database,
 * which is the only honest way to check it: resuming in the same process from
 * the same objects would pass even if every bit of state lived in memory.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createRunStore, type RunStore } from '../store.js'
import { createEngine, type PhaseHandler, type PhaseOutcome } from '../engine.js'
import { createEventBus, type BuildEvent } from '../../events.js'
import { createModelRouter, DEFAULT_ROLES } from '../../models/router.js'
import { ensureWorkspace } from '../../execution/workspace.js'
import { PHASES, type Phase } from '../../contracts.js'

let db: Database.Database
let dataDir: string
let store: RunStore
let events: ReturnType<typeof createEventBus>
let seen: BuildEvent[]

const router = () => createModelRouter({ providers: {}, defaults: DEFAULT_ROLES })

/** A handler that records that it ran and returns whatever it was told to. */
function stub(phase: Phase, outcome: PhaseOutcome = { status: 'done' }, ran?: Phase[]): PhaseHandler {
  return {
    phase,
    async run() {
      ran?.push(phase)
      return outcome
    },
  }
}

function engineWith(handlers: PhaseHandler[], s: RunStore = store) {
  return createEngine({
    store: s,
    router: router(),
    events,
    handlers,
    workspaceFor: (project) => ensureWorkspace(dataDir, project.slug),
  })
}

function seedRun(s: RunStore = store) {
  const project = s.createProject({ slug: 'proj', name: 'Proj', workspacePath: 'x' })
  const run = s.createRun(project.id, {
    concept: 'a booking tool', htmlFiles: [], tokenFiles: [], references: [], gateApproved: false,
  })
  return { project, run }
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'fcb-engine-'))
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  store = createRunStore(db)
  events = createEventBus()
  seen = []
})

afterEach(() => {
  db.close()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('the run store', () => {
  it('writes the whole phase plan when the run is created', () => {
    const { run } = seedRun()
    const nodes = store.nodes(run.id)
    expect(nodes.map((n) => n.phase)).toEqual([...PHASES])
    expect(nodes.every((n) => n.status === 'pending')).toBe(true)
    expect(store.node(run.id, 'research')?.dependsOn).toEqual(['gate0'])
  })

  it('round-trips a run through the database unchanged', () => {
    const { run } = seedRun()
    const read = store.getRun(run.id)
    expect(read).toMatchObject({ id: run.id, status: 'running', currentPhase: 'gate0' })
    expect(read?.input.concept).toBe('a booking tool')
  })

  it('invalidates only what is downstream, and only what had run', () => {
    const { run } = seedRun()
    store.updateNode(run.id, 'gate0', { status: 'done' })
    store.updateNode(run.id, 'research', { status: 'done', outputs: ['research.md'] })
    // architecture onwards is still pending and should not be touched.

    const changed = store.invalidateFrom(run.id, 'gate0')
    expect(changed).toEqual(['research'])
    expect(store.node(run.id, 'research')?.status).toBe('invalidated')
    expect(store.node(run.id, 'research')?.outputs).toEqual([])
    expect(store.node(run.id, 'gate0')?.status).toBe('done')
    expect(store.node(run.id, 'architecture')?.status).toBe('pending')
  })

  it('keeps artifacts and tool calls against the run', () => {
    const { run } = seedRun()
    store.recordArtifact(run.id, 'research', 'research', '.flow/build/research.md')
    store.recordToolCall({ runId: run.id, phase: 'research', tool: 'read_file', args: { path: 'a' }, durationMs: 4 })
    expect(store.artifacts(run.id)).toHaveLength(1)
    expect(store.toolCalls(run.id)[0]).toMatchObject({ tool: 'read_file', phase: 'research' })
  })
})

describe('the walk', () => {
  it('runs phases in order and finishes', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()
    const engine = engineWith(PHASES.map((p) => stub(p, { status: 'done' }, ran)))

    const after = await engine.advance(run.id)
    expect(ran).toEqual([...PHASES])
    expect(after.status).toBe('done')
  })

  it('stops, without failing, at the first phase nobody has implemented', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()
    const engine = engineWith(['gate0', 'research', 'architecture'].map((p) => stub(p as Phase, { status: 'done' }, ran)))

    const after = await engine.advance(run.id)
    expect(ran).toEqual(['gate0', 'research', 'architecture'])
    expect(after.status).toBe('awaiting_user')
    expect(after.currentPhase).toBe('design')
    expect(store.node(run.id, 'architecture')?.status).toBe('done')
  })

  it('records evidence and outputs on the node it came from', async () => {
    const { run } = seedRun()
    const engine = engineWith([stub('gate0', { status: 'done', outputs: ['gate0.json'], evidence: ['8/10'] })])
    await engine.advance(run.id)
    expect(store.node(run.id, 'gate0')).toMatchObject({
      status: 'done', outputs: ['gate0.json'], evidence: ['8/10'],
    })
    expect(store.node(run.id, 'gate0')?.completedAt).toBeTruthy()
  })

  it('halts on awaiting_user and leaves the node resumable', async () => {
    const { run } = seedRun()
    const engine = engineWith([stub('gate0', { status: 'awaiting_user', reason: 'too generic' })])
    const after = await engine.advance(run.id)
    expect(after.status).toBe('awaiting_user')
    expect(store.node(run.id, 'gate0')?.status).toBe('awaiting_user')
    expect(store.node(run.id, 'research')?.status).toBe('pending')
  })

  it('blocks on a failed exit criterion and does not run what follows', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()
    const engine = engineWith([
      stub('gate0', { status: 'done' }, ran),
      stub('research', { status: 'blocked', reason: 'no success criteria' }, ran),
      stub('architecture', { status: 'done' }, ran),
    ])
    const after = await engine.advance(run.id)
    expect(ran).toEqual(['gate0', 'research'])
    expect(after.status).toBe('blocked')
    expect(after.error).toMatch(/no success criteria/)
    expect(store.node(run.id, 'research')?.error).toMatch(/no success criteria/)
  })

  it('treats a throwing phase as blocked, with the message on its node', async () => {
    const { run } = seedRun()
    const engine = engineWith([{ phase: 'gate0', async run() { throw new Error('ollama exploded') } }])
    const after = await engine.advance(run.id)
    expect(after.status).toBe('blocked')
    expect(store.node(run.id, 'gate0')?.error).toMatch(/ollama exploded/)
  })

  it('emits the run as it goes', async () => {
    const { run } = seedRun()
    events.subscribe(run.id, (e) => seen.push(e))
    const engine = engineWith([stub('gate0', { status: 'done', evidence: ['ok'] })])
    await engine.advance(run.id)
    expect(seen.map((e) => e.type)).toEqual(expect.arrayContaining(['phase.started', 'phase.completed', 'run.status']))
  })
})

describe('resuming', () => {
  it('continues from the first phase that is not done, in a fresh process', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()

    // First "process": gate0 completes, then the run stops.
    const first = engineWith([stub('gate0', { status: 'done' }, ran)])
    await first.advance(run.id)
    expect(store.node(run.id, 'gate0')?.status).toBe('done')

    // A fresh store and engine over the same database — nothing carried over.
    const reopened = createRunStore(db)
    const second = createEngine({
      store: reopened, router: router(), events,
      handlers: [stub('gate0', { status: 'done' }, ran), stub('research', { status: 'done' }, ran)],
      workspaceFor: (p) => ensureWorkspace(dataDir, p.slug),
    })
    await second.advance(run.id)

    // gate0 ran once, not twice: a resumed run does not redo finished work.
    expect(ran).toEqual(['gate0', 'research'])
  })

  it('lists runs left mid-flight for the caller to pick up', () => {
    const { run } = seedRun()
    store.setRunStatus(run.id, 'running')
    const engine = engineWith([])
    expect(engine.resumable().map((r) => r.id)).toContain(run.id)

    store.setRunStatus(run.id, 'awaiting_user')
    expect(engine.resumable().map((r) => r.id)).not.toContain(run.id)
  })

  it('re-running a phase invalidates downstream and walks again', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()
    const engine = engineWith([
      stub('gate0', { status: 'done' }, ran),
      stub('research', { status: 'done' }, ran),
    ])
    await engine.advance(run.id)
    expect(ran).toEqual(['gate0', 'research'])

    ran.length = 0
    await engine.rerun(run.id, 'gate0')
    expect(ran).toEqual(['gate0', 'research'])
    expect(store.node(run.id, 'research')?.status).toBe('done')
  })

  it('cancelling stops the walk', async () => {
    const ran: Phase[] = []
    const { run } = seedRun()
    const engine = engineWith([stub('gate0', { status: 'done' }, ran)])
    engine.cancel(run.id)
    await engine.advance(run.id)
    expect(ran).toEqual([])
    expect(store.getRun(run.id)?.status).toBe('cancelled')
  })
})
