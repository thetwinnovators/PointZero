/**
 * The files a careless rewrite would cost more than the file.
 *
 * Every case here is one that happened. A model told that six packages were
 * imported and undeclared rewrote package.json as `{"dependencies": ["react",
 * "react-dom"]}` — a list where npm requires an object — and took the name, the
 * version and the whole scripts block with it. The project could not start two
 * phases later, and nothing connected that to the edit.
 *
 * What is being proved is narrow and worth stating plainly: the damage is
 * refused *before* anything is written, and a refusal leaves the file exactly
 * as it was. A check that reported the problem afterwards would be a log entry,
 * not a protection, so every test here asserts the disk as well as the throw.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createFileService, type WorkspaceFileService } from '../fileService.js'
import { protectionFor, assessReplacement } from '../protectedFiles.js'
import { tempWorkspace, type TempWorkspace } from './fixtures.js'

let ws: TempWorkspace
let db: Database.Database
let files: WorkspaceFileService
const ctx = { runId: 'run-1', phase: 'implementation', toolCallId: 'call-1' }

beforeEach(() => {
  ws = tempWorkspace('fcb-protected-')
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  files = createFileService(db, ws.asWorkspace())
})
afterEach(() => { db.close(); ws.cleanup() })

const read = (rel: string) => readFileSync(join(ws.root, rel), 'utf8')

/** Correct, and the starting point for every attempt made on it below. */
const GOOD_MANIFEST = `${JSON.stringify({
  name: 'gym-bookings',
  version: '0.0.0',
  private: true,
  scripts: { dev: 'vite', build: 'vite build', test: 'vitest run' },
  dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1' },
  devDependencies: { vite: '^5.4.2' },
}, null, 2)}\n`

// ── Corruption ─────────────────────────────────────────────────────────────

describe('package.json cannot be made invalid', () => {
  it('refuses something that is not JSON, at creation', () => {
    expect(() => files.create('package.json', '{ name: gym, }', ctx)).toThrow(/invalid_manifest/)
    expect(existsSync(join(ws.root, 'package.json'))).toBe(false)
  })

  it('refuses dependencies written as a list of names — the incident itself', () => {
    ws.file('package.json', GOOD_MANIFEST)
    expect(() => files.replace('package.json', '{"dependencies":["react","react-dom"]}', {
      ...ctx, reason: 'adding the dependencies that were missing',
    })).toThrow(/manifest_rejected/)
    expect(read('package.json')).toBe(GOOD_MANIFEST)
  })

  it('refuses a version that is a number, even inside a well-formed object', () => {
    expect(() => files.create('package.json', '{"name":"x","dependencies":{"react":18}}', ctx))
      .toThrow(/version for "react"/)
  })

  it('refuses an empty version range', () => {
    expect(() => files.create('package.json', '{"name":"x","dependencies":{"react":"  "}}', ctx))
      .toThrow(/empty version range/)
  })

  it('refuses a scripts block that is a list', () => {
    expect(() => files.create('package.json', '{"name":"x","scripts":["dev"]}', ctx))
      .toThrow(/"scripts" is an array/)
  })

  it('refuses a patch that would leave it unparseable', () => {
    ws.file('package.json', GOOD_MANIFEST)
    // Doubling one comma is the kind of edit that looks surgical and is not.
    expect(() => files.patch('package.json', '"private": true,', '"private": true,,', ctx))
      .toThrow(/invalid_manifest/)
    expect(read('package.json')).toBe(GOOD_MANIFEST)
  })

  it('allows a patch that keeps it valid', () => {
    ws.file('package.json', GOOD_MANIFEST)
    files.patch('package.json', '"version": "0.0.0"', '"version": "0.1.0"', ctx)
    expect(JSON.parse(read('package.json')).version).toBe('0.1.0')
  })
})

// ── Silent loss ────────────────────────────────────────────────────────────

