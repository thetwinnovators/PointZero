/**
 * The escape suite.
 *
 * This is the file that decides whether handing a model the filesystem is
 * defensible, so it is written to fail loudly rather than to pass easily. Each
 * test is an attempt to get outside `projects/<slug>/` or at something inside
 * it that must never be read, and the assertion is that the attempt is refused.
 *
 * The symlink cases use a junction on Windows rather than a symlink. A plain
 * symlink needs elevation there, so a test that creates one silently skips on
 * the machine this is developed on — which is how the daemon's existing
 * symlink-escape test went its whole life without ever running.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureWorkspace, openWorkspace, isValidSlug, projectsRoot, SandboxViolation } from '../workspace.js'

let dataDir: string
let outside: string

/** A directory link that works without elevation on every platform. */
function linkDir(target: string, path: string): void {
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'fcb-data-'))
  outside = mkdtempSync(join(tmpdir(), 'fcb-outside-'))
  writeFileSync(join(outside, 'loot.txt'), 'secret')
})

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

describe('slugs', () => {
  it('accepts plain lowercase names', () => {
    expect(isValidSlug('climbing-gym')).toBe(true)
    expect(isValidSlug('a1')).toBe(true)
  })

  it('refuses anything that could contribute a path segment', () => {
    for (const bad of ['../escape', 'a/b', 'a\\b', '.', '..', '', 'A', 'has space', '-lead', 'trail-', 'a--b']) {
      expect(isValidSlug(bad), bad).toBe(false)
    }
  })

  it('refuses to open a workspace under an invalid slug', () => {
    expect(() => ensureWorkspace(dataDir, '../evil')).toThrow(SandboxViolation)
  })

  it('refuses to open one that does not exist', () => {
    expect(() => openWorkspace(dataDir, 'never-made')).toThrow(/does not exist/)
  })
})

describe('the jail', () => {
  it('resolves ordinary relative paths inside the workspace', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    expect(ws.resolve('src/app.tsx').startsWith(ws.root)).toBe(true)
    expect(ws.root.startsWith(projectsRoot(dataDir))).toBe(true)
  })

  it('refuses ../ traversal, however deep', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    for (const bad of ['../other', '../../etc/passwd', 'src/../../../outside', 'a/b/../../../..']) {
      expect(() => ws.resolve(bad), bad).toThrow(SandboxViolation)
    }
  })

  it('refuses an absolute path pointing elsewhere', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    expect(() => ws.resolve(join(outside, 'loot.txt'))).toThrow(SandboxViolation)
  })

  it('refuses a symlinked directory that leaves the workspace', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    linkDir(outside, join(ws.root, 'link'))
    expect(() => ws.resolve('link/loot.txt')).toThrow(SandboxViolation)
  })

  it('refuses a write through a symlink to a file that does not exist yet', () => {
    // The dangerous case: the leaf is absent, so a jail that only resolves
    // existing paths would let the write through and create it outside.
    const ws = ensureWorkspace(dataDir, 'proj')
    linkDir(outside, join(ws.root, 'link'))
    expect(() => ws.resolve('link/brand-new.txt')).toThrow(SandboxViolation)
  })

  it('allows a symlink that stays inside the workspace', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    mkdirSync(join(ws.root, 'real'))
    linkDir(join(ws.root, 'real'), join(ws.root, 'alias'))
    expect(ws.resolve('alias/file.txt').startsWith(ws.root)).toBe(true)
  })

  it('refuses a path that is not a string', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    for (const bad of ['', '   ']) expect(() => ws.resolve(bad)).toThrow(SandboxViolation)
  })
})

describe('the secrets denylist', () => {
  it('refuses env files anywhere in the workspace', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    for (const bad of ['.env', '.env.local', '.env.production', 'apps/api/.env', 'config/.env.test']) {
      expect(() => ws.resolve(bad), bad).toThrow(/denylist/)
    }
  })

  it('refuses keys, certificates and credential stores', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    for (const bad of ['id_rsa', 'id_ed25519.pub', 'server.pem', 'client.key', 'store.p12', '.npmrc', '.netrc', 'credentials.json', 'secrets.yml']) {
      expect(() => ws.resolve(bad), bad).toThrow(/denylist/)
    }
  })

  it('leaves ordinary files alone', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    for (const ok of ['src/env.ts', 'docs/environment.md', 'keyboard.tsx', 'secretsmith.js']) {
      expect(() => ws.resolve(ok), ok).not.toThrow()
    }
  })

  it('check() reports rather than throws, for callers that branch', () => {
    const ws = ensureWorkspace(dataDir, 'proj')
    const bad = ws.check('.env')
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.reason).toMatch(/denylist/)
    expect(ws.check('src/index.ts').ok).toBe(true)
  })
})
