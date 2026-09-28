// daemon/src/backup/service.ts
//
// A copy of everything, somewhere else on the disk.
//
// ── What is actually at risk ─────────────────────────────────────────────────
//
// Found by a Flow Reports scan of this repository: a database is used and
// nothing in the repository describes a backup. That is true and it understates
// it, because the valuable half is not in a database at all.
//
// FlowAgent keeps its state in two places with very different properties:
//
//   · Fourteen SQLite files in ~/.flowagent — the agent runtime, Flow Reports,
//     Flow Trade, the knowledge graph, the job history.
//   · The browser's localStorage under one key, `flowagent.v1` — measured here
//     at 2.4 MB holding 488 documents, the topics, and every Flow Academy
//     course.
//
// The second one is the one that hurts. It is scoped to an origin, which means
// a port: serving a different build on 5273 shows it an empty store, and a
// browser that clears site data clears it for good. It has no file on disk to
// copy, which is exactly why a backup written only against the databases would
// report itself healthy while protecting the less valuable half.
//
// So the browser sends its own store here, and this writes both halves into one
// dated folder. Neither half alone is a backup of FlowAgent.
//
// ── Why files and not a service ──────────────────────────────────────────────
//
// The product says "local-first · private by design · no cloud required" on its
// own System page. A backup that uploaded this somewhere would be the first
// thing to make that untrue, and this is financial and personal data. A folder
// on the same machine does not survive the machine, and says so — where that
// folder goes is a decision for whoever owns the disk.

import {
  mkdirSync, readdirSync, writeFileSync, readFileSync, copyFileSync, statSync, rmSync, existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'

/** Where the databases live, and where snapshots go beside them. */
const DATA_DIR = join(homedir(), '.flowagent')
export const BACKUP_DIR = join(DATA_DIR, 'backups')

/**
 * How many snapshots are kept.
 *
 * ── Set from the measured size, not from a guess ────────────────────────────
 *
 * The first estimate written here was "roughly 8 MB a night". The first real
 * snapshot was 134 MB: `jobs.db` alone is 77 MB and `knowledge.db` 24 MB, and
 * the 2.4 MB browser store — the half that actually matters — is under two per
 * cent of it.
 *
 * Seven, then, for about a gigabyte. A fortnight of history is not worth a
 * second gigabyte on a personal machine, and a backup that quietly consumes a
 * disk is a backup somebody eventually deletes.
 *
 * If this needs to go back further, the thing to change is not this number: it
 * is that most of the bulk is job history which barely differs between
 * snapshots. Copying it whole every night is the wasteful part.
 */
export const KEEP = 7

/** A folder name that sorts chronologically as a string, because that is what
 *  the pruning below relies on. */
const stampFor = (at: Date): string =>
  at.toISOString().replace(/:/g, '-').replace(/\..+$/, '')

export interface SnapshotResult {
  ok: boolean
  path: string
  at: string
  databases: number
  browserBytes: number
  /** Said rather than thrown. A database locked mid-write is a normal thing to
   *  meet at 3am, and a snapshot missing one file is worth far more than no
   *  snapshot and an exception. */
  skipped: Array<{ file: string; reason: string }>
}

/**
 * Write one snapshot.
 *
 * @param browserState The browser's `flowagent.v1`, as the string it is stored
 *   as. Undefined when the daemon runs this on its own — recorded in the
 *   manifest as absent rather than written as an empty file, so a restore can
 *   tell "the browser never sent it" from "the browser had nothing".
 */
export function writeSnapshot(browserState?: string | null, now = new Date()): SnapshotResult {
  const at = now.toISOString()
  const dir = join(BACKUP_DIR, stampFor(now))
  mkdirSync(dir, { recursive: true })

  const skipped: SnapshotResult['skipped'] = []
  let databases = 0

  // Only the `.db` files. The `-wal` and `-shm` beside them are live artefacts
  // of an open connection; copying them alongside a database copied a moment
  // earlier produces a set that does not agree with itself, and SQLite recovers
  // a lone `.db` perfectly well.
  const files = existsSync(DATA_DIR)
    ? readdirSync(DATA_DIR).filter((f) => f.endsWith('.db'))
    : []

  for (const file of files) {
    try {
      copyFileSync(join(DATA_DIR, file), join(dir, file))
      databases++
    } catch (e: any) {
      skipped.push({ file, reason: String(e?.message ?? e).slice(0, 160) })
    }
  }

  let browserBytes = 0
  if (typeof browserState === 'string' && browserState.length > 0) {
    try {
      writeFileSync(join(dir, 'browser-flowagent.v1.json'), browserState, 'utf8')
      browserBytes = Buffer.byteLength(browserState, 'utf8')
    } catch (e: any) {
      skipped.push({ file: 'browser-flowagent.v1.json', reason: String(e?.message ?? e).slice(0, 160) })
    }
  }

  // Written last, so a folder carrying a manifest is a folder that got to the
  // end. A restore can trust its counts; a folder without one was interrupted.
  const manifest = {
    at,
    databases,
    browserIncluded: browserBytes > 0,
    browserBytes,
    skipped,
    note: 'Restore by stopping the daemon, copying the .db files back into ~/.flowagent, '
      + 'and importing browser-flowagent.v1.json into localStorage under the key "flowagent.v1". '
      + 'Both halves are needed: the databases hold the agent runtime, the browser file holds '
      + 'the documents, topics and courses.',
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')

  prune()
  return { ok: true, path: dir, at, databases, browserBytes, skipped }
}

/** Drop the oldest beyond KEEP. Names sort chronologically, so this is a sort
 *  and a slice rather than fourteen stat calls. */
export function prune(keep = KEEP): string[] {
  if (!existsSync(BACKUP_DIR)) return []
  const dirs = readdirSync(BACKUP_DIR)
    .filter((d) => { try { return statSync(join(BACKUP_DIR, d)).isDirectory() } catch { return false } })
    .sort()
  const drop = dirs.slice(0, Math.max(0, dirs.length - keep))
  for (const d of drop) {
    try { rmSync(join(BACKUP_DIR, d), { recursive: true, force: true }) } catch { /* next run tries again */ }
  }
  return drop
}

export interface SnapshotInfo {
  name: string
  at: string | null
  databases: number
  browserIncluded: boolean
  bytes: number
  /** True when the folder has no manifest — it was interrupted, and a restore
   *  should not trust it. Surfaced rather than hidden or deleted. */
  incomplete: boolean
}

/** What exists, newest first. */
export function listSnapshots(): SnapshotInfo[] {
  if (!existsSync(BACKUP_DIR)) return []
  return readdirSync(BACKUP_DIR)
    .filter((d) => { try { return statSync(join(BACKUP_DIR, d)).isDirectory() } catch { return false } })
    .sort().reverse()
    .map((name) => {
      const dir = join(BACKUP_DIR, name)
      let bytes = 0
      let files: string[] = []
      try {
        files = readdirSync(dir)
        for (const f of files) { try { bytes += statSync(join(dir, f)).size } catch { /* skip */ } }
      } catch { /* unreadable folder still gets a row */ }
      let manifest: any = null
      try { manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) } catch { /* none */ }
      return {
        name,
        at: manifest?.at ?? null,
        databases: manifest?.databases ?? files.filter((f) => f.endsWith('.db')).length,
        browserIncluded: Boolean(manifest?.browserIncluded),
        bytes,
        incomplete: manifest === null,
      }
    })
}

/** The newest snapshot, or null. What a panel needs to say "last backup: …"
 *  without reading the whole list. */
export function lastSnapshot(): SnapshotInfo | null {
  return listSnapshots()[0] ?? null
}
