import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  contentScore, envelope, backupFilename, parseBackupTime,
  shouldRejectOverwrite, shouldArchive, selectBackupsToPrune,
  writeBackup, listBackups, readBackup, archiveOutgoing,
  BACKUP_SCHEMA_VERSION, BACKUP_NAME_RE,
} from '../backupManager.js'

const mk = (docs = 0, topics = 0, folders = 0) => ({
  documents: Object.fromEntries(Array.from({ length: docs }, (_, i) => [`d${i}`, {}])),
  userTopics: Object.fromEntries(Array.from({ length: topics }, (_, i) => [`t${i}`, {}])),
  folders: Object.fromEntries(Array.from({ length: folders }, (_, i) => [`f${i}`, {}])),
})
const sig = (data) => ({ score: contentScore(data), size: JSON.stringify(data).length })

describe('contentScore', () => {
  it('sums user-content store sizes', () => {
    expect(contentScore(mk(3, 2, 1))).toBe(6)
    expect(contentScore({})).toBe(0)
    expect(contentScore(null)).toBe(0)
  })
})

describe('envelope', () => {
  it('wraps data with app + schema + timestamp', () => {
    expect(envelope({ a: 1 }, '2026-06-05T00:00:00.000Z')).toEqual({
      app: 'flowagent', schemaVersion: BACKUP_SCHEMA_VERSION, exportedAt: '2026-06-05T00:00:00.000Z', data: { a: 1 },
    })
  })
})

describe('backupFilename / parseBackupTime', () => {
  it('round-trips an ISO timestamp', () => {
    const name = backupFilename('2026-06-05T13:20:18.387Z')
    expect(name).toBe('state-2026-06-05T13-20-18-387Z.json')
    expect(parseBackupTime(name)).toBe(Date.parse('2026-06-05T13:20:18.387Z'))
  })
  it('returns NaN for non-backup names', () => {
    expect(Number.isNaN(parseBackupTime('random.json'))).toBe(true)
  })
})

describe('shouldRejectOverwrite', () => {
  it('rejects healthy → near-empty', () => {
    expect(shouldRejectOverwrite(mk(12, 8), mk(0, 0)).reject).toBe(true)
  })
  it('allows healthy → healthy (same-size swap is NOT blocked — backups handle it)', () => {
    expect(shouldRejectOverwrite(mk(12, 8), mk(19, 0)).reject).toBe(false)
  })
  it('allows new/small user (current below HEALTHY_MIN)', () => {
    expect(shouldRejectOverwrite(mk(1, 0), mk(0, 0)).reject).toBe(false)
  })
  it('allows when override flag set', () => {
    expect(shouldRejectOverwrite(mk(12, 8), mk(0, 0), { allowShrink: true }).reject).toBe(false)
  })
  it('treats unparseable incoming as empty → reject if current healthy', () => {
    expect(shouldRejectOverwrite(mk(12, 8), null).reject).toBe(true)
  })
})

describe('shouldArchive', () => {
  it('skips when outgoing identical to last backup', () => {
    const cur = mk(3, 0)
    expect(shouldArchive(cur, { sig: sig(cur), time: 1000 }, 1000).archive).toBe(false)
  })
  it('archives a structural change immediately (bypasses throttle)', () => {
    const last = { sig: sig(mk(3, 0)), time: 1000 }
    expect(shouldArchive(mk(5, 0), last, 1000 + 5_000).archive).toBe(true)
  })
  it('throttles minor (same-score) changes', () => {
    const base = mk(3, 0)
    const last = { sig: sig(base), time: 1000 }
    const minor = { ...base, _filler: 'x'.repeat(50) } // not a content store → score still 3, size differs
    expect(shouldArchive(minor, last, 1000 + 10_000).archive).toBe(false) // 10s < throttle
    expect(shouldArchive(minor, last, 1000 + 100_000).archive).toBe(true) // 100s > throttle
  })
  it('always archives when there is no prior backup', () => {
    expect(shouldArchive(mk(1, 0), null, 1000).archive).toBe(true)
  })
})

describe('selectBackupsToPrune', () => {
  it('keeps newest KEEP_RECENT, deletes the rest (same-day)', () => {
    const base = Date.parse('2026-06-05T12:00:00.000Z')
    const entries = Array.from({ length: 60 }, (_, i) => ({ name: `state-${i}.json`, time: base + i * 60_000 }))
    const prune = selectBackupsToPrune(entries, { keepRecent: 50, keepDailyDays: 30 })
    expect(prune.length).toBe(10)
    expect(prune).toContain('state-0.json')   // oldest pruned
    expect(prune).not.toContain('state-59.json') // newest kept
  })
  it('keeps one-per-day for older days', () => {
    const day = 24 * 3600_000
    const base = Date.parse('2026-01-01T00:00:00.000Z')
    const entries = []
    for (let d = 0; d < 20; d++) for (let k = 0; k < 3; k++) entries.push({ name: `state-${d}-${k}.json`, time: base + d * day + k * 3600_000 })
    const prune = selectBackupsToPrune(entries, { keepRecent: 5, keepDailyDays: 30 })
    const kept = entries.length - prune.length
    expect(kept).toBeGreaterThanOrEqual(20)
    expect(kept).toBeLessThan(entries.length)
  })
})

describe('fs helpers', () => {
  it('writes, lists, and reads a backup envelope', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fmbk-'))
    try {
      writeBackup(dir, mk(2, 1), '2026-06-05T13:20:18.387Z')
      const list = listBackups(dir)
      expect(list).toHaveLength(1)
      expect(list[0].name).toBe('state-2026-06-05T13-20-18-387Z.json')
      const env = readBackup(dir, list[0].name)
      expect(env.app).toBe('flowagent')
      expect(contentScore(env.data)).toBe(3)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('rejects path-traversal names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fmbk-'))
    try { expect(() => readBackup(dir, '../secret.json')).toThrow() }
    finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('archiveOutgoing dedupes identical states, archives structural changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fmbk-'))
    try {
      archiveOutgoing(dir, mk(3, 0), '2026-06-05T13:00:00.000Z')
      archiveOutgoing(dir, mk(3, 0), '2026-06-05T13:01:00.000Z') // identical → skipped
      archiveOutgoing(dir, mk(5, 0), '2026-06-05T13:01:30.000Z') // structural change → written
      expect(readdirSync(dir).filter(f => BACKUP_NAME_RE.test(f))).toHaveLength(2)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
