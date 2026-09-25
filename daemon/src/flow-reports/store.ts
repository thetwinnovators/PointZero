// daemon/src/flow-reports/store.ts
//
// The only code that reads or writes the Flow Reports database.
//
// ── The projection is the privacy control ────────────────────────────────────
//
// `listProjects` returns a shape with no `repositoryPath` on it. That is not a
// convenience — it is the control. The index page renders this list, so a path
// here would put the user's directory layout on screen and into every
// screenshot of it. A caller that genuinely needs the path asks `getProject`,
// which is used by the run pipeline and nothing that renders.
//
// ── Null scores survive ──────────────────────────────────────────────────────
//
// Every read of `score` goes through `numberOrNull`. SQLite hands back `null`
// faithfully, but a `?? 0` anywhere in this file would turn "could not be
// assessed" into "scored zero" — a report condemning a project it never
// managed to look at. The tests pin it.

import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { initFlowReportDb } from './db.js'
import type { Comprehension } from './comprehend/understand.js'
import {
  ANALYSIS_VERSION, REPORT_CATEGORIES, DEFAULT_SETTINGS, findingKey,
  type AnalysisSettings, type AnalysisError, type AnalysisWarning,
  type FindingStatus, type FlowReportProject, type FlowReportRun,
  type ReportArtifact, type ReportSectionResult, type ReportSummary,
  type RunEvent, type RunStatus,
} from './types.js'

/** What the index page is allowed to see. No path, by construction. */
export type ProjectListItem = Omit<FlowReportProject, 'repositoryPath'>

export interface CreateProjectInput {
  name: string
  repositoryDisplayName: string
  repositoryPath: string
  settings?: AnalysisSettings
}

export interface RunPatch {
  status?: RunStatus
  progress?: number
  currentStage?: string | null
  startedAt?: string | null
  completedAt?: string | null
  durationMs?: number | null
  summary?: ReportSummary | null
  comprehension?: Comprehension | null
  warnings?: AnalysisWarning[]
  errors?: AnalysisError[]
}

const iso = (ms: number | null): string | null => (ms === null ? null : new Date(ms).toISOString())
const ms = (s: string | null | undefined): number | null => (s ? Date.parse(s) : null)

/** SQLite returns null faithfully; this exists so no call site is tempted to
 *  write `?? 0` and quietly turn an absence into a judgement. */
const numberOrNull = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v)

const parse = <T>(text: string | null | undefined, fallback: T): T => {
  if (!text) return fallback
  try { return JSON.parse(text) as T } catch { return fallback }
}

/**
 * Open the store on a file, the way every other domain in this daemon is
 * constructed.
 *
 * The constructor still takes a connection, because a test wants an in-memory
 * one and should not have to invent a path to get it.
 */
export function openFlowReportStore(path: string): FlowReportStore {
  return new FlowReportStore(new Database(path))
}

export class FlowReportStore {
  private readonly db: Database.Database

  constructor(db: Database.Database) {
    this.db = db
    initFlowReportDb(db)
  }

  close(): void {
    try { this.db.close() } catch { /* already closed */ }
  }

  // ── Projects ──────────────────────────────────────────────────────────────

