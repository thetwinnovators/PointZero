// daemon/src/pointzero/research/searxng.ts
//
// The SearXNG client. The only code that talks to the search service, and it
// only ever talks to the configured base URL (PRD research update RS-2, §4).
//
// Behaviour checked against the SearXNG docs (Search API, Settings, Limiter,
// 2026-12-01) and a live instance:
//  - GET {base}/search?q=…&format=json[&time_range=day|month|year][&categories][&engines]
//  - a format that is not enabled in `search.formats` answers 403;
//  - the limiter's status for a throttled request is not documented, so both
//    429 and a limiter-style 403 with an HTML body are reported as limiting;
//  - `unresponsive_engines` is a list of [engine, reason] pairs;
//  - results carry `publishedDate` as an ISO timestamp without a zone, or null;
//  - `time_range` is a filter: engines that do not support it return nothing,
//    and on the reference instance a year range emptied every engine. The
//    caller (runSearch) handles that by retrying without it and saying so.

export type TimeRange = 'day' | 'month' | 'year' | 'any'

export interface SearchQuery {
  query: string
  timeRange?: TimeRange
  categories?: string[]
  engines?: string[]
  language?: string
  pageno?: number
}

export interface SearchResult {
  url: string
  title: string
  content: string
  engine: string
  engines: string[]
  publishedDate: string | null
  score: number
  category: string | null
}

export interface EngineFailure { engine: string; reason: string }

export interface SearchResponse {
  results: SearchResult[]
  unresponsive: EngineFailure[]
  /** The raw JSON body, kept for debugging (RS-19). */
  raw: unknown
}

export type SearchErrorKind = 'unreachable' | 'json-disabled' | 'rate-limited' | 'timeout' | 'bad-response' | 'http'

/** A failure with the message the user sees (RS-4). */
export class SearchError extends Error {
  constructor(readonly kind: SearchErrorKind, message: string, readonly status?: number) {
    super(message)
    this.name = 'SearchError'
  }
}

export function messageFor(kind: SearchErrorKind, baseUrl: string, status?: number): string {
  switch (kind) {
    case 'unreachable': return `Can't reach your search service at ${baseUrl}.`
    case 'json-disabled': return 'JSON output is disabled on your SearXNG instance. Add `json` to `search.formats`.'
    case 'rate-limited': return 'Your search service is rate limiting PointZero. Allow-list this host or disable the limiter.'
    case 'timeout': return `Your search service at ${baseUrl} did not answer in time.`
    case 'bad-response': return `Your search service at ${baseUrl} sent a response PointZero could not read.`
    default: return `Your search service at ${baseUrl} answered HTTP ${status ?? '?'}.`
  }
}

/**
 * Validate a configured base URL: http(s) only, a host, no credentials,
 * query or fragment. Returns the normalised origin + path (no trailing slash),
 * or throws with a message for the settings page.
 */
export function normaliseBaseUrl(input: string): string {
  let u: URL
  try { u = new URL(String(input ?? '').trim()) } catch { throw new Error('Enter a full URL, for example http://127.0.0.1:8888') }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('The search service URL must start with http:// or https://')
  if (!u.hostname) throw new Error('The search service URL needs a host name')
  if (u.username || u.password) throw new Error('Do not put a user name or password in the search service URL')
  if (u.search || u.hash) throw new Error('The search service URL cannot have a query string or fragment')
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function toResult(r: any): SearchResult | null {
  const url = str(r?.url)
  if (!/^https?:\/\//i.test(url)) return null
  const date = str(r?.publishedDate) || null
  return {
    url,
    title: str(r?.title) || url,
    content: str(r?.content),
    engine: str(r?.engine),
    engines: Array.isArray(r?.engines) ? r.engines.map(String) : [str(r?.engine)].filter(Boolean),
    publishedDate: date,
    score: Number.isFinite(Number(r?.score)) ? Number(r.score) : 0,
    category: str(r?.category) || null,
  }
}

export interface ClientOptions {
  baseUrl: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** One request to SearXNG. Throws SearchError; never returns a partial lie. */
export async function searxngSearch(q: SearchQuery, o: ClientOptions): Promise<SearchResponse> {
  const base = normaliseBaseUrl(o.baseUrl)
  const params = new URLSearchParams({ q: q.query, format: 'json' })
  if (q.timeRange && q.timeRange !== 'any') params.set('time_range', q.timeRange)
  if (q.categories?.length) params.set('categories', q.categories.join(','))
  if (q.engines?.length) params.set('engines', q.engines.join(','))
  if (q.language) params.set('language', q.language)
  if (q.pageno && q.pageno > 1) params.set('pageno', String(q.pageno))

  const doFetch = o.fetchImpl ?? fetch
  let res: Response
  try {
    res = await doFetch(`${base}/search?${params}`, {
      headers: { accept: 'application/json' },
      redirect: 'error',                      // the service is the configured URL, not wherever it points
      signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
    })
  } catch (err: any) {
    const kind: SearchErrorKind = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'unreachable'
    throw new SearchError(kind, messageFor(kind, base))
  }

  if (res.status === 429) throw new SearchError('rate-limited', messageFor('rate-limited', base), 429)
  if (res.status === 403) {
    // A disabled format and a limiter block can both be 403; a limiter page
    // talks about bots or too many requests.
    const body = (await res.text().catch(() => '')).toLowerCase()
    const limited = /too many|rate|limit|bot/.test(body)
    const kind: SearchErrorKind = limited ? 'rate-limited' : 'json-disabled'
    throw new SearchError(kind, messageFor(kind, base), 403)
  }
  if (!res.ok) throw new SearchError('http', messageFor('http', base, res.status), res.status)

  let json: any
  try { json = await res.json() } catch { throw new SearchError('bad-response', messageFor('bad-response', base), res.status) }
  if (!json || typeof json !== 'object' || !Array.isArray(json.results)) {
    throw new SearchError('bad-response', messageFor('bad-response', base), res.status)
  }
  const unresponsive: EngineFailure[] = (Array.isArray(json.unresponsive_engines) ? json.unresponsive_engines : [])
    .map((e: any) => (Array.isArray(e) ? { engine: String(e[0] ?? ''), reason: String(e[1] ?? '') } : { engine: String(e ?? ''), reason: '' }))
  return { results: json.results.map(toResult).filter(Boolean) as SearchResult[], unresponsive, raw: json }
}
