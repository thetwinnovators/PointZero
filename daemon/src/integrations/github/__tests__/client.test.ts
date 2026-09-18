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
import { readGithubCredential, checkGithubToken, type GithubCredential } from '../client.js'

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

  // The one failure a new token repairs.
  it('calls a refused token refused', async () => {
    const r = await checkGithubToken(cred(), { fetchImpl: answering(401) })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.code).toBe('refused')
    expect(r.reason).toMatch(/revoked|expired/)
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
