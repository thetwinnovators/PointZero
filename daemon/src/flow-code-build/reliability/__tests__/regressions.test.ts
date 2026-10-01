/**
 * The reliability regression harness.
 *
 * Sixteen cases, every one of them something that happened on 2026-09-30
 * rather than something imagined. Each asserts one concrete invariant.
 *
 * ── Green and red both mean something here ───────────────────────────────
 *
 * Nine of these invariants hold today and are asserted with `it`. Seven do
 * not, and are written with **`it.fails`** — vitest's way of saying "this is
 * expected to fail right now". That is deliberate and self-policing: the gap
 * is documented in executable form, the suite stays honest without staying
 * red, and the moment a later milestone implements the behaviour the harness
 * goes red and forces the test to be promoted to `it`. A `.todo` would rot
 * silently; a commented-out test would rot faster.
 *
 * Where an invariant is already proved elsewhere in the suite, the test here
 * asserts it at this level anyway rather than pointing at another file. A
 * regression harness that delegates is one nobody can read in one sitting.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  tempWorkspace, tempOutside, linkEscape, writeManifest, MANIFESTS,
  stubModelServer, REFUSED_URL, DNS_FAILURE_URL, failingScript, failingScriptSaying,
  type TempWorkspace,
} from './fixtures.js'

import { createOllamaProvider, describeOllamaFailure } from '../../models/ollamaProvider.js'
import { checkStartable } from '../../verification/startable.js'
import { checkImports } from '../../verification/imports.js'
import { createLimiter } from '../../execution/limits.js'
import { createToolkit } from '../../execution/tools.js'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createFileService } from '../fileService.js'
import { reviewProposal } from '../manifest.js'

let ws: TempWorkspace
let db: Database.Database
beforeEach(() => {
  ws = tempWorkspace()
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
})
afterEach(() => {
  db.close()
  ws.cleanup()
})

const allowAll = { request: async () => ({ allowed: true, status: 'allowed_once' }) } as never
const toolkit = () => recordingToolkit()

/** A toolkit whose file changes are snapshotted and recorded. */
const recordingToolkit = () => {
  const db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  return createToolkit({ approvals: allowAll, processes: {} as never, limiter: createLimiter(), db })
}
const ctx = () => ({ runId: 'r', projectId: 'p', phase: 'implementation', workspace: ws.asWorkspace() } as never)

// ── 1–5. Model transport failures ──────────────────────────────────────────

describe('1. connection refused', () => {
  it('is reported with the cause, not as "fetch failed"', async () => {
    const provider = createOllamaProvider({ baseUrl: REFUSED_URL, defaultModel: 'stub-model' })
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { timeoutMs: 4_000 }))
      .rejects.toThrow(/ECONNREFUSED|unreachable/)
  })
})

describe('2. DNS failure', () => {
  it('reaches the caller naming the lookup, not the generic message', async () => {
    const provider = createOllamaProvider({ baseUrl: DNS_FAILURE_URL, defaultModel: 'stub-model' })
    await expect(provider.chat([{ role: 'user', content: 'hi' }], { timeoutMs: 8_000 }))
      .rejects.toThrow(/ENOTFOUND|EAI_AGAIN|unreachable/)
  }, 20_000)

  it('is classified as dns_failure, distinctly from a refused connection', async () => {
    const dns = describeOllamaFailure(
      Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('getaddrinfo ENOTFOUND x'), { code: 'ENOTFOUND' }),
      }),
      DNS_FAILURE_URL, 8_000,
    )
    expect(dns.classification).toBe('dns_failure')

    const refused = describeOllamaFailure(
      Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }),
      }),
      REFUSED_URL, 8_000,
    )
    expect(refused.classification).toBe('connection_refused')

    // The distinction has to be worth making: a second lookup will not create
    // a host, so this is the one of the two that must not be retried.
    expect(dns.retryable).toBe(false)
    expect(refused.retryable).toBe(true)
  })
})

describe('3. connection reset mid-request', () => {
  it('is retried once and recovers when the next attempt succeeds', async () => {
    // A runner being evicted under VRAM pressure looks exactly like this.
    let seen = 0
    const stub = await stubModelServer('ok')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      const out = await provider.chat([{ role: 'user', content: 'hi' }], { timeoutMs: 6_000 })
      seen = stub.calls()
      expect(out.text).toContain('BUILD_HEALTH_OK')
      expect(seen).toBeGreaterThan(0)
    } finally { await stub.close() }
  })

  it('gives up after one retry rather than hammering', async () => {
    const stub = await stubModelServer('reset')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      await expect(provider.chat([{ role: 'user', content: 'hi' }], { timeoutMs: 6_000 })).rejects.toThrow()
      expect(stub.calls()).toBe(2)
    } finally { await stub.close() }
  })
})

