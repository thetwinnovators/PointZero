// daemon/src/integrations/github/repoSource.ts
//
// Reading files out of a repository. Read-only, and only ever read-only.
//
// ── What this is allowed to take ─────────────────────────────────────────────
//
// Source files, by path, from a repository the token is scoped to. It lists the
// tree to find candidates rather than searching, because code search is rate
// limited and returns matches from places nobody asked about; a tree listing is
// one call and stays inside the repository named.
//
// Nothing here writes. There is no push, no ref move, no pull request. If that
// ever changes it goes through `writePolicy.ts`, which refuses the default
// branch under any spelling.

import type { GithubCredential } from './client.js'
import { GITHUB_API } from './client.js'

export type Fetched<T> =
  | { ok: true; value: T }
  | { ok: false; status: number | null; reason: string }

async function api<T>(
  credential: GithubCredential,
  path: string,
  opts: { fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<Fetched<T>> {
  const doFetch = opts.fetchImpl ?? fetch
  let res: Response
  try {
    res = await doFetch(`${GITHUB_API}${path}`, {
      headers: {
        Authorization: `Bearer ${credential.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'FlowAgent',
      },
      signal: opts.signal,
    })
  } catch (e: any) {
    return { ok: false, status: null, reason: `The request never completed (${e?.message ?? e}).` }
  }

  if (res.status === 404) {
    return {
      ok: false,
      status: 404,
      // The same sentence the connection check uses, for the same reason: this
      // answer means two different things and only one of them is a typo.
      reason: 'GitHub answered 404 — either it does not exist or the token is not scoped to it.',
    }
  }
  if (!res.ok) return { ok: false, status: res.status, reason: `GitHub answered ${res.status}.` }

  return { ok: true, value: await res.json() as T }
}

export interface RepoTree {
  /** Every file path in the repository at this ref. */
  paths: string[]
  /** True when GitHub capped the listing. A truncated tree can omit the router,
   *  and a derivation built on it would be quietly partial. */
  truncated: boolean
  ref: string
}

/**
 * Every path in the repository.
 *
 * One recursive call rather than walking directories, and the truncation flag
 * is carried out rather than dropped: GitHub caps large trees, and a sitemap
 * derived from a capped listing would be missing screens without saying so.
 */
export async function listTree(
  credential: GithubCredential,
  repo: string,
  opts: { ref?: string; fetchImpl?: typeof fetch } = {},
): Promise<Fetched<RepoTree>> {
  let ref = opts.ref
  if (!ref) {
    const meta = await api<{ default_branch?: string }>(credential, `/repos/${repo}`, opts)
    if (!meta.ok) return meta
    ref = meta.value.default_branch ?? 'main'
  }

  const tree = await api<{ tree?: Array<{ path?: string; type?: string }>; truncated?: boolean }>(
    credential, `/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, opts,
  )
  if (!tree.ok) return tree

  return {
    ok: true,
    value: {
      paths: (tree.value.tree ?? []).filter((t) => t.type === 'blob' && t.path).map((t) => t.path!),
      truncated: tree.value.truncated === true,
      ref,
    },
  }
}

/** One file's text. */
export async function fetchFile(
  credential: GithubCredential,
  repo: string,
  path: string,
  opts: { ref?: string; fetchImpl?: typeof fetch } = {},
): Promise<Fetched<string>> {
  const q = opts.ref ? `?ref=${encodeURIComponent(opts.ref)}` : ''
  const r = await api<{ content?: string; encoding?: string; size?: number }>(
    credential, `/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}${q}`, opts,
  )
  if (!r.ok) return r

  if (r.value.encoding !== 'base64' || typeof r.value.content !== 'string') {
    return {
      ok: false,
      status: null,
      // Files over a megabyte come back without content and need the blob API.
      // Reported rather than treated as an empty file, which would parse to
      // zero routes and look like a router with nothing in it.
      reason: `${path} did not come back as base64 content; it may be too large for this endpoint.`,
    }
  }
  return { ok: true, value: Buffer.from(r.value.content, 'base64').toString('utf8') }
}

/**
 * Paths that plausibly declare routes, most likely first.
 *
 * Name-based, because reading every `.tsx` in a repository to find the router
 * would be dozens of calls to answer a question the file names usually settle.
 * The list is generous — a wrong candidate parses to zero routes and costs one
 * request, while a missed router costs the whole feature.
 */
export function routerCandidates(paths: string[]): string[] {
  const score = (p: string): number => {
    const f = p.toLowerCase()
    if (!/\.(t|j)sx?$/.test(f)) return 0
    if (/\.(test|spec|stories|d)\./.test(f)) return 0
    if (/(^|\/)(routes?|router)\.(t|j)sx?$/.test(f)) return 100
    if (/(^|\/)app\.(t|j)sx?$/.test(f)) return 90
    if (/(^|\/)(routes?|router|routing)\//.test(f)) return 80
    if (/(route|router)/.test(f)) return 60
    if (/(^|\/)(main|index)\.(t|j)sx$/.test(f)) return 40
    return 0
  }
  return paths
    .map((p) => [p, score(p)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .map(([p]) => p)
}
