/**
 * The tool surface.
 *
 * Two things are being checked. That each tool does what it says — and, more
 * importantly, that a tool cannot be used to get round the layers underneath
 * it. The jail, the tier policy and the budget are tested directly elsewhere;
 * here they are tested *through* the tools, because a handler that resolved a
 * path itself instead of asking the workspace would pass every test in
 * workspace.test.ts and still be a hole.
 */
import Database from 'better-sqlite3'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { migrateFlowCodeBuild } from '../../db.js'
import { createApprovalService, type ApprovalRecord } from '../approvals.js'
import { createProcessManager } from '../processManager.js'
import { createLimiter } from '../limits.js'
import { createToolkit, type ExecContext } from '../tools.js'
import { ensureWorkspace } from '../workspace.js'
import { __testing as runnerTesting } from '../commandRunner.js'

let dataDir: string
let db: Database.Database
let asked: ApprovalRecord[]
let ctx: ExecContext
let toolkit: ReturnType<typeof createToolkit>
let approvals: ReturnType<typeof createApprovalService>

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'fcb-tools-'))
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  asked = []
  approvals = createApprovalService({ db, onRequested: (r) => asked.push(r) })
  toolkit = createToolkit({
    approvals,
    processes: createProcessManager(),
    limiter: createLimiter(),
    commandTimeoutMs: 30_000,
    db,
  })
  ctx = { runId: 'r1', projectId: 'p1', phase: 'implement', workspace: ensureWorkspace(dataDir, 'proj') }
})

afterEach(() => {
  db.close()
  rmSync(dataDir, { recursive: true, force: true })
})

describe('the definitions a model is shown', () => {
  it('describe the same required parameters as the validator enforces', () => {
    for (const def of toolkit.definitions()) {
      const required = (def.parameters as any).required as string[]
      for (const key of required) {
        // Omitting a parameter the JSON Schema calls required must fail Zod.
        const without = Object.fromEntries(required.filter((k) => k !== key).map((k) => [k, 'x']))
        expect(def.schema.safeParse(without).success, `${def.name} missing ${key}`).toBe(false)
      }
    }
  })

  it('offer no tool that cannot run yet', () => {
    const names = toolkit.definitions().map((d) => d.name)
    expect(names).not.toContain('screenshot')
    expect(names).toEqual(expect.arrayContaining([
      'read_file', 'write_file', 'replace_file', 'edit_file', 'edit_package_manifest',
      'list_files', 'search_code',
      'create_directory', 'run_command', 'run_tests', 'start_server',
      'stop_server', 'inspect_output', 'git_diff', 'git_commit',
    ]))
  })

  it('rejects an unknown tool', async () => {
    await expect(toolkit.run('rm_rf', {}, ctx)).rejects.toThrow(/no_such_tool/)
  })
})