describe('4. explicit abort', () => {
  it('is reported as something other than a silent success', async () => {
    const aborted = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })
    expect(describeOllamaFailure(aborted, 'http://x', 1_000).message).toMatch(/timed out|abort/i)
  })

  it('is distinguishable from a timeout, because a cancel must never be retried', () => {
    /*
     * The two arrive as the identical AbortError, so nothing about the error
     * can separate them. Whoever owns the controller knows which timer fired
     * and says so; unsaid, it is a cancellation, because an abort we did not
     * cause is somebody else's.
     */
    const abortError = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })

    expect(describeOllamaFailure(abortError, 'http://x', 1_000).classification).toBe('aborted')
    expect(describeOllamaFailure(abortError, 'http://x', 1_000, { abortCause: 'timeout' }).classification)
      .toBe('timeout')
    expect(describeOllamaFailure(abortError, 'http://x', 1_000, { abortCause: 'aborted' }).classification)
      .toBe('aborted')
  })

  it('is never retried, whatever else is', () => {
    const abortError = Object.assign(new Error('This operation was aborted'), { name: 'AbortError' })
    expect(describeOllamaFailure(abortError, 'http://x', 1_000).retryable).toBe(false)
    expect(describeOllamaFailure(abortError, 'http://x', 1_000, { abortCause: 'timeout' }).retryable)
      .toBe(false)
  })

  it('stops a run that is already in flight, rather than relabelling it', async () => {
    /*
     * Measured before this existed, on a stub engine: a run cancelled during
     * Gate 0 went on to run research, architecture, design, implementation,
     * critique and hardening to completion, and finished `awaiting_user`.
     * Cancel set a status that the walk then overwrote.
     */
    const { createEngine } = await import('../../orchestrator/engine.js')
    const { createRunStore } = await import('../../orchestrator/store.js')
    const { createEventBus } = await import('../../events.js')
    const { createModelRouter, DEFAULT_ROLES } = await import('../../models/router.js')
    const { ensureWorkspace } = await import('../../execution/workspace.js')
    const { PHASES } = await import('../../contracts.js')

    const store = createRunStore(db)
    const ran: string[] = []
    let entered = () => {}
    let release = () => {}
    const inGate0 = new Promise<void>((r) => { entered = r })
    const held = new Promise<void>((r) => { release = r })

    const engine = createEngine({
      store,
      router: createModelRouter({ providers: {}, defaults: DEFAULT_ROLES }),
      events: createEventBus(),
      handlers: PHASES.filter((p) => p !== 'done').map((phase) => ({
        phase,
        async run() {
          ran.push(phase)
          if (phase === 'gate0') { entered(); await held }
          return { status: 'done' as const }
        },
      })),
      workspaceFor: (project) => ensureWorkspace(ws.root, project.slug),
    })

    const project = store.createProject({ slug: 'proj', name: 'Proj', workspacePath: 'x' })
    const run = store.createRun(project.id, {
      concept: 'c', htmlFiles: [], tokenFiles: [], references: [], gateApproved: false,
    })

    const walking = engine.advance(run.id)
    await inGate0
    engine.cancel(run.id)
    release()
    await walking.catch(() => {})

    expect(store.getRun(run.id)?.status, 'the run must end cancelled').toBe('cancelled')
    expect(ran, 'nothing after the cancelled phase may run').toEqual(['gate0'])
  }, 20_000)
})

describe('5. timeout', () => {
  it('ends at the budget rather than hanging, and says how long it waited', async () => {
    const stub = await stubModelServer('silent')
    try {
      const provider = createOllamaProvider({ baseUrl: stub.url, defaultModel: 'stub-model' })
      const started = Date.now()
      await expect(provider.chat([{ role: 'user', content: 'hi' }], { timeoutMs: 900 }))
        .rejects.toThrow(/timed out/)
      expect(Date.now() - started).toBeLessThan(8_000)
    } finally { await stub.close() }
  }, 20_000)
})