describe('package.json cannot silently lose what it has', () => {
  it('refuses a rewrite that drops the scripts', () => {
    ws.file('package.json', GOOD_MANIFEST)
    expect(() => files.replace('package.json', '{"name":"gym-bookings","version":"0.0.0"}', {
      ...ctx, reason: 'tidying',
    })).toThrow(/removes scripts that are already there: dev/)
    expect(read('package.json')).toBe(GOOD_MANIFEST)
  })

  it('says what would be lost and what to use instead, not merely that it refused', () => {
    ws.file('package.json', GOOD_MANIFEST)
    let said = ''
    try {
      files.replace('package.json', '{"dependencies":{"react":"^18.3.1"}}', { ...ctx, reason: 'r' })
    } catch (e) { said = (e as Error).message }

    expect(said, 'the replacement was not refused at all').not.toBe('')
    expect(said).toContain('name, version, scripts')
    expect(said).toContain('edit_package_manifest')
    expect(said).toContain('No file was changed')
  })

  it('allows a whole-document rewrite that keeps everything it should', () => {
    ws.file('package.json', GOOD_MANIFEST)
    const kept = JSON.parse(GOOD_MANIFEST)
    kept.dependencies['styled-components'] = '^6.1.0'

    files.replace('package.json', `${JSON.stringify(kept, null, 2)}\n`, {
      ...ctx, reason: 'adding styled-components',
    })
    const after = JSON.parse(read('package.json'))
    expect(after.dependencies['styled-components']).toBe('^6.1.0')
    expect(after.scripts.dev).toBe('vite')
  })

  it('needs a reason before it can be deleted', () => {
    ws.file('package.json', GOOD_MANIFEST)
    expect(() => files.remove('package.json', ctx)).toThrow(/reason_required/)
    expect(existsSync(join(ws.root, 'package.json'))).toBe(true)
  })
})

// ── The way that works ─────────────────────────────────────────────────────

describe('editing the manifest one field at a time', () => {
  beforeEach(() => { ws.file('package.json', GOOD_MANIFEST) })

  it('adds a dependency and touches nothing else', () => {
    files.editManifest([{ op: 'add_dependency', name: 'zustand', version: '^4.5.0' }], ctx)
    const m = JSON.parse(read('package.json'))
    expect(m.dependencies.zustand).toBe('^4.5.0')
    expect(m.dependencies.react).toBe('^18.3.1')
    expect(m.scripts).toEqual({ dev: 'vite', build: 'vite build', test: 'vitest run' })
    expect(m.name).toBe('gym-bookings')
    expect(m.private).toBe(true)
  })

  it('puts a dev dependency in devDependencies', () => {
    files.editManifest([{ op: 'add_dependency', name: 'vitest', version: '^2.0.0', dev: true }], ctx)
    const m = JSON.parse(read('package.json'))
    expect(m.devDependencies.vitest).toBe('^2.0.0')
    expect(m.dependencies?.vitest).toBeUndefined()
  })

  it('leaves a package where it already lives rather than moving it in passing', () => {
    // vite is a devDependency. Asking for it as a production one is far more
    // likely to be carelessness than a decision to move it.
    files.editManifest([{ op: 'add_dependency', name: 'vite', version: '^5.4.9' }], ctx)
    const m = JSON.parse(read('package.json'))
    expect(m.devDependencies.vite).toBe('^5.4.9')
    expect(m.dependencies.vite).toBeUndefined()
  })

  it('removes a script, which a whole-file rewrite is not allowed to do', () => {
    files.editManifest([{ op: 'remove_script', name: 'test' }], ctx)
    const m = JSON.parse(read('package.json'))
    expect(m.scripts.test).toBeUndefined()
    expect(m.scripts.dev).toBe('vite')
  })

  it('sets a script', () => {
    files.editManifest([{ op: 'set_script', name: 'dev', command: 'vite --port 5180' }], ctx)
    expect(JSON.parse(read('package.json')).scripts.dev).toBe('vite --port 5180')
  })

  it('removes a dependency from wherever it is', () => {
    files.editManifest([{ op: 'remove_dependency', name: 'vite' }], ctx)
    expect(JSON.parse(read('package.json')).devDependencies.vite).toBeUndefined()
  })

  it('applies several operations as one change', () => {
    files.editManifest([
      { op: 'add_dependency', name: 'styled-components', version: '^6.1.0' },
      { op: 'add_dependency', name: '@vitejs/plugin-react-swc', version: '^3.7.0', dev: true },
      { op: 'set_script', name: 'lint', command: 'eslint .' },
    ], ctx)
    const m = JSON.parse(read('package.json'))
    expect(m.dependencies['styled-components']).toBe('^6.1.0')
    expect(m.devDependencies['@vitejs/plugin-react-swc']).toBe('^3.7.0')
    expect(m.scripts.lint).toBe('eslint .')
    expect(files.history('run-1')).toHaveLength(1)
  })

  it('refuses operations that would leave the manifest invalid', () => {
    expect(() => files.editManifest(
      [{ op: 'add_dependency', name: 'react', version: '' }], ctx,
    )).toThrow(/invalid_manifest/)
    expect(read('package.json')).toBe(GOOD_MANIFEST)
  })

  it('is recorded and reversible like any other change', () => {
    const m = files.editManifest([{ op: 'add_dependency', name: 'zustand', version: '^4.5.0' }], ctx)
    expect(m.relPath).toBe('package.json')
    expect(m.preHash).toMatch(/^[0-9a-f]{64}$/)
    files.rollbackMutation(m.id)
    expect(read('package.json')).toBe(GOOD_MANIFEST)
  })

  it('says so rather than recording a change that changed nothing', () => {
    expect(() => files.editManifest(
      [{ op: 'add_dependency', name: 'react', version: '^18.3.1' }], ctx,
    )).toThrow(/no_change/)
  })

  it('will not edit a manifest that is already broken, it reports it', () => {
    ws.file('package.json', '{ this is not json')
    expect(() => files.editManifest(
      [{ op: 'add_dependency', name: 'react', version: '^18.3.1' }], ctx,
    )).toThrow(/invalid_manifest/)
  })
})

