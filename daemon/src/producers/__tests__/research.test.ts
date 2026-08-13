import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResearchService, MAX_TOPICS_PER_RUN, MAX_RESULTS_PER_TOPIC, type ResearchDeps } from '../research.js'
import type { SearxResponse } from '../searxng.js'

const hit = (url: string, title = 'A finding') => ({
  title, url, content: 'A summary long enough to be worth filing as a document.', engine: 'bing',
})

const ok = (results: any[]): SearxResponse =>
  ({ query: 'q', results, unresponsive: [], allEnginesFailed: false })

describe('ResearchService', () => {
  let dir: string
  let saved: any[]

  const deps = (over: Partial<ResearchDeps> = {}): ResearchDeps => ({
    listTopics: () => ['agent observability'],
    listDocuments: () => [],
    ensureFolder: () => 'folder_1',
    saveDocument: (d) => { saved.push(d) },
    search: async () => ok([hit('https://example.com/one'), hit('https://example.com/two')]),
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
    expect(saved[0].tags).toContain('agent observability')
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
    const many = Array.from({ length: 20 }, (_, i) => hit(`https://example.com/${i}`))
    const s = svc(deps({ search: async () => ok(many) }))
    expect((await s.runOnce()).saved).toBe(MAX_RESULTS_PER_TOPIC)
    s.close()
  })

  // A plain slice would research the first four topics forever.
  it('rotates to the least recently searched topics', async () => {
    const topics = ['a', 'b', 'c', 'd', 'e', 'f']
    const asked: string[] = []
    const s = svc(deps({
      listTopics: () => topics,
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
      search: async () => ({ query: 'q', results: [], unresponsive: [{ engine: 'bing', reason: 'CAPTCHA' }], allEnginesFailed: true }),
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
      listTopics: () => ['a', 'b', 'c', 'd', 'e'],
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
    const s = svc(deps({ listTopics: () => [] }))
    const r = await s.runOnce()
    expect(r.saved).toBe(0)
    expect(r.searchBroken).toBe(false)
    expect(r.summary).toMatch(/follow a topic/i)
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
