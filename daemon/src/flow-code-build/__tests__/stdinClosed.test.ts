/**
 * A command that asks a question must not be able to hang the build.
 *
 * webpack-cli did. It printed
 *
 *     CLI for webpack must be installed.
 *     Do you want to install 'webpack-cli' (yes/no):
 *
 * and then waited on an stdin that Node had helpfully given it as a pipe —
 * one nobody would ever write to and nobody would ever close. The dev server
 * sat there until the ready timeout and was reported as "started but announced
 * no URL", which is a hang wearing the costume of a mystery.
 *
 * The test is the behaviour, not the option: a child that reads stdin should
 * reach EOF and finish, quickly.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runCommand } from '../execution/commandRunner.js'

let dir: string

beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'fcb-stdin-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('a child process that reads stdin', () => {
  it('gets EOF instead of waiting for ever', async () => {
    // Reads all of stdin, then reports what it got. With a dangling pipe this
    // never resolves; with stdin closed it finishes at once.
    const script = join(dir, 'ask.mjs')
    writeFileSync(script, `
      let data = ''
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', (c) => { data += c })
      process.stdin.on('end', () => { console.log('EOF:' + JSON.stringify(data)); process.exit(0) })
    `, 'utf8')

    const started = Date.now()
    const result = await runCommand({
      command: 'node',
      args: [script],
      cwd: dir,
      timeoutMs: 15_000,
    })
    const elapsed = Date.now() - started

    expect(result.stdout).toContain('EOF:""')
    expect(result.exitCode).toBe(0)
    // Comfortably under the timeout: the point is that it did not wait.
    expect(elapsed).toBeLessThan(10_000)
  }, 30_000)

  it('does not report a timeout for a command that only wanted an answer', async () => {
    const script = join(dir, 'prompt.mjs')
    writeFileSync(script, `
      process.stdout.write('Do you want to install it? (yes/no): ')
      process.stdin.setEncoding('utf8')
      process.stdin.on('data', () => process.exit(0))
      process.stdin.on('end', () => { console.log('\\nno answer, stopping'); process.exit(1) })
    `, 'utf8')

    const result = await runCommand({
      command: 'node',
      args: [script],
      cwd: dir,
      timeoutMs: 15_000,
    })

    // It gave up and said why, which is what the build gets to read.
    expect(result.stdout).toContain('no answer, stopping')
    expect(result.timedOut).toBeFalsy()
  }, 30_000)
})