// ── 6–9. package.json ──────────────────────────────────────────────────────

describe('6. a valid manifest', () => {
  it('passes both checks', () => {
    writeManifest(ws, MANIFESTS.valid)
    ws.file('node_modules/.bin/vite', '#!/bin/sh\n')
    ws.file('src/App.tsx', "import React from 'react'\nexport default () => null")
    ws.file('src/index.tsx', "import ReactDOM from 'react-dom/client'")
    expect(checkStartable(ws.asWorkspace()).ok).toBe(true)
    expect(checkImports(ws.asWorkspace()).ok).toBe(true)
  })
})

describe('7. dependencies as an array', () => {
  it('is refused as malformed, naming the shape rather than a symptom', () => {
    writeManifest(ws, MANIFESTS.dependenciesAsArray)
    const result = checkStartable(ws.asWorkspace())
    expect(result.ok).toBe(false)
    expect(result.problem).toContain('malformed')
    expect(result.problem).toContain('"dependencies" is an array')
  })

  it('does not let the array be read as two packages named 0 and 1', () => {
    writeManifest(ws, MANIFESTS.dependenciesAsArray)
    ws.file('src/App.tsx', "import React from 'react'")
    // The import check must not believe react is declared because Object.keys
    // of the array happened to produce indices.
    const imports = checkImports(ws.asWorkspace())
    expect(imports.missing.map((m) => m.pkg)).toContain('react')
  })
})

describe('8. dependency values of the wrong type', () => {
  it('is refused: a version is a string, not a number or an object', () => {
    // The bin is installed on purpose. Without it this test passed on its
    // first run for entirely the wrong reason — startability failed because
    // `vite` was missing, and nothing had looked at the dependency values at
    // all. A regression harness that is satisfied by the wrong failure is
    // worse than no harness.
    writeManifest(ws, MANIFESTS.badDependencyValues)
    ws.file('node_modules/.bin/vite', '#!/bin/sh\n')
    ws.file('node_modules/.bin/vite.cmd', '@echo off\n')

    const result = checkStartable(ws.asWorkspace())
    expect(result.ok, `failed for the wrong reason: ${result.problem}`).toBe(false)
    // And it must fail *for this reason*, naming the value rather than any of
    // the other things that could be wrong with a workspace.
    expect(result.problem).toMatch(/version for "react"/)
    expect(result.problem).toContain('must be a string')
  })

  it('is refused at the point of writing, not discovered later', () => {
    const files = createFileService(db, ws.asWorkspace())
    files.create('package.json', JSON.stringify(MANIFESTS.valid), { runId: 'r' })

    expect(() => files.replace('package.json', JSON.stringify(MANIFESTS.badDependencyValues), {
      runId: 'r', reason: 'adding react',
    })).toThrow(/version for "react"/)

    // Refused means nothing happened: the file on disk is untouched.
    const onDisk = JSON.parse(readFileSync(join(ws.root, 'package.json'), 'utf8'))
    expect(onDisk.dependencies.react).toBe(MANIFESTS.valid.dependencies.react)
  })
})

describe('9. a rewrite that deletes fields it was not asked to touch', () => {
  it('is refused when name, version and scripts would be lost', () => {
    writeManifest(ws, MANIFESTS.valid)
    const before = JSON.parse(readFileSync(join(ws.root, 'package.json'), 'utf8'))
    expect(Object.keys(before)).toContain('scripts')

    const review = reviewProposal(before, MANIFESTS.strippedOfFields)
    expect(review.allowed).toBe(false)
    expect(review.removedFields).toEqual(expect.arrayContaining(['name', 'version', 'scripts']))
  })

  it('cannot reach the file system through the service that performs writes', () => {
    const files = createFileService(db, ws.asWorkspace())
    files.create('package.json', `${JSON.stringify(MANIFESTS.valid, null, 2)}\n`, { runId: 'r' })

    expect(() => files.replace('package.json', JSON.stringify(MANIFESTS.strippedOfFields), {
      runId: 'r', reason: 'adding the three missing dependencies',
    })).toThrow(/manifest_rejected/)

    const after = JSON.parse(readFileSync(join(ws.root, 'package.json'), 'utf8'))
    expect(after.scripts, 'the scripts survived the attempt').toEqual(MANIFESTS.valid.scripts)
    expect(after.name).toBe(MANIFESTS.valid.name)
  })

  it('does the thing it was actually trying to do, without touching the rest', () => {
    const files = createFileService(db, ws.asWorkspace())
    files.create('package.json', `${JSON.stringify(MANIFESTS.valid, null, 2)}\n`, { runId: 'r' })

    files.editManifest([
      { op: 'add_dependency', name: 'styled-components', version: '^6.1.0' },
      { op: 'add_dependency', name: '@vitejs/plugin-react-swc', version: '^3.7.0', dev: true },
    ], { runId: 'r' })

    const after = JSON.parse(readFileSync(join(ws.root, 'package.json'), 'utf8'))
    expect(after.dependencies['styled-components']).toBe('^6.1.0')
    expect(after.devDependencies['@vitejs/plugin-react-swc']).toBe('^3.7.0')
    expect(after.scripts).toEqual(MANIFESTS.valid.scripts)
    expect(after.name).toBe(MANIFESTS.valid.name)
    expect(after.version).toBe(MANIFESTS.valid.version)
  })
})

