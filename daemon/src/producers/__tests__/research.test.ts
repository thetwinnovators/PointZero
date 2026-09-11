import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchService, MAX_TOPICS_PER_RUN, MAX_RESULTS_PER_TOPIC, type ResearchDeps } from '../research.js'
import type { SearxResponse } from '../searxng.js'
import { MIN_ARTICLE_WORDS } from '../extract.js'
import type { ResearchGoal } from '../researchGoals.js'

/** The reading list is goal-driven now; a plain query becomes one entry.
 *  Subject defaults to the query, which is what a caller who has not thought
 *  about the distinction would get. */
const plan = (...queries: string[]): ResearchGoal[] =>
  queries.map((query) => ({ goal: 'trading', query, subject: query, why: 'a measured gap' }))

/** A body that clears the length, language AND relevance bars — a real result
 *  is about the thing that was searched for, so the fixture has to be too. */
const goodBody = 'Agent observability in practice for an ai agent built on an llm. ' + Array.from({ length: MIN_ARTICLE_WORDS + 50 }, (_, i) =>
  'The system reads the page and stores it so that you can find it later with your notes'.split(' ')[i % 17]).join(' ')

const hit = (url: string, title = 'A finding') => ({
  title, url, content: 'A summary long enough to be worth filing as a document.', engine: 'bing',
})

const ok = (results: any[]): SearxResponse =>
  ({ query: 'q', results, unresponsive: [], enginesAnswered: ['yandex'], allEnginesFailed: false })