  createProject(input: CreateProjectInput): FlowReportProject {
    const existing = this.db
      .prepare('SELECT id FROM flow_report_projects WHERE name = ?')
      .get(input.name)
    if (existing) {
      throw new Error(`A report project called "${input.name}" already exists.`)
    }

    const now = Date.now()
    const id = randomUUID()
    const settings = input.settings ?? DEFAULT_SETTINGS
    this.db.prepare(`
      INSERT INTO flow_report_projects
        (id, name, repository_display_name, repository_path, settings_json,
         latest_run_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(id, input.name, input.repositoryDisplayName, input.repositoryPath,
      JSON.stringify(settings), now, now)

    return this.getProject(id)!
  }

  getProject(id: string): FlowReportProject | null {
    const row = this.db.prepare('SELECT * FROM flow_report_projects WHERE id = ?').get(id) as any
    return row ? this.toProject(row) : null
  }

  listProjects(): ProjectListItem[] {
    const rows = this.db
      .prepare('SELECT * FROM flow_report_projects ORDER BY created_at DESC')
      .all() as any[]
    return rows.map((r) => {
      // Destructured off rather than deleted, so a future field cannot be
      // forgotten into the projection by accident.
      const { repositoryPath: _omitted, ...rest } = this.toProject(r)
      void _omitted
      return rest
    })
  }

  renameProject(id: string, name: string): void {
    const clash = this.db
      .prepare('SELECT id FROM flow_report_projects WHERE name = ? AND id <> ?')
      .get(name, id)
    if (clash) throw new Error(`A report project called "${name}" already exists.`)
    this.db.prepare('UPDATE flow_report_projects SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, Date.now(), id)
  }

  updateSettings(id: string, settings: AnalysisSettings): void {
    this.db.prepare('UPDATE flow_report_projects SET settings_json = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(settings), Date.now(), id)
  }

  /** Removes the project and everything that belonged to it. There is no
   *  orphan state worth keeping: a run without its project cannot be read. */
  deleteProject(id: string): void {
    const tx = this.db.transaction((projectId: string) => {
      const runs = this.db.prepare('SELECT id FROM flow_report_runs WHERE project_id = ?')
        .all(projectId) as Array<{ id: string }>
      const delSections = this.db.prepare('DELETE FROM flow_report_sections WHERE run_id = ?')
      const delArtifacts = this.db.prepare('DELETE FROM flow_report_artifacts WHERE run_id = ?')
      const delEvents = this.db.prepare('DELETE FROM flow_report_events WHERE run_id = ?')
      const delStatus = this.db.prepare('DELETE FROM flow_report_finding_status WHERE run_id = ?')
      for (const r of runs) {
        delSections.run(r.id)
        delArtifacts.run(r.id)
        delEvents.run(r.id)
        delStatus.run(r.id)
      }
      this.db.prepare('DELETE FROM flow_report_runs WHERE project_id = ?').run(projectId)
      this.db.prepare('DELETE FROM flow_report_projects WHERE id = ?').run(projectId)
    })
    tx(id)
  }

  // ── Runs ──────────────────────────────────────────────────────────────────

  createRun(projectId: string): FlowReportRun {
    const now = Date.now()
    const id = randomUUID()
    const tx = this.db.transaction(() => {
      this.db.prepare(`
        INSERT INTO flow_report_runs
          (id, project_id, status, progress, current_stage, analysis_version,
           warnings_json, errors_json, created_at, updated_at)
        VALUES (?, ?, 'queued', 0, NULL, ?, '[]', '[]', ?, ?)
      `).run(id, projectId, ANALYSIS_VERSION, now, now)
      this.db.prepare('UPDATE flow_report_projects SET latest_run_id = ?, updated_at = ? WHERE id = ?')
        .run(id, now, projectId)
    })
    tx()
    return this.getRun(id)!
  }

  getRun(id: string): FlowReportRun | null {
    const row = this.db.prepare('SELECT * FROM flow_report_runs WHERE id = ?').get(id) as any
    if (!row) return null

    const sectionRows = this.db
      .prepare('SELECT * FROM flow_report_sections WHERE run_id = ?')
      .all(id) as any[]
    // Ordered by the canonical category list rather than by insert order, so a
    // report reads the same however the analysers happened to finish.
    // Decisions made by hand, laid over the analysis as it was stored. Applied
    // on the way out rather than written into the findings blob: the blob is
    // what the run measured, and re-reading it must not be able to lose a
    // decision or to disguise one as something an analyser found.
    const decided = this.findingStatuses(id)
    const sections = sectionRows
      .map((s) => this.toSection(s))
      .map((s) => (decided.size === 0 ? s : {
        ...s,
        findings: s.findings.map((f) => {
          const status = decided.get(`${s.category}::${findingKey(f)}`)
          return status ? { ...f, status } : f
        }),
      }))
      .sort((a, b) =>
        REPORT_CATEGORIES.indexOf(a.category) - REPORT_CATEGORIES.indexOf(b.category))

    const artifacts = (this.db
      .prepare('SELECT * FROM flow_report_artifacts WHERE run_id = ? ORDER BY created_at')
      .all(id) as any[]).map((a) => this.toArtifact(a))

    return {
      id: row.id,
      projectId: row.project_id,
      status: row.status as RunStatus,
      progress: Number(row.progress),
      currentStage: row.current_stage ?? null,
      startedAt: iso(numberOrNull(row.started_at)),
      completedAt: iso(numberOrNull(row.completed_at)),
      durationMs: numberOrNull(row.duration_ms),
      analysisVersion: row.analysis_version,
      summary: parse<ReportSummary | null>(row.summary_json, null),
      comprehension: parse<Comprehension | null>(row.comprehension_json, null),
      sections,
      warnings: parse<AnalysisWarning[]>(row.warnings_json, []),
      errors: parse<AnalysisError[]>(row.errors_json, []),
      artifacts,
      createdAt: new Date(Number(row.created_at)).toISOString(),
      updatedAt: new Date(Number(row.updated_at)).toISOString(),
    }
  }

  // ── Decisions about a finding ─────────────────────────────────────────────
  //
  // Scoped to one run by the primary key, which is the contract this feature
  // makes: marking something resolved says work was done, and only a fresh scan
  // can confirm that. So it changes this report and reaches neither the scans
  // before it nor the ones after.

  /** Every decision on this run, keyed `category::findingKey`. */
  findingStatuses(runId: string): Map<string, FindingStatus> {
    const rows = this.db
      .prepare('SELECT category, finding_key, status FROM flow_report_finding_status WHERE run_id = ?')
      .all(runId) as Array<{ category: string; finding_key: string; status: string }>
    return new Map(rows.map((r) => [`${r.category}::${r.finding_key}`, r.status as FindingStatus]))
  }

  /**
   * Record a decision, or withdraw one.
   *
   * `open` deletes the row rather than storing it. Absence already means open,
   * and two ways to spell the same state is how a filter starts disagreeing
   * with a count.
   */
  setFindingStatus(
    runId: string, category: string, key: string, status: FindingStatus,
  ): void {
    if (status === 'open') {
      this.db.prepare(`DELETE FROM flow_report_finding_status
        WHERE run_id = ? AND category = ? AND finding_key = ?`).run(runId, category, key)
      return
    }
    this.db.prepare(`
      INSERT INTO flow_report_finding_status (run_id, category, finding_key, status, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (run_id, category, finding_key)
      DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
    `).run(runId, category, key, status, Date.now())
  }

  listRuns(projectId: string, limit = 20): FlowReportRun[] {
    const ids = this.db
      .prepare('SELECT id FROM flow_report_runs WHERE project_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(projectId, limit) as Array<{ id: string }>
    return ids.map((r) => this.getRun(r.id)!).filter(Boolean)
  }

  updateRun(id: string, patch: RunPatch): void {
    const sets: string[] = []
    const args: unknown[] = []
    const put = (col: string, value: unknown): void => { sets.push(`${col} = ?`); args.push(value) }

    if (patch.status !== undefined) put('status', patch.status)
    if (patch.progress !== undefined) put('progress', patch.progress)
    if (patch.currentStage !== undefined) put('current_stage', patch.currentStage)
    if (patch.startedAt !== undefined) put('started_at', ms(patch.startedAt))
    if (patch.completedAt !== undefined) put('completed_at', ms(patch.completedAt))
    if (patch.durationMs !== undefined) put('duration_ms', patch.durationMs)
    if (patch.summary !== undefined) put('summary_json', patch.summary ? JSON.stringify(patch.summary) : null)
    if (patch.comprehension !== undefined) {
      put('comprehension_json',
        patch.comprehension ? JSON.stringify(patch.comprehension) : null)
    }
    if (patch.warnings !== undefined) put('warnings_json', JSON.stringify(patch.warnings))
    if (patch.errors !== undefined) put('errors_json', JSON.stringify(patch.errors))
    if (sets.length === 0) return

    put('updated_at', Date.now())
    args.push(id)
    this.db.prepare(`UPDATE flow_report_runs SET ${sets.join(', ')} WHERE id = ?`).run(...args)
  }

  // ── Sections ──────────────────────────────────────────────────────────────

  /**
   * The score alone, when a decision changed the arithmetic and nothing else.
   *
   * Deliberately not `saveSection`: that writes `findings_json` as well, which
   * would fold a person's decision into the stored analysis. The findings blob
   * has to keep saying what the run measured, so the decision stays in its own
   * table and only the derived number is written back.
   */
  setSectionScore(runId: string, category: string, score: number | null): void {
    this.db.prepare('UPDATE flow_report_sections SET score = ? WHERE run_id = ? AND category = ?')
      .run(score === null ? null : score, runId, category)
  }

  /** Upserts, so a section can be written when it starts and again when it
   *  finishes without the run accumulating two versions of it. */
  saveSection(runId: string, section: ReportSectionResult): void {
    this.db.prepare(`
      INSERT INTO flow_report_sections
        (run_id, category, status, score, summary, findings_json, limitations_json,
         reason, started_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(run_id, category) DO UPDATE SET
        status = excluded.status,
        score = excluded.score,
        summary = excluded.summary,
        findings_json = excluded.findings_json,
        limitations_json = excluded.limitations_json,
        reason = excluded.reason,
        started_at = excluded.started_at,
        completed_at = excluded.completed_at
    `).run(
      runId,
      section.category,
      section.status,
      // Passed through untouched. `?? 0` here is the bug this whole module is
      // shaped to avoid.
      section.score === null ? null : section.score,
      section.summary,
      JSON.stringify(section.findings),
      JSON.stringify(section.limitations),
      section.reason ?? null,
      ms(section.startedAt),
      ms(section.completedAt),
    )
  }

  // ── Artifacts ─────────────────────────────────────────────────────────────

  saveArtifact(runId: string, artifact: ReportArtifact): void {
    // One artifact per format per run. A re-render that appended instead of
    // replacing would put two download buttons for the same file on the page,
    // and the reader would have no way to tell which was current.
    this.db.prepare('DELETE FROM flow_report_artifacts WHERE run_id = ? AND format = ?')
      .run(runId, artifact.format)
    this.db.prepare(`
      INSERT INTO flow_report_artifacts
        (id, run_id, format, filename, storage_reference, bytes, sha256, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(randomUUID(), runId, artifact.format, artifact.filename,
      artifact.storageReference, artifact.bytes, artifact.sha256,
      Date.parse(artifact.createdAt))
  }

  // ── Events ────────────────────────────────────────────────────────────────

  appendEvent(runId: string, level: RunEvent['level'], stage: string | null, message: string): void {
    this.db.prepare(`
      INSERT INTO flow_report_events (run_id, level, stage, message, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(runId, level, stage, message, Date.now())
  }

  /** Oldest first, capped. A long run can emit thousands of lines and the
   *  diagnostic panel only ever shows a window of them. */
  listEvents(runId: string, limit = 200): RunEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM flow_report_events WHERE run_id = ? ORDER BY id LIMIT ?')
      .all(runId, limit) as any[]
    return rows.map((r) => ({
      id: Number(r.id),
      runId: r.run_id,
      level: r.level,
      stage: r.stage ?? null,
      message: r.message,
      createdAt: new Date(Number(r.created_at)).toISOString(),
    }))
  }

  // ── Row mapping ───────────────────────────────────────────────────────────

  private toProject(row: any): FlowReportProject {
    return {
      id: row.id,
      name: row.name,
      repositoryDisplayName: row.repository_display_name,
      repositoryPath: row.repository_path,
      settings: parse<AnalysisSettings>(row.settings_json, DEFAULT_SETTINGS),
      latestRunId: row.latest_run_id ?? null,
      createdAt: new Date(Number(row.created_at)).toISOString(),
      updatedAt: new Date(Number(row.updated_at)).toISOString(),
    }
  }

  private toSection(row: any): ReportSectionResult {
    return {
      category: row.category,
      status: row.status,
      score: numberOrNull(row.score),
      summary: row.summary ?? '',
      findings: parse(row.findings_json, []),
      limitations: parse(row.limitations_json, []),
      reason: row.reason ?? undefined,
      startedAt: iso(numberOrNull(row.started_at)) ?? undefined,
      completedAt: iso(numberOrNull(row.completed_at)) ?? undefined,
    }
  }

  private toArtifact(row: any): ReportArtifact {
    return {
      format: row.format,
      filename: row.filename,
      storageReference: row.storage_reference,
      bytes: Number(row.bytes),
      sha256: row.sha256,
      createdAt: new Date(Number(row.created_at)).toISOString(),
    }
  }
}
