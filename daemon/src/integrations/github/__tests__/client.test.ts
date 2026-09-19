// Whether the GitHub token works, and which kind of "no" came back.
//
// The network call is one line. What matters is the mapping: a token GitHub
// refuses and a request that never left this machine call for opposite
// responses, and reporting them as one failure sends somebody to replace a
// credential that was never the problem. That mistake has already cost this
// project weeks once, on Google.

import { describe, it, expect } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  readGithubCredential, checkGithubToken, checkRepoAccess, listAccessibleRepos,
  type GithubCredential,
} from '../client.js'

const cred = (over: Partial<GithubCredential> = {}): GithubCredential =>
  ({ token: 't', allowWrite: false, repos: [], ...over })

/** A fetch that answers once with this status, body and headers. */
const answering = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
  (async () => new Response(JSON.stringify(body), { status, headers })) as unknown as typeof fetch

const throwing = (message: string) =>
  (async () => { throw new Error(message) }) as unknown as typeof fetch

describe('the credential', () => {
  const dirWith = (conn: Record<string, unknown> | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'gh-cred-'))
    if (conn) writeFileSync(join(dir, 'connections.json'), JSON.stringify(conn))
    return dir
  }

  it('says how to make one when none is stored', () => {
    const r = readGithubCredential(dirWith({}))
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.reason).toMatch(/fine-grained/)
    expect(r.reason).toMatch(/Read-only/)
  })

  // Write is a separate decision from read, and it stays off unless the stored
  // credential says otherwise.
  it('is read-only unless the stored credential says otherwise', () => {
    const r = readGithubCredential(dirWith({ github: { token: 'x' } }))
    expect(r.ok && r.credential.allowWrite).toBe(false)
    const w = readGithubCredential(dirWith({ github: { token: 'x', allowWrite: true } }))
    expect(w.ok && w.credential.allowWrite).toBe(true)
  })

  it('keeps the recorded repositories, and tolerates there being none', () => {
    const r = readGithubCredential(dirWith({ github: { token: 'x', repos: ['a/b', ' c/d '] } }))
    expect(r.ok && r.credential.repos).toEqual(['a/b', 'c/d'])
    const n = readGithubCredential(dirWith({ github: { token: 'x' } }))
    expect(n.ok && n.credential.repos).toEqual([])
  })
})

describe('what GitHub answered', () => {
  it('reads the login off a working token', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: answering(200, { login: 'octocat' }) })
    expect(r.ok && r.identity.login).toBe('octocat')
  })

  // ── A 401 has two causes and they need different repairs ──
  //
  // Both were reported as "revoked, expired, or copied incompletely", which
  // sent somebody to paste a token again that had not been truncated, twice.
  // The shape distinguishes them from here, so the message does too.
  const WELL_FORMED = `github_pat_${'A'.repeat(22)}_${'B'.repeat(59)}`

  it('calls a refused token refused', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: answering(401) })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.code).toBe('refused')
  })

  it('tells a truncated paste apart from a revoked token', async () => {
    const short = await checkGithubToken(cred({ token: 'github_pat_tooshort' }), {
      fetchImpl: answering(401),
    })
    expect(short.ok).toBe(false)
    if (!short.ok) expect(short.reason).toMatch(/lost part of it|paste it again/)

    const whole = await checkGithubToken(cred({ token: WELL_FORMED }), {
      fetchImpl: answering(401),
    })
    expect(whole.ok).toBe(false)
    if (whole.ok) return
    expect(whole.reason).toMatch(/revoked or has expired/)
    // And it must not send somebody round the paste loop again.
    expect(whole.reason).not.toMatch(/paste it again/)
    expect(whole.reason).toMatch(/Last used/)
  })

  // Not `refused`. The token is fine and something else is in the way, so the
  // advice must not be "make a new one".
  it('separates a 403 from a bad token', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: answering(403) })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.code).toBe('forbidden')
    expect(r.reason).toMatch(/rate limit|SSO/)
  })

  // The Google lesson, applied before it costs anything: a request that never
  // completed says nothing about the credential.
  it('blames the network, not the token, when nothing came back', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: throwing('fetch failed') })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.code).toBe('unreachable')
    expect(r.status).toBeNull()
    expect(r.reason).toMatch(/network/)
  })
})

