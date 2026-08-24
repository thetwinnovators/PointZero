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
import { isAllowedSource, judgeArticle, type Article } from './extract.js'
import { GOAL_LABEL, type ResearchGoal } from './researchGoals.js'
import { judgeMission } from './mission.js'
import { fromArticleComplaints } from './painSignals.js'

/** Topics searched per run. All topics are covered over successive runs by
 *  taking the least-recently-searched first, so a long follow list does not
 *  starve its tail. */
export const MAX_TOPICS_PER_RUN = 4
/** Findings kept per topic per run. The point is a steady trickle of relevant
 *  material, not to bury the library on the first pass. */
export const MAX_RESULTS_PER_TOPIC = 5
/** A result with almost no summary text is a bare link — not worth fetching. */
export const MIN_SNIPPET_CHARS = 40
/** Candidates fetched per topic before giving up on filling the quota. Most
 *  search hits fail the quality bar, so the pool must be wider than the quota
 *  or a run returns almost nothing. */
export const MAX_FETCH_ATTEMPTS_PER_TOPIC = 14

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
  content: {
    /** What search, retrieval and the language check read. */
    plainText: string
    /** What the reader renders and the Download button exports as .md. */
    normalizedMarkdown?: string
  }
}

export interface ResearchDeps {
  /** The reading list, each entry carrying the measured gap it should close.
   *  Searching followed topics produced interesting reading that moved neither
   *  money goal; every query now comes from a number that is short. */
  listPlan: () => ResearchGoal[]
  listDocuments: () => Array<{ id: string; url?: string | null; title?: string }>
  ensureFolder: (name: string) => string
  saveDocument: (doc: ResearchDocument) => void
  search: (query: string) => Promise<SearxResponse>
  /** Reads the page itself. Without this the job files search snippets, which
   *  is what produced two-line "documents" with no body. */
  readArticle: (url: string) => Promise<Article>
  /** Pain stated inside a kept article, reported to the problem loop. This is
   *  the research half of the two independent source families the maturity
   *  ladder needs — without a second family nothing can ever reach validated. */
  reportPain?: (input: unknown) => unknown
  now?: () => Date
}

export interface TopicReport {
  topic: string
  goal?: string
  why?: string
  found: number
  fresh: number
  saved: number
  /** Candidates that were fetched and then rejected, with the reason. Kept
   *  visible so a strict bar never looks like a broken search. */
  rejected: Array<{ url: string; reason: string }>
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

    const plan = (this.deps.listPlan() ?? []).filter((g) => g?.query?.trim())
    const byQuery = new Map(plan.map((g) => [g.query, g]))
    const topics = plan.map((g) => g.query)

