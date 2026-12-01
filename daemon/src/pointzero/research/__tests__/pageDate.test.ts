// Reading a publication date from a result page (research update §5.5), and
// the fence around fetching pages that came from the web.

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { lookup as dnsLookup } from 'node:dns'
import { extractPublishedDate, fetchPageDate, checkUrl, isPrivateAddress, publicOnlyLookup } from '../pageDate.js'

describe('extractPublishedDate', () => {
  it('JSON-LD datePublished', () => {
    expect(extractPublishedDate(`<script type="application/ld+json">{"@type":"Article","datePublished":"2025-03-04T10:00:00Z"}</script>`))
      .toBe('2025-03-04T10:00:00.000Z')
  })
  it('publication meta tags, in either attribute order', () => {
    expect(extractPublishedDate(`<meta property="article:published_time" content="2024-11-20T08:00:00+00:00">`)).toBe('2024-11-20T08:00:00.000Z')
    expect(extractPublishedDate(`<meta content="2023-05-01" name="citation_publication_date">`)).toBe('2023-05-01T00:00:00.000Z')
  })
  it('<time> marked as the publication date; other <time> elements are ignored', () => {
    expect(extractPublishedDate(`<time datetime="2022-01-01">x</time><time itemprop="datePublished" datetime="2021-06-15">y</time>`))
      .toBe('2021-06-15T00:00:00.000Z')
  })
  it('missing or malformed → null', () => {
    expect(extractPublishedDate('<html><body>No dates here</body></html>')).toBeNull()
    expect(extractPublishedDate(`<meta property="article:published_time" content="last tuesday">`)).toBeNull()
    expect(extractPublishedDate(`<meta property="article:published_time" content="1066-10-14">`)).toBeNull()
  })
})

describe('the fetch fence', () => {
  it('only public http(s) URLs on default ports', () => {
    for (const bad of ['ftp://example.org/x', 'file:///etc/passwd', 'http://127.0.0.1/', 'http://10.0.0.5/', 'http://[::1]/',
      'http://169.254.169.254/latest/meta-data', 'http://example.org:8080/', 'http://u:p@example.org/']) {
      expect(checkUrl(bad), bad).toBeNull()
    }
    expect(checkUrl('https://example.org/article')).not.toBeNull()
  })

  it('classifies private and public addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '224.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('sees IPv4 addresses embedded in IPv6, in every spelling (security review finding)', () => {
    for (const ip of [
      '::ffff:7f00:1', '::FFFF:7F00:0001', '0:0:0:0:0:ffff:7f00:1', '::ffff:a00:5', '::ffff:a9fe:a9fe', // mapped, hex form
      '::7f00:1', '::a00:5',                                                                            // IPv4-compatible
      '2002:7f00:1::', '2002:a9fe:a9fe::1',                                                             // 6to4
      '64:ff9b::7f00:1',                                                                                // NAT64
      '2001:0:4136:e378:8000:63bf:3fff:fdd2',                                                           // Teredo: hidden, refused
    ]) expect(isPrivateAddress(ip), ip).toBe(true)
    for (const ip of ['::ffff:5db8:d822', '2002:5db8:d822::1', '2606:4700:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('refuses IP literals in URLs outright; names go through the DNS check', () => {
    for (const bad of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://[2002:7f00:1::]/', 'http://93.184.216.34/', 'http://[2606:4700:4700::1111]/']) {
      expect(checkUrl(bad), bad).toBeNull()
    }
  })

  it('refuses a name that resolves to a private address, at connect time', async () => {
    const err = await new Promise<any>((r) => publicOnlyLookup('localhost', {}, (e) => r(e)))
    expect(err?.code).toBe('EPZPRIVATE')
  })
})

describe('fetchPageDate against a local server', () => {
  // The fence refuses loopback, so these tests swap in a lookup that allows
  // it; everything else (limits, redirects, content type) is the real code.
  const allowAll = ((h: string, o: any, cb: any) => dnsLookup(h, o, cb)) as unknown as typeof publicOnlyLookup
  let server: Server, base: string
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/dated') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<meta property="article:published_time" content="2025-02-02">') }
      if (req.url === '/hop') { res.writeHead(302, { location: '/dated' }); return res.end() }
      if (req.url === '/away') { res.writeHead(302, { location: 'https://other.example/x' }); return res.end() }
      if (req.url === '/pdf') { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end('%PDF') }
      if (req.url === '/huge') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.write('x'.repeat(600 * 1024))
        return res.end('<meta property="article:published_time" content="2025-02-02">')
      }
      if (req.url === '/slow') return setTimeout(() => res.end(), 3000)
      res.writeHead(404); res.end()
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
    base = `http://localhost:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => new Promise<void>((r) => server.close(() => r())))

  // The test server runs on a high port on loopback; these cases allow that
  // port and swap in a permissive lookup. Limits, redirects and content type
  // are the real code.
  const run = (path: string, extra: Record<string, unknown> = {}) =>
    fetchPageDate(`${base}${path}`, { lookup: allowAll, ports: [String((server.address() as AddressInfo).port)], ...extra })

  it('refuses the local server under the real rules (non-default port, loopback)', async () => {
    expect((await fetchPageDate(`${base}/dated`)).reason).toMatch(/not fetched/)
  })

  it('reads a date, follows a same-host redirect, refuses a cross-host one', async () => {
    {
      expect(await run('/dated')).toEqual({ publishedDate: '2025-02-02T00:00:00.000Z', reason: null })
      expect((await run('/hop')).publishedDate).toBe('2025-02-02T00:00:00.000Z')
      expect((await run('/away')).reason).toMatch(/another host/)
      expect((await run('/pdf')).reason).toMatch(/not an HTML page/)
      expect((await run('/huge')).publishedDate).toBeNull()          // date is past the 512 KB cut
      expect((await run('/slow', { timeoutMs: 300 })).reason).toBe('timed out')
    }
  })
})
