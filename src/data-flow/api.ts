// src/data-flow/api.ts
//
// The browser's half of saved projects.
//
// ── Only saving crosses the wire ─────────────────────────────────────────────
//
// Reading a file, inferring its columns, normalizing, validating, recommending
// and rendering all happen in the browser and always will. This module exists
// for one thing: keeping a project so it is there tomorrow. Everything Data Flow
// does still works with the daemon stopped — you just cannot save.
//
// ── A project stores what arrived, and rebuilds the rest ───────────────────────
//
// `originalRows` and the field definitions go to the daemon; `normalizedRows`
// and the transformation record are rebuilt on load from those originals. The
// file is smaller for it, and a later improvement to how a column is read
// reaches projects saved before it — where storing the derived rows would freeze
// every reading mistake at the moment of saving.

import type { Dataset, DataField, DatasetSourceType } from './types/dataset.js'
import type { ChartSpec } from './schemas/chartSpec.js'
import type { ReadDescription } from './data/ingest.js'
import { normalizeDataset } from './data/normalizeDataset.js'
import { validateDataset } from './data/validateDataset.js'

export interface ProjectSummary {
  id: string
  name: string
  sourceType: DatasetSourceType
  sourceFileName: string | null
  rowCount: number
  fieldCount: number
  chartCount: number
  createdAt: number
  updatedAt: number
}

/** What is actually stored: the rows as they arrived, and the columns. */
export interface StoredDataset {
  headers: string[]
  rows: string[][]
  fields: DataField[]
}

export interface Project extends ProjectSummary {
  dataset: StoredDataset
  charts: ChartSpec[]
  read: ReadDescription | null
}

// ── Transport ────────────────────────────────────────────────────────────────

let cached: { port: number; token: string } | null = null

async function info(): Promise<{ port: number; token: string } | null> {
  if (cached) return cached
  try {
    const r = await fetch('/api/daemon/info')
    if (!r.ok) return null
    cached = await r.json()
    return cached
  } catch {
    return null
  }
}

/** Carries the daemon's own sentence. Those are written to be read by a person;
 *  replacing them with "Request failed" throws away the useful part. */
export class DaemonError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'DaemonError'
    this.status = status
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const i = await info()
  if (!i) {
    throw new DaemonError(0,
      'The FlowAgent daemon is not running, so projects cannot be saved or opened. Everything '
      + 'else in Data Flow still works — charts you make now just will not be kept.')
  }
  const r = await fetch(`/api/daemon-proxy${path}`, {
    ...init,
    headers: {
      ...(init.headers as Record<string, string> | undefined ?? {}),
      Authorization: `Bearer ${i.token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!r.ok) {
    let message = `The daemon returned ${r.status}.`
    try {
      const body = await r.json()
      if (typeof body?.error === 'string') message = body.error
    } catch { /* not JSON; keep the status */ }
    throw new DaemonError(r.status, message)
  }
  return r
}

const json = async <T>(path: string, init?: RequestInit): Promise<T> =>
  (await call(path, init)).json() as Promise<T>

// ── Boards ───────────────────────────────────────────────────────────────────

export const listProjects = async (): Promise<ProjectSummary[]> =>
  (await json<{ projects: ProjectSummary[] }>('/data-flow/projects')).projects

export const getProject = async (id: string): Promise<Project> =>
  (await json<{ project: Project }>(`/data-flow/projects/${encodeURIComponent(id)}`)).project

export interface SaveInput {
  name: string
  dataset: Dataset
  charts: ChartSpec[]
  read?: ReadDescription | null
}

/** The grid back out of a dataset. Derived here rather than threaded through
 *  the store, so nothing has to carry a second copy of the rows around just in
 *  case somebody saves. */
export function gridOf(ds: Dataset): { headers: string[]; rows: string[][] } {
  const headers = ds.fields.map((f) => f.originalName)
  const rows = ds.originalRows.map((r) =>
    headers.map((h) => {
      const v = r[h]
      return v === null || v === undefined ? '' : String(v)
    }))
  return { headers, rows }
}

const bodyFor = (input: SaveInput) => {
  const { headers, rows } = gridOf(input.dataset)
  return {
    name: input.name,
    sourceType: input.dataset.sourceType,
    sourceFileName: input.dataset.sourceFileName ?? null,
    rowCount: input.dataset.rowCount,
    fieldCount: input.dataset.fields.length,
    dataset: { headers, rows, fields: input.dataset.fields } satisfies StoredDataset,
    charts: input.charts,
    read: input.read ?? null,
  }
}

export const createProject = async (input: SaveInput): Promise<Project> =>
  (await json<{ project: Project }>('/data-flow/projects', {
    method: 'POST',
    body: JSON.stringify(bodyFor(input)),
  })).project

export const updateProject = async (id: string, input: SaveInput): Promise<Project> =>
  (await json<{ project: Project }>(`/data-flow/projects/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(bodyFor(input)),
  })).project

/** Renaming or re-charting without sending every row back. */
export const patchProject = async (
  id: string,
  patch: { name?: string; charts?: ChartSpec[] },
): Promise<Project> =>
  (await json<{ project: Project }>(`/data-flow/projects/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  })).project

export const deleteProject = async (id: string): Promise<void> => {
  await call(`/data-flow/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

/**
 * A stored project, back as a working dataset.
 *
 * Re-runs normalization and validation rather than storing their results, so a
 * project saved last month gets today's reading of its own columns — and the
 * transformation record it shows is the one that actually applies.
 */
export function datasetFromProject(project: Project): {
  dataset: Dataset
  charts: ChartSpec[]
  warnings: ReturnType<typeof validateDataset>
} {
  const { headers, rows, fields } = project.dataset
  const dataset = normalizeDataset({
    name: project.name,
    sourceType: project.sourceType,
    ...(project.sourceFileName ? { sourceFileName: project.sourceFileName } : {}),
    headers,
    rows,
    fields,
  })
  // The dataset is rebuilt, so it gets a fresh id every load. The project's id is
  // the stable one, and the charts are pointed at it — otherwise a reopened
  // project would hold charts naming a dataset that no longer exists.
  const withId: Dataset = { ...dataset, id: project.id }
  const charts = project.charts.map((c) => ({ ...c, datasetId: project.id }))
  return { dataset: withId, charts, warnings: validateDataset(withId) }
}
