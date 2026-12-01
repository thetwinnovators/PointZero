// pointzero-allow-retired-names
//   Tests for the one-time import from the previous product's database.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from 'better-sqlite3'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importLegacySprints, LEGACY_TABLE } from '../legacyImport.js'
import { SprintService } from '../../sprints/service.js'
import { FIELDS, SCHEMA_VERSION } from '../../sprints/fields.js'
import { FIXTURE, ROWS } from './makeLegacyFixture.js'

const sha = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex')

let tmp: string, legacy: string, home: string, svc: SprintService
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'pz-import-'))
  legacy = join(tmp, 'legacy.db')
  copyFileSync(FIXTURE, legacy)            // never touch the committed fixture
  home = join(tmp, 'home')
  svc = new SprintService(join(tmp, 'pointzero.db'))
})
afterEach(() => { svc.close(); rmSync(tmp, { recursive: true, force: true }) })

const legacyRows = () => {
  const db = new Database(legacy, { readonly: true })
  try { return db.prepare(`SELECT * FROM ${LEGACY_TABLE} ORDER BY id`).all() as Record<string, unknown>[] }
  finally { db.close() }
}

describe('importLegacySprints', () => {
  it('copies every sprint, every column as stored', async () => {
    const r = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(r).toMatchObject({ state: 'imported', imported: ROWS.length, alreadyPresent: 0 })

    const imported = new Map((svc.db.prepare(`SELECT * FROM sprints`).all() as Record<string, unknown>[]).map((row) => [row['id'], row]))
    for (const old of legacyRows()) {
      const row = imported.get(old['id'])!
      expect(row, String(old['id'])).toBeTruthy()
      for (const f of FIELDS) {
        const legacyCol = f.column === 'followup_questions' ? 'followup_questions_json' : f.column
        if (f.column === 'schema_version') expect(row[f.column]).toBe(SCHEMA_VERSION)
        // Columns the legacy table never had (added in later PointZero schemas) take their empty default.
        else if (!(legacyCol in old)) expect(row[f.column], f.column).toBe(f.sqlDefault ? f.sqlDefault.replace(/^'|'$/g, '') : null)
        else expect(row[f.column], `${old['id']}.${f.column}`).toEqual(old[legacyCol])
      }
    }
  })

  it('reads back as the same items, through the PointZero service', async () => {
    await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    const it = svc.getItem('vf_complete')!
    const src = ROWS[0] as Record<string, unknown>
    for (const k of Object.keys(src)) {
      if (k === 'updatedAt' || k === 'schemaVersion') continue
      expect(it[k], k).toEqual(src[k])
    }
    expect(it['schemaVersion']).toBe(SCHEMA_VERSION)
    expect(svc.getItem('vf_scouted')).toMatchObject({ status: 'proposed', source: 'scout' })
  })

  it('backs up the legacy database first, and the backup verifies', async () => {
    const r = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(r.backup && existsSync(r.backup)).toBe(true)
    const b = new Database(r.backup!, { readonly: true })
    expect(b.pragma('integrity_check', { simple: true })).toBe('ok')
    expect((b.prepare(`SELECT COUNT(*) n FROM ${LEGACY_TABLE}`).get() as { n: number }).n).toBe(ROWS.length)
    b.close()
  })

  it('never writes to the legacy database, and leaves its other tables alone', async () => {
    const before = sha(legacy)
    await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(sha(legacy)).toBe(before)
    expect(svc.db.prepare(`SELECT name FROM sqlite_master WHERE name = 'notification_alerts'`).get()).toBeUndefined()
  })

  it('is idempotent: a second run imports nothing and changes nothing', async () => {
    const first = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    const snapshot = JSON.stringify(svc.db.prepare(`SELECT * FROM sprints ORDER BY id`).all())
    const second = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(second).toMatchObject({ state: 'already-imported', imported: first.imported, at: first.at, backup: first.backup })
    expect(JSON.stringify(svc.db.prepare(`SELECT * FROM sprints ORDER BY id`).all())).toBe(snapshot)
  })

  it('never overwrites a sprint PointZero already has', async () => {
    svc.upsertItem({ id: 'vf_draft', title: 'Edited in PointZero', problemStatement: 'newer', status: 'complete' })
    const r = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(r).toMatchObject({ imported: ROWS.length - 1, alreadyPresent: 1 })
    expect(svc.getItem('vf_draft')).toMatchObject({ title: 'Edited in PointZero', status: 'complete' })
  })

  it('picks up a Launch Kit saved to the legacy database after the import', async () => {
    await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(svc.getItem('vf_draft')!['buildKit']).toBeNull()
    const w = new Database(legacy)
    w.prepare(`UPDATE ${LEGACY_TABLE} SET build_kit_json = ? WHERE id = 'vf_draft'`).run(JSON.stringify({ documents: [], tasksCreated: 0, artifacts: { x: 1 } }))
    w.close()
    const r = await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })
    expect(r.kitsPickedUp).toBe(1)
    expect(svc.getItem('vf_draft')!['buildKit']).toMatchObject({ artifacts: { x: 1 } })
    // ...and never replaces a kit PointZero has
    expect((await importLegacySprints({ db: svc.db, home, legacyDbPath: legacy })).kitsPickedUp).toBe(0)
  })

  it('does nothing when there is no legacy database', async () => {
    const r = await importLegacySprints({ db: svc.db, home, legacyDbPath: join(tmp, 'absent.db') })
    expect(r.state).toBe('no-legacy')
    expect(svc.listItems()).toEqual([])
  })
})
