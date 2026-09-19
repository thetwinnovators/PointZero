// daemon/src/integrations/github/client.ts
//
// The GitHub credential, and whether it actually works.
//
// ── Why this checks rather than trusts the file ──────────────────────────────
//
// A stored token is not a working token. It can be revoked, expire on its own
// schedule, or be scoped to repositories that do not include the one somebody
// needs — and none of that changes the file on disk. A card that reads
// "Connected" from the presence of a string would be the same defect this
// daemon already fixed once for Gmail and Drive, wearing a new hat.
//
// So connectedness is a question answered by using the token: one call to
// `GET /user`, which every credential type can make and which costs nothing
// against the rate limit.
//
// ── Read-only is the default, and on GitHub that means a fine-grained token ───
//
// Classic tokens cannot express "read a private repository and nothing else":
// the `repo` scope is read AND write, on every repository the account can see.
// A fine-grained token can — Contents: Read-only, on repositories you pick —
// which is why the setup copy asks for one rather than treating the two as
// interchangeable.
//
// ── What holds this token, and what does not ─────────────────────────────────
//
// Nothing in FlowAgent acts on a repository today. This stores the credential
// and reports whether it is good. Anything that later reads or writes code has
// to be built deliberately and say so at the time — a connection quietly
// growing new powers because a token happened to be lying around is how an
// agent ends up doing something nobody agreed to.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const GITHUB_API = 'https://api.github.com'

export interface GithubCredential {
  token: string
  /** Only true when the stored credential says so. Nothing reads this yet; it
   *  records the intent so that whatever is built later cannot quietly assume
   *  it was granted. */
  allowWrite: boolean
  /** Repositories this credential is meant for, as `owner/name`. Advisory: the
   *  real boundary is the token's own scope, set at GitHub. Recorded so a
   *  reader can see what it was for without decoding a token they cannot read. */
  repos: string[]
}

export type CredentialRead =
  | { ok: true; credential: GithubCredential }
  | { ok: false; reason: string }

/**
 * The credential, from `connections.json`.
 *
 * The same file the rest of the daemon's credentials live in, and never from
 * the repository or an environment literal — a token committed anywhere is a
 * token to revoke rather than a token to find again.
 */
export function readGithubCredential(configDir: string): CredentialRead {
  const p = join(configDir, 'connections.json')
  if (!existsSync(p)) {
    return { ok: false, reason: 'No connections.json exists yet.' }
  }
  try {
    const entry = JSON.parse(readFileSync(p, 'utf8'))?.github
    if (!entry?.token) {
      return {
        ok: false,
        reason: 'No GitHub token is stored. Create a fine-grained personal access token at '
          + 'github.com/settings/tokens, give it Contents: Read-only on the repositories you want '
          + 'reachable, and save it on the Connections page.',
      }
    }
    const repos = Array.isArray(entry.repos)
      ? entry.repos.map((r: unknown) => String(r).trim()).filter(Boolean)
      : []
    return {
      ok: true,
      credential: { token: String(entry.token), allowWrite: entry.allowWrite === true, repos },
    }
  } catch {
    return { ok: false, reason: 'connections.json could not be read.' }
  }
}

export interface GithubIdentity {
  login: string
  /** What a CLASSIC token carries, from `x-oauth-scopes`. Null for a
   *  fine-grained token, which does not report its permissions on this header —
   *  and null must not be rendered as "no permissions", because the token is
   *  very likely working fine. */
  scopes: string[] | null
  /** True only when a classic token's scopes are present AND include one that
   *  can push. A fine-grained token reports null, so this stays null too rather
   *  than guessing in either direction. */
  canWrite: boolean | null
}

export type GithubCheck =
  | { ok: true; identity: GithubIdentity }
  | { ok: false; code: 'refused' | 'forbidden' | 'unreachable'; status: number | null; reason: string }

/** Classic scopes that permit writing to a repository. */
const WRITE_SCOPES = ['repo', 'public_repo', 'write:packages', 'workflow']

