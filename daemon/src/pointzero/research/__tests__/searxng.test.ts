// The SearXNG client and research service against mocked responses
// (research update §5.4): success, 403 (JSON disabled), 429, timeout,
// partial engine failures, empty results, malformed JSON.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Database from '../../sqlite.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searxngSearch, normaliseBaseUrl, SearchError } from '../searxng.js'
import { ResearchService } from '../service.js'

const BASE = 'http://127.0.0.1:8888'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ok = (results: any[], unresponsive: any[] = []) => json({ query: 'q', results, unresponsive_engines: unresponsive })
const r1 = { url: 'https://example.org/a', title: 'A', content: 'Snippet A', engine: 'bing', engines: ['bing'], score: 1.5, publishedDate: null }
const r2 = { url: 'https://example.org/b', title: 'B', content: 'Snippet B', engine: 'arxiv', engines: ['arxiv'], score: 1, publishedDate: '2023-08-09T11:32:16' }

function fetchOf(...responses: Array<Response | Error | ((url: string) => Response)>) {
  const calls: string[] = []
  const f = (async (url: string) => {
    calls.push(String(url))
    const next = responses.length > 1 ? responses.shift()! : responses[0]!
    if (next instanceof Error) throw next
    return typeof next === 'function' ? next(String(url)) : next.clone()
  }) as unknown as typeof fetch
  return Object.assign(f, { calls })
}

describe('searxngSearch', () => {
  it('parses results, dates and engine failures', async () => {
    const f = fetchOf(ok([r1, r2, { url: 'javascript:alert(1)', title: 'x' }], [['duckduckgo', 'CAPTCHA']]))
    const r = await searxngSearch({ query: 'allotments', timeRange: 'year', engines: ['bing', 'arxiv'] }, { baseUrl: BASE, fetchImpl: f })
    expect(r.results.map((x) => x.url)).toEqual(['https://example.org/a', 'https://example.org/b'])   // non-http URL dropped
    expect(r.results[1]!.publishedDate).toBe('2023-08-09T11:32:16')
    expect(r.unresponsive).toEqual([{ engine: 'duckduckgo', reason: 'CAPTCHA' }])
    const u = new URL(f.calls[0]!)
    expect(u.origin + u.pathname).toBe(`${BASE}/search`)
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ q: 'allotments', format: 'json', time_range: 'year', engines: 'bing,arxiv' })
  })

  it('403 on JSON → the json-disabled message', async () => {
    const f = fetchOf(new Response('Forbidden', { status: 403 }))
    await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: f })).rejects.toMatchObject({
      kind: 'json-disabled', message: 'JSON output is disabled on your SearXNG instance. Add `json` to `search.formats`.' })
  })

  it('429, or a limiter 403 page → the rate-limit message', async () => {
    for (const res of [new Response('', { status: 429 }), new Response('<h1>Too Many Requests</h1>', { status: 403 })]) {
      await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(res) })).rejects.toMatchObject({
        kind: 'rate-limited', message: 'Your search service is rate limiting PointZero. Allow-list this host or disable the limiter.' })
    }
  })

  it('unreachable and timeout', async () => {
    await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(new TypeError('fetch failed')) }))
      .rejects.toMatchObject({ kind: 'unreachable', message: `Can't reach your search service at ${BASE}.` })
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' })
    await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(timeout) })).rejects.toMatchObject({ kind: 'timeout' })
  })

  it('malformed JSON, or JSON without results → bad-response', async () => {
    const bad = new Response('{not json', { status: 200 })
    await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(bad) })).rejects.toBeInstanceOf(SearchError)
    await expect(searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(json({ answers: [] })) })).rejects.toMatchObject({ kind: 'bad-response' })
  })

  it('empty results are an answer, not an error', async () => {
    const r = await searxngSearch({ query: 'q' }, { baseUrl: BASE, fetchImpl: fetchOf(ok([])) })
    expect(r.results).toEqual([])
  })
})

describe('normaliseBaseUrl', () => {
  it('accepts http(s) URLs and strips a trailing slash', () => {
    expect(normaliseBaseUrl(' http://127.0.0.1:8888/ ')).toBe('http://127.0.0.1:8888')
    expect(normaliseBaseUrl('https://search.example.org/searx/')).toBe('https://search.example.org/searx')
  })
  it('refuses other schemes, credentials, queries and junk', () => {
    for (const bad of ['file:///etc/passwd', 'ftp://x', 'http://u:p@host', 'http://host/?q=1', 'http://host/#x', 'not a url', '']) {
      expect(() => normaliseBaseUrl(bad), bad).toThrow()
    }
  })
})