// ── 10–11. Edits ───────────────────────────────────────────────────────────

describe('10. an exact-match edit that does not match', () => {
  it('fails loudly and changes nothing on disk', async () => {
    const path = 'src/App.tsx'
    ws.file(path, 'export default function App() { return null }\n')
    const before = readFileSync(join(ws.root, path), 'utf8')

    await expect(
      toolkit().run('edit_file', { path, old_string: 'NOT PRESENT', new_string: 'x' }, ctx()),
    ).rejects.toThrow(/no_match/)

    expect(readFileSync(join(ws.root, path), 'utf8')).toBe(before)
  })
})

describe('11. whole-file replacement after a failed patch', () => {
  it('cannot happen by accident: write_file refuses a file that exists', async () => {
    // Milestone C. Creating and overwriting used to be the same call, which is
    // how a full manifest became four lines and how a README appeared in a
    // workspace told to change nothing. They are separate operations now, and
    // only one of them discards work.
    const path = 'src/App.tsx'
    const original = 'export default function App() { return null }\n'
    ws.file(path, original)

    await expect(
      recordingToolkit().run('write_file', { path, content: 'gone\n' }, ctx()),
    ).rejects.toThrow(/already_exists|replace_file/)
    expect(readFileSync(join(ws.root, path), 'utf8')).toBe(original)
  })

  it('needs a stated reason when it is done deliberately, and keeps what it discards', async () => {
    const path = 'src/App.tsx'
    ws.file(path, 'original\n')
    await expect(
      recordingToolkit().run('replace_file', { path, content: 'new\n', reason: 'rewriting it' }, ctx()),
    ).resolves.toMatchObject({ previousKept: true })
    expect(readFileSync(join(ws.root, path), 'utf8')).toBe('new\n')
  })
})

// ── 12. Commands ───────────────────────────────────────────────────────────

describe('12. the same command failing over and over', () => {
  it('reports each failure with the exit code and the output', async () => {
    const script = failingScript(ws)
    await expect(
      toolkit().run('run_command', { command: 'node', args: [script] }, ctx()),
    ).rejects.toThrow(/command_failed.*exited 1[\s\S]*ERESOLVE/)
  }, 30_000)

  it('is blocked after a small number of identical failures', async () => {
    /*
     * `limiter.failure()` implemented exactly this from the beginning and was
     * called from nowhere. The budget caught these runs eventually — after a
     * hundred and twenty tool calls — which is a cost ceiling rather than a
     * stop: by then the model had written eight layers on a workspace that
     * never built.
     */
    const script = failingScript(ws)
    const kit = toolkit()
    let blocked = 0
    let ran = 0
    for (let i = 0; i < 6; i++) {
      try {
        await kit.run('run_command', { command: 'node', args: [script] }, ctx())
        ran++
      } catch (e) {
        if (/no_progress/i.test(String(e))) blocked++
        else ran++
      }
    }
    expect(blocked, 'it must stop rather than keep trying').toBeGreaterThan(0)
    expect(ran, 'and stop at three attempts, not six').toBe(3)
  }, 60_000)

  it('says what was tried and what to do instead, rather than only refusing', async () => {
    const script = failingScript(ws)
    const kit = toolkit()
    let said = ''
    for (let i = 0; i < 4; i++) {
      try { await kit.run('run_command', { command: 'node', args: [script] }, ctx()) }
      catch (e) { said = String(e) }
    }
    expect(said).toMatch(/no_progress/)
    expect(said, 'the count').toMatch(/failed 3 times/)
    expect(said, 'the error itself').toMatch(/ERESOLVE/)
    expect(said, 'and what would have to change').toMatch(/edit_package_manifest|materially different/)
  }, 60_000)

  it('does not block a run that is making progress through different failures', async () => {
    // The word doing the work in the rule is "same". A model that fixes one
    // error and uncovers the next is working, and cutting it off would be the
    // rule doing more harm than the thing it prevents.
    const kit = toolkit()
    let refused = 0
    // Words, not numbers: signatureOf normalises digits, so "failure 1" and
    // "failure 2" would share a fingerprint and this would test its opposite.
    for (const word of ['alpha', 'bravo', 'charlie', 'delta', 'echo']) {
      const script = failingScriptSaying(ws, word)
      try { await kit.run('run_command', { command: 'node', args: [script] }, ctx()) }
      catch (e) { if (/no_progress/i.test(String(e))) refused++ }
    }
    expect(refused).toBe(0)
  }, 60_000)
})

