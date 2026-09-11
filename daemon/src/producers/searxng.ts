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
  /** Engines that actually contributed a result. The only positive evidence
   *  that a search ran: an engine can return 200, report no failure, and hand
   *  back nothing, and google does exactly that on this instance. Without this,
   *  such a search is indistinguishable from an empty internet. */
  enginesAnswered: string[]
}

/**
 * General web engines, in the order they were measured rather than assumed.
 *
 * ── The standing rule ───────────────────────────────────────────────────────
 *
 * An engine that FAILS is harmless: it appears in `unresponsive_engines`, the
 * others cover for it, and the loop can tell that a search did not run. An
 * engine that ANSWERS WRONGLY is not, because everything downstream treats it
 * as a search that worked. Every entry below earns its place by returning
 * on-subject results across several unrelated queries, not by having a good
 * reputation.
 *
 * ── Re-measured 2026-09-11, four real research queries ──────────────────────
 *
 *   yandex     60 of 60 results, on subject every query
 *   seznam     40 of 40 results, on subject every query
 *   360search  25 results, half of them Chinese-language (bilibili, forums)
 *   boardreader 20 results of affiliate spam — "Is It Safe, Legit or a Scam?"
 *   quark      19 results, and 2 of the 4 queries crashed or hit a CAPTCHA
 *   wiby       15 results, collapsing to 1 on the harder queries
 *   mojeek / qwant                        0 — not enabled in this build at all
 *   brave / duckduckgo / google / startpage  0 — see below
 *
 * yandex and seznam are the two that actually work here, and they are first
 * because of it. boardreader, 360search and quark are excluded despite
 * returning results: that is the bing failure all over again — spam and
 * off-language pages arrive looking exactly like a successful search and
 * displace real hits.
 *
 * The four big western engines are kept even though all four return nothing
 * today. brave, duckduckgo and startpage are CAPTCHA'd or rate-limited by IP
 * reputation, which is transient and self-reporting, so the loop picks them
 * back up automatically when the block lifts. google is the one to watch: it
 * returns 200 with an empty list and never reports a failure, which is why the
 * silent-zero case below is handled explicitly rather than trusted.
 *
 * The previous list named mojeek and qwant. Neither is enabled in this SearXNG
 * build, so two of the six slots were asking for engines that do not exist —
 * and SearXNG reported them as "Suspended: access denied", which reads like a
 * blocked engine rather than an absent one. That is most of why every search
 * came back refused.
 */
export const DEFAULT_ENGINES = [
  'yandex', 'seznam', 'duckduckgo', 'brave', 'google', 'startpage',
]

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
    const enginesAnswered = [...new Set(results.map((r) => r.engine))]

    return {
      query,
      results,
      unresponsive,
      enginesAnswered,
      // Deliberately narrow: engines were asked, and every one that reported
      // anything reported a refusal. Widening this to "no results at all" would
      // be tidier and wrong — a genuinely obscure query that every engine ran
      // and found nothing for would be announced as a broken search, naming no
      // engines. The quiet case is real too, but it is a different fact, and
      // `enginesAnswered` is what lets a caller tell them apart.
      allEnginesFailed: results.length === 0 && askedFailures.length > 0,
    }
  }
}
