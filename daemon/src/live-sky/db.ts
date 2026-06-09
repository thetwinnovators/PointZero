// daemon/src/live-sky/db.ts
import type Database from 'better-sqlite3'

export function initLiveSkyTables(db: Database.Database): void {
  const addColumn = (sql: string) => {
    try { db.prepare(sql).run() } catch (e: any) {
      if (!String(e?.message ?? '').includes('duplicate column name')) throw e
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS live_sky_route_cache (
      callsign    TEXT PRIMARY KEY,
      origin      TEXT,
      destination TEXT,
      fetched_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS live_sky_tracked (
      callsign   TEXT PRIMARY KEY,
      added_at   TEXT NOT NULL,
      label      TEXT
    );

    CREATE TABLE IF NOT EXISTS live_sky_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  // Seed defaults if missing
  const upsertSetting = db.prepare(
    `INSERT OR IGNORE INTO live_sky_settings (key, value) VALUES (?, ?)`
  )
  upsertSetting.run('nearby_radius_km', '50')
  upsertSetting.run('refresh_interval_s', '30')
  upsertSetting.run('active_filters', JSON.stringify(['routes','places','alerts','nearby']))
  void addColumn // satisfies linter
}
