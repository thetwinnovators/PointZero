// daemon/src/integrations/poschi/sitemap/fromRepo.ts
//
// The derived sitemap, fetched and kept.
//
// ── Why it is stored rather than computed each time ──────────────────────────
//
// Deriving costs a tree listing plus a handful of file reads against somebody
// else's rate limit, and the router changes on deploys rather than on page
// loads. So it is derived on request, written to disk with everything needed to
// judge it, and read from there by the error pipeline.
//
// ── What "everything needed to judge it" means ───────────────────────────────
//
// The commit it came from, which files were read, how many routes each yielded,
// and whether the tree listing was truncated. A derived sitemap that silently
// went stale — or was built from a capped listing missing half the app — would
// draw screens as quiet that are not in the product any more, and omit screens
// that are. Both read as facts on the map, so the provenance travels with it.

import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { GithubCredential } from '../../github/client.js'
import { listTree, fetchFile, routerCandidates } from '../../github/repoSource.js'
import { parseRouterSource, type ParsedRoute } from './routerParse.js'
import { deriveSitemap, isDeclared, type DerivedMap, type DerivedRole } from './deriveSitemap.js'
import type { PoschiSiteRouteInput } from '../ingest/errorSchema.js'

const FILE = 'poschi-sitemap.json'

/** How many candidate files are read before giving up. A router is in the first
 *  one or two; reading further is spending somebody's rate limit on a guess. */
const MAX_FILES = 6

export interface SourceFile {
  path: string
  routes: number
  routeTags: number
  unreadable: number
}

export interface StoredSitemap {
  repo: string
  ref: string
  derivedAt: string
  sitemap: PoschiSiteRouteInput[]
  roles: Record<string, DerivedRole>
  guardsFound: boolean
  unresolved: number
  files: SourceFile[]
  /** True when GitHub capped the tree listing, so the router may not have been
   *  among the paths this looked at. */
  treeTruncated: boolean
}

export type DeriveResult =
  | { ok: true; stored: StoredSitemap }
  | { ok: false; reason: string; status?: number | null }

/**
 * Read the router out of the repository and derive the map.
 *
 * Every candidate that yields routes is merged, because an app can split its
 * routes across files — a public router and an admin router are two files and
 * one product. Files that yield nothing cost a request and are recorded as
 * having yielded nothing, which is how a reader sees that the router was looked
 * for and not found rather than that it was never looked for.
 */
export async function deriveFromRepo(
  credential: GithubCredential,
  repo: string,
  opts: { ref?: string; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<DeriveResult> {
  const tree = await listTree(credential, repo, opts)
  if (!tree.ok) return { ok: false, reason: tree.reason, status: tree.status }

  const candidates = routerCandidates(tree.value.paths).slice(0, MAX_FILES)
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: `Nothing in ${repo} looks like a router file. Checked ${tree.value.paths.length} paths `
        + 'for names like routes.tsx, router.tsx or App.tsx.',
    }
  }

  const all: ParsedRoute[] = []
  const files: SourceFile[] = []

  for (const path of candidates) {
    const src = await fetchFile(credential, repo, path, { ref: tree.value.ref, fetchImpl: opts.fetchImpl })
    if (!src.ok) continue
    const parsed = parseRouterSource(src.value)
    files.push({
      path,
      routes: parsed.routes.length,
      routeTags: parsed.routeTags,
      unreadable: parsed.unreadable,
    })
    all.push(...parsed.routes)
  }

  if (all.length === 0) {
    return {
      ok: false,
      reason: `Read ${files.length} candidate file(s) and found no <Route path element> declarations. `
        + 'The routes may be built from a config array or generated, which this cannot read — and '
        + 'reporting an empty sitemap as the product would be worse than reporting none.',
    }
  }

  const derived: DerivedMap = deriveSitemap(all)

  return {
    ok: true,
    stored: {
      repo,
      ref: tree.value.ref,
      derivedAt: (opts.now ?? new Date()).toISOString(),
      sitemap: derived.sitemap,
      roles: derived.roles,
      guardsFound: derived.guardsFound,
      unresolved: derived.unresolved,
      files,
      treeTruncated: tree.value.truncated,
    },
  }
}

/** Written through a temp file, so a crash mid-write leaves the last good map
 *  rather than half of the new one. */
export function writeStoredSitemap(configDir: string, stored: StoredSitemap): void {
  const target = join(configDir, FILE)
  const tmp = `${target}.tmp`
  writeFileSync(tmp, JSON.stringify(stored, null, 2), 'utf8')
  renameSync(tmp, target)
}

/** Null when none has been derived. Null, not an empty map: "nobody has run
 *  this" and "the product has no screens" are opposite facts. */
export function readStoredSitemap(configDir: string): StoredSitemap | null {
  const p = join(configDir, FILE)
  if (!existsSync(p)) return null
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    return parsed?.sitemap ? parsed as StoredSitemap : null
  } catch {
    return null
  }
}

/**
 * Fill in what the digest did not supply.
 *
 * Two rules, and both are about not overwriting somebody else's fact with an
 * inference of ours.
 *
 * A supplied sitemap wins outright. POSCHI naming its own screens beats a
 * component name read out of source.
 *
 * A supplied role wins per event. The derived role is used only where the event
 * arrived `unknown`, and only where a guard said so — a role read off a path
 * prefix is what the pipeline already does for itself, and layering a second
 * guess on top would add confidence without adding information.
 */
export function applyDerived<T extends {
  sitemap: PoschiSiteRouteInput[]
  events: Array<{ route: string; role: string }>
}>(report: T, stored: StoredSitemap | null): { report: T; sitemapFilled: boolean; rolesFilled: number } {
  if (!stored) return { report, sitemapFilled: false, rolesFilled: 0 }

  let sitemapFilled = false
  if (report.sitemap.length === 0 && stored.sitemap.length > 0) {
    report.sitemap = stored.sitemap
    sitemapFilled = true
  }

  let rolesFilled = 0
  for (const e of report.events) {
    if (e.role && e.role !== 'unknown') continue
    const derived = stored.roles[e.route]
    if (!derived || !isDeclared(derived.basis)) continue
    e.role = derived.role
    rolesFilled += 1
  }

  return { report, sitemapFilled, rolesFilled }
}
