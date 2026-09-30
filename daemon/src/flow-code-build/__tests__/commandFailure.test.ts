/**
 * A command that failed must not come back looking like one that worked.
 *
 * `run_command` returned its result whatever the exit code was. The result
 * carries `exitCode`, so the information was technically there — and a 7B model
 * reading a JSON blob does not weigh it. So it read a failed install as a
 * finished one and said so:
 *
 *     "The webpack-dev-server has been installed successfully."
 *     "I have installed the necessary dependencies."
 *
 * Neither had happened. `npm install -D webpack-cli` exited in 754ms, four
 * times over, installing nothing — while the install that genuinely worked took
 * 10,495ms. Every one was recorded as a success, and the terminal showed a tidy
 * row of ticks while the model built its next three steps on a workspace it had
 * been told the wrong shape of.
 */

import Database from 'better-sqlite3'
import { migrateFlowCodeBuild as __migrate } from '../db.js'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createToolkit } from '../execution/tools.js'
import { createLimiter } from '../execution/limits.js'

let dir: string

/** Approves everything; the tier policy is not what is under test here. */
const approvals = { request: async () => ({ allowed: true, status: 'allowed_once' }) } as never
const processes = { start: async () => ({}) } as never

const toolkit = () => createToolkit({ approvals, processes, limiter: createLimiter(), commandTimeoutMs: 20_000 , db: testDb() })

const ctx = () => ({
  runId: 'r1',
  projectId: 'p1',
  phase: 'implementation',
  workspace: { slug: 'w', root: dir, resolve: (p: string) => join(dir, p) },
} as never)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fcb-cmdfail-'))
  // A package.json, because the tier policy reads the workspace's scripts.
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: {} }), 'utf8')
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

function testDb() { const d = new Database(':memory:'); __migrate(d); return d }

describe('run_command', () => {
  it('throws when the command exits non-zero, rather than returning quietly', async () => {
    const script = join(dir, 'fail.mjs')
    writeFileSync(script, `
      console.error('npm ERR! code ERESOLVE')
      console.error('npm ERR! could not resolve dependency')
      process.exit(1)
    `, 'utf8')

    await expect(
      toolkit().run('run_command', { command: 'node', args: [script] }, ctx()),
    ).rejects.toThrow(/command_failed/)
  }, 30_000)

  it('carries what the command said, which is the part worth reading', async () => {
    const script = join(dir, 'fail.mjs')
    writeFileSync(script, `
      console.error('npm ERR! code ERESOLVE')
      process.exit(1)
    `, 'utf8')

    await expect(
      toolkit().run('run_command', { command: 'node', args: [script] }, ctx()),
    ).rejects.toThrow(/ERESOLVE/)
  }, 30_000)

  it('names the exit code', async () => {
    const script = join(dir, 'fail.mjs')
    writeFileSync(script, 'process.exit(3)', 'utf8')
    await expect(
      toolkit().run('run_command', { command: 'node', args: [script] }, ctx()),
    ).rejects.toThrow(/exited 3/)
  }, 30_000)

  it('says so when a failing command printed nothing at all', async () => {
    const script = join(dir, 'silent.mjs')
    writeFileSync(script, 'process.exit(1)', 'utf8')
    await expect(
      toolkit().run('run_command', { command: 'node', args: [script] }, ctx()),
    ).rejects.toThrow(/printed nothing/)
  }, 30_000)

  it('still returns normally when the command succeeds', async () => {
    const script = join(dir, 'ok.mjs')
    writeFileSync(script, "console.log('added 1 package'); process.exit(0)", 'utf8')
    const result = await toolkit().run('run_command', { command: 'node', args: [script] }, ctx()) as {
      exitCode: number; stdout: string
    }
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('added 1 package')
  }, 30_000)
})

/**
 * A question a person cannot usefully answer.
 *
 * An approval card appeared on 2026-09-30 reading
 *
 *     install --save-dev vite
 *     not a recognised build command
 *
 * because the model emitted `{command: "install", args: [...]}` and lost the
 * `npm`. Asking anyway teaches people to stop reading the card: they either
 * approve something nonsensical or refuse something they did not understand.
 *
 * The first attempt at this checked whether the program existed and was wrong
 * — Git for Windows ships GNU coreutils, so `install` is a real program that
 * copies files, and the call ran and exited 1. This test failed and said so,
 * which is the only reason the rule is the right one.
 */
describe('a package-manager subcommand used as a program', () => {
  it('fails before anyone is asked to approve it', async () => {
    let asked = 0
    const counting = { request: async () => { asked++; return { allowed: true, status: 'allowed_once' } } } as never
    const kit = createToolkit({ approvals: counting, processes: {} as never, limiter: createLimiter(), db: testDb() })

    await expect(
      kit.run('run_command', { command: 'install', args: ['--save-dev', 'vite'] }, ctx()),
    ).rejects.toThrow(/unknown_command/)
    expect(asked).toBe(0)
  }, 20_000)

  it('names what was meant, not just what was wrong', async () => {
    const kit = createToolkit({
      approvals: { request: async () => ({ allowed: true, status: 'allowed_once' }) } as never,
      processes: {} as never,
      limiter: createLimiter(),
      db: testDb(),
    })
    await expect(
      kit.run('run_command', { command: 'install', args: ['vite'] }, ctx()),
    ).rejects.toThrow(/you meant `npm install vite`/)
  }, 20_000)

  it('still runs a program that does exist', async () => {
    const kit = createToolkit({
      approvals: { request: async () => ({ allowed: true, status: 'allowed_once' }) } as never,
      processes: {} as never,
      limiter: createLimiter(),
      db: testDb(),
    })
    const out = await kit.run('run_command', { command: 'node', args: ['-e', 'console.log(1)'] }, ctx()) as { exitCode: number }
    expect(out.exitCode).toBe(0)
  }, 30_000)
})
