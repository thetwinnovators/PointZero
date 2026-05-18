import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initNotificationDb } from '../db.js'

function makeDb() {
  const dir = mkdtempSync(join(tmpdir(), 'notif-db-test-'))
  const db = new Database(join(dir, 'test.db'))
  return { db, cleanup: () => { db.close(); rmSync(dir, { recursive: true }) } }
}

describe('initNotificationDb migrations', () => {
  it('creates email_enabled column on notification_event_preferences', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const cols = db.prepare('PRAGMA table_info(notification_event_preferences)').all() as any[]
    expect(cols.some((c) => c.name === 'email_enabled')).toBe(true)
    cleanup()
  })

  it('creates quiet hours columns on notification_policies', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const cols = db.prepare('PRAGMA table_info(notification_policies)').all() as any[]
    const names = cols.map((c: any) => c.name)
    expect(names).toContain('email_enabled')
    expect(names).toContain('quiet_hours_start')
    expect(names).toContain('quiet_hours_end')
    expect(names).toContain('quiet_hours_timezone')
    expect(names).toContain('allow_critical_during_quiet_hours')
    cleanup()
  })

  it('seeds chan_email channel row', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const ch = db.prepare("SELECT * FROM notification_channels WHERE id = 'chan_email'").get() as any
    expect(ch).toBeTruthy()
    expect(ch.channel_type).toBe('email')
    expect(ch.enabled).toBe(0)
    expect(ch.connection_state).toBe('unconfigured')
    cleanup()
  })

  it('is idempotent — calling twice does not throw', () => {
    const { db, cleanup } = makeDb()
    expect(() => { initNotificationDb(db); initNotificationDb(db) }).not.toThrow()
    cleanup()
  })

  it('seeds approval_overdue event preference', () => {
    const { db, cleanup } = makeDb()
    initNotificationDb(db)
    const pref = db.prepare(
      "SELECT * FROM notification_event_preferences WHERE event_type = 'approval_overdue'"
    ).get() as any
    expect(pref).toBeTruthy()
    cleanup()
  })
})
