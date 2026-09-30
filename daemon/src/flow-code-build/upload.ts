/**
 * Getting a user's own files into a build workspace.
 *
 * Text over JSON rather than multipart, because HTML, CSS and token files are
 * text and the browser can read them with FileReader — which avoids adding a
 * multipart dependency to serve one route.
 *
 * ── What this refuses ────────────────────────────────────────────────────
 *
 * Supplied files are the least trusted thing in the whole feature: they arrive
 * from outside, they are read by a model, and the point of the refactor is to
 * rebuild them. So:
 *
 *  · only the extensions a refactor can actually use, checked on the name we
 *    write rather than the one that was sent;
 *  · the filename is reduced to a basename and sanitised, so a path cannot
 *    travel in the name;
 *  · everything lands under `source/` inside the workspace, through the same
 *    jail every tool uses, which also refuses the secrets denylist;
 *  · nothing is parsed, rendered or executed here. It is written to disk and
 *    inventoried later, by a browser, in Research.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, extname, basename } from 'node:path'
import { z } from 'zod'
import type { Workspace } from './execution/workspace.js'

/** Where supplied files live, kept apart from anything the build generates. */
export const SOURCE_DIR = 'source'

const ALLOWED = new Map<string, 'html' | 'tokens' | 'reference'>([
  ['.html', 'html'],
  ['.htm', 'html'],
  ['.css', 'tokens'],
  ['.scss', 'tokens'],
  ['.json', 'tokens'],
  ['.svg', 'reference'],
])

/** Per file, and in total. Fastify's default body limit is raised to match. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024
export const MAX_TOTAL_BYTES = 8 * 1024 * 1024

export const UploadRequest = z.object({
  files: z.array(z.object({
    name: z.string().min(1).max(255),
    content: z.string(),
  })).min(1).max(40),
})
export type UploadRequest = z.infer<typeof UploadRequest>

export interface StoredFile {
  /** Workspace-relative, which is what BuildInput carries. */
  path: string
  kind: 'html' | 'tokens' | 'reference'
  bytes: number
}

export interface UploadResult {
  stored: StoredFile[]
  /** Files refused, and why — never dropped silently. */
  rejected: Array<{ name: string; reason: string }>
}

/**
 * A safe filename from an arbitrary one.
 *
 * `basename` first, so `../../etc/passwd` becomes `passwd` before anything else
 * looks at it. Then anything that is not a plain name character becomes a
 * hyphen — which cannot reintroduce a separator, because separators are exactly
 * what is being replaced.
 */
export function safeName(name: string): string {
  const base = basename(String(name).replace(/\\/g, '/'))
  const cleaned = base.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '')
  return cleaned.slice(0, 120) || 'file'
}

export function storeUploads(workspace: Workspace, request: UploadRequest): UploadResult {
  const stored: StoredFile[] = []
  const rejected: UploadResult['rejected'] = []
  let total = 0

  for (const file of request.files) {
    const name = safeName(file.name)
    const ext = extname(name).toLowerCase()
    const kind = ALLOWED.get(ext)

    if (!kind) {
      rejected.push({
        name: file.name,
        reason: `${ext || 'no extension'} is not something a refactor can use — `
          + `supply ${[...ALLOWED.keys()].join(', ')}`,
      })
      continue
    }

    const bytes = Buffer.byteLength(file.content, 'utf8')
    if (bytes > MAX_FILE_BYTES) {
      rejected.push({ name: file.name, reason: `${Math.round(bytes / 1024)}KB is over the ${MAX_FILE_BYTES / 1024 / 1024}MB limit` })
      continue
    }
    if (total + bytes > MAX_TOTAL_BYTES) {
      rejected.push({ name: file.name, reason: 'the upload would go over the total size limit' })
      continue
    }

    const rel = `${SOURCE_DIR}/${name}`
    let abs: string
    try {
      // The jail decides. A name that survived sanitising but lands on the
      // secrets denylist is still refused here.
      abs = workspace.resolve(rel)
    } catch (e) {
      rejected.push({ name: file.name, reason: e instanceof Error ? e.message : 'refused by the workspace' })
      continue
    }

    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, file.content, 'utf8')
    total += bytes
    stored.push({ path: rel, kind, bytes })
  }

  return { stored, rejected }
}

/** Split stored files into the two lists BuildInput carries. */
export function toBuildInputFiles(stored: StoredFile[]): { htmlFiles: string[]; tokenFiles: string[]; references: string[] } {
  return {
    htmlFiles: stored.filter((f) => f.kind === 'html').map((f) => f.path),
    tokenFiles: stored.filter((f) => f.kind === 'tokens').map((f) => f.path),
    references: stored.filter((f) => f.kind === 'reference').map((f) => f.path),
  }
}
