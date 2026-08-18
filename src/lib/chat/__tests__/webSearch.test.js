// Asked to "search the web for product design ideas", Ask Flow.AI answered out
// of the document library, found nothing relevant, and closed by advising the
// user to search the web — which was the request. These tests hold the two
// halves of the fix: the intent is recognised, and a failed search is never
// dressed up as an answer.

import { describe, it, expect, vi, afterEach } from 'vitest'
import { classifyIntent } from '../retrieve.js'
import { MAX_WEB_RESULTS, fetchWebContext, isUsefulResult, webFailureMessage } from '../webSearch.js'

vi.mock('../../search/searxng.js', () => ({ searchSearxng: vi.fn() }))
const { searchSearxng } = await import('../../search/searxng.js')

// The real adapter shape. My first fixtures used `content`, which is what the
// raw SearXNG API returns — the adapter normalises it to `summary`. The tests
// passed against invented data while the feature rejected every live result.
const hit = (i) => ({
  id: `searxng_example.com:Result_${i}`,
  type: 'article',
  title: `Result ${i}`,
  url: `https://example.com/${i}`,
  source: 'Web · example.com',
  summary: 'A summary long enough to be worth reasoning from, with real detail in it.',
})

describe('classifyIntent — web search', () => {
  it('recognises an explicit request for the open web', () => {
    for (const q of [
      'search the web for product design ideas',
      'look online for pricing benchmarks',
      'can you check the internet for recent agent frameworks',
      'web search for claude code hooks',
      "what's new in agentic AI",
      'latest news on anthropic',
    ]) {
      expect(classifyIntent(q), q).toBe('web_search')
    }
  })

  // Wanting your own notes is a different request and must keep its own path.
  it('leaves questions about your own material on retrieval', () => {
    expect(classifyIntent('what do my documents say about loop engineering')).toBe('retrieval_request')
    expect(classifyIntent('find the note about pricing')).toBe('retrieval_request')
    expect(classifyIntent('summarise my saved articles')).toBe('retrieval_request')
  })

  it('still treats a greeting as casual', () => {
    expect(classifyIntent('hey')).toBe('casual_chat')
  })
})

describe('fetchWebContext', () => {
  afterEach(() => vi.resetAllMocks())

  it('builds a numbered block the model can cite', async () => {
    searchSearxng.mockResolvedValue([hit(1), hit(2)])
    const r = await fetchWebContext('product design ideas')
    expect(r.ok).toBe(true)
    expect(r.contextText).toMatch(/\[1\] Result 1/)
    expect(r.contextText).toMatch(/https:\/\/example\.com\/2/)
    expect(r.contextText).toMatch(/Cite the source number/)
  })

  // The adapter returns [] for a dead instance, a 429 and a genuinely empty
  // result set alike — so an empty list cannot be reported as an answer.
  it('treats an empty result list as a failed search, not a quiet web', async () => {
    searchSearxng.mockResolvedValue([])
    const r = await fetchWebContext('anything')
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/unreachable|rate-limited/)
  })

  it('reports a thrown search as a failure', async () => {
    searchSearxng.mockRejectedValue(new Error('proxy down'))
    const r = await fetchWebContext('anything')
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/proxy down/)
  })

  it('drops profiles, dictionaries and bare links', async () => {
    expect(isUsefulResult({ url: 'https://www.threads.com/@x', summary: 'a'.repeat(80) })).toBe(false)
    expect(isUsefulResult({ url: 'https://en.wiktionary.org/wiki/profitable', summary: 'a'.repeat(80) })).toBe(false)
    expect(isUsefulResult({ url: 'https://example.com/a', summary: 'too short' })).toBe(false)
    expect(isUsefulResult({ url: 'https://example.com/a', summary: 'a'.repeat(80) })).toBe(true)
    // The raw API field still works, so a caller passing either shape is fine.
    expect(isUsefulResult({ url: 'https://example.com/a', content: 'a'.repeat(80) })).toBe(true)
  })

  it('says so when everything found was junk', async () => {
    searchSearxng.mockResolvedValue([{ title: 'x', url: 'https://x.com/a', summary: 'a'.repeat(80) }])
    const r = await fetchWebContext('anything')
    expect(r.ok).toBe(false)
    expect(r.reason).toMatch(/profile, listing or definition/)
  })

  it('caps how much goes into the prompt', async () => {
    searchSearxng.mockResolvedValue(Array.from({ length: 20 }, (_, i) => hit(i)))
    const r = await fetchWebContext('anything')
    expect(r.results).toHaveLength(MAX_WEB_RESULTS)
  })
})

describe('webFailureMessage', () => {
  it('says it did not answer from documents instead', () => {
    const m = webFailureMessage('the instance is unreachable')
    expect(m).toMatch(/not answered from your documents/)
    expect(m).toMatch(/127\.0\.0\.1:8888/)
  })
})
