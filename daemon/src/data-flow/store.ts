// daemon/src/data-flow/store.ts
//
// The only code that reads or writes the Data Flow database.
//
// ── A board is a dataset and the charts made from it ─────────────────────────
//
// Not a chart. Charts describe the columns of one dataset, so a chart saved
// without its data is a chart of nothing — and somebody reopening it would get
// an empty frame with a title. Keeping them together is what makes "see the
// graphs I made earlier" mean opening the work rather than the picture of it.
//
// ── A limit, stated in the refusal ───────────────────────────────────────────
//
// A board is one row in SQLite, so a very large dataset is one very large row.
// The cap is enforced here and the refusal says the actual size, because
// "too large" with no number is something nobody can act on.

import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { initDataFlowDb } from './db.js'

/** Past this a board is slow to read, slow to write and slow to send. The
 *  browser's own ingestion cap is 25MB of raw file; this is the stored JSON,
 *  which is larger for the same data. */
export const MAX_BOARD_BYTES = 40 * 1024 * 1024

export interface BoardSummary {
  id: string
  name: string
  sourceType: string
  sourceFileName: string | null
  rowCount: number
  fieldCount: number
  chartCount: number
  createdAt: number
  updatedAt: number
}

export interface Board extends BoardSummary {
  /** The rows exactly as they arrived, plus the field definitions. */
  dataset: unknown
  charts: unknown[]
  read: unknown
}

export interface SaveBoardInput {
  name: string
  sourceType: string
  sourceFileName?: string | null
  rowCount: number
  fieldCount: number
  dataset: unknown
  charts: unknown[]
  read?: unknown
}

type Row = {
  id: string
  name: string
  source_type: string
  source_file_name: string | null
  row_count: number
  field_count: number
  chart_count: number
  dataset_json: string
  charts_json: string
  read_json: string | null
  created_at: number
  updated_at: number
}

const summaryOf = (r: Omit<Row, 'dataset_json' | 'charts_json' | 'read_json'>): BoardSummary => ({
  id: r.id,
  name: r.name,
  sourceType: r.source_type,
  sourceFileName: r.source_file_name,
  rowCount: r.row_count,
  fieldCount: r.field_count,
  chartCount: r.chart_count,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export function openDataFlowStore(path: string): DataFlowStore {
  return new DataFlowStore(new Database(path))
}

export class DataFlowStore {
  private readonly db: Database.Database

  constructor(db: Database.Database) {
    this.db = db
    initDataFlowDb(db)
  }

  close(): void {
    try { this.db.close() } catch { /* already closed */ }
  }

  /** Newest first, and without the rows — see the note in `db.ts`. */
  listBoards(): BoardSummary[] {
    const rows = this.db.prepare(`
      SELECT id, name, source_type, source_file_name, row_count, field_count,
             chart_count, created_at, updated_at
        FROM flow_data_flow_boards
       ORDER BY updated_at DESC
    `).all() as Array<Omit<Row, 'dataset_json' | 'charts_json' | 'read_json'>>
    return rows.map(summaryOf)
  }

  getBoard(id: string): Board | null {
    const r = this.db
      .prepare('SELECT * FROM flow_data_flow_boards WHERE id = ?')
      .get(id) as Row | undefined
    if (!r) return null
    return {
      ...summaryOf(r),
      dataset: JSON.parse(r.dataset_json),
      charts: JSON.parse(r.charts_json),
      read: r.read_json ? JSON.parse(r.read_json) : null,
    }
  }

  /** Throws with the actual size when a board is too large to store. */
  private checkSize(datasetJson: string, chartsJson: string): void {
    const bytes = Buffer.byteLength(datasetJson) + Buffer.byteLength(chartsJson)
    if (bytes > MAX_BOARD_BYTES) {
      throw new Error(
        `That board is ${(bytes / 1024 / 1024).toFixed(1)}MB, past the `
        + `${MAX_BOARD_BYTES / 1024 / 1024}MB a saved board can be. Chart a smaller extract, or `
        + 'filter the rows down before saving.')
    }
  }

  createBoard(input: SaveBoardInput): Board {
    const datasetJson = JSON.stringify(input.dataset)
    const chartsJson = JSON.stringify(input.charts ?? [])
    this.checkSize(datasetJson, chartsJson)

    const now = Date.now()
    const id = randomUUID()
    this.db.prepare(`
      INSERT INTO flow_data_flow_boards (
        id, name, source_type, source_file_name, row_count, field_count,
        chart_count, dataset_json, charts_json, read_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.name,
      input.sourceType,
      input.sourceFileName ?? null,
      input.rowCount,
      input.fieldCount,
      (input.charts ?? []).length,
      datasetJson,
      chartsJson,
      input.read ? JSON.stringify(input.read) : null,
      now,
      now,
    )
    return this.getBoard(id)!
  }

  /**
   * Update a board in place.
   *
   * The dataset is optional: renaming a board or changing its charts must not
   * require sending every row back, which on a large board is the difference
   * between a save that is instant and one that is not.
   */
  updateBoard(id: string, patch: Partial<SaveBoardInput>): Board | null {
    const existing = this.db
      .prepare('SELECT * FROM flow_data_flow_boards WHERE id = ?')
      .get(id) as Row | undefined
    if (!existing) return null

    const datasetJson = patch.dataset !== undefined
      ? JSON.stringify(patch.dataset)
      : existing.dataset_json
    const chartsJson = patch.charts !== undefined
      ? JSON.stringify(patch.charts)
      : existing.charts_json
    this.checkSize(datasetJson, chartsJson)

    this.db.prepare(`
      UPDATE flow_data_flow_boards
         SET name = ?, source_type = ?, source_file_name = ?, row_count = ?,
             field_count = ?, chart_count = ?, dataset_json = ?, charts_json = ?,
             read_json = ?, updated_at = ?
       WHERE id = ?
    `).run(
      patch.name ?? existing.name,
      patch.sourceType ?? existing.source_type,
      patch.sourceFileName !== undefined ? patch.sourceFileName : existing.source_file_name,
      patch.rowCount ?? existing.row_count,
      patch.fieldCount ?? existing.field_count,
      patch.charts !== undefined ? patch.charts.length : existing.chart_count,
      datasetJson,
      chartsJson,
      patch.read !== undefined
        ? (patch.read ? JSON.stringify(patch.read) : null)
        : existing.read_json,
      Date.now(),
      id,
    )
    return this.getBoard(id)
  }

  /** True when a board was there to delete, so the caller can tell a removal
   *  from a board that was already gone. */
  deleteBoard(id: string): boolean {
    const r = this.db.prepare('DELETE FROM flow_data_flow_boards WHERE id = ?').run(id)
    return r.changes > 0
  }
}
