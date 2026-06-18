import Database from 'better-sqlite3'
import { join } from 'node:path'

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS orders (
    id            TEXT PRIMARY KEY,
    intent_id     TEXT NOT NULL UNIQUE,
    symbol        TEXT NOT NULL,
    side          TEXT NOT NULL,
    quantity      INTEGER NOT NULL,
    filled_qty    INTEGER DEFAULT 0,
    entry_price   REAL NOT NULL,
    stop_loss     REAL DEFAULT 0,
    take_profit   REAL DEFAULT 0,
    fill_price    REAL,
    status        TEXT NOT NULL DEFAULT 'pending',
    environment   TEXT NOT NULL DEFAULT 'sim',
    strategy_id   TEXT,
    regime        TEXT,
    source_mode   TEXT,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL,
    closed_at     TEXT,
    close_reason  TEXT,
    realized_pnl  REAL,
    metadata      TEXT DEFAULT '{}'
  )`,

  `CREATE TABLE IF NOT EXISTS fills (
    id          TEXT PRIMARY KEY,
    order_id    TEXT NOT NULL REFERENCES orders(id),
    intent_id   TEXT NOT NULL,
    symbol      TEXT NOT NULL,
    side        TEXT NOT NULL,
    qty         INTEGER NOT NULL,
    price       REAL NOT NULL,
    realized_pnl REAL,
    filled_at   TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS events (
    id          TEXT PRIMARY KEY,
    order_id    TEXT,
    intent_id   TEXT,
    event_type  TEXT NOT NULL,
    payload     TEXT DEFAULT '{}',
    occurred_at TEXT NOT NULL
  )`,
]

let _db: Database.Database | null = null

export function getDb(): Database.Database {
  if (_db) return _db
  const dbPath = process.env['BRIDGE_DB_PATH'] ?? join(process.cwd(), 'bridge.db')
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  for (const stmt of SCHEMA) db.prepare(stmt).run()
  _db = db
  return db
}

export function newId(prefix = 'br'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}