/**
 * Whether the token can actually read one repository.
 *
 * ── Why authenticating is not the same as being able to do the job ───────────
 *
 * `GET /user` succeeds for a fine-grained token scoped to no repositories at
 * all. So "the token works" and "the token can see the code you need" are two
 * questions, and only the second one matters to anything built on top. A card
 * that answers the first and implies the second is the failure this module
 * exists to avoid, one level further in.
 *
 * This asks the second directly.
 */
export interface RepoAccess {
  repo: string
  readable: boolean
  reason: string
  /** From GitHub's own `permissions` block, which a fine-grained token DOES
   *  report here even though it reports nothing on `GET /user`. Null when the
   *  repository could not be read at all. */
  canPush: boolean | null
  defaultBranch: string | null
  isPrivate: boolean | null
}

export async function checkRepoAccess(
  credential: GithubCredential,
  repo: string,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<RepoAccess> {
  const doFetch = opts.fetchImpl ?? fetch
  const name = String(repo ?? '').trim().replace(/^\/+|\/+$/g, '')
  const blank = { canPush: null, defaultBranch: null, isPrivate: null }

  if (!/^[^/\s]+\/[^/\s]+$/.test(name)) {
    return { repo: name, readable: false, reason: 'Not an owner/name pair.', ...blank }
  }

  let res: Response
  try {
    res = await doFetch(`${GITHUB_API}/repos/${name}`, {
      headers: {
        Authorization: `Bearer ${credential.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'FlowAgent',
      },
      signal: opts.signal,
    })
  } catch (e: any) {
    return {
      repo: name,
      readable: false,
      reason: `The request never completed (${e?.message ?? e}). That is this machine's network, `
        + 'not the token.',
      ...blank,
    }
  }

  if (res.status === 404) {
    return {
      repo: name,
      readable: false,
      // Said in full, because the obvious reading is wrong half the time.
      reason: 'GitHub answered 404. That means either the repository does not exist or this token '
        + 'is not scoped to it — GitHub deliberately returns the same answer for both, so that a '
        + 'private repository cannot be discovered by guessing. Add it to the token at '
        + 'github.com/settings/personal-access-tokens if it should be reachable.',
      ...blank,
    }
  }
  if (res.status === 403) {
    return {
      repo: name,
      readable: false,
      reason: 'GitHub accepted the token but refused this repository (403). Usually an organisation '
        + 'requiring SSO authorisation for the token, or a rate limit.',
      ...blank,
    }
  }
  if (!res.ok) {
    return { repo: name, readable: false, reason: `GitHub answered ${res.status}.`, ...blank }
  }

  const body = await res.json().catch(() => ({})) as {
    permissions?: { push?: boolean }
    default_branch?: string
    private?: boolean
  }

  return {
    repo: name,
    readable: true,
    canPush: body.permissions?.push ?? null,
    defaultBranch: body.default_branch ?? null,
    isPrivate: body.private ?? null,
    reason: body.permissions?.push
      ? 'Readable, and this token can also push. FlowAgent will still refuse the default branch.'
      : 'Readable, read-only.',
  }
}

/**
 * Who this token is, asked of GitHub.
 *
 * `GET /user` is the cheapest call that every credential type can make, and its
 * failure modes are unambiguous: 401 is a token GitHub refuses, and a request
 * that never completes is this machine's network rather than the token. Those
 * two call for opposite responses, so they are never reported as one.
 */
export async function checkGithubToken(
  credential: GithubCredential,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<GithubCheck> {
  const doFetch = opts.fetchImpl ?? fetch

  let res: Response
  try {
    res = await doFetch(`${GITHUB_API}/user`, {
      headers: {
        Authorization: `Bearer ${credential.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        // GitHub rejects requests without one.
        'User-Agent': 'FlowAgent',
      },
      signal: opts.signal,
    })
  } catch (e: any) {
    return {
      ok: false,
      code: 'unreachable',
      status: null,
      reason: `The request never completed (${e?.message ?? e}). That is this machine's network, not `
        + 'the token: GitHub answers 401 to a bad credential, so a failure with no status at all is '
        + 'egress, DNS, a proxy, or an antivirus intercepting TLS.',
    }
  }

  if (res.status === 401) {
    // ── Say which of the two it is, because they need different repairs ──
    //
    // "Revoked, expired, or copied incompletely" covers both and helps with
    // neither. An incomplete copy is visible from here: a fine-grained token is
    // 93 characters in a fixed shape, so a value that matches it exactly was
    // not truncated, and telling somebody to paste it again sends them round a
    // loop they have already been round.
    const wellFormed = /^github_pat_[A-Za-z0-9]{22}_[A-Za-z0-9]{59}$/.test(credential.token)
      || /^ghp_[A-Za-z0-9]{36}$/.test(credential.token)
    return {
      ok: false,
      code: 'refused',
      status: 401,
      reason: wellFormed
        ? 'GitHub refused the token (401), and the value stored is a complete, correctly shaped '
          + 'token — so this is not a truncated paste. It has been revoked or has expired. Check '
          + 'the token on GitHub: if its "Last used" still reads never, the value here is not the '
          + 'one it issued; if it reads just now, it exists and has expired.'
        : 'GitHub refused the token (401), and the value stored is not shaped like a GitHub token '
          + '— it is 93 characters for a fine-grained one. The copy lost part of it. Select the '
          + 'whole value and paste it again.',
    }
  }
  if (res.status === 403) {
    return {
      ok: false,
      code: 'forbidden',
      status: 403,
      reason: 'GitHub accepted the token but refused the call (403). Usually a rate limit, or an '
        + 'organisation requiring SSO authorisation for this token. The token itself is probably fine.',
    }
  }
  if (!res.ok) {
    return { ok: false, code: 'unreachable', status: res.status, reason: `GitHub answered ${res.status}.` }
  }

  const body = await res.json().catch(() => ({})) as { login?: string }
  const header = res.headers.get('x-oauth-scopes')

  // Absent means fine-grained, which does not publish its permissions here.
  // Empty-string means a classic token with no scopes at all, which is a real
  // and different fact — so the two are not collapsed.
  const scopes = header === null
    ? null
    : header.split(',').map((s) => s.trim()).filter(Boolean)

  return {
    ok: true,
    identity: {
      login: body.login ?? 'unknown',
      scopes,
      canWrite: scopes === null ? null : scopes.some((s) => WRITE_SCOPES.includes(s)),
    },
  }
}

/**
 * Every repository this token can actually see.
 *
 * ── Why this is worth a call of its own ──────────────────────────────────────
 *
 * A fine-grained token grants access to repositories you pick, and picking none
 * is the default. Such a token authenticates perfectly and reads nothing — and
 * the failure it produces is a 404 on the repository you wanted, which is the
 * same answer GitHub gives for a repository that does not exist. So the obvious
 * reading of the obvious symptom is "wrong name", and the real cause is
 * invisible from there.
 *
 * Listing what the token CAN see turns that guess into a fact.
 */
export interface VisibleRepo {
  fullName: string
  isPrivate: boolean
  canPush: boolean
}

export type RepoList =
  | { ok: true; repos: VisibleRepo[] }
  | { ok: false; reason: string }

export async function listAccessibleRepos(
  credential: GithubCredential,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<RepoList> {
  const doFetch = opts.fetchImpl ?? fetch
  let res: Response
  try {
    res = await doFetch(`${GITHUB_API}/user/repos?per_page=100&sort=updated`, {
      headers: {
        Authorization: `Bearer ${credential.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'FlowAgent',
      },
      signal: opts.signal,
    })
  } catch (e: any) {
    return { ok: false, reason: `The request never completed (${e?.message ?? e}).` }
  }

  if (!res.ok) return { ok: false, reason: `GitHub answered ${res.status}.` }

  const body = await res.json().catch(() => []) as Array<{
    full_name?: string
    private?: boolean
    permissions?: { push?: boolean }
  }>

  return {
    ok: true,
    repos: (Array.isArray(body) ? body : []).map((r) => ({
      fullName: String(r.full_name ?? ''),
      isPrivate: r.private === true,
      canPush: r.permissions?.push === true,
    })).filter((r) => r.fullName),
  }
}
