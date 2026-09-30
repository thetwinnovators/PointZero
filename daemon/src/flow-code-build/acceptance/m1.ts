/**
 * M1 acceptance, run for real:
 *
 *   npx tsx src/flow-code-build/acceptance/m1.ts
 *
 * "All escape tests fail safely; an agent can create a Vite app in a workspace,
 * run it, read an error, fix it, and pass its tests; approvals pause and resume
 * correctly." The escape tests are unit tests (execution/__tests__); the rest
 * cannot be, because it installs from the network and starts a real dev server.
 * So it lives here, outside the suite, and is run by hand.
 *
 * Everything below goes through `toolkit.run(...)` and nothing else — no direct
 * filesystem access, no direct spawn — so it exercises the path a model would,
 * including the parts that are supposed to stop it.
 */

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../db.js'
import { createApprovalService, type ApprovalRecord } from '../execution/approvals.js'
import { createProcessManager } from '../execution/processManager.js'
import { createLimiter } from '../execution/limits.js'
import { createToolkit } from '../execution/tools.js'
import { ensureWorkspace } from '../execution/workspace.js'

const step = (n: string): void => console.log(`\n── ${n} ${'─'.repeat(Math.max(0, 56 - n.length))}`)
const ok = (m: string): void => console.log(`  PASS  ${m}`)

let failures = 0
const fail = (m: string): void => { failures++; console.log(`  FAIL  ${m}`) }

async function main(): Promise<void> {
  const dataDir = mkdtempSync(join(tmpdir(), 'fcb-accept-'))
  const db = new Database(':memory:')
  migrateFlowCodeBuild(db)

  const askedFor: string[] = []
  const approvals = createApprovalService({
    db,
    onRequested: (r: ApprovalRecord) => {
      askedFor.push(r.action)
      console.log(`  PAUSED   approval requested: ${r.action}`)
      console.log(`           reason: ${r.reason}`)
      // Answered on a delay on purpose: a toolkit that did not truly suspend
      // would already have run the command by the time this fires.
      setTimeout(() => {
        console.log('  RESUMED  allowed for project')
        approvals.decide(r.id, 'allowed_project')
      }, 300)
    },
  })

  const processes = createProcessManager()
  const toolkit = createToolkit({ approvals, processes, limiter: createLimiter(), commandTimeoutMs: 300_000, db })
  const ctx = {
    runId: 'accept-1',
    projectId: 'accept',
    phase: 'implement',
    workspace: ensureWorkspace(dataDir, 'vite-smoke'),
  }
  const run = (tool: string, params: unknown): Promise<any> => toolkit.run(tool, params, ctx) as Promise<any>

  try {
    step('1. scaffold a Vite app')
    await run('write_file', {
      path: 'package.json',
      content: JSON.stringify({
        name: 'vite-smoke', private: true, type: 'module', version: '0.0.0',
        scripts: { dev: 'vite', build: 'vite build', test: 'vitest run' },
        devDependencies: { vite: '^5.4.0', vitest: '^2.1.0' },
      }, null, 2),
    })
    await run('write_file', {
      path: 'index.html',
      content: '<!doctype html><html><body><div id="app"></div>'
        + '<script type="module" src="/src/main.js"></script></body></html>',
    })
    await run('write_file', {
      path: 'src/main.js',
      content: "import { total } from './cart.js'\n"
        + "document.getElementById('app').textContent = String(total([{ price: 2, qty: 3 }]))\n",
    })
    // The deliberate bug: adds the price and ignores the quantity.
    await run('write_file', {
      path: 'src/cart.js',
      content: 'export function total(lines) {\n  return lines.reduce((sum, l) => sum + l.price, 0)\n}\n',
    })
    await run('write_file', {
      path: 'src/cart.test.js',
      content: "import { describe, it, expect } from 'vitest'\nimport { total } from './cart.js'\n\n"
        + "describe('total', () => {\n  it('multiplies price by quantity', () => {\n"
        + '    expect(total([{ price: 2, qty: 3 }])).toBe(6)\n  })\n})\n',
    })
    const listed = await run('list_files', { recursive: true })
    ok(`wrote ${listed.entries.filter((e: string) => !e.endsWith('/')).length} files`)

    step('2. install dependencies — must pause for approval')
    const install = await run('run_command', { command: 'npm', args: ['install', '--no-audit', '--no-fund'] })
    if (askedFor.length !== 1) fail(`expected exactly one approval, got ${askedFor.length}`)
    else ok(`approval paused and resumed: ${askedFor[0]}`)
    if (install.exitCode !== 0) fail(`npm install exited ${install.exitCode}\n${String(install.stderr).slice(0, 600)}`)
    else ok('npm install succeeded')

    step('3. run the tests — expected to fail')
    const first = await run('run_tests', {})
    const firstOut = `${first.stdout}\n${first.stderr}`
    if (first.exitCode === 0) fail('the tests passed while the code was wrong')
    else ok(`tests failed as expected (exit ${first.exitCode})`)
    if (!/expected 2 to be 6|AssertionError/i.test(firstOut)) {
      fail(`the failure was not legible in the tool result:\n${firstOut.slice(0, 600)}`)
    } else ok('the failure is legible in the tool result')

    step('4. fix it through edit_file')
    await run('edit_file', { path: 'src/cart.js', old_string: 'sum + l.price', new_string: 'sum + l.price * l.qty' })
    ok('edited src/cart.js')

    step('5. run the tests again — expected to pass')
    const second = await run('run_tests', {})
    if (second.exitCode !== 0) fail(`still failing:\n${String(second.stdout + second.stderr).slice(0, 600)}`)
    else ok('tests pass')

    step('6. start the dev server and read its output')
    const server = await run('start_server', { script: 'dev' })
    if (!server.url) {
      const why = await run('inspect_output', { id: server.id, lines: 20 })
      fail(`the server started but announced no URL. What it printed:\n${why.lines.map((l: string) => `           ${l}`).join('\n')}`)
    } else ok(`dev server on ${server.url} (pid ${server.pid})`)
    const tail = await run('inspect_output', { id: server.id, lines: 5 })
    ok(`inspect_output returned ${tail.lines.length} lines, status ${tail.status}`)

    step('7. stop it')
    const stopped = await run('stop_server', { id: server.id })
    if (!stopped.stopped) fail('stop_server reported nothing stopped')
    else ok('dev server stopped')
    const after = await run('inspect_output', { id: server.id })
    if (after.status !== 'stopped') fail(`expected status 'stopped', got '${after.status}'`)
    else ok('its logs are still readable after it stopped')
  } catch (err) {
    fail(`threw: ${err instanceof Error ? err.message : String(err)}`)
    console.error(err)
  } finally {
    await processes.stopAll()
    db.close()
    // npm can still hold a handle on Windows for a moment; a workspace left in
    // the OS temp directory is not worth failing the run over.
    try { rmSync(dataDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }

  console.log(`\n${failures === 0 ? 'M1 ACCEPTANCE: PASSED' : `M1 ACCEPTANCE: FAILED (${failures})`}`)
  process.exitCode = failures === 0 ? 0 : 1
}

void main()
