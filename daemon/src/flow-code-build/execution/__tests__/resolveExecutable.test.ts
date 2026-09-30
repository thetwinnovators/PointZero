/**
 * Running a command without a shell, on a platform where that is awkward.
 *
 * The property being defended is narrow and easy to lose: no code path may end
 * up passing `shell: true`. On Windows that is not free — npm is a `.cmd`, and
 * Node will not exec one without a shell — so the resolver has to find the
 * JavaScript behind the wrapper. If it ever silently gave up and returned the
 * `.cmd`, spawn would fail with EINVAL and the tempting fix would be the wrong
 * one, so it refuses loudly instead.
 */
import { describe, it, expect } from 'vitest'
import { resolveExecutable, UnrunnableCommand, __testing } from '../resolveExecutable.js'

const onWindows = process.platform === 'win32'

describe('resolving a command', () => {
  it('passes a command straight through off Windows', () => {
    if (onWindows) return
    expect(resolveExecutable('npm')).toEqual({ file: 'npm', prefixArgs: [] })
  })

  it.runIf(onWindows)('turns npm into node plus its cli script', () => {
    const r = resolveExecutable('npm')
    expect(r.file).toBe(process.execPath)
    expect(r.prefixArgs).toHaveLength(1)
    expect(r.prefixArgs[0]).toMatch(/npm-cli\.js$/)
  })

  it.runIf(onWindows)('uses a real executable directly, with no node in front', () => {
    // git ships as git.exe, so it needs none of the shim handling.
    const r = resolveExecutable('git')
    expect(r.prefixArgs).toEqual([])
    expect(r.file.toLowerCase()).toMatch(/git(\.exe)?$/)
  })

  it('leaves an unknown command for spawn to report', () => {
    const r = resolveExecutable('definitely-not-a-real-command-xyz')
    expect(r).toEqual({ file: 'definitely-not-a-real-command-xyz', prefixArgs: [] })
  })

  it('knows where the Node-based CLIs keep their entry points', () => {
    expect(Object.keys(__testing.JS_ENTRIES).sort()).toEqual(['npm', 'npx', 'pnpm', 'yarn'])
  })

  it('exports a distinct error type, so a refusal is not mistaken for ENOENT', () => {
    const e = new UnrunnableCommand('thing', 'because')
    expect(e.message).toMatch(/unrunnable_command: thing/)
    expect(e).toBeInstanceOf(Error)
  })
})
