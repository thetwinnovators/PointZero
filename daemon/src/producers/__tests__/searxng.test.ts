// The failure this file guards: SearXNG answers 200 with an empty result list
// when its upstream engines are rate-limited or serving CAPTCHAs. On the local
// instance google, duckduckgo, brave, startpage and wikipedia all do exactly
// that. Reading that as "nothing to find" would make the research loop report
// a quiet week forever while being completely broken.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { SearxngClient, DEFAULT_ENGINES } from '../searxng.js'

const reply = (body: unknown, init: { status?: number; text?: string } = {}) =>
  vi.fn().mockResolvedValue({
    ok: (init.status ?? 200) < 400,
    status: init.status ?? 200,
    statusText: init.status === 500 ? 'Internal Server Error' : 'OK',
    text: async () => init.text ?? JSON.stringify(body),
  } as any)

describe('SearxngClient', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  const client = () => new SearxngClient('http://127.0.0.1:8888')

  it('parses results and keeps the engine that found each one', async () => {
    vi.stubGlobal('fetch', reply({
      results: [
        { title: 'Agent observability', url: 'https://example.com/a', content: 'A summary.', engine: 'bing' },
        { title: 'No url', content: 'dropped' },
      ],
      unresponsive_engines: [],
    }))
    const r = await client().search('agents')
    expect(r.results).toHaveLength(1)
    expect(r.results[0]!.engine).toBe('bing')
    expect(r.allEnginesFailed).toBe(false)
  })

  it('reports which engines failed and why', async () => {
    vi.stubGlobal('fetch', reply({
      results: [{ title: 'x', url: 'https://e.com/x', content: 'c', engine: 'bing' }],
      unresponsive_engines: [['duckduckgo', 'CAPTCHA'], ['brave', 'too many requests']],
    }))
    const r = await client().search('agents')
    expect(r.unresponsive).toEqual([
      { engine: 'duckduckgo', reason: 'CAPTCHA' },
      { engine: 'brave', reason: 'too many requests' },
    ])
    // Some engines failed, but results came back — the search worked.
    expect(r.allEnginesFailed).toBe(false)
  })

  // The central distinction.
  it('separates "the search failed" from "nothing was found"', async () => {
    vi.stubGlobal('fetch', reply({
      results: [],
      unresponsive_engines: DEFAULT_ENGINES.map((e) => [e, 'CAPTCHA']),
    }))
    expect((await client().search('agents')).allEnginesFailed).toBe(true)

    vi.stubGlobal('fetch', reply({ results: [], unresponsive_engines: [] }))
    const quiet = await client().search('agents')
    expect(quiet.results).toHaveLength(0)
    expect(quiet.allEnginesFailed).toBe(false)   // genuinely nothing out there
  })

  it('ignores failures from engines it never asked for', async () => {
    vi.stubGlobal('fetch', reply({
      results: [],
      unresponsive_engines: [['yandex', 'CAPTCHA']],   // not in DEFAULT_ENGINES
    }))
    const r = await client().search('agents')
    expect(r.allEnginesFailed).toBe(false)
  })

  // One engine blocked is the normal state of this instance, not a failure:
  // duckduckgo alone answered 16 of 20 relevantly while five others were
  // rate-limited. Reporting that as a broken search would stop the loop on
  // its best day.
  it('does not call the search broken while one asked engine still answered', async () => {
    vi.stubGlobal('fetch', reply({
      results: [{ title: 'x', url: 'https://e.com/x', content: 'c', engine: 'duckduckgo' }],
      unresponsive_engines: DEFAULT_ENGINES.filter((e) => e !== 'duckduckgo').map((e) => [e, 'CAPTCHA']),
    }))
    const r = await client().search('agents')
    expect(r.allEnginesFailed).toBe(false)
    expect(r.results).toHaveLength(1)
  })

  // An engine that returns a full page of unrelated results never appears in
  // unresponsive_engines, so nothing downstream can tell it apart from a
  // working search. Keeping it out of the asked set is the only defence.
  it('does not ask the engines measured returning noise', () => {
    expect(DEFAULT_ENGINES).not.toContain('bing')
    expect(DEFAULT_ENGINES).not.toContain('arxiv')
    expect(DEFAULT_ENGINES).toContain('duckduckgo')
  })

  it('names the misconfiguration when the JSON API is off', async () => {
    vi.stubGlobal('fetch', reply(null, { text: '<!DOCTYPE html><html><body>results</body></html>' }))
    await expect(client().search('agents')).rejects.toThrow(/search\.formats/)
  })

  it('surfaces an HTTP failure rather than returning nothing', async () => {
    vi.stubGlobal('fetch', reply(null, { status: 500, text: 'boom' }))
    await expect(client().search('agents')).rejects.toThrow(/500/)
  })

  it('says the instance is unreachable when the connection fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')))
    await expect(client().search('agents')).rejects.toThrow(/not reachable/)
  })

  it('asks only for engines known to answer on this instance', async () => {
    const spy = reply({ results: [], unresponsive_engines: [] })
    vi.stubGlobal('fetch', spy)
    await client().search('agents')
    const url = String(spy.mock.calls[0]![0])
    expect(url).toContain('format=json')
    expect(url).toContain(`engines=${encodeURIComponent(DEFAULT_ENGINES.join(','))}`)
  })
})
