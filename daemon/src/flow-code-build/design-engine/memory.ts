/**
 * Design memory (spec §4.8).
 *
 * A log of directions proposed, chosen and rejected, fed back into later
 * direction generation so Build stops offering the same three looks on every
 * project. Without it, a model with a favourite — and they all have one —
 * proposes the same near-black-and-acid-accent for a climbing gym and a
 * mortgage calculator, and each run looks fine on its own.
 *
 * Summarised rather than replayed: the next prompt gets a few lines describing
 * what has already been tried, not the full JSON of ten directions. The point
 * is to rule things out, and a long list of prior work crowds out the brief it
 * is supposed to be serving.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import type { RunStore } from '../orchestrator/store.js'
import { paletteTemperature, contrastStrategy, type Direction } from './directions.js'

export interface DesignMemoryRow {
  id: string
  projectId: string
  runId: string
  directionId: string
  name: string
  signature: string
  density: string
  palette: string
  typeFamily: string
  chosen: number
  rejectedReason: string | null
  createdAt: string
}

/** Added by `migrateFlowCodeBuild`; kept here so the shape lives with its user. */
export const DESIGN_MEMORY_TABLE = `CREATE TABLE IF NOT EXISTS fcb_design_memory (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL,
  run_id          TEXT NOT NULL,
  direction_id    TEXT NOT NULL,
  name            TEXT NOT NULL,
  signature       TEXT NOT NULL,
  density         TEXT NOT NULL,
  palette         TEXT NOT NULL,
  type_family     TEXT NOT NULL,
  chosen          INTEGER NOT NULL DEFAULT 0,
  rejected_reason TEXT,
  created_at      TEXT NOT NULL
)`

/** The store exposes its database so memory can share the connection. */
interface StoreWithDb extends RunStore {
  __db?: Database.Database
}

function db(store: RunStore): Database.Database | null {
  return (store as StoreWithDb).__db ?? null
}

const summarise = (d: Direction): Omit<DesignMemoryRow, 'id' | 'projectId' | 'runId' | 'chosen' | 'rejectedReason' | 'createdAt'> => ({
  directionId: d.id,
  name: d.name,
  signature: d.signature.kind,
  density: d.layout.density,
  palette: `${paletteTemperature(d.palette.accent)}/${contrastStrategy(d.palette.surface, d.palette.text)}`,
  typeFamily: (d.type.sans.split(',')[0] ?? '').replace(/['"]/g, '').trim(),
})

export function recordDirections(store: RunStore, projectId: string, runId: string, directions: Direction[]): void {
  const conn = db(store)
  if (!conn) return
  const insert = conn.prepare(
    `INSERT INTO fcb_design_memory (id, project_id, run_id, direction_id, name, signature, density, palette, type_family, chosen, rejected_reason, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,0,NULL,?)`,
  )
  const now = new Date().toISOString()
  conn.transaction(() => {
    for (const d of directions) {
      const s = summarise(d)
      insert.run(randomUUID(), projectId, runId, s.directionId, s.name, s.signature, s.density, s.palette, s.typeFamily, now)
    }
  })()
}

export function recordChoice(store: RunStore, runId: string, directionId: string, rejectedReason?: string): void {
  const conn = db(store)
  if (!conn) return
  conn.prepare(`UPDATE fcb_design_memory SET chosen = 1 WHERE run_id = ? AND direction_id = ?`).run(runId, directionId)
  if (rejectedReason) {
    conn.prepare(`UPDATE fcb_design_memory SET rejected_reason = ? WHERE run_id = ? AND direction_id != ?`)
      .run(rejectedReason, runId, directionId)
  }
}

/**
 * A few lines naming what has already been offered on this project.
 *
 * Scoped to the project rather than to everything the user has ever built: a
 * global memory would eventually rule out every reasonable choice, which is a
 * different failure from proposing the same thing twice.
 */
export function recentlyUsedSummary(store: RunStore, projectId: string, limit = 9): string {
  const conn = db(store)
  if (!conn) return ''
  const rows = conn.prepare(
    `SELECT name, signature, density, palette, type_family, chosen FROM fcb_design_memory
     WHERE project_id = ? ORDER BY created_at DESC LIMIT ?`,
  ).all(projectId, limit) as Array<Record<string, unknown>>

  if (rows.length === 0) return ''
  return rows.map((r) =>
    `- "${r.name}" — ${r.signature} signature, ${r.density}, ${r.palette} palette, ${r.type_family}`
    + `${r.chosen ? ' (chosen)' : ''}`,
  ).join('\n')
}
