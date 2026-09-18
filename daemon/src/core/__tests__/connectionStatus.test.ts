// Connection status: what it will and will not claim.
//
// The defect this replaced was not a crash. Every surface reported Gmail and
// Drive as "disconnected" while the grant was valid, because the daemon could
// not complete a TLS handshake and nothing distinguished "it does not work"
// from "I could not ask". The user reconnected every session, which rewrote a
// string and changed nothing.
//
// So the tests that matter here are about which failures become which state.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectionStatuses, resetConnectionStatusCache } from '../connectionStatus.js'

const NOW = new Date('2026-09-17T12:00:00.000Z')

function configWith(google: Record<string, unknown> | null): string {
  const dir = mkdtempSync(join(tmpdir(), 'conn-status-'))
  writeFileSync(join(dir, 'connections.json'), JSON.stringify(google ? { google_oauth: google } : {}))
  return dir
}

const stateOf = (r: Awaited<ReturnType<typeof connectionStatuses>>, type: string) =>
  r.statuses.find((s) => s.type === type)!

beforeEach(() => resetConnectionStatusCache())

describe('Google', () => {
  it('is unconfigured when nobody has set up a client', async () => {
    const r = await connectionStatuses({ configDir: configWith(null), now: NOW })
    expect(stateOf(r, 'gmail').state).toBe('unconfigured')
    expect(stateOf(r, 'google-drive').state).toBe('unconfigured')
  })

  // An access token with no refresh token dies within the hour and cannot be
  // renewed, which is not a working connection and not a missing one either.
  it('is unconfigured when a grant exists but cannot be renewed', async () => {
    const dir = configWith({ clientId: 'c', clientSecret: 's', accessToken: 'a' })
    const r = await connectionStatuses({ configDir: dir, now: NOW })
    expect(stateOf(r, 'gmail').state).toBe('unconfigured')
    expect(stateOf(r, 'gmail').detail).toMatch(/cannot be renewed/i)
  })

  // ── The one that cost weeks ──
  //
  // A network or TLS failure says nothing about the account. Reporting it as
  // "disconnected" sends somebody to reconnect a grant that never stopped
  // working, and no number of reconnects can fix a certificate chain.
  it('reports a failed CHECK as unknown, never as disconnected', async () => {
    // No network in the test runner, so the real probe cannot reach Google —
    // which is exactly the condition being asserted.
    const dir = configWith({ clientId: 'c', clientSecret: 's', refreshToken: 'r', accessToken: 'a' })
    const r = await connectionStatuses({ configDir: dir, now: NOW })
    const gmail = stateOf(r, 'gmail')
    expect(gmail.state).not.toBe('disconnected')
    expect(['unknown', 'connected']).toContain(gmail.state)
    if (gmail.state === 'unknown') {
      expect(gmail.detail).toMatch(/reconnecting will not help/i)
      expect(gmail.detail).toMatch(/intercepting tls|proxy|antivirus/i)
    }
  })

  it('answers for Gmail and Drive from one grant', async () => {
    const dir = configWith({ clientId: 'c', clientSecret: 's', refreshToken: 'r' })
    const r = await connectionStatuses({ configDir: dir, now: NOW })
    expect(stateOf(r, 'gmail').state).toBe(stateOf(r, 'google-drive').state)
  })
})

describe('Docker MCP', () => {
  const docker = (servers: Array<{ status: 'connected' | 'disconnected' | 'error' }> | null) =>
    connectionStatuses({ configDir: configWith(null), dockerServers: () => servers, now: NOW })

  it('is connected while any server is', async () => {
    const r = await docker([{ status: 'connected' }, { status: 'disconnected' }])
    expect(stateOf(r, 'docker-mcp').state).toBe('connected')
    expect(stateOf(r, 'docker-mcp').detail).toContain('1 of 2')
  })

  // Nobody has imported anything. "Connect" is a first step here, not a repair,
  // and calling it disconnected implies something was lost.
  it('is unconfigured when no servers are registered', async () => {
    expect(stateOf(await docker([]), 'docker-mcp').state).toBe('unconfigured')
  })

  it('is disconnected when servers exist and none are live', async () => {
    const r = await docker([{ status: 'error' }, { status: 'disconnected' }])
    expect(stateOf(r, 'docker-mcp').state).toBe('disconnected')
    expect(stateOf(r, 'docker-mcp').detail).toMatch(/Docker Desktop may not be running/)
  })

  it('is unknown, and not authoritative, when the subsystem is absent', async () => {
    const r = await docker(null)
    expect(stateOf(r, 'docker-mcp').state).toBe('unknown')
    expect(stateOf(r, 'docker-mcp').authoritative).toBe(false)
  })
})

