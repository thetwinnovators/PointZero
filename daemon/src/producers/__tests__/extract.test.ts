// The bar these tests defend was set by what the first version actually saved:
// "程式柴 Luka (@codingluka) • Threads, Say more" — a social profile, in
// Chinese, with no body. Three separate failures, so three separate gates.

import { describe, it, expect, vi } from 'vitest'
import {
  MIN_ARTICLE_WORDS, fetchArticle, hostOf, isAllowedSource, isEnglish,
  judgeArticle, nonLatinRatio, parseJina, wordCount,
} from '../extract.js'

const words = (n: number, w = 'engineering') => Array(n).fill(w).join(' ')

describe('isAllowedSource', () => {
  it('rejects the social profiles that started this', () => {
    expect(isAllowedSource('https://www.threads.com/@codingluka').ok).toBe(false)
    expect(isAllowedSource('https://x.com/someone').ok).toBe(false)
    expect(isAllowedSource('https://www.linkedin.com/in/someone').ok).toBe(false)
    expect(isAllowedSource('https://www.instagram.com/p/abc').ok).toBe(false)
  })

  it('rejects discussion and video hosts', () => {
    expect(isAllowedSource('https://news.ycombinator.com/item?id=1').ok).toBe(false)
    expect(isAllowedSource('https://www.youtube.com/watch?v=abc').ok).toBe(false)
    expect(isAllowedSource('https://old.reddit.com/r/x/comments/y').ok).toBe(false)
  })

  it('rejects listings and home pages, which index rather than say anything', () => {
    expect(isAllowedSource('https://example.com/').ok).toBe(false)
    expect(isAllowedSource('https://example.com/tag/agents').ok).toBe(false)
    expect(isAllowedSource('https://example.com/search?q=agents').ok).toBe(false)
    expect(isAllowedSource('https://example.com/pricing').ok).toBe(false)
  })

  it('allows real articles and papers', () => {
    expect(isAllowedSource('https://arxiv.org/abs/2401.12345').ok).toBe(true)
    expect(isAllowedSource('https://code.claude.com/docs/en/quickstart').ok).toBe(true)
    expect(isAllowedSource('https://www.anthropic.com/engineering/some-post').ok).toBe(true)
  })

  it('gives a reason, so a rejection can be explained rather than silent', () => {
    expect(isAllowedSource('https://threads.com/@x').reason).toMatch(/profile or feed/)
  })

  it('matches subdomains of blocked hosts', () => {
    expect(isAllowedSource('https://m.facebook.com/story').ok).toBe(false)
    expect(hostOf('https://www.Example.COM/a')).toBe('example.com')
  })
})

describe('language', () => {
  it('measures how much of the text is non-Latin', () => {
    expect(nonLatinRatio('plain english text')).toBe(0)
    expect(nonLatinRatio('程式柴 Luka')).toBeGreaterThan(0.4)
    expect(nonLatinRatio('')).toBe(0)
  })

  it('keeps English prose that happens to quote a foreign name', () => {
    expect(isEnglish(`${words(200)} the product is called 程式柴 and ships weekly`)).toBe(true)
  })

  it('rejects a page actually written in another language', () => {
    expect(isEnglish('天生我柴必有用 經營程式柴 Youtube 頻道 最近在玩 Vibe Coding')).toBe(false)
    expect(isEnglish('Программная инженерия и наблюдаемость систем')).toBe(false)
  })
})

describe('parseJina', () => {
  it('strips the reader header so a document starts at the prose', () => {
    const { title, text } = parseJina(
      'Title: Harness Engineering\nURL Source: https://e.com/a\n\nMarkdown Content:\nThe real body starts here.',
    )
    expect(title).toBe('Harness Engineering')
    expect(text).toBe('The real body starts here.')
  })

  it('passes text through when there is no header', () => {
    expect(parseJina('Just a body.').text).toBe('Just a body.')
  })
})

describe('judgeArticle', () => {
  const article = (text: string) => ({ url: 'https://e.com/a', title: 'T', text, wordCount: wordCount(text) })

  it('keeps a long English article', () => {
    expect(judgeArticle(article(words(MIN_ARTICLE_WORDS + 10))).keep).toBe(true)
  })

  it('rejects a stub, and says how short it was', () => {
    const v = judgeArticle(article(words(20)))
    expect(v.keep).toBe(false)
    expect(v.reason).toMatch(/only 20 words/)
  })

  it('rejects a long article in another language', () => {
    const v = judgeArticle(article(Array(400).fill('程式').join(' ')))
    expect(v.keep).toBe(false)
    expect(v.reason).toMatch(/not written in English/)
  })
})

describe('fetchArticle', () => {
  const reply = (text: string, status = 200) => vi.fn().mockResolvedValue({
    ok: status < 400, status, text: async () => text,
  } as any)

  it('returns the parsed body with a word count', async () => {
    const a = await fetchArticle('https://e.com/a', {
      fetchImpl: reply(`Title: Real Article\n\nMarkdown Content:\n${words(500)}`) as any,
    })
    expect(a.title).toBe('Real Article')
    expect(a.wordCount).toBe(500)
  })

  it('reports a fetch failure instead of returning something empty', async () => {
    await expect(fetchArticle('https://e.com/a', { fetchImpl: reply('nope', 502) as any }))
      .rejects.toThrow(/502/)
    await expect(fetchArticle('https://e.com/a', {
      fetchImpl: vi.fn().mockRejectedValue(new Error('timeout')) as any,
    })).rejects.toThrow(/could not fetch/)
  })
})
