// daemon/src/flow-reports/report/artifacts.ts
//
// Writing the two files, and recording where they went.
//
// ── Artifacts live under the daemon's own directory ──────────────────────────
//
// `~/.flowagent/flow-reports/<runId>/` — beside the config the daemon already
// owns, never inside the repository being analysed. Writing into somebody's
// source folder would make an analysis tool a thing that modifies what it
// analyses, which is the one promise this feature cannot break.
//
// The stored reference is relative to that directory, so nothing persisted in
// the database is an absolute path and a reference on its own reveals nothing.

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import type { ReportArtifact, ReportCategory } from '../types.js'

export const ARTIFACT_ROOT = join(homedir(), '.flowagent', 'flow-reports')

/** A filename safe on every platform, derived from the project name — and, for
 *  a single-domain report, from the domain too. */
function safeName(projectName: string, ext: string, category?: string): string {
  const base = projectName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'report'
  return category
    ? `${base}-${category.replace(/_/g, '-')}.${ext}`
    : `${base}-flowagent-report.${ext}`
}

/**
 * Resolve a path inside the artifact directory, refusing anything that escapes.
 *
 * The run id comes from `randomUUID`, so this should never fire — which is
 * exactly why it is here rather than assumed. A path check that only runs on
 * untrusted input is one nobody notices has stopped working.
 */
function insideArtifactRoot(runId: string, filename: string): string {
  const target = resolve(join(ARTIFACT_ROOT, runId, filename))
  const root = resolve(ARTIFACT_ROOT) + sep
  if (!target.startsWith(root)) {
    throw new Error('Refusing to write an artifact outside the Flow Reports directory.')
  }
  return target
}

export interface WrittenArtifact extends ReportArtifact {
  /** Absolute, for the route that serves the download. Never persisted and
   *  never rendered — the store keeps `storageReference` instead. */
  absolutePath: string
}

export function writeArtifact(
  runId: string,
  projectName: string,
  format: 'markdown' | 'pdf',
  contents: Buffer | string,
  /**
   * The one section this file covers, where it covers one.
   *
   * A whole-repository report is a long document, and somebody fixing the
   * security findings has no use for forty pages about SEO. So each section is
   * also written on its own, and the category travels in both the filename and
   * the stored format — `pdf:security_qa` — so a download can ask for one.
   */
  category?: ReportCategory,
): WrittenArtifact {
  const ext = format === 'markdown' ? 'md' : 'pdf'
  const filename = safeName(projectName, ext, category)
  const absolutePath = insideArtifactRoot(runId, filename)

  mkdirSync(join(ARTIFACT_ROOT, runId), { recursive: true })
  const bytes = typeof contents === 'string' ? Buffer.from(contents, 'utf8') : contents
  writeFileSync(absolutePath, bytes)

  return {
    format: (category ? `${format}:${category}` : format) as ReportArtifact['format'],
    filename,
    // Forward slashes so the reference reads the same whichever platform wrote
    // it, and relative so it is meaningless outside this directory.
    storageReference: `${runId}/${filename}`,
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    createdAt: new Date().toISOString(),
    absolutePath,
  }
}

/**
 * Read an artifact back for a download, by the reference the store holds.
 *
 * The reference is re-checked against the boundary rather than trusted,
 * because it arrives from a database row and a route parameter.
 */
export function readArtifact(storageReference: string): Buffer | null {
  const [runId, ...rest] = storageReference.split('/')
  if (!runId || rest.length !== 1) return null
  const target = insideArtifactRoot(runId, rest[0]!)
  if (!existsSync(target)) return null
  return readFileSync(target)
}