describe('what the daemon will not pretend to know', () => {
  // The daemon holds no Telegram credential. Answering "disconnected" would be
  // inventing a fact, and the caller would overwrite a correct stored value
  // with it — the same defect this whole module exists to remove.
  it('marks a credential it cannot see as not authoritative', async () => {
    const r = await connectionStatuses({ configDir: configWith(null), now: NOW })
    const t = stateOf(r, 'telegram')
    expect(t.state).toBe('unknown')
    expect(t.authoritative).toBe(false)
    expect(t.detail).toMatch(/holds no Telegram credential/i)
  })

  it('is authoritative about itself', async () => {
    const r = await connectionStatuses({ configDir: configWith(null), now: NOW })
    expect(stateOf(r, 'local')).toMatchObject({ state: 'connected', authoritative: true })
    expect(stateOf(r, 'flowagent')).toMatchObject({ state: 'connected', authoritative: true })
  })

  it('gives every status a detail, including the working ones', async () => {
    const r = await connectionStatuses({ configDir: configWith(null), now: NOW })
    for (const s of r.statuses) expect(s.detail.length, s.type).toBeGreaterThan(10)
  })
})

describe('GitHub', () => {
  const configWithToken = (github: Record<string, unknown> | null) => {
    const dir = mkdtempSync(join(tmpdir(), 'conn-gh-'))
    writeFileSync(join(dir, 'connections.json'), JSON.stringify(github ? { github } : {}))
    return dir
  }

  /** `GET /user` then `GET /user/repos`, answered in that order. */
  function githubAnswers(user: { status: number; body?: unknown }, repos: unknown[]) {
    vi.stubGlobal('fetch', vi.fn(async (url: any) => (String(url).includes('/user/repos')
      ? new Response(JSON.stringify(repos), { status: 200 })
      : new Response(JSON.stringify(user.body ?? {}), { status: user.status }))))
  }

  afterEach(() => vi.unstubAllGlobals())

  it('is unconfigured when no token is stored', async () => {
    const r = await connectionStatuses({ configDir: configWithToken(null), now: NOW })
    expect(stateOf(r, 'github').state).toBe('unconfigured')
    expect(stateOf(r, 'github').reachable).toBeUndefined()
  })

  // The bug this change exists for. The token is perfect, the card was green,
  // and every repository answered 404 — which reads as a wrong name.
  it('is disconnected when the token works but reaches nothing', async () => {
    githubAnswers({ status: 200, body: { login: 'octocat' } }, [])
    const s = stateOf(await connectionStatuses({ configDir: configWithToken({ token: 't' }), now: NOW }), 'github')
    expect(s.state).toBe('disconnected')
    expect(s.reachable).toBe(0)
    // And it must not send somebody to replace a credential that is fine.
    expect(s.detail).toMatch(/do not replace it/)
    expect(s.detail).toMatch(/Repository access/)
  })

  it('reports the count when the token reaches repositories', async () => {
    githubAnswers({ status: 200, body: { login: 'octocat' } }, [
      { full_name: 'a/b', permissions: { push: false } },
      { full_name: 'c/d', permissions: { push: false } },
    ])
    const s = stateOf(await connectionStatuses({ configDir: configWithToken({ token: 't' }), now: NOW }), 'github')
    expect(s.state).toBe('connected')
    expect(s.reachable).toBe(2)
  })

  // Nine repositories visible and not the one needed is the case a bare count
  // hides, so the recorded ones are checked by name.
  it('names a recorded repository the token cannot reach', async () => {
    githubAnswers({ status: 200, body: { login: 'octocat' } }, [{ full_name: 'a/b' }])
    const s = stateOf(
      await connectionStatuses({ configDir: configWithToken({ token: 't', repos: ['DigitalKEL/houseofstyle'] }), now: NOW }),
      'github',
    )
    expect(s.state).toBe('connected')
    expect(s.reachable).toBe(1)
    expect(s.detail).toMatch(/but not DigitalKEL\/houseofstyle/)
  })

  // The Google lesson again: a refused token is the one case a new token fixes.
  it('is disconnected on a refused token, and unknown when nothing came back', async () => {
    githubAnswers({ status: 401 }, [])
    expect(stateOf(await connectionStatuses({ configDir: configWithToken({ token: 't' }), now: NOW }), 'github').state)
      .toBe('disconnected')

    resetConnectionStatusCache()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed') }))
    const s = stateOf(await connectionStatuses({ configDir: configWithToken({ token: 't' }), now: NOW }), 'github')
    expect(s.state).toBe('unknown')
  })

  // Could not establish is not zero, and must not be reported as the failure
  // that zero is.
  it('keeps the connection when the repository list alone could not be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: any) => (String(url).includes('/user/repos')
      ? new Response('{}', { status: 500 })
      : new Response(JSON.stringify({ login: 'octocat' }), { status: 200 }))))
    const s = stateOf(await connectionStatuses({ configDir: configWithToken({ token: 't' }), now: NOW }), 'github')
    expect(s.state).toBe('connected')
    expect(s.reachable).toBeNull()
    expect(s.detail).toMatch(/could not be read/)
  })
})
