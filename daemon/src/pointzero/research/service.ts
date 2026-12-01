// daemon/src/pointzero/research/service.ts
//
// researchService (RS-2): settings, health, and cached, rate-capped search.
//
//  - Settings (RS-1, RS-11): ~/.pointzero/research.json — the SearXNG base URL
//    and the default freshness thresholds. Per-sprint choices live on the
//    sprint (`researchSettings`).
//  - Health (RS-3, RS-4): reachability, JSON enabled, rate limiting, which
//    engines failed or answered with nothing, and the last successful query.
//    Checked at start and before each research run.
//  - Search (RS-6): a 10 s timeout per request, at most two requests to the
//    service at once, and a cache keyed by query + time range + categories +
//    engines, whose date travels with the result ("cached on …").
//  - Time range (RS-8): `time_range` is a filter engines may not support. When
//    a ranged search returns nothing and no engine reported an error, it is
//    repeated without the range and the response says so; dates are then
//    checked by PointZero (freshness), not trusted to the filter.

import type Database from 'better-sqlite3'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  searxngSearch, normaliseBaseUrl, SearchError, type SearchQuery, type SearchResponse, type EngineFailure,
} from './searxng.js'

export interface ResearchSettings {
  searxngUrl: string
  freshMonths: number
  agingMonths: number
  /** Engines to ask; empty means the instance's defaults. */
  engines: string[]
}

export const DEFAULT_SETTINGS: ResearchSettings = {
  searxngUrl: 'http://127.0.0.1:8888',
  freshMonths: 24,
  agingMonths: 60,
  engines: [],
}

export interface HealthReport {
  checkedAt: string
  url: string
  reachable: boolean
  jsonEnabled: boolean | null
  rateLimited: boolean
  failedEngines: EngineFailure[]
  resultCount: number
  lastSuccessAt: string | null
  ok: boolean
  /** One line for the banner, or null when healthy. */
  message: string | null
}

export interface CachedSearch extends SearchResponse {
  query: SearchQuery
  /** The time range actually applied ('any' when the ranged search was retried without it). */
  appliedTimeRange: string
  timeRangeIgnored: boolean
  cachedAt: string | null
  fromCache: boolean
}

const CACHE_TTL_MS = 7 * 24 * 3600_000

export class ResearchService {
  private settings: ResearchSettings
  private active = 0
  private queue: Array<() => void> = []
  private lastHealth: HealthReport | null = null
  private lastSuccessAt: string | null = null

  constructor(
    private readonly o: { home: string; db: Database.Database; fetchImpl?: typeof fetch; now?: () => Date; defaultUrl?: string },
  ) {
    this.settings = this.load()
    o.db.prepare(`CREATE TABLE IF NOT EXISTS research_cache (
      key TEXT PRIMARY KEY, response_json TEXT NOT NULL, cached_at TEXT NOT NULL)`).run()
  }

  private get file() { return join(this.o.home, 'research.json') }
  private now() { return (this.o.now ?? (() => new Date()))() }

  private load(): ResearchSettings {
    const base = { ...DEFAULT_SETTINGS, searxngUrl: this.o.defaultUrl ?? DEFAULT_SETTINGS.searxngUrl }
    try {
      if (!existsSync(this.file)) return base
      const saved = JSON.parse(readFileSync(this.file, 'utf8'))
      return sanitiseSettings({ ...base, ...saved })
    } catch { return base }
  }

  getSettings(): ResearchSettings { return { ...this.settings } }

  /** Validate and save. Throws with a user-facing message on bad input. */
  updateSettings(patch: Partial<ResearchSettings>): ResearchSettings {
    const next = sanitiseSettings({ ...this.settings, ...patch })
    mkdirSync(this.o.home, { recursive: true })
    writeFileSync(this.file, JSON.stringify(next, null, 2), 'utf8')
    this.settings = next
    this.lastHealth = null
    return this.getSettings()
  }

