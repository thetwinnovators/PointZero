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

  /**
   * The user's own Poschi backend, read-only.
   *
   * Absent when Poschi is not configured — an agent that needs it then reports
   * a blocked run naming the missing connection, rather than inferring
   * anything about providers or bookings from nothing.
   *
   * `resource` is a key the operator declared, never a URL: an agent cannot
   * reach an endpoint that was not written down. Personal fields are stripped
   * before the data arrives, and `redaction` says what was withheld so an
   * agent's "no contact details in this data" can never be read as a finding.
   */
  readPoschi?: (resource: string, params?: Record<string, string | number>) => Promise<{
    resource: string
    data: unknown
    redaction: { removed: Record<string, number>; total: number }
    path: string
  }>
  /** What Poschi resources exist, so an agent can ask for one that is there. */
  poschiResources?: () => Array<{ name: string; description?: string }>

  /**
   * The user's mailbox, metadata only.
   *
   * Sender, subject, date and preview line — never a message body, never an
   * attachment. The narrowness is the point: this is the single most personal
   * surface the agents can reach, and there is deliberately no send, draft,
   * reply or delete counterpart anywhere in these deps. Reading is gated on the
   * user's approval per search; writing is not gated, it is absent.
   *
   * Absent entirely when Google is not connected, so an agent asked about mail
   * reports a missing connection rather than an empty inbox.
   */
  searchMailbox?: (params: { query: string; maxResults?: number }) => Promise<{
    threads: Array<{
      threadId?: string | null
      subject?: string | null
      from?: string | null
      date?: string | null
      snippet?: string | null
    }>
  }>

  /**
   * The readable text of one message, to be summarised and dropped.
   *
   * A separate verb from the search on purpose: listing what matched is a much
   * smaller intrusion than opening what it says, so a build can offer one
   * without the other and an agent that only needs the list cannot open bodies
   * by reaching for the wrong function. Attachments are not reachable here at
   * all — only the message part tree is walked.
   */
  readMailText?: (params: { threadId: string; maxChars?: number }) => Promise<{
    text: string
    truncated?: boolean
  }>

  /**
   * Writes a short summary of text, on this machine.
   *
   * Local by construction. A summary of the user's mail must not leave the
   * machine to be written, so this is wired to the local model and there is no
   * hosted fallback — when nothing is reachable the caller reports the summary
   * as missing rather than finding somewhere else that would answer.
   */
  summarise?: (prompt: string) => Promise<{ text: string; model: string }>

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