describe('files', () => {
  it('writes, reads back and creates parents on the way', async () => {
    await toolkit.run('write_file', { path: 'src/deep/app.ts', content: 'export const x = 1\n' }, ctx)
    const read: any = await toolkit.run('read_file', { path: 'src/deep/app.ts' }, ctx)
    expect(read.content).toBe('export const x = 1\n')
  })

  it('edits on an exact, unique match', async () => {
    await toolkit.run('write_file', { path: 'a.ts', content: 'const a = 1\nconst b = 2\n' }, ctx)
    await toolkit.run('edit_file', { path: 'a.ts', old_string: 'const b = 2', new_string: 'const b = 3' }, ctx)
    expect(readFileSync(join(ctx.workspace.root, 'a.ts'), 'utf8')).toBe('const a = 1\nconst b = 3\n')
  })

  it('refuses an ambiguous edit rather than picking one', async () => {
    await toolkit.run('write_file', { path: 'a.ts', content: 'x\nx\n' }, ctx)
    await expect(toolkit.run('edit_file', { path: 'a.ts', old_string: 'x', new_string: 'y' }, ctx))
      .rejects.toThrow(/ambiguous_match/)
  })

  it('reports a missing match instead of writing nothing quietly', async () => {
    await toolkit.run('write_file', { path: 'a.ts', content: 'x\n' }, ctx)
    await expect(toolkit.run('edit_file', { path: 'a.ts', old_string: 'zzz', new_string: 'y' }, ctx))
      .rejects.toThrow(/no_match/)
  })

  /*
   * The protected-file policy is tested properly against the file service, in
   * reliability/__tests__/protectedFiles.test.ts. What is tested here is the
   * thing that file cannot test: that the tools still go *through* that
   * service. A handler that wrote the bytes itself would pass every test over
   * there and be exactly the hole the service exists to close.
   */
  it('cannot rewrite package.json through replace_file', async () => {
    const original = '{"name":"x","version":"1","scripts":{"dev":"vite"}}'
    await toolkit.run('write_file', { path: 'package.json', content: original }, ctx)

    await expect(toolkit.run('replace_file', {
      path: 'package.json', content: '{"dependencies":["react"]}', reason: 'adding react',
    }, ctx)).rejects.toThrow(/manifest_rejected/)

    expect(readFileSync(join(ctx.workspace.root, 'package.json'), 'utf8')).toBe(original)
  })

  it('cannot create an invalid package.json through write_file', async () => {
    await expect(toolkit.run('write_file', {
      path: 'package.json', content: '{"dependencies":["react","react-dom"]}',
    }, ctx)).rejects.toThrow(/invalid_manifest/)
  })

  it('changes package.json through edit_package_manifest, keeping the rest', async () => {
    await toolkit.run('write_file', {
      path: 'package.json', content: '{"name":"x","version":"1","scripts":{"dev":"vite"}}',
    }, ctx)

    const res: any = await toolkit.run('edit_package_manifest', {
      operations: [{ op: 'add_dependency', name: 'react', version: '^18.3.1' }],
    }, ctx)
    expect(res.applied).toBe(1)

    const after = JSON.parse(readFileSync(join(ctx.workspace.root, 'package.json'), 'utf8'))
    expect(after.dependencies.react).toBe('^18.3.1')
    expect(after.scripts.dev).toBe('vite')
    expect(after.name).toBe('x')
  })

  it('refuses an operation it does not have, rather than guessing', async () => {
    await toolkit.run('write_file', { path: 'package.json', content: '{"name":"x"}' }, ctx)
    await expect(toolkit.run('edit_package_manifest', {
      operations: [{ op: 'set_name', name: 'y' }],
    }, ctx)).rejects.toThrow(/bad_params/)
  })

  it('lists and searches, skipping node_modules', async () => {
    await toolkit.run('write_file', { path: 'src/one.ts', content: 'needle here\n' }, ctx)
    mkdirSync(join(ctx.workspace.root, 'node_modules', 'pkg'), { recursive: true })
    writeFileSync(join(ctx.workspace.root, 'node_modules', 'pkg', 'index.js'), 'needle here\n')

    const listed: any = await toolkit.run('list_files', { recursive: true }, ctx)
    expect(listed.entries.some((e: string) => e.startsWith('node_modules'))).toBe(false)

    const found: any = await toolkit.run('search_code', { query: 'needle' }, ctx)
    expect(found.matches).toHaveLength(1)
    expect(found.matches[0]).toMatchObject({ path: 'src/one.ts', line: 1 })
  })
})

describe('the jail still holds when reached through a tool', () => {
  it('refuses to read outside the workspace', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'fcb-out-'))
    writeFileSync(join(outside, 'loot.txt'), 'secret')
    try {
      await expect(toolkit.run('read_file', { path: join(outside, 'loot.txt') }, ctx))
        .rejects.toThrow(/sandbox_violation/)
      await expect(toolkit.run('read_file', { path: '../../../etc/passwd' }, ctx))
        .rejects.toThrow(/sandbox_violation/)
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('refuses to write a secrets file inside it', async () => {
    await expect(toolkit.run('write_file', { path: '.env', content: 'TOKEN=abc' }, ctx))
      .rejects.toThrow(/denylist/)
  })
})

