/**
 * Reading and writing a run.
 *
 * The whole point of persisting phase nodes eagerly — all eight written when
 * the run is created, not as each is reached — is resume. A daemon that comes
 * back up can read the run and know both what happened and what was going to,
 * without replaying anything or inferring the plan from what is missing.
 *
 * Everything that comes back out is parsed against the contracts rather than
 * cast. These rows may have been written by an older version of this code, and
 * a schema that has moved on is exactly the case where a cast reads fine and
 * then fails three phases later with no clue where the bad value came from.
 */

import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import { z } from 'zod'
import {
  BuildInput, BuildProject, BuildRun, PhaseNode, PHASES, PHASE_DEPENDENCIES,
  type Phase, type PhaseStatus, type RunStatus, type RoleConfig,
} from '../contracts.js'

const now = (): string => new Date().toISOString()

export interface RunStore {
  /** The underlying connection, for modules that own their own tables. */
  __db?: import('better-sqlite3').Database
  createProject(input: { slug: string; name: string; workspacePath: string; settings?: Record<string, RoleConfig> }): BuildProject
  getProject(id: string): BuildProject | null
  getProjectBySlug(slug: string): BuildProject | null
  listProjects(): BuildProject[]
  renameProject(id: string, name: string): BuildProject | null
  /**
   * Remove a project and everything keyed to it, in one transaction.
   *
   * Returns what went, so the caller can say so rather than claiming it. Does
   * not touch the workspace on disk — that is the service's to remove, because
   * this module owns rows and knows nothing about directories.
   */
  deleteProject(id: string): { runs: number; rows: Record<string, number> } | null

  createRun(projectId: string, input: z.input<typeof BuildInput>): BuildRun
  getRun(id: string): BuildRun | null
  listRuns(projectId?: string): BuildRun[]
  setRunStatus(id: string, status: RunStatus, opts?: { currentPhase?: Phase | null; error?: string | null }): void
  /** Change the run's own input — how a Gate 0 decision is recorded. */
  updateRunInput(id: string, patch: Partial<z.input<typeof BuildInput>>): BuildRun | null

  nodes(runId: string): PhaseNode[]
  node(runId: string, phase: Phase): PhaseNode | null
  updateNode(runId: string, phase: Phase, patch: Partial<Omit<PhaseNode, 'id' | 'runId' | 'phase'>>): void
  /** Re-running a node puts everything downstream back to pending (spec §5). */
  invalidateFrom(runId: string, phase: Phase): Phase[]

  recordArtifact(runId: string, phase: Phase, kind: string, path: string): void
  artifacts(runId: string): Array<{ id: string; phase: string; kind: string; path: string; createdAt: string }>

  recordToolCall(call: {
    runId: string; phase: Phase; tool: string; args: unknown
    result?: unknown; error?: string; durationMs?: number; approvalId?: string
  }): void
  toolCalls(runId: string): Array<{ tool: string; phase: string; error: string | null; durationMs: number | null; createdAt: string }>
}

const json = (v: unknown): string => JSON.stringify(v ?? null)

/** Results are an audit trail, not a cache; a huge one helps nobody. */
const truncate = (v: unknown, max = 4_000): string => {
  const s = JSON.stringify(v ?? null)
  return s.length > max ? `${s.slice(0, max)}…"[truncated]"` : s
}

