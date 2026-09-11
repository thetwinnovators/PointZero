// daemon/src/core/agents/deps.ts
//
// What the capabilities are allowed to reach.
//
// Agents receive this, not the store. Everything here either reads, or writes
// to a service that has its own review gate — the Context Graph's `learn()`
// decides for itself whether a proposal lands or waits, and reusing that is
// better than adding a second gate that could disagree with it.
//
// Each field is optional. A capability whose dependency is missing must report
// that as a blocked run rather than throwing or, worse, quietly returning an
// empty result that reads as "nothing found".

export interface SearchHit {
  title: string
  url: string
  content: string
  engine: string
}

export interface SearchResponse {
  results: SearchHit[]
  unresponsive: Array<{ engine: string; reason: string }>
  allEnginesFailed: boolean
  /** Engines that actually contributed a result. An engine can answer 200,
   *  report no failure and return nothing, so this is the only positive
   *  evidence that the search ran at all. Optional because a caller that does
   *  not know about it is safe: an empty result set is still handled. */
  enginesAnswered?: string[]
}

export interface FetchedArticle {
  url: string
  title: string
  text: string
  markdown: string
  wordCount: number
}

export interface AgentDeps {
  /** Web search. Absent when no SearXNG instance is configured. */
  search?: (query: string) => Promise<SearchResponse>
  /** Fetch and extract one page. */
  readArticle?: (url: string) => Promise<FetchedArticle>
  /** Whether a URL is worth fetching at all. */
  isAllowedSource?: (url: string) => { ok: boolean; reason?: string }
  /** Whether a fetched article is worth keeping, judged against a subject. */
  judgeArticle?: (a: FetchedArticle, subject?: string) => { keep: boolean; reason?: string }

  /** The user's own documents. */
  listDocuments?: () => Array<{ id: string; title?: string; tags?: string[]; excerpt?: string | null; url?: string | null }>

  /** Venture Flow items, for framing against what already exists. */
  listVentureItems?: () => Array<{ id: string; title?: string; compositeScore?: number | null; problemStatement?: string }>

  /** Context Graph. Returns the ids it created or updated. */
  learnGraph?: (input: unknown) => { nodeId?: string; edgeId?: string; pending?: boolean }

  /** The user's scheduled jobs, from the existing task system. Read-only:
   *  nothing here can enable, disable or reschedule one. */
  listScheduledTasks?: () => Array<{
    id: string
    title: string
    enabled: boolean
    scheduleType: string
    nextRunAt: number | null
    runCount: number
    latestRun: { status: string; completedAt: number | null; errorMessage: string | null } | null
  }>

  /** The trading scorecard. Deliberately the only trading surface exposed to
   *  any agent — there is no order placement, no risk setter, and no stop or
   *  target mutator anywhere in these deps. */
  listScorecard?: () => Array<{
    strategy: string
    regime: string
    symbol_bucket?: string
    sample_size: number
    expectancy_r?: number
    max_dd_r?: number
    profit_factor_r?: number
    status?: string
  }>
}
