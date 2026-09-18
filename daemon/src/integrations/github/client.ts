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
    return {
      ok: false,
      code: 'refused',
      status: 401,
      reason: 'GitHub refused the token (401). It has been revoked, expired, or was copied '
        + 'incompletely. Generating a new one is the repair.',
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
