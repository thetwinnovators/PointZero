// Connection status: what it will and will not claim.
//
// The defect this replaced was not a crash. Every surface reported Gmail and
// Drive as "disconnected" while the grant was valid, because the daemon could
// not complete a TLS handshake and nothing distinguished "it does not work"
// from "I could not ask". The user reconnected every session, which rewrote a
// string and changed nothing.
//
// So the tests that matter here are about which failures become which state.

import { describe, it, expect, beforeEach } from 'vitest'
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