describe('what the token can do', () => {
  it('reads a classic token’s scopes and spots write access', async () => {
    const r = await checkGithubToken(cred(), {
      fetchImpl: answering(200, { login: 'a' }, { 'x-oauth-scopes': 'repo, read:org' }),
    })
    expect(r.ok && r.identity.scopes).toEqual(['repo', 'read:org'])
    expect(r.ok && r.identity.canWrite).toBe(true)
  })

  it('calls a scopeless classic token read only', async () => {
    const r = await checkGithubToken(cred(), {
      fetchImpl: answering(200, { login: 'a' }, { 'x-oauth-scopes': '' }),
    })
    expect(r.ok && r.identity.scopes).toEqual([])
    expect(r.ok && r.identity.canWrite).toBe(false)
  })

  // A fine-grained token does not publish its permissions on this call. Null is
  // "we cannot see", and rendering it as "read only" would be a guarantee
  // nobody gave — the token may well be able to push.
  it('does not guess at a fine-grained token’s permissions', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: answering(200, { login: 'a' }) })
    expect(r.ok && r.identity.scopes).toBeNull()
    expect(r.ok && r.identity.canWrite).toBeNull()
  })
})

describe('whether it can reach a repository', () => {
  // The distinction the whole feature turns on. A fine-grained token scoped to
  // nothing still authenticates, so "connected" says nothing about reach.
  it('reads the permissions GitHub reports for the repository', async () => {
    const r = await checkRepoAccess(cred(), 'owner/name', {
      fetchImpl: answering(200, { permissions: { push: false }, default_branch: 'main', private: true }),
    })
    expect(r.readable).toBe(true)
    expect(r.canPush).toBe(false)
    expect(r.defaultBranch).toBe('main')
    expect(r.isPrivate).toBe(true)
  })

  // Still refused at push time. Being able to is not being allowed to.
  it('says the default branch stays refused even when the token can push', async () => {
    const r = await checkRepoAccess(cred(), 'owner/name', {
      fetchImpl: answering(200, { permissions: { push: true }, default_branch: 'main' }),
    })
    expect(r.canPush).toBe(true)
    expect(r.reason).toMatch(/refuse the default branch/)
  })

  // The most misleading answer GitHub gives, and the reason the copy spells it
  // out: somebody chasing a typo when the real cause is token scope.
  it('explains that a 404 is ambiguous rather than reporting a missing repo', async () => {
    const r = await checkRepoAccess(cred(), 'owner/name', { fetchImpl: answering(404) })
    expect(r.readable).toBe(false)
    expect(r.reason).toMatch(/does not exist or this token/)
    expect(r.reason).toMatch(/not scoped to it/)
  })

  it('rejects anything that is not an owner/name pair without calling out', async () => {
    const called = { n: 0 }
    const spy = (async () => { called.n += 1; return new Response('{}') }) as unknown as typeof fetch
    expect((await checkRepoAccess(cred(), 'houseofstyle', { fetchImpl: spy })).readable).toBe(false)
    expect(called.n).toBe(0)
  })
})

describe('what the token can see at all', () => {
  it('lists the repositories with whether each can be pushed to', async () => {
    const r = await listAccessibleRepos(cred(), {
      fetchImpl: answering(200, [
        { full_name: 'a/b', private: false, permissions: { push: true } },
        { full_name: 'c/d', private: true, permissions: { push: false } },
      ]),
    })
    expect(r.ok && r.repos).toEqual([
      { fullName: 'a/b', isPrivate: false, canPush: true },
      { fullName: 'c/d', isPrivate: true, canPush: false },
    ])
  })

  // An empty list is the answer to "why is every repository a 404", so it must
  // come back as a successful empty list rather than as a failure.
  it('returns an empty list rather than an error when the token is scoped to nothing', async () => {
    const r = await listAccessibleRepos(cred(), { fetchImpl: answering(200, []) })
    expect(r.ok).toBe(true)
    expect(r.ok && r.repos).toEqual([])
  })
})
