// daemon/src/globe/db.ts
import type Database from 'better-sqlite3'

export function initGlobeTables(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS globe_places (
      id         TEXT PRIMARY KEY,
      name       TEXT NOT NULL,
      lat        REAL NOT NULL,
      lng        REAL NOT NULL,
      sort_idx   INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS globe_saved_routes (
      id          TEXT PRIMARY KEY,
      origin      TEXT NOT NULL,
      dest        TEXT NOT NULL,
      trip_type   TEXT NOT NULL DEFAULT 'round-trip',
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS globe_price_watches (
      id            TEXT PRIMARY KEY,
      origin        TEXT NOT NULL,
      dest          TEXT NOT NULL,
      depart_date   TEXT NOT NULL,
      return_date   TEXT,
      trip_type     TEXT NOT NULL DEFAULT 'round-trip',
      target_price  REAL,
      current_price REAL,
      lowest_seen   REAL,
      last_checked  TEXT,
      triggered     INTEGER NOT NULL DEFAULT 0,
      tg_remind     INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS globe_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)
}