describe('ResearchService', () => {
  let dir: string
  let saved: any[]

  const deps = (over: Partial<ResearchDeps> = {}): ResearchDeps => ({
    listPlan: () => plan('agent observability'),
    listDocuments: () => [],
    ensureFolder: () => 'folder_1',
    saveDocument: (d) => { saved.push(d) },
    search: async () => ok([hit('https://example.com/one'), hit('https://example.com/two')]),
    readArticle: async (url) => ({ url, title: 'Agent observability, a finding', text: goodBody, markdown: `# Agent observability

${goodBody}`, wordCount: MIN_ARTICLE_WORDS + 50 }),
    ...over,
  })

  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'res-')); saved = [] })
  afterEach(() => { try { rmSync(dir, { recursive: true, force: true }) } catch {} })

  const svc = (d: ResearchDeps) => new ResearchService(join(dir, 'research.db'), d)

  it('files findings the library does not already have', async () => {
    const s = svc(deps())
    const r = await s.runOnce()
    expect(r.saved).toBe(2)
    expect(saved[0].sourceType).toBe('auto_research')
    expect(saved[0].tags).toContain('Trading edge')   // tagged by the goal it serves
    expect(saved[0].url).toBe('https://example.com/one')
    s.close()
  })

  it('never files the same URL twice across runs', async () => {
    const s = svc(deps())
    await s.runOnce()
    const second = await s.runOnce()
    expect(second.saved).toBe(0)
    expect(saved).toHaveLength(2)
    s.close()
  })

  it('skips what is already in the library', async () => {
    const s = svc(deps({ listDocuments: () => [{ id: 'd1', url: 'https://example.com/one' }] }))
    const r = await s.runOnce()
    expect(r.saved).toBe(1)
    s.close()
  })

  // Tracking parameters make the same article look new every single week.
  it('treats tracked, www and trailing-slash variants as the same article', async () => {
    const s = svc(deps({
      listDocuments: () => [{ id: 'd1', url: 'https://example.com/one' }],
      search: async () => ok([hit('https://www.example.com/one/?utm_source=news&ref=x')]),
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    s.close()
  })

  it('drops bare links with no usable summary', async () => {
    const s = svc(deps({
      search: async () => ok([{ title: 'Bare', url: 'https://example.com/bare', content: 'too short', engine: 'bing' }]),
    }))
    expect((await s.runOnce()).saved).toBe(0)
    s.close()
  })

  it('caps how much one topic contributes to a single run', async () => {
    const many = Array.from({ length: 20 }, (_, i) => hit(`https://example.com/a${i}`))
    const s = svc(deps({ search: async () => ok(many) }))
    expect((await s.runOnce()).saved).toBe(MAX_RESULTS_PER_TOPIC)
    s.close()
  })

  // A plain slice would research the first four topics forever.
  it('rotates to the least recently searched topics', async () => {
    const topics = ['a', 'b', 'c', 'd', 'e', 'f']
    const asked: string[] = []
    const s = svc(deps({
      listPlan: () => plan(...topics),
      search: async (q) => { asked.push(q); return ok([]) },
    }))
    await s.runOnce()
    const first = [...asked]
    expect(first).toHaveLength(MAX_TOPICS_PER_RUN)
    asked.length = 0
    await s.runOnce()
    // The two never-searched topics must come before any already covered.
    expect(asked.slice(0, 2).sort()).toEqual(['e', 'f'])
    s.close()
  })

  it('reports a broken search as broken, not as a quiet day', async () => {
    const s = svc(deps({
      search: async () => ({
        query: 'q', results: [], unresponsive: [{ engine: 'bing', reason: 'CAPTCHA' }],
        enginesAnswered: [], allEnginesFailed: true,
      }),
    }))
    const r = await s.runOnce()
    expect(r.searchBroken).toBe(true)
    expect(r.summary).toMatch(/not working/i)
    expect(r.summary).toMatch(/not a quiet day/i)
    expect(r.topics[0]!.failed).toMatch(/refused|rate-limited/)
    s.close()
  })

  it('distinguishes a working search that found nothing new', async () => {
    const s = svc(deps({ search: async () => ok([]) }))
    const r = await s.runOnce()
    expect(r.searchBroken).toBe(false)
    expect(r.summary).toMatch(/Nothing new/)
    s.close()
  })

  // A topic whose search threw should be retried, not rotated to the back.
  it('does not advance the cursor for a topic whose search failed', async () => {
    let fail = true
    const asked: string[] = []
    const s = svc(deps({
      listPlan: () => plan('a', 'b', 'c', 'd', 'e'),
      search: async (q) => {
        asked.push(q)
        if (fail && q === 'a') throw new Error('network down')
        return ok([])
      },
    }))
    await s.runOnce()
    fail = false
    asked.length = 0
    await s.runOnce()
    expect(asked).toContain('a')
    s.close()
  })

  it('says plainly when there is nothing to research', async () => {
    const s = svc(deps({ listPlan: () => [] }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    expect(r.searchBroken).toBe(false)
    expect(r.summary).toMatch(/reading list is built from/i)
    s.close()
  })

  // What the first version saved: a snippet, from a profile page, in Chinese.
  // Each of those is now its own gate.
  it('stores the fetched article body, not the search snippet', async () => {
    const s = svc(deps())
    await s.runOnce()
    expect(saved[0].content.plainText).toContain(goodBody)
    expect(saved[0].content.plainText).toContain('Source: https://example.com/one')
    // The document states its own purpose.
    expect(saved[0].content.plainText).toMatch(/^Read for: Trading edge\nWhy: a measured gap/)
    expect(saved[0].excerpt.length).toBeGreaterThan(100)
    s.close()
  })

  // What makes a knowledge gap close instead of repeat. Filed under the goal
  // label alone, a document read to cover "UX Design" leaves the library still
  // holding nothing tagged UX Design — so the gap measures identically next
  // run and the loop re-reads the same subject forever while appearing busy.
  it('tags a kept document with the subject it was read for', async () => {
    const s = svc(deps({
      listPlan: () => [{
        goal: 'knowledge', query: 'introduction to Agent observability',
        subject: 'Agent observability', why: 'the library holds nothing on it',
      }],
    }))
    await s.runOnce()
    expect(saved[0].tags).toContain('Agent observability')
    expect(saved[0].tags).toContain('Knowledge base')
    s.close()
  })

  it('does not repeat a tag when the subject is also the goal label', async () => {
    const body = `Knowledge base design in practice. ${goodBody}`
    const s = svc(deps({
      listPlan: () => [{
        goal: 'knowledge', query: 'knowledge base design',
        subject: 'Knowledge base', why: 'a measured gap',
      }],
      readArticle: async (url) => ({
        url, title: 'Knowledge base design', text: body, markdown: body,
        wordCount: MIN_ARTICLE_WORDS + 50,
      }),
    }))
    await s.runOnce()
    expect(saved[0].tags.filter((t: string) => t === 'Knowledge base')).toHaveLength(1)
    s.close()
  })

  it('never fetches a social profile, and says why it skipped it', async () => {
    const fetched: string[] = []
    const s = svc(deps({
      search: async () => ok([hit('https://www.threads.com/@codingluka', '程式柴 Luka • Threads')]),
      readArticle: async (url) => { fetched.push(url); throw new Error('should not be fetched') },
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    expect(fetched).toHaveLength(0)          // rejected before spending a fetch
    expect(r.topics[0]!.rejected[0]!.reason).toMatch(/profile or feed/)
    s.close()
  })

  it('discards a page that is not in English', async () => {
    const s = svc(deps({
      search: async () => ok([hit('https://example.com/cn')]),
      readArticle: async (url) => {
        const text = Array(400).fill('程式').join(' ')
        // On-topic title so relevance passes and the language gate is what fires.
        return { url, title: 'Agent observability', text, markdown: text, wordCount: 400 }
      },
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    expect(r.topics[0]!.rejected[0]!.reason).toMatch(/not written in English/)
    s.close()
  })

  it('discards a page too thin to be research', async () => {
    const s = svc(deps({
      search: async () => ok([hit('https://example.com/stub')]),
      readArticle: async (url) => ({ url, title: 'Agent observability', text: 'Two words', markdown: 'Two words', wordCount: 2 }),
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    expect(r.topics[0]!.rejected[0]!.reason).toMatch(/only 2 words/)
    s.close()
  })

  // A strict bar that returns nothing must not look like a broken search.
  it('reports a run where the bar rejected everything', async () => {
    const s = svc(deps({
      search: async () => ok([hit('https://example.com/stub')]),
      readArticle: async (url) => ({ url, title: 'Agent observability', text: 'Two words', markdown: 'Two words', wordCount: 2 }),
    }))
    const r = await s.runOnce()
    expect(r.searchBroken).toBe(false)
    expect(r.summary).toMatch(/Nothing cleared the bar/)
    expect(r.summary).toMatch(/1 candidate\(s\) rejected/)
    s.close()
  })

  it('does not re-fetch a page it already rejected', async () => {
    let fetches = 0
    const s = svc(deps({
      search: async () => ok([hit('https://example.com/stub')]),
      readArticle: async (url) => { fetches++; return { url, title: 'Agent observability', text: 'Two words', markdown: 'Two words', wordCount: 2 } },
    }))
    await s.runOnce()
    await s.runOnce()
    expect(fetches).toBe(1)
    s.close()
  })

  it('keeps filling the quota when early candidates fail', async () => {
    const results = [
      hit('https://example.com/bad1'), hit('https://example.com/bad2'),
      hit('https://example.com/good1'), hit('https://example.com/good2'),
    ]
    const s = svc(deps({
      search: async () => ok(results),
      readArticle: async (url) => url.includes('bad')
        ? { url, title: 'Agent observability', text: 'nope', markdown: 'nope', wordCount: 1 }
        : { url, title: 'Agent observability, good', text: goodBody, markdown: goodBody, wordCount: MIN_ARTICLE_WORDS + 50 },
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(2)
    expect(r.topics[0]!.rejected).toHaveLength(2)
    s.close()
  })

  it('keeps going when one document fails to save', async () => {
    const s = svc(deps({
      saveDocument: (d) => { if (d.url.endsWith('one')) throw new Error('db locked'); saved.push(d) },
    }))
    const r = await s.runOnce()
    expect(r.saved).toBe(1)
    s.close()
  })
})
