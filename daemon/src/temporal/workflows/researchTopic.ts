/**
 * ResearchTopic — durable Temporal workflow.
 *
 * Chains: searchSearXNG → fetchArticleContent (parallel) → summariseWithOllama
 * → emitResearchEvent.
 *
 * WORKFLOW CODE: deterministic only. All I/O must go through proxyActivities.
 * No direct imports from node: / fs / fetch here.
 */
import { proxyActivities, log } from '@temporalio/workflow'
import type { ResearchActivities } from '../activities/researchActivities.js'

// Fast activities: search + fetch + emit. 45 s is plenty; 2 retries for transient errors.
const acts = proxyActivities<Pick<ResearchActivities, 'searchSearXNG' | 'fetchArticleContent' | 'emitResearchEvent'>>({
  startToCloseTimeout: '45 seconds',
  retry: {
    maximumAttempts: 2,
    initialInterval: '3 seconds',
    backoffCoefficient: 2,
    nonRetryableErrorTypes: [],
  },
})

// Ollama summarisation can be slow on CPU (1200 tokens @ 5-10 t/s = 2-4 min).
// Give it 8 minutes and only 1 attempt — retrying a slow model twice just
// doubles the wait without improving the result.
const actsLLM = proxyActivities<Pick<ResearchActivities, 'summariseWithOllama'>>({
  startToCloseTimeout: '8 minutes',
  retry: { maximumAttempts: 1 },
})

export interface ResearchTopicParams {
  query:       string
  maxSources?: number   // default 3
}

/**
 * Run a multi-source research task for `query` and return the markdown summary.
 *
 * The workflow also emits `research_started` and `research_complete` SSE events
 * so the frontend can react without polling.
 */
export async function researchTopic(params: ResearchTopicParams): Promise<string> {
  const { query, maxSources = 3 } = params

  log.info('Research workflow started', { query, maxSources })
  await acts.emitResearchEvent('research_started', { query })

  // ── Step 1: search ──────────────────────────────────────────────────────────
  const results = await acts.searchSearXNG(query)
  const urls    = results
    .map((r) => r.url)
    .filter(Boolean)
    .slice(0, maxSources)

  log.info('Search complete', { total: results.length, fetching: urls.length })

  if (!urls.length) {
    const summary = `No search results found for "${query}". Is SearXNG running? Try a different query.`
    await acts.emitResearchEvent('research_complete', { query, summary, sources: [], error: true })
    return summary
  }

  // ── Step 2: fetch article text in parallel ──────────────────────────────────
  const fetched = await Promise.all(urls.map((url) => acts.fetchArticleContent(url)))
  const articles = fetched.filter(
    (a): a is NonNullable<typeof a> => a !== null && a.text.length >= 50,
  )

  log.info('Articles fetched', { attempted: urls.length, usable: articles.length })

  if (!articles.length) {
    const summary =
      `Found ${urls.length} result(s) for "${query}" but could not extract readable content. ` +
      'The pages may be paywalled or JavaScript-heavy. Try a different query or use Document Import.'
    await acts.emitResearchEvent('research_complete', { query, summary, sources: urls, error: true })
    return summary
  }

  // ── Step 3: summarise ───────────────────────────────────────────────────────
  const summary = await actsLLM.summariseWithOllama(query, articles)
  log.info('Summary generated', { chars: summary.length })

  // ── Step 4: emit result ─────────────────────────────────────────────────────
  await acts.emitResearchEvent('research_complete', {
    query,
    summary,
    sources: urls,
    articleCount: articles.length,
  })

  return summary
}