export function createRunStore(db: Database.Database): RunStore {
  const q = {
    insProject: db.prepare(`INSERT INTO fcb_projects (id, slug, name, workspace_path, settings_json, created_at) VALUES (?,?,?,?,?,?)`),
    getProject: db.prepare(`SELECT * FROM fcb_projects WHERE id = ?`),
    getProjectSlug: db.prepare(`SELECT * FROM fcb_projects WHERE slug = ?`),
    listProjects: db.prepare(`SELECT * FROM fcb_projects ORDER BY created_at DESC`),

    insRun: db.prepare(`INSERT INTO fcb_runs (id, project_id, input_json, status, current_phase, error, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`),
    getRun: db.prepare(`SELECT * FROM fcb_runs WHERE id = ?`),
    listRuns: db.prepare(`SELECT * FROM fcb_runs ORDER BY created_at DESC`),
    listRunsForProject: db.prepare(`SELECT * FROM fcb_runs WHERE project_id = ? ORDER BY created_at DESC`),
    setRun: db.prepare(`UPDATE fcb_runs SET status = ?, current_phase = ?, error = ?, updated_at = ? WHERE id = ?`),

    insNode: db.prepare(
      `INSERT INTO fcb_phase_nodes (id, run_id, phase, status, depends_on_json, inputs_json, outputs_json, evidence_json, decisions_json, model, started_at, completed_at, error)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ),
    nodes: db.prepare(`SELECT * FROM fcb_phase_nodes WHERE run_id = ?`),
    node: db.prepare(`SELECT * FROM fcb_phase_nodes WHERE run_id = ? AND phase = ?`),

    insArtifact: db.prepare(`INSERT INTO fcb_artifacts (id, run_id, phase, kind, path, created_at) VALUES (?,?,?,?,?,?)`),
    artifacts: db.prepare(`SELECT * FROM fcb_artifacts WHERE run_id = ? ORDER BY created_at`),

    insToolCall: db.prepare(
      `INSERT INTO fcb_tool_calls (id, run_id, phase, tool, args_json, result_json, error, duration_ms, approval_id, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ),
    toolCalls: db.prepare(`SELECT tool, phase, error, duration_ms, created_at FROM fcb_tool_calls WHERE run_id = ? ORDER BY created_at`),
  }

  const toProject = (r: any): BuildProject => BuildProject.parse({
    id: r.id, slug: r.slug, name: r.name, workspacePath: r.workspace_path,
    createdAt: r.created_at, settings: JSON.parse(r.settings_json ?? '{}'),
  })

  const toRun = (r: any): BuildRun => BuildRun.parse({
    id: r.id, projectId: r.project_id, input: JSON.parse(r.input_json),
    status: r.status, currentPhase: r.current_phase, error: r.error,
    createdAt: r.created_at, updatedAt: r.updated_at,
  })

  const toNode = (r: any): PhaseNode => PhaseNode.parse({
    id: r.id, runId: r.run_id, phase: r.phase, status: r.status,
    dependsOn: JSON.parse(r.depends_on_json), inputs: JSON.parse(r.inputs_json),
    outputs: JSON.parse(r.outputs_json), evidence: JSON.parse(r.evidence_json),
    decisions: JSON.parse(r.decisions_json), model: r.model,
    startedAt: r.started_at, completedAt: r.completed_at, error: r.error,
  })

  return {
    // Exposed so sibling modules (design memory, critique rounds) can share the
    // connection rather than opening a second one against the same file.
    __db: db,

    createProject(input) {
      const project: BuildProject = {
        id: randomUUID(), slug: input.slug, name: input.name,
        workspacePath: input.workspacePath, createdAt: now(), settings: input.settings ?? {},
      }
      q.insProject.run(project.id, project.slug, project.name, project.workspacePath, json(project.settings), project.createdAt)
      return project
    },

    getProject: (id) => { const r = q.getProject.get(id); return r ? toProject(r) : null },
    getProjectBySlug: (slug) => { const r = q.getProjectSlug.get(slug); return r ? toProject(r) : null },
    listProjects: () => (q.listProjects.all() as any[]).map(toProject),

    renameProject(id, name) {
      const trimmed = name.trim()
      if (!trimmed) return this.getProject(id)
      db.prepare(`UPDATE fcb_projects SET name = ? WHERE id = ?`).run(trimmed.slice(0, 120), id)
      return this.getProject(id)
    },

    deleteProject(id) {
      const project = this.getProject(id)
      if (!project) return null

      /*
       * ── The tables are found, not listed ─────────────────────────────────
       *
       * Fifteen tables key on a run or a project today. A hand-written list
       * here would be a second place to remember that, and it would be the
       * one that drifts: somebody adds a table, the delete keeps working, and
       * the rows it leaves behind are invisible until a database somebody
       * exports turns out to be full of orphans.
       *
       * So the schema is asked. A new table with a run_id or a project_id is
       * covered the day it is created, without anybody editing this.
       */
      const tables = (db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'fcb_%'",
      ).all() as Array<{ name: string }>).map((r) => r.name)

      const columnsOf = (table: string): string[] =>
        (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>)
          .map((c) => c.name)

      const runIds = (db.prepare('SELECT id FROM fcb_runs WHERE project_id = ?').all(id) as Array<{ id: string }>)
        .map((r) => r.id)

      const rows: Record<string, number> = {}

      const remove = db.transaction(() => {
        for (const table of tables) {
          if (table === 'fcb_projects') continue
          const columns = columnsOf(table)

          if (columns.includes('run_id') && runIds.length > 0) {
            // Chunked: SQLite has a limit on how many parameters one statement
            // may carry, and a project with hundreds of runs would hit it.
            let removed = 0
            for (let i = 0; i < runIds.length; i += 400) {
              const slice = runIds.slice(i, i + 400)
              const info = db.prepare(
                `DELETE FROM ${table} WHERE run_id IN (${slice.map(() => '?').join(',')})`,
              ).run(...slice)
              removed += Number(info.changes ?? 0)
            }
            rows[table] = (rows[table] ?? 0) + removed
          }

          if (columns.includes('project_id')) {
            const info = db.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(id)
            rows[table] = (rows[table] ?? 0) + Number(info.changes ?? 0)
          }
        }

        const info = db.prepare('DELETE FROM fcb_projects WHERE id = ?').run(id)
        rows.fcb_projects = Number(info.changes ?? 0)
      })

      remove()
      return { runs: runIds.length, rows }
    },

    createRun(projectId, input) {
      const parsed = BuildInput.parse(input)
      const run: BuildRun = {
        id: randomUUID(), projectId, input: parsed, status: 'running',
        currentPhase: 'gate0', error: null, createdAt: now(), updatedAt: now(),
      }
      // The run and its whole phase plan land in one transaction: a run that
      // exists without its nodes could not be resumed, only restarted.
      db.transaction(() => {
        q.insRun.run(run.id, run.projectId, json(run.input), run.status, run.currentPhase, null, run.createdAt, run.updatedAt)
        for (const phase of PHASES) {
          q.insNode.run(
            randomUUID(), run.id, phase, 'pending',
            json(PHASE_DEPENDENCIES[phase]), json([]), json([]), json([]), json([]),
            null, null, null, null,
          )
        }
      })()
      return run
    },

    getRun: (id) => { const r = q.getRun.get(id); return r ? toRun(r) : null },
    listRuns: (projectId) =>
      ((projectId ? q.listRunsForProject.all(projectId) : q.listRuns.all()) as any[]).map(toRun),

    setRunStatus(id, status, opts = {}) {
      const existing = q.getRun.get(id) as any
      if (!existing) return
      q.setRun.run(
        status,
        opts.currentPhase === undefined ? existing.current_phase : opts.currentPhase,
        opts.error === undefined ? existing.error : opts.error,
        now(), id,
      )
    },

    updateRunInput(id, patch) {
      const existing = q.getRun.get(id) as any
      if (!existing) return null
      const merged = BuildInput.parse({ ...JSON.parse(existing.input_json), ...patch })
      db.prepare(`UPDATE fcb_runs SET input_json = ?, updated_at = ? WHERE id = ?`).run(json(merged), now(), id)
      return this.getRun(id)
    },

    nodes(runId) {
      const rows = (q.nodes.all(runId) as any[]).map(toNode)
      // Returned in lifecycle order, not insertion order, so callers never have
      // to know how they were written.
      return PHASES.map((p) => rows.find((n) => n.phase === p)).filter((n): n is PhaseNode => n !== undefined)
    },

    node: (runId, phase) => { const r = q.node.get(runId, phase); return r ? toNode(r) : null },

    updateNode(runId, phase, patch) {
      const current = q.node.get(runId, phase) as any
      if (!current) return
      const merged = {
        status: (patch.status ?? current.status) as PhaseStatus,
        inputs: patch.inputs ?? JSON.parse(current.inputs_json),
        outputs: patch.outputs ?? JSON.parse(current.outputs_json),
        evidence: patch.evidence ?? JSON.parse(current.evidence_json),
        decisions: patch.decisions ?? JSON.parse(current.decisions_json),
        model: patch.model === undefined ? current.model : patch.model,
        startedAt: patch.startedAt === undefined ? current.started_at : patch.startedAt,
        completedAt: patch.completedAt === undefined ? current.completed_at : patch.completedAt,
        error: patch.error === undefined ? current.error : patch.error,
      }
      db.prepare(
        `UPDATE fcb_phase_nodes SET status = ?, inputs_json = ?, outputs_json = ?, evidence_json = ?,
         decisions_json = ?, model = ?, started_at = ?, completed_at = ?, error = ? WHERE run_id = ? AND phase = ?`,
      ).run(
        merged.status, json(merged.inputs), json(merged.outputs), json(merged.evidence),
        json(merged.decisions), merged.model, merged.startedAt, merged.completedAt, merged.error,
        runId, phase,
      )
    },

    invalidateFrom(runId, phase) {
      const from = PHASES.indexOf(phase)
      if (from === -1) return []
      const downstream = PHASES.slice(from + 1)
      const changed: Phase[] = []
      db.transaction(() => {
        for (const p of downstream) {
          const node = q.node.get(runId, p) as any
          if (!node || node.status === 'pending') continue
          db.prepare(
            `UPDATE fcb_phase_nodes SET status = 'invalidated', outputs_json = '[]', evidence_json = '[]',
             completed_at = NULL, error = NULL WHERE run_id = ? AND phase = ?`,
          ).run(runId, p)
          changed.push(p)
        }
      })()
      return changed
    },

    recordArtifact(runId, phase, kind, path) {
      /*
       * ── One row per file, however many times it is written ──────────────
       *
       * A phase that re-runs writes its artifact again and recorded it again,
       * so the workspace explorer showed gate0.json twice, blueprint.md twice
       * and 0001-stack.md twice. Nothing was wrong with the files — the list
       * of them was counting writes rather than naming what exists, which is
       * not what a file tree is for.
       *
       * The newest write wins: the row keeps the phase and kind it was last
       * recorded with, and its timestamp moves. An artifact is a file on
       * disk, and there is only ever one of those at a given path.
       */
      const existing = db.prepare(
        'SELECT id FROM fcb_artifacts WHERE run_id = ? AND path = ?',
      ).get(runId, path) as { id?: string } | undefined

      if (existing?.id) {
        db.prepare(
          'UPDATE fcb_artifacts SET phase = ?, kind = ?, created_at = ? WHERE id = ?',
        ).run(phase, kind, now(), existing.id)
        return
      }
      q.insArtifact.run(randomUUID(), runId, phase, kind, path, now())
    },

    artifacts: (runId) => (q.artifacts.all(runId) as any[]).map((r) => ({
      id: r.id, phase: r.phase, kind: r.kind, path: r.path, createdAt: r.created_at,
    })),

    recordToolCall(call) {
      q.insToolCall.run(
        randomUUID(), call.runId, call.phase, call.tool, truncate(call.args),
        call.result === undefined ? null : truncate(call.result),
        call.error ?? null, call.durationMs ?? null, call.approvalId ?? null, now(),
      )
    },

    toolCalls: (runId) => (q.toolCalls.all(runId) as any[]).map((r) => ({
      tool: r.tool, phase: r.phase, error: r.error, durationMs: r.duration_ms, createdAt: r.created_at,
    })),
  }
}