describe('ResearchService', () => {
  let tmp: string, db: Database.Database
  beforeEach(() => { tmp = mkdtempSync(join(tmpdir(), 'pz-research-')); db = new Database(join(tmp, 'pz.db')) })
  afterEach(() => { db.close(); rmSync(tmp, { recursive: true, force: true }) })

  it('caches useful answers with their date, and not empty ones', async () => {
    const f = fetchOf(ok([r1]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f, now: () => new Date('2026-12-01T10:00:00Z') })
    const a = await svc.search({ query: 'Allotments', timeRange: 'year' })
    const b = await svc.search({ query: 'allotments ', timeRange: 'year' })
    expect(a.fromCache).toBe(false)
    expect(b).toMatchObject({ fromCache: true, cachedAt: '2026-12-01T10:00:00.000Z' })
    expect(f.calls).toHaveLength(1)

    const g = fetchOf(ok([]))
    const svc2 = new ResearchService({ home: tmp, db, fetchImpl: g })
    await svc2.search({ query: 'nothing here', timeRange: 'any' })
    await svc2.search({ query: 'nothing here', timeRange: 'any' })
    expect(g.calls).toHaveLength(2)
  })

  it('retries without the time range when the ranged search is silently empty, and says so', async () => {
    const f = fetchOf(ok([]), ok([r1]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    const r = await svc.search({ query: 'q', timeRange: 'year' }, { useCache: false })
    expect(r).toMatchObject({ timeRangeIgnored: true, appliedTimeRange: 'any' })
    expect(new URL(f.calls[1]!).searchParams.has('time_range')).toBe(false)
  })

  it('pinned engines are sent without categories (SearXNG lets categories override engines)', async () => {
    const f = fetchOf(ok([r1]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    svc.updateSettings({ engines: ['bing', 'arxiv'] })
    await svc.search({ query: 'q', categories: ['news'] }, { useCache: false })
    const p = new URL(f.calls[0]!).searchParams
    expect(p.get('engines')).toBe('bing')                 // a news query goes to the web engine only
    expect(p.has('categories')).toBe(false)

    const g = fetchOf(ok([r1]))
    const unpinned = new ResearchService({ home: join(tmp, 'other'), db, fetchImpl: g })
    await unpinned.search({ query: 'q', categories: ['news'] }, { useCache: false })
    expect(new URL(g.calls[0]!).searchParams.get('categories')).toBe('news')
  })

  it('a query goes to the pinned engines that suit its category (seen live: arXiv answered market questions with physics)', async () => {
    const f = fetchOf(ok([r1]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    svc.updateSettings({ engines: ['bing', 'yandex', 'semantic scholar', 'arxiv'] })
    await svc.search({ query: 'market size', categories: ['general'] }, { useCache: false })
    await svc.search({ query: 'clinical trial results', categories: ['science'] }, { useCache: false })
    await svc.search({ query: 'no category' }, { useCache: false })
    expect(f.calls.map((u) => new URL(u).searchParams.get('engines'))).toEqual([
      'bing,yandex', 'semantic scholar,arxiv', 'bing,yandex,semantic scholar,arxiv',
    ])
  })

  it('falls back to every pinned engine when none suits the category', async () => {
    const f = fetchOf(ok([r1]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    svc.updateSettings({ engines: ['arxiv'] })
    await svc.search({ query: 'q', categories: ['news'] }, { useCache: false })
    expect(new URL(f.calls[0]!).searchParams.get('engines')).toBe('arxiv')
  })

  it('retries even when some engines failed, and reports the failures of both attempts once each', async () => {
    // Seen live: with one engine suspended, the ranged search returned nothing
    // and the same query without a range returned 25 results.
    const f = fetchOf(ok([], [['arxiv', 'Suspended: access denied']]), ok([r1], [['arxiv', 'Suspended: access denied'], ['semantic scholar', 'parsing error']]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    const r = await svc.search({ query: 'q', timeRange: 'year' }, { useCache: false })
    expect(r).toMatchObject({ timeRangeIgnored: true, appliedTimeRange: 'any' })
    expect(r.results).toHaveLength(1)
    expect(r.unresponsive.map((u) => u.engine)).toEqual(['arxiv', 'semantic scholar'])
  })

  it('does not retry an unranged search', async () => {
    const f = fetchOf(ok([]))
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    await svc.search({ query: 'q', timeRange: 'any' }, { useCache: false })
    expect(f.calls).toHaveLength(1)
  })

  it('health: healthy, partial, all engines failed, and each error state', async () => {
    const cases: Array<[Response | Error, Record<string, unknown>]> = [
      [ok([r1]), { ok: true, reachable: true, jsonEnabled: true, message: null }],
      [ok([r1], [['qwant', 'access denied']]), { ok: true, message: 'Some search engines failed: qwant (access denied).' }],
      [ok([], [['bing', 'CAPTCHA']]), { ok: false, message: 'Your search service answered, but every engine failed: bing (CAPTCHA).' }],
      [new Response('nope', { status: 403 }), { ok: false, jsonEnabled: false, reachable: true }],
      [new Response('', { status: 429 }), { ok: false, rateLimited: true }],
      [new TypeError('fetch failed'), { ok: false, reachable: false, message: `Can't reach your search service at ${BASE}.` }],
    ]
    for (const [res, expected] of cases) {
      const svc = new ResearchService({ home: tmp, db, fetchImpl: fetchOf(res) })
      expect(await svc.checkHealth()).toMatchObject(expected)
    }
  })

  it('never has more than two requests in flight', async () => {
    let inFlight = 0, peak = 0
    const f = (async () => {
      inFlight++; peak = Math.max(peak, inFlight)
      await new Promise((r) => setTimeout(r, 20))
      inFlight--
      return ok([r1])
    }) as unknown as typeof fetch
    const svc = new ResearchService({ home: tmp, db, fetchImpl: f })
    await Promise.all(Array.from({ length: 6 }, (_, i) => svc.search({ query: `q${i}` }, { useCache: false })))
    expect(peak).toBe(2)
  })

  it('validates and persists settings', () => {
    const svc = new ResearchService({ home: tmp, db })
    expect(() => svc.updateSettings({ searxngUrl: 'file:///x' })).toThrow()
    expect(() => svc.updateSettings({ freshMonths: 60, agingMonths: 24 })).toThrow()
    svc.updateSettings({ searxngUrl: 'http://localhost:9999/', engines: ['bing', 'semantic scholar', 'bad;engine'] })
    const again = new ResearchService({ home: tmp, db })
    expect(again.getSettings()).toMatchObject({ searxngUrl: 'http://localhost:9999', engines: ['bing', 'semantic scholar'], freshMonths: 24, agingMonths: 60 })
  })
})
