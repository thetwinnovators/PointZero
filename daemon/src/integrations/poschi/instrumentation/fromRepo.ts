// daemon/src/integrations/poschi/instrumentation/fromRepo.ts
//
// Running the audit against a repository.
//
// ── Coverage is the number that makes the rest of it readable ────────────────
//
// Every file is one request, so a large repository cannot be read exhaustively
// on a whim. That is fine as long as the cap is declared: an absence found in
// 200 of 800 files is not a gap, it is a place this did not look, and the audit
// marks it so.
//
// The cap is spent on source rather than spread evenly. Lockfiles, images and
// build output cannot emit an event, and reading them would burn the budget
// that decides whether the answer means anything.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { GithubCredential } from '../../github/client.js'
import { listTree, fetchFile } from '../../github/repoSource.js'
import { auditInstrumentation, type AuditResult, type SourceFile } from './audit.js'

const FILE = 'poschi-instrumentation.json'

/** How many files one audit will read. Enough for an app of this size, bounded
 *  so a monorepo cannot spend an hour of somebody's rate limit. */
export const MAX_FILES = 600

/** How many requests are in flight at once. Polite rather than fast. */
const CONCURRENCY = 8

/** Files that could carry an event, and no others. */
export function scannablePaths(paths: string[]): string[] {
  const keep = /\.(ts|tsx|js|jsx|mjs|cjs|sql|json)$/i
  const skip = /(^|\/)(node_modules|dist|build|out|coverage|\.next|vendor|public\/assets)\//i
  const lock = /(package-lock|yarn\.lock|pnpm-lock)/i
  return paths.filter((p) => keep.test(p) && !skip.test(p) && !lock.test(p))
}

export interface StoredAudit extends AuditResult {
  repo: string
  ref: string
  auditedAt: string
}

export type AuditRepoResult =
  | { ok: true; stored: StoredAudit }
  | { ok: false; reason: string; status?: number | null }

export async function auditRepo(
  credential: GithubCredential,
  repo: string,
  opts: { ref?: string; fetchImpl?: typeof fetch; now?: Date; maxFiles?: number } = {},
): Promise<AuditRepoResult> {
  const tree = await listTree(credential, repo, opts)
  if (!tree.ok) return { ok: false, reason: tree.reason, status: tree.status }

  const scannable = scannablePaths(tree.value.paths)
  if (scannable.length === 0) {
    return { ok: false, reason: `No source files were found in ${repo}.` }
  }

  const cap = opts.maxFiles ?? MAX_FILES
  const wanted = scannable.slice(0, cap)
  const files: SourceFile[] = []

  for (let i = 0; i < wanted.length; i += CONCURRENCY) {
    const batch = await Promise.all(wanted.slice(i, i + CONCURRENCY).map(async (path) => {
      const r = await fetchFile(credential, repo, path, {
        ref: tree.value.ref, fetchImpl: opts.fetchImpl,
      })
      return r.ok ? { path, text: r.value } : null
    }))
    for (const b of batch) if (b) files.push(b)
  }

  if (files.length === 0) {
    return { ok: false, reason: `None of the ${wanted.length} source files could be read.` }
  }

  // The total is what EXISTS, not what was asked for. A cap that reported
  // itself as the denominator would make a partial scan look complete.
  const result = auditInstrumentation(files, {
    filesTotal: tree.value.truncated ? null : scannable.length,
  })

  return {
    ok: true,
    stored: {
      ...result,
      repo,
      ref: tree.value.ref,
      auditedAt: (opts.now ?? new Date()).toISOString(),
      // A capped tree listing means even the denominator is a guess, so
      // completeness cannot be claimed at all.
      caveat: tree.value.truncated
        ? `${result.caveat} GitHub also capped the file listing for this repository, so the number of `
          + 'source files it has is not known either.'
        : result.caveat,
    },
  }
}

export function writeStoredAudit(configDir: string, stored: StoredAudit): void {
  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(stored, null, 2), 'utf8')
  renameSync(tmp, target)
}

/** Null when none has been run. Not an empty audit: "nobody has looked" and
 *  "nothing is instrumented" are opposite findings. */
export function readStoredAudit(configDir: string): StoredAudit | null {
  const p = join(configDir, FILE)
  if (!existsSync(p)) return null
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    return parsed?.funnels ? parsed as StoredAudit : null
  } catch {
    return null
  }
}

/**
 * The headline, for a reader who will not open the detail.
 *
 * Deliberately leads with what cannot be measured. A summary that opened with
 * "4 of 15 stages instrumented" invites the reading that the other eleven are
 * nearly there, when what it means is that most of this product's funnels
 * cannot be reported on at all.
 */
export function auditSummary(a: AuditResult): string {
  const stages = a.funnels.flatMap((f) => f.events)
  const measurable = a.funnels.reduce((n, f) => n + f.measurable, 0)
  const blocked = a.funnels.reduce((n, f) => n + f.blockedOnFeature, 0)
  const dark = a.funnels.filter((f) => f.measurable === 0).length

  const parts: string[] = []
  if (measurable === 0) {
    parts.push(
      `Nothing in ${a.filesScanned} source files emits any of the ${stages.length} stages that were `
      + 'asked for. No funnel in the weekly report can be built from this product as it stands.',
    )
  } else {
    parts.push(
      `${measurable} of ${stages.length} stages have an event in the source, across `
      + `${a.funnels.length} funnels. ${dark} funnel${dark === 1 ? '' : 's'} emit nothing at all.`,
    )
  }
  if (blocked > 0) {
    parts.push(
      `${blocked} stage${blocked === 1 ? '' : 's'} cannot be instrumented until the feature exists, `
      + 'which is a product gap rather than a tracking one.',
    )
  }
  if (a.vendors.length > 0) {
    parts.push(`Third-party analytics found (${a.vendors.join(', ')}), which the request asked them not to add.`)
  } else if (a.emitters.length === 0) {
    parts.push('No analytics helper of any kind was found, so there is nothing for an event to be sent through.')
  }
  return parts.join(' ')
}
