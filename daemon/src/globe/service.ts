// daemon/src/globe/service.ts
import Database from 'better-sqlite3'
import { initGlobeTables } from './db.js'

export class GlobeService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    initGlobeTables(this.db)
  }

  // ── Places ────────────────────────────────────────────────────────────────
  listPlaces() {
    return this.db.prepare('SELECT * FROM globe_places ORDER BY sort_idx ASC, created_at DESC').all()
  }
  addPlace(p: { id: string; name: string; lat: number; lng: number }) {
    this.db.prepare(
      'INSERT OR REPLACE INTO globe_places (id, name, lat, lng, sort_idx, created_at) VALUES (?, ?, ?, ?, 0, ?)'
    ).run(p.id, p.name, p.lat, p.lng, Date.now())
    return this.listPlaces()
  }
  deletePlace(id: string) {
    this.db.prepare('DELETE FROM globe_places WHERE id = ?').run(id)
    return this.listPlaces()
  }

  // ── Settings (home airport, etc.) ─────────────────────────────────────────
  getSetting(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM globe_settings WHERE key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  }
  setSetting(key: string, value: string) {
    this.db.prepare('INSERT OR REPLACE INTO globe_settings (key, value) VALUES (?, ?)').run(key, value)
  }
  deleteSetting(key: string) {
    this.db.prepare('DELETE FROM globe_settings WHERE key = ?').run(key)
  }

  // ── Saved routes ──────────────────────────────────────────────────────────
  listRoutes() {
    return this.db.prepare('SELECT * FROM globe_saved_routes ORDER BY created_at DESC').all()
  }
  addRoute(r: { id: string; origin: string; dest: string; tripType: string }) {
    // Deduplicate by origin+dest (upsert latest)
    this.db.prepare(
      'DELETE FROM globe_saved_routes WHERE origin = ? AND dest = ?'
    ).run(r.origin, r.dest)
    this.db.prepare(
      'INSERT INTO globe_saved_routes (id, origin, dest, trip_type, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(r.id, r.origin, r.dest, r.tripType, Date.now())
    return this.listRoutes()
  }
  deleteRoute(id: string) {
    this.db.prepare('DELETE FROM globe_saved_routes WHERE id = ?').run(id)
    return this.listRoutes()
  }

  // ── Price watches ─────────────────────────────────────────────────────────
  listWatches() {
    return this.db.prepare('SELECT * FROM globe_price_watches ORDER BY created_at DESC').all()
  }
  addWatch(w: Record<string, any>) {
    this.db.prepare(`
      INSERT OR REPLACE INTO globe_price_watches
        (id, origin, dest, depart_date, return_date, trip_type, target_price,
         current_price, lowest_seen, last_checked, triggered, tg_remind, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      w.id, w.origin, w.dest, w.departDate, w.returnDate ?? null,
      w.tripType ?? 'round-trip', w.targetPrice ?? null,
      w.currentPrice ?? null, w.lowestSeen ?? null, w.lastChecked ?? null,
      w.triggered ? 1 : 0, w.tgRemind ? 1 : 0, Date.now()
    )
    return this.listWatches()
  }
  patchWatch(id: string, updates: Record<string, any>) {
    const row = this.db.prepare('SELECT * FROM globe_price_watches WHERE id = ?').get(id) as any
    if (!row) return this.listWatches()
    const merged = {
      ...row,
      current_price: updates.currentPrice ?? row.current_price,
      lowest_seen:   updates.lowestSeen   ?? row.lowest_seen,
      last_checked:  updates.lastChecked  ?? row.last_checked,
      triggered:     updates.triggered    != null ? (updates.triggered ? 1 : 0) : row.triggered,
      tg_remind:     updates.tgRemind     != null ? (updates.tgRemind  ? 1 : 0) : row.tg_remind,
    }
    this.db.prepare(`
      UPDATE globe_price_watches SET
        current_price=?, lowest_seen=?, last_checked=?, triggered=?, tg_remind=?
      WHERE id=?
    `).run(merged.current_price, merged.lowest_seen, merged.last_checked, merged.triggered, merged.tg_remind, id)
    return this.listWatches()
  }
  deleteWatch(id: string) {
    this.db.prepare('DELETE FROM globe_price_watches WHERE id = ?').run(id)
    return this.listWatches()
  }

  close() {
    this.db.close()
  }
}