  private async slot<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= 2) await new Promise<void>((r) => this.queue.push(r))
    this.active++
    try { return await fn() } finally {
      this.active--
      this.queue.shift()?.()
    }
  }

  getHealth(): HealthReport | null { return this.lastHealth }

  /** Probe the service with one small query (RS-3, RS-4). Never throws. */
  async checkHealth(): Promise<HealthReport> {
    const url = this.settings.searxngUrl
    const report: HealthReport = {
      checkedAt: this.now().toISOString(), url, reachable: false, jsonEnabled: null, rateLimited: false,
      failedEngines: [], resultCount: 0, lastSuccessAt: this.lastSuccessAt, ok: false, message: null,
    }
    try {
      const r = await this.slot(() => searxngSearch(
        { query: 'market research', engines: this.settings.engines },
        { baseUrl: url, fetchImpl: this.o.fetchImpl, timeoutMs: 10_000 },
      ))
      report.reachable = true
      report.jsonEnabled = true
      report.failedEngines = r.unresponsive
      report.resultCount = r.results.length
      if (r.results.length > 0) {
        this.lastSuccessAt = report.checkedAt
        report.lastSuccessAt = report.checkedAt
        report.ok = true
        if (r.unresponsive.length) report.message = `Some search engines failed: ${describeFailures(r.unresponsive)}.`
      } else {
        report.message = r.unresponsive.length
          ? `Your search service answered, but every engine failed: ${describeFailures(r.unresponsive)}.`
          : 'Your search service answered with no results. Its engines may be blocked or none are enabled.'
      }
    } catch (err) {
      if (err instanceof SearchError) {
        report.reachable = err.kind !== 'unreachable' && err.kind !== 'timeout'
        if (err.kind === 'json-disabled') report.jsonEnabled = false
        if (err.kind === 'rate-limited') report.rateLimited = true
        report.message = err.message
      } else {
        report.message = `Can't reach your search service at ${url}.`
      }
    }
    this.lastHealth = report
    return report
  }

  /**
   * Search with cache, concurrency cap and the time-range fallback. Throws
   * SearchError when the service itself fails; engine failures are returned.
   */
  async search(q: SearchQuery, opts: { useCache?: boolean } = {}): Promise<CachedSearch> {
    const engines = q.engines?.length ? q.engines : enginesFor(this.settings.engines, q.categories)
    // With both parameters, SearXNG searches the category's engines and the
    // pinned list is lost (seen live, 2026-12-01: queries went to the blocked
    // defaults). Pinned engines therefore go without categories.
    const query: SearchQuery = { ...q, engines, ...(engines.length ? { categories: undefined } : {}) }
    const key = JSON.stringify([this.settings.searxngUrl, query.query.trim().toLowerCase(), query.timeRange ?? 'any',
      [...(query.categories ?? [])].sort(), [...(query.engines ?? [])].sort()])
    if (opts.useCache !== false) {
      const row = this.o.db.prepare(`SELECT response_json, cached_at FROM research_cache WHERE key = ?`).get(key) as
        { response_json: string; cached_at: string } | undefined
      if (row && this.now().getTime() - Date.parse(row.cached_at) < CACHE_TTL_MS) {
        return { ...JSON.parse(row.response_json), cachedAt: row.cached_at, fromCache: true }
      }
    }

    const opt = { baseUrl: this.settings.searxngUrl, fetchImpl: this.o.fetchImpl, timeoutMs: 10_000 }
    let r = await this.slot(() => searxngSearch(query, opt))
    let applied = query.timeRange ?? 'any'
    let ignored = false
    // An empty ranged search is retried once without the range, even when some
    // engines failed: on the reference instance a suspended engine plus a year
    // range gave 0 results, and the same query unranged gave 25.
    if (r.results.length === 0 && applied !== 'any') {
      const first = r.unresponsive
      r = await this.slot(() => searxngSearch({ ...query, timeRange: 'any' }, opt))
      const seen = new Set(r.unresponsive.map((u) => u.engine))
      r = { ...r, unresponsive: [...first.filter((u) => !seen.has(u.engine)), ...r.unresponsive] }
      applied = 'any'
      ignored = true
    }
    if (r.results.length) this.lastSuccessAt = this.now().toISOString()

    const out: CachedSearch = { ...r, query, appliedTimeRange: applied, timeRangeIgnored: ignored, cachedAt: null, fromCache: false }
    // Only useful answers are cached: an empty or all-failed response would
    // keep serving nothing for a week after the engines recover.
    if (r.results.length) {
      const cachedAt = this.now().toISOString()
      this.o.db.prepare(`INSERT INTO research_cache (key, response_json, cached_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET response_json = excluded.response_json, cached_at = excluded.cached_at`)
        .run(key, JSON.stringify({ ...out, fromCache: undefined, cachedAt: undefined }), cachedAt)
    }
    return out
  }
}

// Engines whose results are papers. Everything else is treated as web search.
const SCIENCE_ENGINES = new Set(['arxiv', 'semantic scholar', 'pubmed', 'crossref', 'google scholar', 'openairedatasets', 'openairepublications', 'base'])

/**
 * The pinned engines that suit a query's category: papers for `science`, web
 * engines otherwise; all pinned engines when none suits or none is asked for.
 * Pinned engines cannot be combined with SearXNG's own categories (see
 * search()), so the category is honoured here instead.
 */
export function enginesFor(pinned: string[], categories?: string[]): string[] {
  if (!pinned.length || !categories?.length) return pinned
  const science = categories.includes('science')
  const fit = pinned.filter((e) => SCIENCE_ENGINES.has(e.toLowerCase()) === science)
  return fit.length ? fit : pinned
}

export function describeFailures(f: EngineFailure[]): string {
  return f.map((e) => (e.reason ? `${e.engine} (${e.reason})` : e.engine)).join(', ')
}

function sanitiseSettings(s: Partial<ResearchSettings>): ResearchSettings {
  const fresh = Math.round(Number(s.freshMonths))
  const aging = Math.round(Number(s.agingMonths))
  if (!Number.isFinite(fresh) || fresh < 1 || fresh > 240) throw new Error('Fresh must be between 1 and 240 months')
  if (!Number.isFinite(aging) || aging <= fresh || aging > 480) throw new Error('Aging must be longer than fresh, up to 480 months')
  const engines = Array.isArray(s.engines) ? s.engines.map((e) => String(e).trim()).filter((e) => /^[\w .-]{1,40}$/.test(e)) : []
  return { searxngUrl: normaliseBaseUrl(String(s.searxngUrl ?? '')), freshMonths: fresh, agingMonths: aging, engines }
}