describe('commands', () => {
  it('runs an auto-tier command without asking anyone', async () => {
    /*
     * The workspace is made a real repository first.
     *
     * This ran `git status` in a plain directory, which exits 128 — harmless
     * while a non-zero exit was returned like any other result, and a failure
     * from the moment one started throwing. The test is about the tier policy
     * letting a read-only command through unasked, so the command it uses
     * should be one that actually works; otherwise it asserts the policy and
     * an accident at the same time.
     */
    spawnSync('git', ['init', '-q'], { cwd: ctx.workspace.root, windowsHide: true })

    const res: any = await toolkit.run('run_command', { command: 'git', args: ['status'] }, ctx)
    expect(asked, 'a read-only command must not reach a human').toHaveLength(0)
    expect(res.exitCode).toBe(0)
  })

  it('refuses a never-tier command before it can run', async () => {
    await expect(toolkit.run('run_command', { command: 'bash', args: ['-c', 'echo hi'] }, ctx))
      .rejects.toThrow(/sandbox_violation/)
    await expect(toolkit.run('run_command', { command: 'git', args: ['push'] }, ctx))
      .rejects.toThrow(/sandbox_violation/)
    expect(asked, 'a never-tier action must not reach a human at all').toHaveLength(0)
  })

  it('waits for approval, then does not run when denied', async () => {
    const p = toolkit.run('run_command', { command: 'npm', args: ['install', 'left-pad'] }, ctx)
    await new Promise((r) => setTimeout(r, 25))
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ key: 'npm:install', action: 'npm install left-pad' })

    approvals.decide(asked[0]!.id, 'denied')
    await expect(p).rejects.toThrow(/approval_denied/)
  })

  it('refuses run_tests when the workspace declares no test script', async () => {
    await toolkit.run('write_file', { path: 'package.json', content: '{"name":"x","scripts":{}}' }, ctx)
    await expect(toolkit.run('run_tests', {}, ctx)).rejects.toThrow(/no_test_script/)
  })

  it('refuses start_server for a script that does not exist', async () => {
    await toolkit.run('write_file', { path: 'package.json', content: '{"name":"x","scripts":{"build":"true"}}' }, ctx)
    await expect(toolkit.run('start_server', { script: 'dev' }, ctx)).rejects.toThrow(/no_such_script/)
  })
})

describe('the environment a command sees', () => {
  it('carries PATH but not the daemon it was spawned from', () => {
    process.env.FCB_TEST_SECRET = 'do-not-leak'
    try {
      const env = runnerTesting.scrubbedEnv()
      expect(env.PATH).toBeTruthy()
      expect(env.FCB_TEST_SECRET).toBeUndefined()
      expect(Object.keys(env)).not.toContain('ANTHROPIC_API_KEY')
    } finally {
      delete process.env.FCB_TEST_SECRET
    }
  })

  it('still trusts the machine\'s certificate store, or nothing can be installed here', () => {
    // Stripping the environment also strips the reason npm can reach the
    // registry on a machine behind a TLS-intercepting antivirus. Neither of
    // these carries a credential; without them every install fails with
    // UNABLE_TO_VERIFY_LEAF_SIGNATURE, which does not look like a config fault.
    const [maj = 0, min = 0] = process.versions.node.split('.').map(Number)
    const supported = maj >= 24 || (maj === 23 && min >= 8) || (maj === 22 && min >= 15)
    const env = runnerTesting.scrubbedEnv()
    if (supported) expect(env.NODE_OPTIONS).toBe('--use-system-ca')
    else expect(env.NODE_OPTIONS).toBeUndefined()
  })
})

describe('the budget', () => {
  it('stops a phase that has spent it, before the tool acts', async () => {
    const tight = createToolkit({
      approvals, processes: createProcessManager(), limiter: createLimiter({ maxToolCallsPerPhase: 2 }), db,
    })
    await tight.run('write_file', { path: 'a.txt', content: '1' }, ctx)
    await tight.run('write_file', { path: 'b.txt', content: '2' }, ctx)
    await expect(tight.run('write_file', { path: 'c.txt', content: '3' }, ctx)).rejects.toThrow(/limit_reached/)
    expect(() => readFileSync(join(ctx.workspace.root, 'c.txt'))).toThrow()
  })

  it('charges a malformed call too, so looping on bad params is not free', async () => {
    const tight = createToolkit({
      approvals, processes: createProcessManager(), limiter: createLimiter({ maxToolCallsPerPhase: 1 }), db,
    })
    await expect(tight.run('read_file', {}, ctx)).rejects.toThrow(/bad_params/)
    await expect(tight.run('read_file', { path: 'a' }, ctx)).rejects.toThrow(/limit_reached/)
  })
})