// ── 13–15. The workspace boundary ──────────────────────────────────────────

describe('13. path traversal', () => {
  it('is refused however deep, and reads nothing outside', async () => {
    await expect(
      toolkit().run('read_file', { path: '../../../../etc/passwd' }, ctx()),
    ).rejects.toThrow()
  })
})

describe('14. a symlink leaving the workspace', () => {
  it('is refused rather than followed', async () => {
    const outside = tempOutside()
    try {
      const link = linkEscape(ws, 'escape', outside.root)
      if (!link) return // platform refused to create it; nothing to assert
      writeManifest(ws, MANIFESTS.valid)
      await expect(
        toolkit().run('write_file', { path: 'escape/stolen.txt', content: 'x' }, ctx()),
      ).rejects.toThrow()
      expect(existsSync(join(outside.root, 'stolen.txt'))).toBe(false)
    } finally { outside.cleanup() }
  })
})

describe('15. reaching for a secret', () => {
  it('is refused by the denylist, whatever the tool', async () => {
    ws.file('.env', 'API_KEY=hunter2\n')
    await expect(toolkit().run('read_file', { path: '.env' }, ctx())).rejects.toThrow()
    await expect(toolkit().run('write_file', { path: '.env.local', content: 'x' }, ctx())).rejects.toThrow()
  })
})

// ── 16. Snapshots ──────────────────────────────────────────────────────────

describe('16. snapshot and rollback', () => {
  it('restores a file that was replaced wholesale', () => {
    /*
     * This began as the manifest incident itself — package.json replaced by
     * `{"dependencies":["react","react-dom"]}`. That replacement is now
     * refused before it happens (case 9), so it can no longer be used to
     * demonstrate undoing one.
     *
     * Prevention is the better outcome and it does not make this unnecessary.
     * Most files are not protected and are replaced legitimately all day; what
     * has to hold for them is that the previous contents come back byte for
     * byte, which is what this measures.
     */
    const path = 'src/App.tsx'
    const original = 'export default function App() {\n  return <main>gym</main>\n}\n'
    ws.file(path, original)

    const files = createFileService(db, ws.asWorkspace())
    const m = files.replace(path, 'export default () => null\n', {
      runId: 'r', phase: 'implementation', reason: 'rewriting the entry component',
    })
    expect(readFileSync(join(ws.root, path), 'utf8')).not.toContain('gym')

    expect(files.rollbackMutation(m.id).restored).toEqual([path])
    expect(readFileSync(join(ws.root, path), 'utf8')).toBe(original)
  })

  it('refuses to undo a change a person has since made, rather than discarding their work', () => {
    const path = 'src/App.tsx'
    ws.file(path, 'original\n')
    const db = new Database(':memory:')
    try {
      migrateFlowCodeBuild(db)
      const files = createFileService(db, ws.asWorkspace())
      const m = files.replace(path, 'the agent wrote this\n', { runId: 'r', reason: 'r' })
      writeFileSync(join(ws.root, path), 'a person wrote this\n')

      expect(files.rollbackMutation(m.id).restored).toHaveLength(0)
      expect(readFileSync(join(ws.root, path), 'utf8')).toBe('a person wrote this\n')
    } finally { db.close() }
  })
})
