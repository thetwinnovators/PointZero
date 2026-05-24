// daemon/src/venture-flow/ventureFlowService.ts
import Database from 'better-sqlite3'
import { initVentureFlowDb } from './db.js'

export interface VentureFlowItem {
  id: string
  title: string
  problemStatement: string
  status: 'draft' | 'running' | 'complete' | 'failed'
  wedge: string | null
  ideaScore: number | null
  shortSummary: string | null
  conceptTitle: string | null
  markdownOutput: string | null
  assumptions: string[]
  evidenceSummary: string[]
  toolsUsed: string[]
  runLogs: string[]
  error: string | null
  createdAt: string
  updatedAt: string
}

function rowToItem(row: any): VentureFlowItem {
  return {
    id:               row.id,
    title:            row.title,
    problemStatement: row.problem_statement,
    status:           row.status,
    wedge:            row.wedge ?? null,
    ideaScore:        row.idea_score ?? null,
    shortSummary:     row.short_summary ?? null,
    conceptTitle:     row.concept_title ?? null,
    markdownOutput:   row.markdown_output ?? null,
    assumptions:      JSON.parse(row.assumptions_json || '[]'),
    evidenceSummary:  JSON.parse(row.evidence_summary_json || '[]'),
    toolsUsed:        JSON.parse(row.tools_used_json || '[]'),
    runLogs:          JSON.parse(row.run_logs_json || '[]'),
    error:            row.error_message ?? null,
    createdAt:        row.created_at,
    updatedAt:        row.updated_at,
  }
}

export class VentureFlowService {
  private db: Database.Database

  constructor(dbPath: string) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    initVentureFlowDb(this.db)
  }

  listItems(opts: { limit?: number; offset?: number } = {}): VentureFlowItem[] {
    const limit  = opts.limit  ?? 100
    const offset = opts.offset ?? 0
    const rows = this.db.prepare(
      `SELECT * FROM venture_flow_items ORDER BY created_at DESC LIMIT ? OFFSET ?`
    ).all(limit, offset) as any[]
    return rows.map(rowToItem)
  }

  getItem(id: string): VentureFlowItem | null {
    const row = this.db.prepare(`SELECT * FROM venture_flow_items WHERE id = ?`).get(id)
    return row ? rowToItem(row) : null
  }

  upsertItem(item: VentureFlowItem): VentureFlowItem {
    const now = new Date().toISOString()
    this.db.prepare(`INSERT INTO venture_flow_items (
      id, title, problem_statement, status, wedge, idea_score,
      short_summary, concept_title, markdown_output,
      assumptions_json, evidence_summary_json, tools_used_json, run_logs_json,
      error_message, created_at, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      title                 = excluded.title,
      problem_statement     = excluded.problem_statement,
      status                = excluded.status,
      wedge                 = excluded.wedge,
      idea_score            = excluded.idea_score,
      short_summary         = excluded.short_summary,
      concept_title         = excluded.concept_title,
      markdown_output       = excluded.markdown_output,
      assumptions_json      = excluded.assumptions_json,
      evidence_summary_json = excluded.evidence_summary_json,
      tools_used_json       = excluded.tools_used_json,
      run_logs_json         = excluded.run_logs_json,
      error_message         = excluded.error_message,
      updated_at            = excluded.updated_at`).run(
      item.id,
      item.title,
      item.problemStatement,
      item.status,
      item.wedge ?? null,
      item.ideaScore ?? null,
      item.shortSummary ?? null,
      item.conceptTitle ?? null,
      item.markdownOutput ?? null,
      JSON.stringify(item.assumptions ?? []),
      JSON.stringify(item.evidenceSummary ?? []),
      JSON.stringify(item.toolsUsed ?? []),
      JSON.stringify(item.runLogs ?? []),
      item.error ?? null,
      item.createdAt ?? now,
      now,
    )
    return this.getItem(item.id)!
  }

  deleteItem(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM venture_flow_items WHERE id = ?`).run(id)
    return result.changes > 0
  }

  /** Bulk upsert for migration from localStorage */
  migrateItems(items: VentureFlowItem[]): void {
    const tx = this.db.transaction(() => {
      for (const item of items) this.upsertItem(item)
    })
    tx()
  }

  close(): void { this.db.close() }
}