// ── Build configuration ────────────────────────────────────────────────────

describe('build configuration is not rewritten away', () => {
  const VITE_CONFIG = [
    "import { defineConfig } from 'vite'",
    "import react from '@vitejs/plugin-react-swc'",
    '',
    'export default defineConfig({',
    '  plugins: [react()],',
    "  server: { port: 5173, host: 'localhost' },",
    "  resolve: { alias: { '@': '/src' } },",
    "  build: { outDir: 'dist', sourcemap: true, target: 'es2020' },",
    '})',
    '',
  ].join('\n')

  it('refuses a replacement that throws most of the file away', () => {
    ws.file('vite.config.ts', VITE_CONFIG)
    expect(() => files.replace('vite.config.ts', 'export default {}\n', {
      ...ctx, reason: 'simplifying the config',
    })).toThrow(/protected_file/)
    expect(read('vite.config.ts')).toBe(VITE_CONFIG)
  })

  it('names what would be lost, in numbers', () => {
    ws.file('vite.config.ts', VITE_CONFIG)
    let said = ''
    try {
      files.replace('vite.config.ts', 'export default {}\n', { ...ctx, reason: 'r' })
    } catch (e) { said = (e as Error).message }
    expect(said).toMatch(/would discard about \d+% of the file/)
    expect(said).toContain('build configuration decides whether the project builds at all')
  })

  it('allows a change that keeps the substance', () => {
    ws.file('vite.config.ts', VITE_CONFIG)
    files.replace('vite.config.ts', VITE_CONFIG.replace('port: 5173', 'port: 5180'), {
      ...ctx, reason: 'changing the port',
    })
    expect(read('vite.config.ts')).toContain('5180')
  })

  it('lets the file be created in the first place', () => {
    expect(() => files.create('vite.config.ts', VITE_CONFIG, ctx)).not.toThrow()
  })

  it('leaves ordinary files alone — the registry is short on purpose', () => {
    ws.file('src/App.tsx', VITE_CONFIG)
    expect(() => files.replace('src/App.tsx', 'export default () => null\n', {
      ...ctx, reason: 'rewriting the component',
    })).not.toThrow()
  })
})

// ── The registry and the measure ───────────────────────────────────────────

describe('the protection registry', () => {
  it('knows package.json is structured and a lockfile is not', () => {
    expect(protectionFor('package.json')?.level).toBe('structured')
    expect(protectionFor('package-lock.json')?.level).toBe('sensitive')
    expect(protectionFor('pnpm-lock.yaml')?.level).toBe('sensitive')
  })

  it('matches a path however it is written', () => {
    expect(protectionFor('./package.json')?.level).toBe('structured')
    expect(protectionFor('.github\\workflows\\ci.yml')?.level).toBe('sensitive')
  })

  it('does not protect a nested package.json, which is a different file', () => {
    // Only the root manifest decides how the project runs. One inside a
    // package directory is ordinary, and protecting it would be a surprise.
    expect(protectionFor('packages/ui/package.json')).toBe(null)
  })

  it('leaves the overwhelming majority of a workspace unprotected', () => {
    for (const path of ['src/App.tsx', 'README.md', 'src/lib/db.ts', 'index.html', 'styles.css']) {
      expect(protectionFor(path), path).toBe(null)
    }
  })
})

describe('the replacement measure', () => {
  const FILE = Array.from({ length: 20 }, (_, i) => `export function thing${i}() { return ${i} }`).join('\n')

  it('calls a file cut to a fraction of itself high risk', () => {
    const risk = assessReplacement(FILE, 'export function thing0() { return 0 }')
    expect(risk.level).toBe('high')
    expect(risk.reasons.join(' ')).toMatch(/removes 19 of 20 (exports|functions)/)
  })

  it('calls an edit that keeps the substance low risk', () => {
    expect(assessReplacement(FILE, FILE.replace('return 3', 'return 4')).level).toBe('low')
  })

  it('does not punish a file that grows', () => {
    expect(assessReplacement(FILE, `${FILE}\nexport function thing20() { return 20 }`).level).toBe('low')
  })

  it('says nothing about a short file, where a big proportion means little', () => {
    expect(assessReplacement('const a = 1\n', 'const b = 2\n').level).toBe('low')
  })
})