    if (!topics.length) {
      this.last = {
        startedAt, finishedAt: now().toISOString(), topics: [], saved: 0, searched: 0,
        searchBroken: false,
        summary: 'Nothing to research yet — the reading list is built from trading results and idea scores, and neither has enough on record to point at a gap.',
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
    let saved = 0, searched = 0, workingSearches = 0, painFound = 0

    for (const topic of this.pickTopics(topics)) {
      const goal = byQuery.get(topic)
      const report: TopicReport = {
        topic, goal: goal?.goal, why: goal?.why,
        found: 0, fresh: 0, saved: 0, rejected: [],
      }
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

      // Candidates: unseen, with a real snippet, from a source worth reading.
      // Source is judged before fetching so a profile page costs nothing.
      const candidates: typeof res.results = []
      for (const r of res.results) {
        const key = normaliseUrl(r.url)
        if (!key || known.has(key)) continue
        if (r.content.length < MIN_SNIPPET_CHARS) continue
        const allowed = isAllowedSource(r.url)
        if (!allowed.ok) {
          known.add(key)   // do not reconsider it every run
          report.rejected.push({ url: r.url, reason: allowed.reason ?? 'source not allowed' })
          continue
        }
        candidates.push(r)
        if (candidates.length >= MAX_FETCH_ATTEMPTS_PER_TOPIC) break
      }
      report.fresh = candidates.length

      for (const r of candidates) {
        if (report.saved >= MAX_RESULTS_PER_TOPIC) break
        const key = normaliseUrl(r.url)
        known.add(key)     // within-run dedup too: engines overlap heavily

        let article: Article
        try {
          article = await this.deps.readArticle(r.url)
        } catch (e: any) {
          report.rejected.push({ url: r.url, reason: String(e?.message ?? e).slice(0, 120) })
          continue
        }

        // Relevance, length and language are judged on the fetched body, not
        // the snippet. Then the last question: is it about the work at all?
        //
        // Judged against the goal's SUBJECT, not the query. The query is
        // phrased for a search engine and can carry words no publisher uses;
        // holding an article to it rejected ten good candidates at 0-7%
        // overlap in a single run. The subject is what the article has to be
        // about, which is the thing actually being asked.
        const verdict = judgeArticle(article, goal?.subject || topic)
        const mission = verdict.keep ? judgeMission(article.title || r.title, article.text) : { ok: true }
        if (!verdict.keep || !mission.ok) {
          // Remembered as seen: a page that is short or not in English will
          // still be short and not in English tomorrow.
          this.db.prepare(
            'INSERT OR REPLACE INTO research_seen (url_key, topic, title, saved_at) VALUES (?, ?, ?, ?)',
          ).run(key, topic, r.title, now().toISOString())
          report.rejected.push({ url: r.url, reason: verdict.reason ?? (mission as any).reason ?? 'failed the quality bar' })
          continue
        }

        const title = article.title || r.title
        const id = `doc_research_${createHash('sha1').update(key).digest('hex').slice(0, 16)}`
        try {
          this.deps.saveDocument({
            id,
            title,
            folderId,
            // The subject is tagged as well as the goal, and that is what
            // makes the knowledge gap close rather than repeat. Filed under
            // the goal label alone, a document read to cover "UX Design"
            // leaves the library still holding nothing tagged UX Design — so
            // the gap measures the same next run, and the loop researches the
            // same subject forever while appearing to work.
            tags: [...new Set([
              goal ? GOAL_LABEL[goal.goal] : topic,
              ...(goal?.subject ? [goal.subject] : []),
              'auto-research',
            ])],
            excerpt: article.text.replace(/\s+/g, ' ').slice(0, 400),
            sourceType: 'auto_research',
            url: r.url,
            createdAt: now().toISOString(),
            // Both forms. plainText is what search, retrieval and the language
            // check read; normalizedMarkdown is what the reader renders and
            // what the Download button exports as .md.
            //
            // Each opens by stating its own purpose — "why is this in my
            // library?" should never need an archaeologist.
            content: {
              plainText: (goal ? `Read for: ${GOAL_LABEL[goal.goal]}\nWhy: ${goal.why}\nSearched: ${topic}\n\n---\n\n` : '')
                + `${article.text}\n\n---\nSource: ${r.url} (found via ${r.engine})`,
              normalizedMarkdown: `# ${title}\n\n`
                + (goal
                  ? `> **Read for:** ${GOAL_LABEL[goal.goal]}  \n> **Why:** ${goal.why}  \n> **Searched:** ${topic}\n\n`
                  : '')
                + `---\n\n${article.markdown || article.text}\n\n---\n\n*Source: [${r.url}](${r.url}) — found via ${r.engine}*\n`,
            },
          })
          this.db.prepare(
            'INSERT OR REPLACE INTO research_seen (url_key, topic, title, saved_at) VALUES (?, ?, ?, ?)',
          ).run(key, topic, title, now().toISOString())
          report.saved++
          saved++
          // Only from articles good enough to keep: a page that failed the
          // quality bar is not a witness worth citing.
          if (this.deps.reportPain) {
            for (const pain of fromArticleComplaints({ url: r.url, title, text: article.text })) {
              try { this.deps.reportPain(pain); painFound++ } catch { /* the loop's own gate may decline it */ }
            }
          }
        } catch (e: any) {
          console.warn(`[research] could not save "${title}":`, e?.message ?? e)
        }
      }

      reports.push(report)
    }

    // Zero saves with zero working searches is a broken pipe, not a quiet week.
    const searchBroken = reports.length > 0 && workingSearches === 0
    const rejected = reports.reduce((n, r) => n + r.rejected.length, 0)
    const painNote = painFound ? ` ${painFound} stated problem(s) reported to the loop.` : ''
    const summary = searchBroken
      ? `Search is not working — ${reports.length} topic(s) attempted, every engine refused. Nothing was learned; this is not a quiet day.`
      : saved > 0
        ? `${saved} new finding(s) across ${workingSearches} topic(s)${rejected ? `, ${rejected} rejected as thin, non-English or not a publication` : ''}.${painNote}`
        : rejected > 0
          // The bar did its job. Saying "nothing new" would hide that work
          // happened and that the filter, not the search, is the constraint.
          ? `Nothing cleared the bar across ${workingSearches} topic(s) — ${rejected} candidate(s) rejected as thin, non-English or not a publication.`
          : `Nothing new across ${workingSearches} topic(s) — everything found was already in your library.`

    this.last = {
      startedAt, finishedAt: now().toISOString(),
      topics: reports, saved, searched, searchBroken, summary,
    }
    console.log(`[research] ${summary}`)
    return this.last
  }
}
