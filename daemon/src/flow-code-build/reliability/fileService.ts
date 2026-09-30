/**
 * The one way a workspace file changes.
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 *
 * The model proposes; this service validates, snapshots, performs and records.
 * Nothing else writes to a workspace. That is the whole point: a second path
 * that skips the snapshot is a file that cannot be restored, and it will be
 * found by somebody trying to undo damage rather than by a test.
 *
 * ── What it adds to the jail, which already exists ───────────────────────
 *
 * `workspace.resolve` already canonicalises, refuses traversal and symlink
 * escapes, and denies the secrets list. None of that is reimplemented here and
 * every path goes through it. What this adds is the part that was missing:
 *
 *  · a snapshot of an existing file before it is changed
 *  · a record of the change, attributable to a run, phase and tool call
 *  · pre and post hashes, so a rollback can tell whether the file is still
 *    what it was left as
 *  · an operation vocabulary in which replacing a whole file is a distinct,
 *    nameable act rather than the default
 *
 * ── Why `replace` is separate from `create` ──────────────────────────────
 *
 * They were the same call — `write_file` — and that is how a full manifest
 * became four lines, how a README appeared in a workspace told to change
 * nothing, and how `package.json` was rewritten as a list. Creating a file
 * that does not exist is ordinary and safe; overwriting one that does is the
 * operation that loses work, and it should have to say so.
 *
 * A deliberate non-rule: this does *not* require the model to have read a file
 * first. 574 of 580 writes in a day's records had no prior read, because
 * creating files you have never read is what scaffolding is. That signal
 * cannot separate ordinary work from damage.
 */

import { randomUUID } from 'node:crypto'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import type Database from 'better-sqlite3'
import type { Workspace } from '../execution/workspace.js'
import { createSnapshotStore, type SnapshotStore } from './snapshots.js'

export type MutationOperation = 'create' | 'replace' | 'patch' | 'delete' | 'move'

export interface MutationRecord {
  id: string
  runId: string
  phase: string | null
  toolCallId: string | null
  operation: MutationOperation
  relPath: string
  /** Snapshot hash of what was there before; null for a creation. */
  preHash: string | null
  /** Hash of what was written; null for a delete. */
  postHash: string | null
  bytesBefore: number | null
  bytesAfter: number | null
  reason: string | null
  rolledBack: boolean
  createdAt: string
}

export interface MutationContext {
  runId: string
  phase?: string | null
  toolCallId?: string | null
  /** Why, for the operations that require one. */
  reason?: string | null
}

export interface RollbackResult {
  restored: string[]
  /** Paths left alone, and why — a partial rollback must say what it skipped. */
  skipped: Array<{ relPath: string; because: string }>
}

export interface WorkspaceFileService {
  snapshots: SnapshotStore

  /** Create a file that does not exist. Fails if it does. */
  create(relPath: string, contents: string, ctx: MutationContext): MutationRecord
  /**
   * Replace an existing file wholesale. The high-risk operation: it requires a
   * reason, and it snapshots first.
   */
  replace(relPath: string, contents: string, ctx: MutationContext): MutationRecord
  /**
   * An exact-match edit. Fails atomically and leaves the file untouched when
   * the expected text is absent or ambiguous — and never falls back to
   * replacing the file, which is how a failed patch used to become a rewrite.
   */
  patch(relPath: string, oldText: string, newText: string, ctx: MutationContext): MutationRecord
  /** Remove a file, keeping its contents so the removal can be undone. */
  remove(relPath: string, ctx: MutationContext): MutationRecord

  /** Every mutation for a run, newest last. */
  history(runId: string): MutationRecord[]
  /** Undo one mutation. */
  rollbackMutation(id: string): RollbackResult
  /** Undo every mutation of a run, newest first. */
  rollbackRun(runId: string): RollbackResult
}

const now = (): string => new Date().toISOString()
const hashOf = (text: string): string => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')

