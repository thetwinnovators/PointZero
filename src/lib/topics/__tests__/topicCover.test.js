import { describe, it, expect, beforeEach, vi } from 'vitest'

// Mock the resolver's external deps so its branches are deterministic.
vi.mock('../../search/aggregate.js', () => ({ fetchAll: vi.fn() }))
vi.mock('../../search/ogImage.js', () => ({ getOgImage: vi.fn() }))
vi.mock('../../search/cache.js', () => {
  const store = new Map()
  return {
    __store: store,
    getCached: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
    setCached: vi.fn((key, val) => { store.set(key, val) }),
  }
})

import { pickCover, resolveTopicCover } from '../topicCover.js'
import { fetchAll } from '../../search/aggregate.js'
import { getOgImage } from '../../search/ogImage.js'
import * as cache from '../../search/cache.js'

beforeEach(() => {
  vi.clearAllMocks()
  cache.__store.clear()
})

describe('pickCover', () => {
  it('prefers a video thumbnail over an article thumbnail', () => {
    expect(pickCover([
      { type: 'article', thumbnail: 'https://x/article.jpg' },
      { type: 'video',   thumbnail: 'https://x/video.jpg' },
    ])).toBe('https://x/video.jpg')
  })

  it('falls back to the first usable non-video thumbnail', () => {
    expect(pickCover([
      { type: 'article', thumbnail: 'https://x/a.jpg' },
      { type: 'web',     thumbnail: 'https://x/b.jpg' },
    ])).toBe('https://x/a.jpg')
  })

  it('skips referer-locked / avatar Reddit thumbnails', () => {
    expect(pickCover([
      { type: 'article', thumbnail: 'https://preview.redd.it/abc.jpg' },
      { type: 'article', thumbnail: 'https://b.thumbs.redditmedia.com/x.jpg' },
      { type: 'article', thumbnail: 'https://good/cover.jpg' },
    ])).toBe('https://good/cover.jpg')
  })

  it('decodes &amp; in the chosen URL', () => {
    expect(pickCover([{ type: 'video', thumbnail: 'https://x/v.jpg?a=1&amp;s=2' }]))
      .toBe('https://x/v.jpg?a=1&s=2')
  })

  it('respects the used set (de-dup across topics)', () => {
    expect(pickCover(
      [{ type: 'video', thumbnail: 'https://x/v.jpg' }, { type: 'article', thumbnail: 'https://x/a.jpg' }],
      new Set(['https://x/v.jpg']),
    )).toBe('https://x/a.jpg')
  })

  it('returns null when nothing is usable', () => {
    expect(pickCover([{ type: 'article' }, {}])).toBeNull()
    expect(pickCover([])).toBeNull()
    expect(pickCover(null)).toBeNull()
  })
})

describe('resolveTopicCover', () => {
  it('user topic: pulls a thumbnail from a fresh content search', async () => {
    fetchAll.mockResolvedValue({ items: [{ type: 'video', thumbnail: 'https://x/v.jpg' }] })
    const cover = await resolveTopicCover({ slug: 'js', isUserAdded: true, query: 'javascript' }, {})
    expect(cover).toBe('https://x/v.jpg')
    expect(fetchAll).toHaveBeenCalledWith('javascript', undefined)
    expect(cache.setCached).toHaveBeenCalledWith('topic-cover:js', 'https://x/v.jpg')
  })

  it('falls back to og:image of the first article when no card has a thumbnail', async () => {
    fetchAll.mockResolvedValue({ items: [{ type: 'article', url: 'https://news/x' }] })
    getOgImage.mockResolvedValue('https://og/cover.jpg')
    const cover = await resolveTopicCover({ slug: 'cd', isUserAdded: true, query: 'claude design' }, {})
    expect(cover).toBe('https://og/cover.jpg')
    expect(getOgImage).toHaveBeenCalledWith('https://news/x')
  })

  it('seed topic: pulls from contentByTopic without searching', async () => {
    const contentByTopic = vi.fn(() => [{ type: 'video', thumbnail: 'https://x/seed.jpg' }])
    const cover = await resolveTopicCover({ slug: 'ai', isUserAdded: false, id: 't1' }, { contentByTopic })
    expect(cover).toBe('https://x/seed.jpg')
    expect(contentByTopic).toHaveBeenCalledWith('t1')
    expect(fetchAll).not.toHaveBeenCalled()
  })

  it('caches a miss as empty string and returns null', async () => {
    fetchAll.mockResolvedValue({ items: [] })
    const cover = await resolveTopicCover({ slug: 'empty', isUserAdded: true, query: 'zzz' }, {})
    expect(cover).toBeNull()
    expect(cache.setCached).toHaveBeenCalledWith('topic-cover:empty', '')
  })

  it('returns a cached image without re-fetching', async () => {
    cache.__store.set('topic-cover:js', 'https://cached/img.jpg')
    const cover = await resolveTopicCover({ slug: 'js', isUserAdded: true, query: 'javascript' }, {})
    expect(cover).toBe('https://cached/img.jpg')
    expect(fetchAll).not.toHaveBeenCalled()
  })
})
