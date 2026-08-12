// daemon/src/venture-flow/ventureFlowService.ts
import Database from 'better-sqlite3'
import { initVentureFlowDb } from './db.js'

export interface VentureFlowItem {
  id: string
  title: string
  problemStatement: string
  status:
    | 'proposed' | 'draft' | 'running' | 'complete' | 'failed' | 'partial'
    | 'legacy' | 'validated' | 'parked' | 'dropped'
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

  // ── Stage data ──
  stage1: any | null
  stage2: any | null
  stage3: any | null
  stage4: any | null
  stage5: any | null
  stage6: any | null
  stageErrors: Record<string, string | null>
  stageRaw: Record<string, string>
  compositeScore: number | null
  schemaVersion: number
  deepResearchEnabled: boolean
  source: string | null

  // ── AI-generated free-text fields ──
  aiConcept:         string | null
  userTestingNotes:  string | null
  prdNotes:          string | null
  techSpecNotes:     string | null

  // ── Problem discovery (follow-up questions + target-user interview) ──
  followUpQuestions: string | null
  problemDiscovery:  string | null

  // ── Deterministic verdict (computed client-side on sprint completion) ──
  verdict:           string | null
  verdictRationale:  string | null
  /** Build Kit record { generatedAt, documents, tasksCreated } — null until generated. */
  buildKit?:         any | null
  /** Competitive-research markdown (SearXNG-cited synthesis; user-editable). */
  competitiveResearch?: string | null
  /** Intent-driven discovery markdown — the pressure-test that runs before the
   *  venture stages (intent ladder, anti-goals + guardrails, futures wheel,
   *  verdict). User-editable; the Venture flow reads its structured slice. */
  intentDiscovery?: string | null
}

function rowToItem(row: any): VentureFlowItem {
  const parseJson = (s: any, fallback: any) => {
    if (s == null) return fallback
    try { return JSON.parse(s) } catch { return fallback }
  }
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
    assumptions:      parseJson(row.assumptions_json,      []),
    evidenceSummary:  parseJson(row.evidence_summary_json, []),
    toolsUsed:        parseJson(row.tools_used_json,       []),
    runLogs:          parseJson(row.run_logs_json,         []),
    error:            row.error_message ?? null,
    createdAt:        row.created_at,
    updatedAt:        row.updated_at,

    stage1:              parseJson(row.stage1_json, null),
    stage2:              parseJson(row.stage2_json, null),
    stage3:              parseJson(row.stage3_json, null),
    stage4:              parseJson(row.stage4_json, null),
    stage5:              parseJson(row.stage5_json, null),
    stage6:              parseJson(row.stage6_json, null),
    stageErrors:         parseJson(row.stage_errors_json, {}),
    stageRaw:            parseJson(row.stage_raw_json, {}),
    compositeScore:      row.composite_score ?? null,
    schemaVersion:       row.schema_version ?? 2,
    deepResearchEnabled: !!row.deep_research_enabled,
    source:              row.source ?? null,

    aiConcept:           row.ai_concept         ?? null,
    userTestingNotes:    row.user_testing_notes  ?? null,
    prdNotes:            row.prd_notes           ?? null,
    techSpecNotes:       row.tech_spec_notes     ?? null,

    followUpQuestions:   row.followup_questions_json ?? null,
    problemDiscovery:    row.problem_discovery       ?? null,

    verdict:             row.verdict           ?? null,
    verdictRationale:    row.verdict_rationale ?? null,
    buildKit:            parseJson(row.build_kit_json, null),
    competitiveResearch: row.competitive_research ?? null,
    intentDiscovery:     row.intent_discovery ?? null,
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

  upsertItem(item: VentureFlowItem & Record<string, any>): VentureFlowItem {
    const now = new Date().toISOString()
    this.db.prepare(`INSERT INTO venture_flow_items (
      id, title, problem_statement, status, wedge, idea_score,
      short_summary, concept_title, markdown_output,
      assumptions_json, evidence_summary_json, tools_used_json, run_logs_json,
      error_message, created_at, updated_at,
      stage1_json, stage2_json, stage3_json, stage4_json, stage5_json, stage6_json,
      stage_errors_json, stage_raw_json,
      composite_score, schema_version, deep_research_enabled, source,
      ai_concept, user_testing_notes, prd_notes, tech_spec_notes,
      followup_questions_json, problem_discovery, verdict, verdict_rationale, build_kit_json,
      competitive_research, intent_discovery
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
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
      updated_at            = excluded.updated_at,
      stage1_json           = excluded.stage1_json,
      stage2_json           = excluded.stage2_json,
      stage3_json           = excluded.stage3_json,
      stage4_json           = excluded.stage4_json,
      stage5_json           = excluded.stage5_json,
      stage6_json           = excluded.stage6_json,
      stage_errors_json     = excluded.stage_errors_json,
      stage_raw_json        = excluded.stage_raw_json,
      composite_score       = excluded.composite_score,
      schema_version        = excluded.schema_version,
      deep_research_enabled = excluded.deep_research_enabled,
      source                = excluded.source,
      ai_concept            = excluded.ai_concept,
      user_testing_notes    = excluded.user_testing_notes,
      prd_notes             = excluded.prd_notes,
      tech_spec_notes       = excluded.tech_spec_notes,
      followup_questions_json = excluded.followup_questions_json,
      problem_discovery     = excluded.problem_discovery,
      verdict               = excluded.verdict,
      verdict_rationale     = excluded.verdict_rationale,
      build_kit_json        = excluded.build_kit_json,
      competitive_research  = excluded.competitive_research,
      intent_discovery      = excluded.intent_discovery`).run(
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
      item.stage1 == null ? null : JSON.stringify(item.stage1),
      item.stage2 == null ? null : JSON.stringify(item.stage2),
      item.stage3 == null ? null : JSON.stringify(item.stage3),
      item.stage4 == null ? null : JSON.stringify(item.stage4),
      item.stage5 == null ? null : JSON.stringify(item.stage5),
      item.stage6 == null ? null : JSON.stringify(item.stage6),
      JSON.stringify(item.stageErrors ?? {}),
      JSON.stringify(item.stageRaw ?? {}),
      item.compositeScore ?? null,
      item.schemaVersion ?? 2,
      item.deepResearchEnabled ? 1 : 0,
      item.source ?? null,
      item.aiConcept        ?? null,
      item.userTestingNotes ?? null,
      item.prdNotes         ?? null,
      item.techSpecNotes    ?? null,
      item.followUpQuestions ?? null,
      item.problemDiscovery  ?? null,
      item.verdict           ?? null,
      item.verdictRationale  ?? null,
      item.buildKit == null ? null : JSON.stringify(item.buildKit),
      item.competitiveResearch ?? null,
      item.intentDiscovery ?? null,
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
