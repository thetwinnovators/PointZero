/**
 * The governed file service: snapshots, records, and undo.
 *
 * The cases that matter here are the destructive ones, because those are the
 * ones that happened. A model asked to add three dependencies rewrote
 * package.json as a list of names and deleted the scripts with it; another
 * replaced a manifest with a four-line fragment; a third wrote a README into a
 * workspace it had been told to leave alone. All three were final.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { migrateFlowCodeBuild } from '../../db.js'
import { createFileService, type WorkspaceFileService } from '../fileService.js'
import { MAX_SNAPSHOT_BYTES } from '../snapshots.js'
import { tempWorkspace, type TempWorkspace } from './fixtures.js'

let ws: TempWorkspace
let db: Database.Database
let files: WorkspaceFileService
const ctx = { runId: 'run-1', phase: 'implementation', toolCallId: 'call-1' }

beforeEach(() => {
  ws = tempWorkspace('fcb-fs-')
  db = new Database(':memory:')
  migrateFlowCodeBuild(db)
  files = createFileService(db, ws.asWorkspace())
})
afterEach(() => { db.close(); ws.cleanup() })

const read = (rel: string) => readFileSync(join(ws.root, rel), 'utf8')

describe('creating a file', () => {
  it('writes it and records the creation', () => {
    const m = files.create('src/App.tsx', 'export default () => null\n', ctx)
    expect(read('src/App.tsx')).toBe('export default () => null\n')
    expect(m.operation).toBe('create')
    expect(m.preHash).toBe(null)
    expect(m.postHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('creates parent directories on the way', () => {
    files.create('a/b/c/deep.ts', 'x\n', ctx)
    expect(existsSync(join(ws.root, 'a/b/c/deep.ts'))).toBe(true)
  })

  it('refuses to create over something that exists', () => {
    ws.file('src/App.tsx', 'original\n')
    expect(() => files.create('src/App.tsx', 'new\n', ctx)).toThrow(/already_exists/)
    expect(read('src/App.tsx')).toBe('original\n')
  })

  it('needs no prior read — creating files you have not read is what scaffolding is', () => {
    expect(() => files.create('brand/new.ts', 'x\n', ctx)).not.toThrow()
  })
})

describe('replacing a whole file', () => {
  it('will not do it without a reason', () => {
    ws.file('package.json', '{"name":"a","scripts":{"dev":"vite"}}\n')
    expect(() => files.replace('package.json', '{}', ctx)).toThrow(/reason_required/)
    expect(read('package.json')).toContain('scripts')
  })

  it('snapshots first, so the old contents survive', () => {
    // Not package.json: replacing that is refused outright now, which the
    // protected-file tests below cover. This is the ordinary case — most files
    // are replaceable, and what has to hold for them is that what was there is
    // kept before the bytes are overwritten.
    const original = 'export const config = { port: 3000, host: "localhost" }\n'
    ws.file('src/config.ts', original)

    const m = files.replace('src/config.ts', 'export const config = {}\n', {
      ...ctx, reason: 'rewriting the configuration',
    })
    expect(read('src/config.ts')).toBe('export const config = {}\n')
    expect(m.preHash).toMatch(/^[0-9a-f]{64}$/)
    expect(files.snapshots.read(m.preHash!).toString('utf8')).toBe(original)
  })

  it('records what it was asked to replace, and why', () => {
    ws.file('a.ts', 'before\n')
    const m = files.replace('a.ts', 'after\n', { ...ctx, reason: 'a stated reason' })
    expect(m.operation).toBe('replace')
    expect(m.reason).toBe('a stated reason')
    expect(m.bytesBefore).toBe(7)
    expect(m.bytesAfter).toBe(6)
  })

  it('records a replace of a missing file as the creation it really is', () => {
    const m = files.replace('new.ts', 'x\n', { ...ctx, reason: 'r' })
    expect(m.operation).toBe('create')
  })
})

describe('patching', () => {
  it('changes the matched text and leaves the rest', () => {
    ws.file('a.ts', 'const a = 1\nconst b = 2\nconst c = 3\n')
    files.patch('a.ts', 'const b = 2', 'const b = 99', ctx)
    expect(read('a.ts')).toBe('const a = 1\nconst b = 99\nconst c = 3\n')
  })

  it('leaves the file untouched when the text is not there', () => {
    const original = 'const a = 1\n'
    ws.file('a.ts', original)
    expect(() => files.patch('a.ts', 'NOT PRESENT', 'x', ctx)).toThrow(/no_match/)
    expect(read('a.ts')).toBe(original)
  })

  it('refuses an ambiguous match rather than picking one', () => {
    const original = 'x = 1\nx = 1\n'
    ws.file('a.ts', original)
    expect(() => files.patch('a.ts', 'x = 1', 'y = 2', ctx)).toThrow(/ambiguous_match/)
    expect(read('a.ts')).toBe(original)
  })

  it('never falls back to replacing the file when it cannot match', () => {
    // The specific failure this service exists to make impossible: a failed
    // patch turning into a rewrite.
    const original = 'a\nb\nc\n'
    ws.file('a.ts', original)
    try { files.patch('a.ts', 'zzz', 'q', ctx) } catch { /* expected */ }
    expect(read('a.ts')).toBe(original)
    expect(files.history('run-1')).toHaveLength(0)
  })
})

