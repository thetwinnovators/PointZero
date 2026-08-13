// daemon/src/producers/research.ts
//
// The part that brings in material FlowAgent did not already have.
//
// Everything else in this folder re-reads the user's own library: documents
// they saved, ideas they ran, trades their engine executed. That makes
// FlowAgent a better index of a fixed input, and it is why Venture Flow kept
// recombining the same pool into 61-76 scoring ideas. This job is the only one
// that widens the input.
//
// Two rules it holds to. Nothing is saved twice — a URL already in the library
// is not news. And a search that failed is never reported as a search that
// found nothing, because SearXNG answers 200 with an empty list when its
// upstream engines are rate-limited, and a loop that cannot tell those apart
// reports "all quiet" while being broken.

import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import type { SearxResponse } from './searxng.js'

/** Topics searched per run. All topics are covered over successive runs by
 *  taking the least-recently-searched first, so a long follow list does not
 *  starve its tail. */
export const MAX_TOPICS_PER_RUN = 4
/** Findings kept per topic per run. The point is a steady trickle of relevant
 *  material, not to bury the library on the first pass. */
export const MAX_RESULTS_PER_TOPIC = 5
/** A result with almost no summary text is a bare link — not worth filing. */
export const MIN_SNIPPET_CHARS = 40

export const RESEARCH_FOLDER = 'FlowAgent Research'

export interface ResearchDocument {
  id: string
  title: string
  folderId: string
  tags: string[]
  excerpt: string
  sourceType: string
  url: string
  createdAt: string
  content: { plainText: string }
}

export interface ResearchDeps {
  /** Topics the user follows. These drive what gets searched — FlowAgent
   *  researches the user's interests, not its own. */
  listTopics: () => string[]
  listDocuments: () => Array<{ id: string; url?: string | null; title?: string }>
  ensureFolder: (name: string) => string
  saveDocument: (doc: ResearchDocument) => void
  search: (query: string) => Promise<SearxResponse>
  now?: () => Date
}

export interface TopicReport {
  topic: string
  found: number
  fresh: number
  saved: number
  /** Set when the search itself failed, as opposed to finding nothing. */
  failed?: string
  enginesDown?: string[]
}

export interface ResearchRunResult {
  startedAt: string
  finishedAt: string
  topics: TopicReport[]
  saved: number
  searched: number
  /** True when no topic produced a working search. Distinct from saving zero. */
  searchBroken: boolean
  summary: string
}

const normaliseUrl = (u: string): string => {
  try {
    const url = new URL(u)
    // Tracking parameters make the same article look new every week.
    for (const p of [...url.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref|source)/i.test(p)) url.searchParams.delete(p)
    }
    url.hash = ''
    return `${url.protocol}//${url.host.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.search}`.toLowerCase()
  } catch {
    return String(u ?? '').trim().toLowerCase()
  }
}

export class ResearchService {
  private db: Database.Database
  private last: ResearchRunResult | null = null