const toRecord = (r: Record<string, unknown>): MutationRecord => ({
  id: r.id as string,
  runId: r.run_id as string,
  phase: (r.phase as string) ?? null,
  toolCallId: (r.tool_call_id as string) ?? null,
  operation: r.operation as MutationOperation,
  relPath: r.rel_path as string,
  preHash: (r.pre_hash as string) ?? null,
  postHash: (r.post_hash as string) ?? null,
  bytesBefore: (r.bytes_before as number) ?? null,
  bytesAfter: (r.bytes_after as number) ?? null,
  reason: (r.reason as string) ?? null,
  rolledBack: Boolean(r.rolled_back),
  createdAt: r.created_at as string,
})

export function createFileService(db: Database.Database, workspace: Workspace): WorkspaceFileService {
  const snapshots = createSnapshotStore(workspace)

  const insert = db.prepare(`
    INSERT INTO fcb_mutations
      (id, run_id, phase, tool_call_id, operation, rel_path, pre_hash, post_hash,
       bytes_before, bytes_after, reason, rolled_back, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?)
  `)
  const byRun = db.prepare('SELECT * FROM fcb_mutations WHERE run_id = ? ORDER BY created_at, rowid')
  const byId = db.prepare('SELECT * FROM fcb_mutations WHERE id = ?')
  const markRolledBack = db.prepare('UPDATE fcb_mutations SET rolled_back = 1 WHERE id = ?')

  const record = (m: Omit<MutationRecord, 'id' | 'createdAt' | 'rolledBack'>): MutationRecord => {
    const full: MutationRecord = { ...m, id: randomUUID(), rolledBack: false, createdAt: now() }
    insert.run(
      full.id, full.runId, full.phase, full.toolCallId, full.operation, full.relPath,
      full.preHash, full.postHash, full.bytesBefore, full.bytesAfter, full.reason, full.createdAt,
    )
    return full
  }

  /** Writes the bytes and returns what was written. Parents are created. */
  const put = (relPath: string, contents: string): { hash: string; bytes: number } => {
    const abs = workspace.resolve(relPath)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, contents, 'utf8')
    return { hash: hashOf(contents), bytes: Buffer.byteLength(contents, 'utf8') }
  }

  const service: WorkspaceFileService = {
    snapshots,

    create(relPath, contents, ctx) {
      const abs = workspace.resolve(relPath)
      if (existsSync(abs)) {
        throw new Error(
          `already_exists: ${relPath} is already there. Use a patch to change part of it, or `
          + 'replace it explicitly with a reason if the whole file should go.',
        )
      }
      const written = put(relPath, contents)
      return record({
        runId: ctx.runId, phase: ctx.phase ?? null, toolCallId: ctx.toolCallId ?? null,
        operation: 'create', relPath, preHash: null, postHash: written.hash,
        bytesBefore: null, bytesAfter: written.bytes, reason: ctx.reason ?? null,
      })
    },

    replace(relPath, contents, ctx) {
      const abs = workspace.resolve(relPath)
      if (!existsSync(abs)) {
        // Not an error worth inventing a distinction for — but recorded as the
        // creation it actually is, so the history does not claim something was
        // replaced when nothing was there.
        return service.create(relPath, contents, ctx)
      }
      if (!ctx.reason) {
        throw new Error(
          `reason_required: replacing all of ${relPath} discards what is there. Say why, or use a patch `
          + 'to change the part that needs changing.',
        )
      }
      const before = snapshots.take(relPath)
      const bytesBefore = statSync(abs).size
      const written = put(relPath, contents)
      return record({
        runId: ctx.runId, phase: ctx.phase ?? null, toolCallId: ctx.toolCallId ?? null,
        operation: 'replace', relPath, preHash: before?.hash ?? null, postHash: written.hash,
        bytesBefore, bytesAfter: written.bytes, reason: ctx.reason,
      })
    },

    patch(relPath, oldText, newText, ctx) {
      const abs = workspace.resolve(relPath)
      if (!existsSync(abs)) throw new Error(`no_such_file: ${relPath}`)

      const current = readFileSync(abs, 'utf8')
      const first = current.indexOf(oldText)
      if (first === -1) {
        throw new Error(
          `no_match: the text to replace does not appear in ${relPath}. Read the file and patch what is `
          + 'actually there. Nothing was changed.',
        )
      }
      if (current.indexOf(oldText, first + oldText.length) !== -1) {
        throw new Error(
          `ambiguous_match: the text to replace appears more than once in ${relPath}. Include enough `
          + 'surrounding lines to identify one. Nothing was changed.',
        )
      }

      const before = snapshots.take(relPath)
      const next = `${current.slice(0, first)}${newText}${current.slice(first + oldText.length)}`
      const written = put(relPath, next)
      return record({
        runId: ctx.runId, phase: ctx.phase ?? null, toolCallId: ctx.toolCallId ?? null,
        operation: 'patch', relPath, preHash: before?.hash ?? null, postHash: written.hash,
        bytesBefore: Buffer.byteLength(current, 'utf8'), bytesAfter: written.bytes,
        reason: ctx.reason ?? null,
      })
    },

    remove(relPath, ctx) {
      const abs = workspace.resolve(relPath)
      if (!existsSync(abs)) throw new Error(`no_such_file: ${relPath}`)
      const before = snapshots.take(relPath)
      const bytesBefore = statSync(abs).size
      rmSync(abs)
      return record({
        runId: ctx.runId, phase: ctx.phase ?? null, toolCallId: ctx.toolCallId ?? null,
        operation: 'delete', relPath, preHash: before?.hash ?? null, postHash: null,
        bytesBefore, bytesAfter: null, reason: ctx.reason ?? null,
      })
    },

    history: (runId) => (byRun.all(runId) as Record<string, unknown>[]).map(toRecord),

    rollbackMutation(id) {
      const row = byId.get(id) as Record<string, unknown> | undefined
      if (!row) throw new Error(`no_such_mutation: ${id}`)
      const m = toRecord(row)
      const result: RollbackResult = { restored: [], skipped: [] }

      if (m.rolledBack) {
        result.skipped.push({ relPath: m.relPath, because: 'already rolled back' })
        return result
      }

      const abs = workspace.resolve(m.relPath)
      /*
       * Only undo what is still as this mutation left it.
       *
       * If somebody — a person, or a later phase — has changed the file since,
       * restoring the old bytes would silently destroy that work while calling
       * itself a recovery. Saying so and stopping is the honest outcome.
       */
      if (m.postHash) {
        if (!existsSync(abs)) {
          result.skipped.push({ relPath: m.relPath, because: 'the file is gone; nothing to undo' })
          return result
        }
        const current = hashOf(readFileSync(abs, 'utf8'))
        if (current !== m.postHash) {
          result.skipped.push({
            relPath: m.relPath,
            because: 'it has been changed since this mutation, so restoring would discard that change',
          })
          return result
        }
      }

      if (m.preHash === null) {
        // It was created by this mutation; undoing it means removing it.
        if (existsSync(abs)) rmSync(abs)
      } else {
        snapshots.restore(m.preHash, m.relPath)
      }
      markRolledBack.run(m.id)
      result.restored.push(m.relPath)
      return result
    },

    rollbackRun(runId) {
      const all = service.history(runId).filter((m) => !m.rolledBack)
      const result: RollbackResult = { restored: [], skipped: [] }
      // Newest first: undoing in reverse is what makes a sequence of changes to
      // one file come back to where it started rather than to the middle.
      for (const m of [...all].reverse()) {
        const one = service.rollbackMutation(m.id)
        result.restored.push(...one.restored)
        result.skipped.push(...one.skipped)
      }
      return result
    },
  }

  return service
}
