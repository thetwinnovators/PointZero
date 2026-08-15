// The bar these tests defend was set by what the first version actually saved:
// "程式柴 Luka (@codingluka) • Threads, Say more" — a social profile, in
// Chinese, with no body. Three separate failures, so three separate gates.

import { describe, it, expect, vi } from 'vitest'
import {
  MIN_ARTICLE_WORDS, MIN_ENGLISH_RATIO, MIN_RELEVANCE, englishWordRatio, fetchArticle, hostOf, htmlToMarkdown, htmlToText, isAllowedSource, isEnglish, queryTerms, relevanceScore,
  judgeArticle, nonLatinRatio, parseJina, titleFromHtml, wordCount,
} from '../extract.js'

const words = (n: number, w = 'engineering') => Array(n).fill(w).join(' ')

/** Realistic English of a given length. Repeated filler words carry no
 *  function words at all, so they read as "not English" to the language gate —
 *  correctly, but it makes them useless for testing anything else. */
const prose = (n: number) => {
  const sentence = 'The system reads the page and stores it so that you can find it later with the rest of your notes'
  const src = sentence.split(' ')
  return Array.from({ length: n }, (_, i) => src[i % src.length]).join(' ')
}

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
    expect(isEnglish(`${prose(200)} the product is called 程式柴 and ships weekly`)).toBe(true)
  })

  it('rejects a page actually written in another language', () => {
    expect(isEnglish('天生我柴必有用 經營程式柴 Youtube 頻道 最近在玩 Vibe Coding')).toBe(false)
    expect(isEnglish('Программная инженерия и наблюдаемость систем')).toBe(false)
  })

  // A Portuguese weather forecast reached the library because a script check
  // cannot see it — Portuguese, Spanish, French and German are all Latin.
  it('rejects Latin-script languages that a script check waves through', () => {
    const portuguese = `Clima e Previsão do Tempo para 15 Dias em Serra Negra São Paulo.
      A previsão do tempo para os próximos dias mostra chuva e temperaturas amenas
      durante toda a semana na região, com ventos fracos e umidade elevada em quase
      todos os períodos do dia conforme os modelos meteorológicos mais recentes.`
    expect(nonLatinRatio(portuguese)).toBeLessThan(0.12)   // a script check passes it
    expect(isEnglish(portuguese)).toBe(false)              // this does not

    const spanish = `Cómo crear una aplicación de inteligencia artificial desde cero
      con herramientas modernas para desarrolladores que buscan mejorar su
      productividad diaria en proyectos de software complejos y distribuidos.`
    expect(isEnglish(spanish)).toBe(false)
  })

  it('keeps ordinary English prose', () => {
    const english = `Claude Code is an AI coding assistant that runs in your terminal.
      It understands the whole of your codebase and can make changes across many
      files at once, which is what separates it from tools that only complete a
      line at a time. This guide walks through how to install and configure it.`
    expect(isEnglish(english)).toBe(true)
    expect(englishWordRatio(english)).toBeGreaterThan(MIN_ENGLISH_RATIO)
  })

  it('does not judge a fragment too short to measure', () => {
    expect(englishWordRatio('three short words')).toBe(0)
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
  const article = (text: string) => ({ url: 'https://e.com/a', title: 'T', text, markdown: text, wordCount: wordCount(text) })

  it('keeps a long English article', () => {
    expect(judgeArticle(article(prose(MIN_ARTICLE_WORDS + 10))).keep).toBe(true)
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

// The search engine matches single words out of a long query, so "reducing
// maximum drawdown in intraday trading" returned a chemistry article about
// reducing agents, and "existing products and market size" returned an English
// grammar lesson about the word "existing". A blocklist cannot catch that —
// the result has to be about what was asked.
describe('relevance', () => {
  it('drops words too common to identify a subject', () => {
    expect(queryTerms('how to improve the existing breakout strategy')).toEqual(['breakout', 'strategy'])
  })

  it('scores a page that is genuinely about the query', () => {
    const q = 'failed breakout fade strategy in range mean reversion conditions'
    const a = {
      title: 'Trading the failed breakout fade',
      text: 'This strategy works in range conditions where mean reversion dominates. The fade sets up after a breakout fails.',
    }
    expect(relevanceScore(q, a)).toBeGreaterThan(MIN_RELEVANCE)
  })

  it('rejects the grammar lesson and the chemistry article', () => {
    const grammar = {
      title: 'Exisiting or Existing — Which is Correct?',
      text: 'Many learners confuse these two spellings when writing. The correct form is existing.',
    }
    expect(relevanceScore('existing products and market size for a reinsurance tool', grammar))
      .toBeLessThan(MIN_RELEVANCE)

    const chemistry = {
      title: 'Reducing agent - Wikipedia',
      text: 'A reducing agent is an element or compound that loses an electron in a redox chemical reaction.',
    }
    expect(relevanceScore('reducing maximum drawdown in intraday breakout trading', chemistry))
      .toBeLessThan(MIN_RELEVANCE)
  })

  it('weights the title above a passing mention in the body', () => {
    const inTitle = { title: 'Drawdown control for breakout traders', text: 'x' }
    const inBody = { title: 'Unrelated', text: 'a single mention of drawdown and breakout somewhere' }
    expect(relevanceScore('drawdown breakout', inTitle)).toBeGreaterThan(relevanceScore('drawdown breakout', inBody))
  })

  it('judges relevance before length or language, and says which failed', () => {
    const off = { url: 'https://e.com/a', title: 'Reducing agent', text: prose(400), markdown: '', wordCount: 400 }
    const v = judgeArticle(off, 'intraday breakout drawdown control')
    expect(v.keep).toBe(false)
    expect(v.reason).toMatch(/a different subject/)
  })

  // One common word is not a subject match. "Jacksonville Building Company"
  // scored a hit against "building a durable moat" and survived.
  it('will not let a single generic word carry the match', () => {
    expect(queryTerms('building a durable moat for a small software product'))
      .toEqual(['durable', 'moat', 'software', 'product'])

    const jacksonville = {
      url: 'https://e.com/a', title: 'Jacksonville, Florida | Gilbane Building Company',
      text: prose(400) + ' commercial construction and product delivery for the region',
      markdown: '', wordCount: 420,
    }
    expect(judgeArticle(jacksonville, 'building a durable moat for a small software product').keep).toBe(false)
  })

  it('requires the subject to reach the title, not just the body', () => {
    const bodyOnly = {
      url: 'https://e.com/a', title: 'An unrelated headline',
      text: `${prose(300)} moat durable software product`,
      markdown: '', wordCount: 320,
    }
    expect(judgeArticle(bodyOnly, 'building a durable moat for a small software product').keep).toBe(false)

    const titled = { ...bodyOnly, title: 'How to build a durable software moat' }
    expect(judgeArticle(titled, 'building a durable moat for a small software product').keep).toBe(true)
  })

  it('keeps judging length and language when no query is given', () => {
    expect(judgeArticle({ url: 'u', title: 't', text: prose(400), markdown: '', wordCount: 400 }).keep).toBe(true)
  })
})

describe('htmlToText', () => {
  it('drops scripts, styles and navigation furniture', () => {
    const out = htmlToText(`
      <html><head><title>T</title><style>.a{color:red}</style></head>
      <body><nav>Home About Pricing</nav><script>track()</script>
      <p>The actual sentence.</p><footer>© 2026</footer></body></html>`)
    expect(out).toContain('The actual sentence.')
    expect(out).not.toMatch(/track\(\)|color:red|Home About|© 2026/)
  })

  it('prefers the article container when it holds the substance', () => {
    const body = words(400)
    const out = htmlToText(`<body><div>sidebar</div><article><p>${body}</p></article></body>`)
    expect(out).toContain('engineering')
    expect(out).not.toContain('sidebar')
  })

  it('keeps the whole body when the article tag is a stub', () => {
    const out = htmlToText(`<body><article>tiny</article><p>${words(300)}</p></body>`)
    expect(wordCount(out)).toBeGreaterThan(200)
  })

  it('turns block ends into paragraph breaks rather than welding words', () => {
    expect(htmlToText('<p>One</p><p>Two</p>')).toBe('One\n\nTwo')
    expect(htmlToText('<li>A</li><li>B</li>')).toContain('• A')
  })

  it('decodes entities so text reads as written', () => {
    expect(htmlToText('<p>Tom &amp; Jerry &mdash; &quot;hi&quot; &#65;</p>')).toBe('Tom & Jerry — "hi" A')
  })
})

describe('titleFromHtml', () => {
  it('prefers the open-graph title', () => {
    expect(titleFromHtml('<meta property="og:title" content="Real Title"><title>Site — Real Title</title>'))
      .toBe('Real Title')
  })
  it('falls back to the title tag', () => {
    expect(titleFromHtml('<title>Just This &amp; That</title>')).toBe('Just This & That')
  })
})

describe('fetchArticle', () => {
  const reply = (text: string, status = 200, type = 'text/html') => vi.fn().mockResolvedValue({
    ok: status < 400, status, text: async () => text,
    headers: { get: () => type },
  } as any)

  it('fetches the page directly and extracts the body', async () => {
    const a = await fetchArticle('https://e.com/a', {
      fetchImpl: reply(`<html><head><title>Real Article</title></head><body><p>${prose(500)}</p></body></html>`) as any,
    })
    expect(a.title).toBe('Real Article')
    expect(a.wordCount).toBe(500)
  })

  it('refuses a PDF or image rather than extracting binary noise', async () => {
    await expect(fetchArticle('https://e.com/a.pdf', {
      fetchImpl: reply('%PDF-1.7 binary', 200, 'application/pdf') as any,
    })).rejects.toThrow(/not a readable page/)
  })

  it('reports a fetch failure instead of returning something empty', async () => {
    await expect(fetchArticle('https://e.com/a', { fetchImpl: reply('nope', 502) as any }))
      .rejects.toThrow(/502/)
    await expect(fetchArticle('https://e.com/a', {
      fetchImpl: vi.fn().mockRejectedValue(new Error('timeout')) as any,
    })).rejects.toThrow(/could not fetch/)
  })

  // Anonymous Jina is refused from this network, so the key path stays opt-in.
  it('uses Jina only when a key is supplied', async () => {
    const direct = reply('<body><p>direct</p></body>')
    await fetchArticle('https://e.com/a', { fetchImpl: direct as any })
    expect(String(direct.mock.calls[0]![0])).toBe('https://e.com/a')

    const viaJina = reply('Title: J\n\nMarkdown Content:\nfrom jina')
    await fetchArticle('https://e.com/a', { fetchImpl: viaJina as any, jinaKey: 'k' })
    expect(String(viaJina.mock.calls[0]![0])).toContain('r.jina.ai')
  })
})
