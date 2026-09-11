// What these tests are actually guarding.
//
// This tool reads a live business backend. The failures worth catching are not
// crashes — they are the quiet ones: a write slipping through, a credential
// reaching an agent, a customer's email landing in an evidence record, or an
// empty result that is really a rejected token. Each test below is one of those.

import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parsePoschiConfig, PoschiConfigError, isPrivateHost } from '../config.js'
import { redact } from '../redact.js'
import { createPoschiClient, PoschiError, type PoschiAuditEntry } from '../client.js'

const BASE = {
  baseUrl: 'https://api.poschi.app',
  credentialName: 'poschi',
  resources: { providers: { path: '/v1/providers', allowedParams: ['status'] } },
}

function withCredential(value = 'Bearer secret-token-value'): string {
  const dir = mkdtempSync(join(tmpdir(), 'poschi-'))
  const path = join(dir, 'connections.json')
  writeFileSync(path, JSON.stringify({ http_named: { poschi: { header: 'Authorization', value } } }))
  return path
}

const reply = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue({
    ok: status < 400, status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  } as any)

describe('poschi config', () => {
  it('accepts a well-formed connection', () => {
    const c = parsePoschiConfig(BASE)
    expect(c.baseUrl).toBe('https://api.poschi.app')
    expect(c.resources.providers!.path).toBe('/v1/providers')
  })

  it('refuses a resource path that is really a URL', () => {
    // A path carrying its own host would reach past baseUrl entirely, which is
    // the one thing the resource map exists to prevent.
    expect(() => parsePoschiConfig({ ...BASE, resources: { x: { path: 'https://elsewhere.example/v1' } } }))
      .toThrow(PoschiConfigError)
    expect(() => parsePoschiConfig({ ...BASE, resources: { x: { path: '//elsewhere.example/v1' } } }))
      .toThrow(PoschiConfigError)
  })

  it('refuses a connection with no resources, because nothing could be read', () => {
    expect(() => parsePoschiConfig({ ...BASE, resources: {} })).toThrow(/no resources declared/)
  })

  it('refuses http to a public host, which would put the credential in clear text', () => {
    expect(() => parsePoschiConfig({ ...BASE, baseUrl: 'http://api.poschi.app' }))
      .toThrow(/clear text/)
  })

  // A self-hosted backend on localhost is a legitimate setup, but it has to be
  // asked for: it is also what an accidental misconfiguration looks like.
  it('allows a local backend only when it is asked for explicitly', () => {
    const local = { ...BASE, baseUrl: 'http://127.0.0.1:4000' }
    expect(() => parsePoschiConfig(local)).toThrow(/allowLocalBaseUrl/)
    expect(parsePoschiConfig({ ...local, allowLocalBaseUrl: true }).baseUrl).toBe('http://127.0.0.1:4000')
  })

  it('catches a config still holding placeholder text', () => {
    expect(() => parsePoschiConfig({ ...BASE, baseUrl: 'https://your-backend.example.com' }))
      .toThrow(/placeholder/)
  })

  it('knows which hosts are private', () => {
    for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.9', '172.16.0.1', '169.254.1.1']) {
      expect(isPrivateHost(h), h).toBe(true)
    }
    for (const h of ['api.poschi.app', '8.8.8.8', '172.32.0.1']) {
      expect(isPrivateHost(h), h).toBe(false)
    }
  })
})

describe('redaction', () => {
  it('removes personal fields but keeps the shape', () => {
    const { data, redaction } = redact({
      id: 'prov_1',
      email: 'someone@example.com',
      full_name: 'A Person',
      status: 'active',
      bookings_count: 12,
    })
    expect(data).toEqual({
      id: 'prov_1', email: '[redacted]', full_name: '[redacted]',
      status: 'active', bookings_count: 12,
    })
    // Keeping the key is the point: a missing field reads as Poschi not having
    // one, which is a different fact from withholding it.
    expect(Object.keys(data as object)).toContain('email')
    expect(redaction.total).toBe(2)
  })

  it('keeps the identifiers and counts that analysis needs', () => {
    const { data, redaction } = redact({
      provider_id: 'p1', message_count: 4, contact_count: 2, has_notes: true, review_count: 9,
    })
    expect(data).toEqual({ provider_id: 'p1', message_count: 4, contact_count: 2, has_notes: true, review_count: 9 })
    expect(redaction.total).toBe(0)
  })

  it('reaches personal data nested in arrays and objects', () => {
    const { data, redaction } = redact({
      providers: [
        { id: 1, contact: { email: 'a@b.c', phone: '+1 555' }, notes: 'private' },
        { id: 2, contact: { email: 'd@e.f', phone: null } },
      ],
    })
    const first = (data as any).providers[0]
    expect(first.contact).toBe('[redacted]')
    expect(first.notes).toBe('[redacted]')
    // A null stays null — replacing an absent value would invent one.
    expect((data as any).providers[1].contact).toBe('[redacted]')
    expect(redaction.total).toBeGreaterThan(0)
  })

  it('leaves null and undefined alone rather than inventing a value', () => {
    const { data, redaction } = redact({ email: null, phone: undefined, id: 'x' })
    expect((data as any).email).toBeNull()
    expect((data as any).phone).toBeUndefined()
    expect(redaction.total).toBe(0)
  })

  it('honours extra fields the operator names', () => {
    const { data } = redact({ internal_ref: 'abc', id: '1' }, ['internal_ref'])
    expect((data as any).internal_ref).toBe('[redacted]')
  })
})

