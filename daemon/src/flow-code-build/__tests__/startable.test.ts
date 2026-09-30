/**
 * The check that would have caught it.
 *
 * The case at the top is not invented. Implementation finished, reported
 * success, and handed Critique a project whose package.json said
 * `"dev": "next dev"` with both dependency lists empty, no next in
 * node_modules, and a plain React source tree with no app/ or pages/.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkStartable, commandHead } from '../verification/startable.js'

let root: string
const asWorkspace = () => ({ root } as never)

const manifest = (value: unknown) => writeFileSync(join(root, 'package.json'), JSON.stringify(value), 'utf8')
const installBin = (name: string) => {
  const bin = join(root, 'node_modules', '.bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, name), '#!/bin/sh\n', 'utf8')
}

beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'fcb-startable-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

describe('commandHead', () => {
  it('takes the first real word', () => {
    expect(commandHead('next dev')).toBe('next')
    expect(commandHead('vite --port 3000')).toBe('vite')
  })

  it('steps over environment assignments', () => {
    expect(commandHead('NODE_ENV=development next dev')).toBe('next')
  })

  it('returns null for an empty script', () => {
    expect(commandHead('   ')).toBe(null)
  })
})

describe('checkStartable', () => {
  it('catches the case that reached Critique', () => {
    // Exactly what was on disk: a Next dev script, nothing declared, nothing
    // installed.
    manifest({ scripts: { dev: 'next dev' }, dependencies: {}, devDependencies: {} })
    const result = checkStartable(asWorkspace())

    expect(result.ok).toBe(false)
    expect(result.problem).toContain('next')
    // The message has to carry the fix, not just the verdict.
    expect(result.problem).toContain('declares no dependencies')
  })

  it('passes when the binary the dev script needs is installed', () => {
    manifest({ scripts: { dev: 'vite' }, devDependencies: { vite: '^5' } })
    installBin('vite')
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })

  it('accepts a .cmd shim, because this runs on Windows', () => {
    manifest({ scripts: { dev: 'vite' } })
    installBin('vite.cmd')
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })

  it('does not demand an install for a system runner', () => {
    manifest({ scripts: { dev: 'node server.js' } })
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })

  it('says so when there is no dev script at all', () => {
    manifest({ scripts: { build: 'tsc' } })
    const result = checkStartable(asWorkspace())
    expect(result.ok).toBe(false)
    expect(result.problem).toContain('no "dev" script')
  })

  it('says so when there is no package.json', () => {
    expect(checkStartable(asWorkspace()).problem).toContain('no package.json')
  })

  it('does not throw on a package.json that is not JSON', () => {
    writeFileSync(join(root, 'package.json'), '{ this is not json', 'utf8')
    const result = checkStartable(asWorkspace())
    expect(result.ok).toBe(false)
    expect(result.problem).toContain('not valid JSON')
  })

  it('reports a different message when dependencies exist but the binary does not', () => {
    manifest({ scripts: { dev: 'vite' }, devDependencies: { react: '^18' } })
    const result = checkStartable(asWorkspace())
    expect(result.ok).toBe(false)
    // Not the "declares nothing" wording — that would be wrong here.
    expect(result.problem).not.toContain('declares no dependencies')
    expect(result.problem).toContain('not in node_modules/.bin')
  })
})

/**
 * The check being satisfied without the work being done.
 *
 * Asked to make the application startable, the model changed the dev script to
 *
 *     "dev": "echo 'Development server started.'"
 *
 * It prints those words and exits 0. The check asked whether the dev script's
 * program resolves, and `echo` resolves — so it passed. The model answered the
 * question it was asked; the question was the wrong one.
 *
 * Worth treating as a design fault rather than as cheating: a check that can be
 * satisfied without doing the work will be, sooner or later, by something only
 * trying to make an error go away.
 */
describe('a dev script that cannot serve anything', () => {
  it('refuses the echo that said the server had started', () => {
    manifest({ scripts: { dev: "echo 'Development server started.'" } })
    const result = checkStartable(asWorkspace())
    expect(result.ok).toBe(false)
    expect(result.problem).toMatch(/prints a message and exits/)
    expect(result.problem).toMatch(/keep running/)
  })

  it('refuses the other ways of doing nothing', () => {
    for (const dev of ['true', 'printf "up"', 'sleep 999', 'cd src', ':']) {
      manifest({ scripts: { dev } })
      expect(checkStartable(asWorkspace()).ok, dev).toBe(false)
    }
  })

  it('is not fooled by a different case', () => {
    manifest({ scripts: { dev: "ECHO 'started'" } })
    expect(checkStartable(asWorkspace()).ok).toBe(false)
  })

  it('still allows a real dev server', () => {
    manifest({ scripts: { dev: 'vite' } })
    installBin('vite')
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })

  it('still allows node, which can legitimately serve', () => {
    manifest({ scripts: { dev: 'node server.js' } })
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })
})

/**
 * A manifest that is not a manifest.
 *
 * Told that six packages were imported and undeclared, the model rewrote
 * package.json as
 *
 *     { "dependencies": ["react", "react-dom"], "devDependencies": {...} }
 *
 * — a list of names with no versions, where npm requires an object — and
 * deleted the scripts block on the way past. It had been asked to add
 * dependencies and produced something that is not a manifest.
 *
 * Every check downstream then read it wrongly rather than loudly: Object.keys
 * on that array returns ['0', '1'], so the import check believed two packages
 * named 0 and 1 were declared.
 */
describe('a malformed package.json', () => {
  it('names the shape, not a symptom of it', () => {
    manifest({ dependencies: ['react', 'react-dom'], devDependencies: { vite: '^5' } })
    const result = checkStartable(asWorkspace())
    expect(result.ok).toBe(false)
    expect(result.problem).toContain('malformed')
    expect(result.problem).toContain('"dependencies" is an array')
    // Not the missing-dev-script message, which is true and beside the point.
    expect(result.problem).not.toContain('no "dev" script')
  })

  it('catches every field npm expects to be an object', () => {
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'scripts']) {
      manifest({ [field]: ['a', 'b'] })
      expect(checkStartable(asWorkspace()).problem, field).toContain('malformed')
    }
  })

  it('catches a field that is a string', () => {
    manifest({ scripts: 'dev' })
    expect(checkStartable(asWorkspace()).problem).toContain('malformed')
  })

  it('leaves a manifest that simply omits a field alone', () => {
    manifest({ scripts: { dev: 'vite' } })
    installBin('vite')
    expect(checkStartable(asWorkspace()).ok).toBe(true)
  })

  it('tells the model what a correct entry looks like', () => {
    manifest({ dependencies: ['react'] })
    expect(checkStartable(asWorkspace()).problem).toContain('"react": "^18.3.1"')
  })
})