  constructor(dbPath: string, private readonly deps: ResearchDeps) {
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS research_seen (
        url_key    TEXT PRIMARY KEY,
        topic      TEXT NOT NULL,
        title      TEXT,
        saved_at   TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS research_topic_cursor (
        topic            TEXT PRIMARY KEY,
        last_searched_at TEXT NOT NULL,
        runs             INTEGER NOT NULL DEFAULT 0
      );
    `)
  }

  close(): void { this.db.close() }
  lastResult(): ResearchRunResult | null { return this.last }

  /** Least-recently-searched topics first, never-searched ones before those.
   *  A plain slice would research the same four topics forever. */
  private pickTopics(all: string[]): string[] {
    const rows = this.db.prepare('SELECT topic, last_searched_at FROM research_topic_cursor').all() as
      Array<{ topic: string; last_searched_at: string }>
    const seen = new Map(rows.map((r) => [r.topic, Date.parse(r.last_searched_at) || 0]))
    return [...all]
      .sort((a, b) => (seen.get(a) ?? 0) - (seen.get(b) ?? 0))
      .slice(0, MAX_TOPICS_PER_RUN)
  }

  private markTopic(topic: string, at: string): void {
    this.db.prepare(`
      INSERT INTO research_topic_cursor (topic, last_searched_at, runs) VALUES (?, ?, 1)
      ON CONFLICT(topic) DO UPDATE SET last_searched_at = excluded.last_searched_at, runs = runs + 1
    `).run(topic, at)
  }

  async runOnce(): Promise<ResearchRunResult> {
    const now = this.deps.now ?? (() => new Date())
    const startedAt = now().toISOString()

    const topics = (this.deps.listTopics() ?? [])
      .map((t) => String(t ?? '').trim())
      .filter(Boolean)

    if (!topics.length) {
      this.last = {
        startedAt, finishedAt: now().toISOString(), topics: [], saved: 0, searched: 0,
        searchBroken: false,
        summary: 'No followed topics to research. FlowAgent searches your interests, so follow a topic to give it something to look for.',
      }
      return this.last
    }

    // Everything already in the library, by normalised URL.
    const known = new Set<string>()
    for (const d of this.deps.listDocuments() ?? []) {
      if (d?.url) known.add(normaliseUrl(d.url))
    }
    for (const r of this.db.prepare('SELECT url_key FROM research_seen').all() as Array<{ url_key: string }>) {
      known.add(r.url_key)
    }

    const folderId = this.deps.ensureFolder(RESEARCH_FOLDER)
    const reports: TopicReport[] = []
    let saved = 0, searched = 0, workingSearches = 0

    for (const topic of this.pickTopics(topics)) {
      const report: TopicReport = { topic, found: 0, fresh: 0, saved: 0 }
      let res: SearxResponse
      try {
        res = await this.deps.search(topic)
        searched++
      } catch (e: any) {
        report.failed = String(e?.message ?? e).slice(0, 200)
        reports.push(report)
        // Do not advance the cursor — a topic whose search failed should be
        // retried next run, not rotated to the back of the queue.
        continue
      }

      report.found = res.results.length
      if (res.unresponsive.length) report.enginesDown = res.unresponsive.map((u) => `${u.engine} (${u.reason})`)

      if (res.allEnginesFailed) {
        report.failed = 'every engine asked refused or was rate-limited'
        reports.push(report)
        continue
      }
      workingSearches++
      this.markTopic(topic, now().toISOString())

      const fresh = res.results.filter((r) => {
        const key = normaliseUrl(r.url)
        if (!key || known.has(key)) return false
        if (r.content.length < MIN_SNIPPET_CHARS) return false
        known.add(key)     // within-run dedup too: engines overlap heavily
        return true
      }).slice(0, MAX_RESULTS_PER_TOPIC)

      report.fresh = fresh.length

      for (const r of fresh) {
        const key = normaliseUrl(r.url)
        const id = `doc_research_${createHash('sha1').update(key).digest('hex').slice(0, 16)}`
        try {
          this.deps.saveDocument({
            id,
            title: r.title,
            folderId,
            tags: [topic, 'auto-research'],
            excerpt: r.content.slice(0, 400),
            sourceType: 'auto_research',
            url: r.url,
            createdAt: now().toISOString(),
            content: { plainText: `${r.title}\n\n${r.content}\n\nSource: ${r.url} (via ${r.engine})` },
          })
          this.db.prepare(
            'INSERT OR REPLACE INTO research_seen (url_key, topic, title, saved_at) VALUES (?, ?, ?, ?)',
          ).run(key, topic, r.title, now().toISOString())
          report.saved++
          saved++
        } catch (e: any) {
          console.warn(`[research] could not save "${r.title}":`, e?.message ?? e)
        }
      }

      reports.push(report)
    }

    // Zero saves with zero working searches is a broken pipe, not a quiet week.
    const searchBroken = reports.length > 0 && workingSearches === 0
    const summary = searchBroken
      ? `Search is not working — ${reports.length} topic(s) attempted, every engine refused. Nothing was learned; this is not a quiet day.`
      : saved > 0
        ? `${saved} new finding(s) across ${workingSearches} topic(s).`
        : `Nothing new across ${workingSearches} topic(s) — everything found was already in your library.`

    this.last = {
      startedAt, finishedAt: now().toISOString(),
      topics: reports, saved, searched, searchBroken, summary,
    }
    console.log(`[research] ${summary}`)
    return this.last
  }
}