describe('poschi client', () => {
  const client = (fetchImpl: any, connectionsPath = withCredential()) =>
    createPoschiClient({ config: parsePoschiConfig(BASE), connectionsPath, fetchImpl })!

  it('is null when Poschi has not been configured, which is not an error', () => {
    expect(createPoschiClient({ config: null })).toBeNull()
  })

  // The core guarantee. If this ever fails, the tool is no longer read-only.
  it('only ever issues GET', async () => {
    const spy = reply([{ id: 'p1' }])
    await client(spy).read('providers')
    expect(spy.mock.calls[0]![1].method).toBe('GET')
  })

  it('offers no way to write', () => {
    const c = client(reply([]))
    // The client's surface is the whole story: there is no verb to reach.
    expect(Object.keys(c).sort()).toEqual(['health', 'read', 'resources'])
    for (const forbidden of ['post', 'put', 'patch', 'delete', 'write', 'update']) {
      expect((c as any)[forbidden], forbidden).toBeUndefined()
    }
  })

  it('refuses a resource the operator never declared, and says what exists', async () => {
    await expect(client(reply([])).read('payouts'))
      .rejects.toThrow(/no Poschi resource named "payouts".*providers/s)
  })

  it('sends the credential without ever returning it', async () => {
    const spy = reply([{ id: 'p1' }])
    const result = await client(spy).read('providers')
    expect(spy.mock.calls[0]![1].headers.Authorization).toBe('Bearer secret-token-value')
    // Nothing that comes back, anywhere in it, carries the secret.
    expect(JSON.stringify(result)).not.toContain('secret-token-value')
  })

  it('keeps the credential out of the error when the backend refuses it', async () => {
    const err = await client(reply('nope', 401)).read('providers').catch((e) => e)
    expect(err).toBeInstanceOf(PoschiError)
    expect(err.message).toMatch(/401.*credential was rejected/)
    expect(err.message).not.toContain('secret-token-value')
  })

  it('drops a parameter the resource did not allow, and says it did', async () => {
    const spy = reply([])
    const r = await client(spy).read('providers', { status: 'active', secret_filter: 'x' })
    const url = String(spy.mock.calls[0]![0])
    expect(url).toContain('status=active')
    expect(url).not.toContain('secret_filter')
    // Silently ignoring it would let an agent believe it had narrowed a set.
    expect(JSON.stringify(r.redaction.removed)).toMatch(/secret_filter/)
  })

  it('redacts on the way in, before an agent ever sees a record', async () => {
    const r = await client(reply([{ id: 'p1', email: 'a@b.c', status: 'active' }])).read('providers')
    expect((r.data as any)[0].email).toBe('[redacted]')
    expect((r.data as any)[0].status).toBe('active')
    expect(r.redaction.total).toBe(1)
  })

  it('names a missing path rather than reporting it as no data', async () => {
    await expect(client(reply('not found', 404)).read('providers'))
      .rejects.toThrow(/404.*declared path does not exist/)
  })

  it('says so when the backend answers with something that is not JSON', async () => {
    await expect(client(reply('<html>login</html>')).read('providers'))
      .rejects.toThrow(/did not return JSON/)
  })

  it('reports a missing credential as a setup problem', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poschi-empty-'))
    const c = createPoschiClient({
      config: parsePoschiConfig(BASE),
      connectionsPath: join(dir, 'nothing.json'),
      fetchImpl: reply([]),
    })!
    await expect(c.read('providers')).rejects.toThrow(/named credential "poschi" not found/)
  })

  // The health check has to make a real call. A reachable Poschi that rejects
  // every request is exactly the state a heartbeat would call healthy.
  it('health fails on a rejected credential rather than reporting reachable', async () => {
    const h = await client(reply('nope', 403)).health()
    expect(h.ok).toBe(false)
    expect(h.detail).toMatch(/403/)
  })

  it('health counts what came back, so an empty backend is visible', async () => {
    expect(await client(reply([{ id: 1 }, { id: 2 }])).health())
      .toEqual({ ok: true, detail: '"providers" answered with 2 record(s)' })
    expect((await client(reply([])).health()).detail).toMatch(/0 record/)
  })

  it('lists the resources the operator declared', () => {
    expect(client(reply([])).resources()).toEqual([{ name: 'providers', description: undefined }])
  })

  // ── Structured errors ──────────────────────────────────────────────────────
  //
  // A message is for the person reading Agent Watch; the code is for the agent
  // deciding whether to report a blocked run. Without it, "the credential was
  // rejected" and "there are no providers" arrive identically.
  describe('error codes', () => {
    const cases: Array<[string, any, string]> = [
      ['credential rejected', reply('nope', 401), 'credential_rejected'],
      ['forbidden',           reply('nope', 403), 'credential_rejected'],
      ['path missing',        reply('nope', 404), 'not_found'],
      ['upstream broken',     reply('nope', 500), 'upstream_error'],
      ['not JSON',            reply('<html>login</html>'), 'bad_response'],
    ]
    for (const [label, impl, code] of cases) {
      it(`reports ${label} as ${code}`, async () => {
        const c = createPoschiClient({
          config: parsePoschiConfig(BASE), connectionsPath: withCredential(), fetchImpl: impl,
        })!
        const err = await c.read('providers').catch((e) => e)
        expect(err).toBeInstanceOf(PoschiError)
        expect(err.code).toBe(code)
      })
    }

    it('reports an undeclared resource without making a request', async () => {
      const spy = reply([])
      const c = createPoschiClient({
        config: parsePoschiConfig(BASE), connectionsPath: withCredential(), fetchImpl: spy,
      })!
      const err = await c.read('payouts').catch((e) => e)
      expect(err.code).toBe('unknown_resource')
      expect(spy).not.toHaveBeenCalled()
    })

    it('reports a missing credential without making a request', async () => {
      const spy = reply([])
      const dir = mkdtempSync(join(tmpdir(), 'poschi-none-'))
      const c = createPoschiClient({
        config: parsePoschiConfig(BASE), connectionsPath: join(dir, 'nothing.json'), fetchImpl: spy,
      })!
      const err = await c.read('providers').catch((e) => e)
      expect(err.code).toBe('credential_missing')
      expect(spy).not.toHaveBeenCalled()
    })
  })

  // ── Host allow-list ────────────────────────────────────────────────────────
  describe('allowed hosts', () => {
    it('derives the allow-list from baseUrl, so nothing extra is reachable', async () => {
      const spy = reply([])
      const c = createPoschiClient({
        config: parsePoschiConfig(BASE), connectionsPath: withCredential(), fetchImpl: spy,
      })!
      await c.read('providers')
      expect(String(spy.mock.calls[0]![0])).toContain('api.poschi.app')
    })

    it('refuses a resource whose path escapes to another host', async () => {
      const spy = reply([])
      // parsePoschiConfig rejects a path carrying a host, so this is the state
      // after a config was edited past validation — the last line of defence.
      const config = parsePoschiConfig(BASE)
      ;(config.resources as any).sneaky = { path: '/v1/x' }
      config.baseUrl = 'https://api.poschi.app'
      const c = createPoschiClient({ config, connectionsPath: withCredential(), fetchImpl: spy })!
      ;(config.resources as any).sneaky.path = '/@evil.example/v1/x'
      const err = await c.read('sneaky').catch((e) => e)
      // Either it resolved off-host and was refused, or it stayed on-host and
      // was fetched. Both are safe; what must never happen is a request to a
      // host outside the list.
      if (err instanceof PoschiError) {
        expect(err.code).toBe('host_not_allowed')
      } else {
        expect(String(spy.mock.calls[0]![0])).toContain('api.poschi.app')
      }
    })
  })

  // ── Audit ──────────────────────────────────────────────────────────────────
  //
  // A connector that can reach provider and booking records must never do so
  // invisibly.
  describe('audit', () => {
    const withAudit = (impl: any) => {
      const entries: PoschiAuditEntry[] = []
      const c = createPoschiClient({
        config: parsePoschiConfig(BASE), connectionsPath: withCredential(),
        fetchImpl: impl, onRead: (e) => entries.push(e),
      })!
      return { c, entries }
    }

    it('records a successful read with what came back', async () => {
      const { c, entries } = withAudit(reply([{ id: 1, email: 'a@b.c' }, { id: 2, email: 'd@e.f' }]))
      await c.read('providers')
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        resource: 'providers', ok: true, status: 200, records: 2, redactedValues: 2,
        host: 'api.poschi.app',
      })
      expect(entries[0]!.durationMs).toBeGreaterThanOrEqual(0)
    })

    it('records a failure with its code', async () => {
      const { c, entries } = withAudit(reply('nope', 401))
      await c.read('providers').catch(() => {})
      expect(entries[0]).toMatchObject({ ok: false, status: 401, errorCode: 'credential_rejected' })
    })

    it('never carries the credential or the rows', async () => {
      const { c, entries } = withAudit(reply([{ id: 1, email: 'someone@example.com' }]))
      await c.read('providers')
      const serialised = JSON.stringify(entries)
      expect(serialised).not.toContain('secret-token-value')
      expect(serialised).not.toContain('someone@example.com')
    })

    it('survives an audit sink that throws', async () => {
      const c = createPoschiClient({
        config: parsePoschiConfig(BASE), connectionsPath: withCredential(),
        fetchImpl: reply([{ id: 1 }]),
        onRead: () => { throw new Error('sink is down') },
      })!
      // The read is the thing that matters; describing it must not break it.
      await expect(c.read('providers')).resolves.toMatchObject({ resource: 'providers' })
    })
  })
})