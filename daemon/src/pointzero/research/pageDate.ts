// daemon/src/pointzero/research/pageDate.ts
//
// When a search result has no date, read the page for one (open question 4,
// decided: yes, with limits). The server fetching URLs that came from the
// web is a request-forgery risk, so every fetch is fenced:
//
//   - http and https only, default ports only (80 / 443);
//   - the host must resolve to public addresses only. The check runs in the
//     socket's own DNS lookup, so the address that is checked is the address
//     that is connected to (no gap for DNS rebinding);
//   - redirects are followed only to the same host (http → https allowed),
//     at most three, each through the same checks;
//   - 5 s overall, the first 512 KB only, HTML responses only;
//   - no cookies, no credentials, nothing executed: the body is only read for
//     date metadata.
//
// Date sources, in order: JSON-LD datePublished, article:published_time and
// other publication meta tags, <time datetime> marked as the publication
// date. The result is `inferred`, never `dated`: it is PointZero's reading of
// the page, not a date the search engine reported.

import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { isIP } from 'node:net'

export const PAGE_FETCH_LIMITS = { timeoutMs: 5000, maxBytes: 512 * 1024, maxRedirects: 3 }
const DEFAULT_PORTS: readonly string[] = ['80', '443']

function privateV4(bytes: number[]): boolean {
  const [a, b] = bytes as [number, number]
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19))
}

