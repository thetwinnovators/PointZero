// src/lib/sync/backupManager.js
// Pure, node-safe durability logic + thin fs IO. NO browser imports (this file is
// imported by the Vite plugin which runs in Node at dev-server time).
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

// Keep in sync with SNAPSHOT_SCHEMA_VERSION in src/lib/snapshot.js.
export const BACKUP_SCHEMA_VERSION = 1

// User-content stores counted for the "health" heuristic.
export const CONTENT_STORES = [
  'documents', 'documentContents', 'userTopics', 'folders', 'saves',
  'follows', 'manualContent', 'memoryEntries', 'conversations', 'userNotes',
]

// Guard + archive + retention tunables.
export const HEALTHY_MIN         = 3       // current must have ≥ this content to be "worth protecting"
export const WIPE_RATIO          = 0.2     // incoming below 20% of current = ≥80% wipe → block
export const ARCHIVE_THROTTLE_MS = 90_000  // minor (same-score) changes: at most one backup / 90s
export const KEEP_RECENT         = 50
export const KEEP_DAILY_DAYS     = 30

export const BACKUP_NAME_RE = /^state-[0-9A-Za-z\-Z]+\.json$/

// ── Pure logic ───────────────────────────────────────────────────────────────

export function contentScore(data) {
  if (!data || typeof data !== 'object') return 0
  let n = 0
  for (const k of CONTENT_STORES) {
    const v = data[k]
    if (v && typeof v === 'object') n += Object.keys(v).length
  }
  return n
}

export function envelope(data, nowIso) {
  return { app: 'flowagent', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: nowIso, data }
}

export function backupFilename(nowIso) {
  return `state-${String(nowIso).replace(/[:.]/g, '-')}.json`
}

export function parseBackupTime(name) {
  const m = /^state-(.+)\.json$/.exec(name || '')
  if (!m) return NaN
  // reverse backupFilename: 2026-06-05T13-20-18-387Z → 2026-06-05T13:20:18.387Z
  const iso = m[1].replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z')
  return Date.parse(iso)
}

export function shouldRejectOverwrite(currentData, incomingData, opts = {}) {
  if (opts.allowShrink) return { reject: false }
  const cur = contentScore(currentData)
  const inc = contentScore(incomingData)
  if (cur >= HEALTHY_MIN && inc < cur * WIPE_RATIO) {
    return { reject: true, reason: `near-empty overwrite blocked (current ${cur} → incoming ${inc})`, currentScore: cur, incomingScore: inc }
  }
  return { reject: false }
}

// Decide whether the OUTGOING state (about to be replaced) deserves a fresh backup.
// `last` = { sig: {score, size}, time } of the most recent existing backup, or null.
export function shouldArchive(outgoingData, last, nowMs) {
  if (!last) return { archive: true }
  const score = contentScore(outgoingData)
  const size = JSON.stringify(outgoingData ?? {}).length
  if (last.sig && score === last.sig.score && size === last.sig.size) return { archive: false } // identical → dedupe
  if (!last.sig || score !== last.sig.score) return { archive: true }   // structural change → never throttle
  return { archive: (nowMs - last.time) >= ARCHIVE_THROTTLE_MS }        // minor change → throttle
}

// Pure retention: given [{name, time}], return names to delete.
export function selectBackupsToPrune(entries, opts = {}) {
  const keepRecent = opts.keepRecent ?? KEEP_RECENT
  const keepDailyDays = opts.keepDailyDays ?? KEEP_DAILY_DAYS
  const sorted = [...entries].filter(e => Number.isFinite(e.time)).sort((a, b) => b.time - a.time) // newest first
  const keep = new Set()
  sorted.slice(0, keepRecent).forEach(e => keep.add(e.name))
  const newest = sorted.length ? sorted[0].time : 0
  const dayKey = (t) => Math.floor(t / 86_400_000)
  const seenDay = new Set()
  for (const e of sorted) {
    const ageDays = (newest - e.time) / 86_400_000
    if (ageDays > keepDailyDays) continue
    const d = dayKey(e.time)
    if (!seenDay.has(d)) { seenDay.add(d); keep.add(e.name) } // newest of each day (sorted desc)
  }
  return sorted.filter(e => !keep.has(e.name)).map(e => e.name)
}

// ── fs IO (thin) ─────────────────────────────────────────────────────────────

export function ensureDir(dir) { if (!existsSync(dir)) mkdirSync(dir, { recursive: true }) }

export function writeBackup(dir, data, nowIso) {
  ensureDir(dir)
  const name = backupFilename(nowIso)
  writeFileSync(join(dir, name), JSON.stringify(envelope(data, nowIso)), 'utf8')
  return name
}

export function listBackups(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(n => BACKUP_NAME_RE.test(n))
    .map(n => ({ name: n, time: parseBackupTime(n), sizeKB: Math.round(statSync(join(dir, n)).size / 1024) }))
    .filter(e => Number.isFinite(e.time))
    .sort((a, b) => b.time - a.time)
}

export function readBackup(dir, name) {
  if (!BACKUP_NAME_RE.test(name)) throw new Error('invalid backup name')
  return JSON.parse(readFileSync(join(dir, name), 'utf8'))
}

// Signature of the most recent backup's *data* (for shouldArchive dedupe).
export function latestBackupSig(dir) {
  const list = listBackups(dir)
  if (!list.length) return null
  try {
    const env = readBackup(dir, list[0].name)
    return { sig: { score: contentScore(env.data), size: JSON.stringify(env.data ?? {}).length }, time: list[0].time }
  } catch { return null }
}

export function pruneBackups(dir) {
  for (const name of selectBackupsToPrune(listBackups(dir))) {
    try { unlinkSync(join(dir, name)) } catch { /* best-effort */ }
  }
}

// Archive `outgoingData` to `dir` iff shouldArchive says so; then prune. Returns the name or null.
export function archiveOutgoing(dir, outgoingData, nowIso) {
  if (outgoingData == null) return null
  const last = latestBackupSig(dir)
  if (!shouldArchive(outgoingData, last, Date.parse(nowIso)).archive) return null
  const name = writeBackup(dir, outgoingData, nowIso)
  pruneBackups(dir)
  return name
}
