// daemon/src/producers/searxng.ts
//
// Search client for a local SearXNG instance.
//
// Running server-side from the daemon sidesteps the CORS problem that makes
// public instances awkward from the browser, and keeps queries about what the
// user is researching on their own machine.
//
// The important behaviour here is that a search returning nothing is not
// treated as "there is nothing to find". SearXNG happily returns 200 with an
// empty result list when every upstream engine is rate-limited or serving a
// CAPTCHA, and on this very instance google, duckduckgo, brave, startpage and
// wikipedia all do exactly that. A research loop built on the naive reading
// would report "no new material" forever while being quietly broken.

export interface SearxResult {
  title: string
  url: string
  content: string
  engine: string
  publishedDate?: string
  score?: number
}

export interface SearxResponse {
  query: string
  results: SearxResult[]
  /** Engines that failed this query, with the reason SearXNG gave. */
  unresponsive: Array<{ engine: string; reason: string }>
  /** True when every engine asked for failed — an empty result list here means
   *  "the search did not run", which is a different fact from "nothing found". */
  allEnginesFailed: boolean
}

/** Engines verified to answer on this instance. google, duckduckgo, brave,
 *  startpage, wikipedia, qwant, mojeek and reddit were all measured returning
 *  zero or refusing outright, so asking them costs latency and adds noise to
 *  the failure list. Override per-call when a topic needs something else.
 *
 *  github and hackernews were dropped after review: they return repository
 *  and discussion index pages, which extract into link lists rather than
 *  articles. bing surfaces publications and arxiv surfaces papers — both are
 *  documents someone wrote to be read. */
export const DEFAULT_ENGINES = ['bing', 'arxiv']

export interface SearxOptions {
  engines?: string[]
  timeoutMs?: number
  /** SearXNG time filter: day | week | month | year. */
  timeRange?: string
  language?: string
}

export class SearxngClient {
  constructor(
    private readonly baseUrl: string,
    private readonly defaults: SearxOptions = {},
  ) {}

  /** True when the instance answers and its JSON API is enabled. Many default
   *  installs serve HTML only, and that must be diagnosable as a setup problem
   *  rather than looking like an empty internet. */
  async health(): Promise<{ ok: boolean; jsonApi: boolean; detail: string }> {
    try {
      const r = await this.raw('flowagent health probe', { timeoutMs: 8000 })
      return { ok: true, jsonApi: true, detail: `${r.results.length} result(s) for a probe query` }
    } catch (e: any) {
      const msg = String(e?.message ?? e)
      return {
        ok: !/fetch failed|ECONNREFUSED|not reachable/i.test(msg),
        jsonApi: !/not JSON|format=json/i.test(msg),
        detail: msg,
      }
    }
  }

  async search(query: string, opts: SearxOptions = {}): Promise<SearxResponse> {
    return this.raw(query, opts)
  }

  private async raw(query: string, opts: SearxOptions): Promise<SearxResponse> {
    const engines = opts.engines ?? this.defaults.engines ?? DEFAULT_ENGINES
    const timeoutMs = opts.timeoutMs ?? this.defaults.timeoutMs ?? 25_000

    const params = new URLSearchParams({ q: query, format: 'json' })
    if (engines.length) params.set('engines', engines.join(','))
    const timeRange = opts.timeRange ?? this.defaults.timeRange
    if (timeRange) params.set('time_range', timeRange)
    const language = opts.language ?? this.defaults.language
    if (language) params.set('language', language)

    const url = `${this.baseUrl.replace(/\/+$/, '')}/search?${params}`

    let res: Response
    try {
      res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { accept: 'application/json' },
      })
    } catch (e: any) {
      throw new Error(`SearXNG at ${this.baseUrl} is not reachable: ${e?.message ?? e}`)
    }

    if (!res.ok) {
      throw new Error(`SearXNG returned ${res.status} ${res.statusText} for "${query}"`)
    }

    const text = await res.text()
    let body: any
    try {
      body = JSON.parse(text)
    } catch {
      // The classic misconfiguration: `search.formats` in settings.yml has no
      // `json` entry, so the instance serves an HTML results page instead.
      throw new Error(
        `SearXNG did not return JSON — add "json" to search.formats in settings.yml. Got: ${text.slice(0, 80)}`,
      )
    }

    const unresponsive: Array<{ engine: string; reason: string }> =
      (Array.isArray(body?.unresponsive_engines) ? body.unresponsive_engines : [])
        .map((u: any) => Array.isArray(u)
          ? { engine: String(u[0] ?? '?'), reason: String(u[1] ?? 'no reason given') }
          : { engine: String(u?.engine ?? '?'), reason: String(u?.error ?? 'no reason given') })

    const results: SearxResult[] = (Array.isArray(body?.results) ? body.results : [])
      .filter((r: any) => r?.url && r?.title)
      .map((r: any) => ({
        title: String(r.title).trim(),
        url: String(r.url).trim(),
        content: String(r.content ?? '').trim(),
        engine: String(r.engine ?? 'unknown'),
        publishedDate: r.publishedDate ?? undefined,
        score: typeof r.score === 'number' ? r.score : undefined,
      }))

    // Only the engines we actually asked for count towards "all failed" —
    // SearXNG reports failures for its whole configured set.
    const asked = new Set(engines)
    const askedFailures = unresponsive.filter((u) => asked.size === 0 || asked.has(u.engine))

    return {
      query,
      results,
      unresponsive,
      allEnginesFailed: results.length === 0 && askedFailures.length > 0,
    }
  }
}