/** The 16 bytes of an IPv6 address in any spelling (::, hex or dotted tail), or null. */
export function ipv6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase().replace(/%.*$/, '')
  // A dotted IPv4 tail becomes two hex groups.
  const tail = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (tail) {
    const q = tail.slice(1).map(Number)
    if (q.some((n) => n > 255)) return null
    s = s.slice(0, tail.index) + `${((q[0]! << 8) | q[1]!).toString(16)}:${((q[2]! << 8) | q[3]!).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const parse = (h: string) => (h ? h.split(':') : [])
  const head = parse(halves[0]!), rest = halves.length === 2 ? parse(halves[1]!) : []
  const fill = 8 - head.length - rest.length
  if (halves.length === 1 ? head.length !== 8 : fill < 0) return null
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest]
  const bytes: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    const n = parseInt(g, 16)
    bytes.push(n >> 8, n & 0xff)
  }
  return bytes
}

/**
 * True for loopback, private, link-local, CGNAT, multicast and other
 * non-public addresses. IPv6 is parsed to bytes first, so an IPv4 address
 * hidden inside it is classified as IPv4 whatever its spelling: mapped
 * (::ffff:a.b.c.d, which URL parsing turns into ::ffff:7f00:1), compatible
 * (::a.b.c.d), 6to4 (2002:AABB:CCDD::) and NAT64 (64:ff9b::/96). Teredo
 * (2001:0::/32) hides its address, so it is refused. Anything unparseable is
 * treated as private.
 */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return privateV4(ip.split('.').map(Number))
  if (v !== 6) return true
  const b = ipv6Bytes(ip)
  if (!b) return true
  const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0)
  if (zero(0, 10) && b[10] === 0xff && b[11] === 0xff) return privateV4(b.slice(12))              // mapped
  if (zero(0, 12)) return true                                                                      // ::, ::1 and IPv4-compatible
  if (b[0] === 0x20 && b[1] === 0x02) return privateV4(b.slice(2, 6))                               // 6to4
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return privateV4(b.slice(12)) // NAT64
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true                // Teredo
  return (b[0]! & 0xfe) === 0xfc                                                                    // fc00::/7 unique local
    || (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80)                                                   // fe80::/10 link-local
    || b[0] === 0xff                                                                                // multicast
    || (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8)                          // 2001:db8::/32 documentation
}

/** A DNS lookup that refuses non-public answers. Used as the socket's lookup. */
export function publicOnlyLookup(
  hostname: string,
  options: any,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0)
    const list = (Array.isArray(addresses) ? addresses : []) as LookupAddress[]
    const bad = list.find((a) => isPrivateAddress(a.address))
    if (!list.length || bad) {
      const e = Object.assign(new Error(`refused: ${hostname} resolves to a non-public address`), { code: 'EPZPRIVATE' })
      return callback(e, '', 0)
    }
    if (options?.all) return callback(null, list)
    callback(null, list[0]!.address, list[0]!.family)
  })
}

export function checkUrl(url: string, ports: readonly string[] = DEFAULT_PORTS): URL | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.port && !ports.includes(u.port)) return null
  if (u.username || u.password) return null
  // No IP literals at all: a published page has a host name, and a literal
  // would skip the DNS-time check below (security review, 2026-12-01: a
  // mapped IPv6 literal slipped past a string check). Names are checked in
  // publicOnlyLookup, at connect time.
  if (isIP(u.hostname.replace(/^\[|\]$/g, ''))) return null
  return u
}

interface Fetched { status: number; location: string | null; contentType: string; body: string }

function getOnce(u: URL, signal: AbortSignal, maxBytes: number, lookup: typeof publicOnlyLookup): Promise<Fetched> {
  return new Promise((resolve, reject) => {
    const send = u.protocol === 'https:' ? httpsRequest : httpRequest
    const req = send(u, {
      method: 'GET',
      lookup: lookup as any,
      headers: { 'user-agent': 'PointZero/1.0 (publication-date check)', accept: 'text/html,application/xhtml+xml' },
      signal,
    }, (res: IncomingMessage) => {
      const contentType = String(res.headers['content-type'] ?? '')
      const location = res.headers.location ? String(res.headers.location) : null
      const status = res.statusCode ?? 0
      if (status >= 300 || !/html/i.test(contentType)) { res.destroy(); return resolve({ status, location, contentType, body: '' }) }
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        chunks.push(c)
        if (size >= maxBytes) res.destroy()
      })
      const done = () => resolve({ status, location, contentType, body: Buffer.concat(chunks).subarray(0, maxBytes).toString('utf8') })
      res.on('end', done)
      res.on('close', done)
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end()
  })
}

const META_NAMES = [
  'article:published_time', 'og:article:published_time', 'datepublished', 'date', 'dc.date', 'dc.date.issued',
  'dcterms.date', 'dcterms.issued', 'citation_publication_date', 'citation_date', 'citation_online_date',
  'parsely-pub-date', 'sailthru.date', 'pubdate', 'publish-date', 'publish_date', 'article.published',
]

function validIso(s: string | null | undefined): string | null {
  if (!s) return null
  const t = Date.parse(String(s).trim())
  if (!Number.isFinite(t)) return null
  const y = new Date(t).getUTCFullYear()
  return y >= 1990 && y <= 2100 ? new Date(t).toISOString() : null
}

/** The publication date a page declares about itself, or null. Pure; exported for tests. */
export function extractPublishedDate(html: string): string | null {
  // JSON-LD
  for (const m of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const dp = m[1]!.match(/"datePublished"\s*:\s*"([^"]+)"/i)
    const d = validIso(dp?.[1])
    if (d) return d
  }
  // <meta property|name|itemprop=… content=…>, in either attribute order
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0])
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] ?? null
  for (const want of META_NAMES) {
    for (const tag of metas) {
      const key = (attr(tag, 'property') ?? attr(tag, 'name') ?? attr(tag, 'itemprop') ?? '').toLowerCase()
      if (key === want) {
        const d = validIso(attr(tag, 'content'))
        if (d) return d
      }
    }
  }
  // <time … datetime=…> marked as the publication date
  for (const m of html.matchAll(/<time\b([^>]*)>/gi)) {
    const a = m[1]!
    if (/\bpubdate\b|itemprop\s*=\s*["']datePublished["']/i.test(a)) {
      const d = validIso(a.match(/datetime\s*=\s*["']([^"']+)["']/i)?.[1])
      if (d) return d
    }
  }
  return null
}

export interface PageDateResult { publishedDate: string | null; reason: string | null }

/** Fetch a result page within the limits above and read its publication date. Never throws. */
export async function fetchPageDate(
  url: string,
  o: { timeoutMs?: number; maxBytes?: number; lookup?: typeof publicOnlyLookup; signal?: AbortSignal; ports?: readonly string[] } = {},
): Promise<PageDateResult> {
  const ports = o.ports ?? DEFAULT_PORTS
  let u = checkUrl(url, ports)
  if (!u) return { publishedDate: null, reason: 'not fetched: only public http(s) pages on default ports are read' }
  const timeout = AbortSignal.timeout(o.timeoutMs ?? PAGE_FETCH_LIMITS.timeoutMs)
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout
  const host = u.hostname
  try {
    for (let hop = 0; hop <= PAGE_FETCH_LIMITS.maxRedirects; hop++) {
      const r = await getOnce(u, signal, o.maxBytes ?? PAGE_FETCH_LIMITS.maxBytes, o.lookup ?? publicOnlyLookup)
      if (r.status >= 300 && r.status < 400 && r.location) {
        const next = checkUrl(new URL(r.location, u).toString(), ports)
        if (!next || next.hostname !== host) return { publishedDate: null, reason: 'not followed: redirect to another host' }
        u = next
        continue
      }
      if (r.status !== 200) return { publishedDate: null, reason: `HTTP ${r.status}` }
      if (!r.body) return { publishedDate: null, reason: 'not an HTML page' }
      const d = extractPublishedDate(r.body)
      return { publishedDate: d, reason: d ? null : 'no publication date on the page' }
    }
    return { publishedDate: null, reason: 'too many redirects' }
  } catch (err: any) {
    if (err?.code === 'EPZPRIVATE') return { publishedDate: null, reason: 'refused: the page is on a private network address' }
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return { publishedDate: null, reason: 'timed out' }
    return { publishedDate: null, reason: `could not be fetched (${err?.code ?? err?.name ?? 'error'})` }
  }
}