describe('the jail still holds', () => {
  it('refuses to write outside the workspace', () => {
    expect(() => files.create('../escaped.txt', 'x', ctx)).toThrow()
  })

  it('refuses a secret file', () => {
    expect(() => files.create('.env', 'API_KEY=x', ctx)).toThrow()
  })
})

describe('snapshots', () => {
  it('stores identical content once, however many times it is taken', () => {
    ws.file('a.ts', 'same\n')
    ws.file('b.ts', 'same\n')
    files.snapshots.take('a.ts')
    files.snapshots.take('b.ts')
    files.snapshots.take('a.ts')
    expect(files.snapshots.list()).toHaveLength(1)
  })

  it('returns null for a file that does not exist, which is not a failure', () => {
    expect(files.snapshots.take('nope.ts')).toBe(null)
  })

  it('refuses to restore a blob that no longer hashes to its own name', () => {
    ws.file('a.ts', 'original\n')
    const ref = files.snapshots.take('a.ts')!
    // Corrupt the stored blob.
    writeFileSync(join(ws.root, '.flow/snapshots', ref.hash), 'tampered')
    expect(() => files.snapshots.read(ref.hash)).toThrow(/corrupt_snapshot/)
  })

  it('refuses a file too large to keep, and does not change it', () => {
    const big = 'x'.repeat(MAX_SNAPSHOT_BYTES + 1)
    ws.file('big.bin', big)
    expect(() => files.replace('big.bin', 'small', { ...ctx, reason: 'r' })).toThrow(/snapshot_too_large/)
    expect(read('big.bin')).toBe(big)
  }, 30_000)
})

describe('rollback', () => {
  it('puts a replaced file back exactly', () => {
    const original = 'export default function App() {\n  return <main>bookings</main>\n}\n'
    ws.file('src/App.tsx', original)
    const m = files.replace('src/App.tsx', 'export default () => null\n', { ...ctx, reason: 'r' })

    const result = files.rollbackMutation(m.id)
    expect(result.restored).toEqual(['src/App.tsx'])
    expect(read('src/App.tsx')).toBe(original)
  })

  it('removes a file that the mutation created', () => {
    const m = files.create('junk/README.md', 'unasked for\n', ctx)
    files.rollbackMutation(m.id)
    expect(existsSync(join(ws.root, 'junk/README.md'))).toBe(false)
  })

  it('refuses to undo a change somebody has since edited by hand', () => {
    ws.file('a.ts', 'original\n')
    const m = files.replace('a.ts', 'agent wrote this\n', { ...ctx, reason: 'r' })
    writeFileSync(join(ws.root, 'a.ts'), 'a human wrote this\n')

    const result = files.rollbackMutation(m.id)
    expect(result.restored).toHaveLength(0)
    expect(result.skipped[0]?.because).toMatch(/changed since/)
    // The human's work survives, which is the entire point.
    expect(read('a.ts')).toBe('a human wrote this\n')
  })

  it('will not roll the same mutation back twice', () => {
    ws.file('a.ts', 'original\n')
    const m = files.replace('a.ts', 'new\n', { ...ctx, reason: 'r' })
    files.rollbackMutation(m.id)
    expect(files.rollbackMutation(m.id).skipped[0]?.because).toMatch(/already rolled back/)
  })

  it('undoes a whole run in reverse, back to the start', () => {
    const original = 'v1\n'
    ws.file('a.ts', original)
    files.replace('a.ts', 'v2\n', { ...ctx, reason: 'r' })
    files.replace('a.ts', 'v3\n', { ...ctx, reason: 'r' })
    files.create('b.ts', 'new file\n', ctx)

    const result = files.rollbackRun('run-1')
    expect(read('a.ts')).toBe(original)
    expect(existsSync(join(ws.root, 'b.ts'))).toBe(false)
    expect(result.restored).toContain('a.ts')
  })

  it('reports what it skipped rather than claiming a clean rollback', () => {
    ws.file('a.ts', 'original\n')
    files.replace('a.ts', 'agent\n', { ...ctx, reason: 'r' })
    files.create('b.ts', 'x\n', ctx)
    writeFileSync(join(ws.root, 'a.ts'), 'human\n')

    const result = files.rollbackRun('run-1')
    expect(result.restored).toContain('b.ts')
    expect(result.skipped.map((s) => s.relPath)).toContain('a.ts')
  })
})

describe('the record', () => {
  it('attributes every change to a run, phase and tool call', () => {
    files.create('a.ts', 'x\n', ctx)
    const m = files.history('run-1')[0]!
    expect(m.runId).toBe('run-1')
    expect(m.phase).toBe('implementation')
    expect(m.toolCallId).toBe('call-1')
  })

  it('keeps them in order', () => {
    files.create('a.ts', '1\n', ctx)
    files.replace('a.ts', '2\n', { ...ctx, reason: 'r' })
    files.remove('a.ts', ctx)
    expect(files.history('run-1').map((m) => m.operation)).toEqual(['create', 'replace', 'delete'])
  })

  it('survives the service being rebuilt, because it is in the database', () => {
    files.create('a.ts', 'x\n', ctx)
    const rebuilt = createFileService(db, ws.asWorkspace())
    expect(rebuilt.history('run-1')).toHaveLength(1)
  })
})

describe('deleting', () => {
  it('keeps the contents so the delete can be undone', () => {
    ws.file('a.ts', 'precious\n')
    const m = files.remove('a.ts', ctx)
    expect(existsSync(join(ws.root, 'a.ts'))).toBe(false)
    files.rollbackMutation(m.id)
    expect(read('a.ts')).toBe('precious\n')
  })
})
