/**
 * Keeping what a file was, before something changes it.
 *
 * ── Why ──────────────────────────────────────────────────────────────────
 *
 * On 2026-09-30 a model was asked to add three dependencies. It rewrote
 * package.json as a list of names with no versions and deleted the scripts,
 * name and version on the way past. In another workspace it replaced the whole
 * manifest with a four-line fragment. In a third it wrote a README into a
 * project it had been told to leave alone.
 *
 * Every one of those was final. The only recovery was a person noticing and
 * reconstructing the file by hand, and in one case that person was me, an hour
 * later, working from what the imports implied the manifest used to say.
 *
 * ── Content-addressed, inside the workspace ──────────────────────────────
 *
 * A snapshot is the file's bytes stored under the sha256 of those bytes, in
 * `.flow/snapshots/`. Two consequences worth having:
 *
 *  · Identical content is stored once however many times it is snapshotted. A
 *    loop that writes the same file forty times costs one blob.
 *  · The id *is* the verification. Restoring checks the hash of what it read
 *    against the name it read it from, so a corrupted or truncated blob is
 *    refused rather than written over good work.
 *
 * Inside the workspace rather than beside it, because a workspace is the unit
 * that gets copied, inspected and deleted; a history that lived elsewhere
 * would be orphaned the first time somebody moved one. It also means the jail
 * covers it: snapshots cannot be written outside the boundary any more than
 * anything else can.
 *
 * ── What this is not ─────────────────────────────────────────────────────
 *
 * Not version control. There are no branches, no merges, and no history of a
 * file over time — a mutation record points at one blob, and restoring puts
 * those bytes back. Anything more is a second product.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Workspace } from '../execution/workspace.js'

/** Where blobs live, relative to the workspace root. */
export const SNAPSHOT_DIR = '.flow/snapshots'

/**
 * Bigger than this is not snapshotted, and the mutation says so.
 *
 * A build workspace should not contain a 25MB source file, and the one place
 * it might — a stray bundle or a media asset — is not something a rollback
 * needs to restore. Refusing loudly beats filling a disk quietly.
 */
export const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024

export interface SnapshotRef {
  /** sha256 of the contents. Also the file name. */
  hash: string
  bytes: number
}

export interface SnapshotStore {
  /**
   * Keep the current contents of a workspace-relative path.
   *
   * Returns null when there is nothing to keep — the file does not exist yet,
   * which is the ordinary case for a creation and not a failure.
   *
   * @throws when the path is outside the workspace, or too big to store.
   */
  take(relPath: string): SnapshotRef | null
  /** The bytes behind a hash, verified against it. */
  read(hash: string): Buffer
  /** Put those bytes back at a workspace-relative path. */
  restore(hash: string, relPath: string): void
  /** Whether a blob is still present. */
  has(hash: string): boolean
  /** Every stored hash, for accounting. */
  list(): SnapshotRef[]
  /** Total bytes held, for the same. */
  size(): number
}

const sha256 = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex')

export function createSnapshotStore(workspace: Workspace): SnapshotStore {
  // Through the jail, like everything else: the store has no more reach than a
  // tool does, and cannot be pointed outside by a crafted path.
  const dir = workspace.resolve(SNAPSHOT_DIR)
  const blobPath = (hash: string): string => {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error(`bad_snapshot_id: ${hash}`)
    return join(dir, hash)
  }

  return {
    take(relPath) {
      const abs = workspace.resolve(relPath)
      if (!existsSync(abs)) return null

      const stat = statSync(abs)
      if (!stat.isFile()) return null
      if (stat.size > MAX_SNAPSHOT_BYTES) {
        throw new Error(
          `snapshot_too_large: ${relPath} is ${Math.round(stat.size / 1024)}KB, over the `
          + `${MAX_SNAPSHOT_BYTES / 1024 / 1024}MB limit. It was not changed.`,
        )
      }

      const body = readFileSync(abs)
      const hash = sha256(body)
      const target = blobPath(hash)
      // Content-addressed: if it is already there it is already correct.
      if (!existsSync(target)) {
        mkdirSync(dir, { recursive: true })
        writeFileSync(target, body)
      }
      return { hash, bytes: body.length }
    },

    read(hash) {
      const target = blobPath(hash)
      if (!existsSync(target)) throw new Error(`no_such_snapshot: ${hash}`)
      const body = readFileSync(target)
      /*
       * The id is the verification, so it is checked. A blob that no longer
       * hashes to its own name has been corrupted or truncated, and writing it
       * over the current file would turn a recoverable situation into a lost
       * one — which is the opposite of this module's job.
       */
      const actual = sha256(body)
      if (actual !== hash) {
        throw new Error(`corrupt_snapshot: ${hash} now hashes to ${actual}; refusing to restore it`)
      }
      return body
    },

    restore(hash, relPath) {
      const body = this.read(hash)
      const abs = workspace.resolve(relPath)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, body)
    },

    has(hash) {
      try { return existsSync(blobPath(hash)) } catch { return false }
    },

    list() {
      if (!existsSync(dir)) return []
      return readdirSync(dir)
        .filter((name) => /^[0-9a-f]{64}$/.test(name))
        .map((name) => ({ hash: name, bytes: statSync(join(dir, name)).size }))
    },

    size() {
      return this.list().reduce((total, ref) => total + ref.bytes, 0)
    },
  }
}

/** Remove every blob. Only for tests and for deleting a project outright. */
export function purgeSnapshots(workspace: Workspace): void {
  const dir = workspace.resolve(SNAPSHOT_DIR)
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true })
}
