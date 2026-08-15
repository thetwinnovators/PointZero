// daemon/src/producers/extract.ts
//
// Turning a search hit into an actual research document.
//
// The first version of the research job saved SearXNG's own snippet — a title
// and roughly two hundred characters. That is a bookmark, not a document, and
// it produced entries like "程式柴 Luka (@codingluka) • Threads, Say more" with
// no body at all. Three things were wrong: no article was ever fetched, no
// language was checked, and no source was judged.
//
// This module fixes the first and third; the caller enforces the rest. Jina
// Reader does the fetching and boilerplate stripping, which is the same
// approach the app's own reader mode already uses.

/** Hosts whose pages are profiles, feeds or link indexes. They extract into
 *  navigation chrome and follower counts, never into research. Matched on the
 *  registrable host so subdomains are covered. */
export const BLOCKED_HOSTS = [
  'threads.com', 'threads.net', 'x.com', 'twitter.com', 'facebook.com',
  'instagram.com', 'tiktok.com', 'pinterest.com', 'linkedin.com',
  'quora.com', 'reddit.com', 'youtube.com', 'youtu.be',
  'medium.com/tag', 'news.ycombinator.com',

  // Dictionaries and word-reference sites. A query like "profitable small
  // software businesses" makes search engines match the single word
  // "profitable", and back came "profitable — Wiktionary" and "existing —
  // WordReference". A definition is never the research being asked for.
  'wiktionary.org', 'wordreference.com', 'dictionary.com', 'thesaurus.com',
  'merriam-webster.com', 'collinsdictionary.com', 'vocabulary.com',
  'thefreedictionary.com', 'urbandictionary.com', 'dictionary.cambridge.org',
  'ldoceonline.com', 'lexico.com', 'wordnik.com', 'yourdictionary.com',
  'translate.google.com', 'deepl.com',

  // Stores, aggregators and job boards: listings by construction.
  'amazon.com', 'ebay.com', 'etsy.com', 'indeed.com', 'glassdoor.com',
  'producthunt.com', 'crunchbase.com', 'g2.com', 'capterra.com',
]

/** Paths that are listings rather than articles, on otherwise fine hosts. */
export const BLOCKED_PATH_HINTS = [
  '/search', '/tag/', '/tags/', '/category/', '/categories/',
  '/login', '/signup', '/pricing', '/careers', '/jobs',
]

/** Below this an "article" is a stub, a paywall teaser or a link list. */
export const MIN_ARTICLE_WORDS = 300
/** Above this, truncate rather than store an entire book in one row. */
export const MAX_ARTICLE_CHARS = 60_000

export interface Article {
  url: string
  title: string
  /** Plain text — what search, retrieval and the language check read. */
  text: string
  /** The same body as Markdown: headings, links, lists and code preserved.
   *  The document view renders this when present and exports it as .md. */
  markdown: string
  wordCount: number
}

export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}

/** Reject before spending a fetch on it. */
export function isAllowedSource(url: string): { ok: boolean; reason?: string } {
  const host = hostOf(url)
  if (!host) return { ok: false, reason: 'unparseable url' }
  const full = String(url).toLowerCase()

  for (const blocked of BLOCKED_HOSTS) {
    if (blocked.includes('/')) { if (full.includes(blocked)) return { ok: false, reason: `${blocked} is a feed or index` } }
    else if (host === blocked || host.endsWith(`.${blocked}`)) return { ok: false, reason: `${host} is a profile or feed, not a publication` }
  }
  try {
    const path = new URL(url).pathname.toLowerCase()
    for (const hint of BLOCKED_PATH_HINTS) {
      if (path.includes(hint)) return { ok: false, reason: `${hint} pages are listings, not articles` }
    }
    // A bare host with no path is a home page — an index of other things.
    if (path === '/' || path === '') return { ok: false, reason: 'home page, not an article' }
  } catch { /* handled by hostOf above */ }

  return { ok: true }
}

/** Share of letters belonging to non-Latin scripts. Cheap, dependency-free,
 *  and decisive for the case that matters: a page written in Chinese,
 *  Japanese, Korean, Cyrillic, Arabic or Thai. */
export function nonLatinRatio(text: string): number {
  const s = String(text ?? '')
  if (!s) return 0
  const nonLatin = (s.match(/[぀-ヿ㐀-䶿一-鿿가-힯Ѐ-ӿ؀-ۿ฀-๿]/g) ?? []).length
  const latin = (s.match(/[A-Za-z]/g) ?? []).length
  const total = nonLatin + latin
  return total === 0 ? 0 : nonLatin / total
}

/** Function words that carry English sentences. Chosen for low collision with
 *  other Latin-script languages: "the", "of", "and", "to", "that", "with" are
 *  everywhere in English prose and almost absent from Portuguese, Spanish,
 *  French, German or Italian. Content words would not work — those are shared
 *  across languages through loanwords and proper nouns. */
const ENGLISH_FUNCTION_WORDS = new Set([
  'the', 'and', 'of', 'to', 'that', 'with', 'this', 'from', 'which', 'would',
  'there', 'their', 'what', 'when', 'have', 'has', 'had', 'been', 'were', 'they',
  'about', 'into', 'than', 'them', 'these', 'through', 'where', 'while',
  'because', 'should', 'could', 'you', 'your', 'it', 'its', 'is', 'are', 'was',
  'be', 'for', 'on', 'as', 'by', 'at', 'or', 'an', 'not', 'but', 'we', 'can',
  'will', 'all', 'more', 'if', 'how', 'each', 'other', 'some', 'any', 'also',
])

/** Share of words that are English function words. English prose runs high on
 *  these — typically a third of all tokens. */
export function englishWordRatio(text: string): number {
  const words = String(text ?? '').toLowerCase().match(/[a-z']+/g) ?? []
  if (words.length < 20) return 0
  const hits = words.filter((w) => ENGLISH_FUNCTION_WORDS.has(w)).length
  return hits / words.length
}

/** Below this, the page is written in something else. A Portuguese weather
 *  forecast scores near zero here while sailing through a script check,
 *  which is exactly how one got into the library. */
export const MIN_ENGLISH_RATIO = 0.10

/**
 * English enough to be worth keeping. Two independent checks, because each
 * misses what the other catches: the script check rejects Chinese, Japanese,
 * Korean, Cyrillic, Arabic and Thai; the function-word check rejects
 * Portuguese, Spanish, French, German and Italian, which are all Latin script.
 *
 * Both are deliberately loose — an English article quoting a Chinese product
 * name or a Spanish place name stays.
 */
export function isEnglish(text: string, threshold = 0.12): boolean {
  if (nonLatinRatio(text) >= threshold) return false
  return englishWordRatio(text) >= MIN_ENGLISH_RATIO
}

export function wordCount(text: string): number {
  return (String(text ?? '').trim().match(/\S+/g) ?? []).length
}

/** Jina prefixes its output with a small header block. Strip it so the stored
 *  document starts at the prose rather than at metadata. Kept because Jina is
 *  still used when a key is configured. */
export function parseJina(raw: string): { title: string; text: string } {
  const s = String(raw ?? '')
  const title = s.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const marker = s.indexOf('Markdown Content:')
  const body = marker >= 0 ? s.slice(marker + 'Markdown Content:'.length) : s
  return { title, text: body.trim() }
}

// ── Local reader mode ────────────────────────────────────────────────────────
//
// Anonymous Jina Reader is refused from this network ("blocked from performing
// anonymous queries due to bad network reputation"), and the app's own promise
// is local-first with no cloud required. So the default path fetches the page
// and extracts it here. No DOM library is needed for the job at hand: find the
// article container, drop the furniture, keep the prose.

const DROP_ELEMENTS = ['script', 'style', 'noscript', 'svg', 'head', 'nav', 'header', 'footer', 'aside', 'form', 'iframe', 'template']

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
  ldquo: '“', rdquo: '”', middot: '·', bull: '•',
}

export function decodeEntities(s: string): string {
  return String(s ?? '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[String(name).toLowerCase()] ?? m)
}

export function titleFromHtml(html: string): string {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1]
  const t = og ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  return decodeEntities(t).replace(/\s+/g, ' ').trim()
}

/**
 * HTML to readable text. Prefers <article> or <main> when one holds most of
 * the page, because that is where publishers put the piece; falls back to the
 * whole body with the furniture removed.
 */
export function htmlToText(html: string): string {
  let s = String(html ?? '')

  s = s.replace(/<!--[\s\S]*?-->/g, '')
  for (const tag of DROP_ELEMENTS) {
    s = s.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ')
    s = s.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), ' ')
  }

  // Prefer the article container when it carries the substance. A tiny
  // <article> on an index page should not win over the real body.
  const container = s.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]
    ?? s.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
  if (container && container.length > s.length * 0.25) s = container

  s = s
    .replace(/<(br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|li|tr|h[1-6]|blockquote|pre)\s*>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, ' ')

  return decodeEntities(s)
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * HTML to Markdown. Structure is what makes a saved article re-readable — flat
 * text loses the headings that say what a section is about, the links that say
 * where a claim came from, and the code that is often the whole point.
 *
 * Inline elements are converted before tags are stripped, so their text
 * survives instead of being swallowed along with the tag.
 */
export function htmlToMarkdown(html: string): string {
  let s = String(html ?? '').replace(/<!--[\s\S]*?-->/g, '')
  for (const tag of DROP_ELEMENTS) {
    s = s.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ')
    s = s.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi'), ' ')
  }
  const container = s.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]
    ?? s.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
  if (container && container.length > s.length * 0.25) s = container

  const inner = (body: unknown) => String(body ?? '').replace(/<[^>]+>/g, '').trim()

  // Code first — its contents must not be read as markup.
  s = s
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, b) => {
      const t = decodeEntities(inner(b))
      return t ? `\n\n\`\`\`\n${t}\n\`\`\`\n\n` : ''
    })
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_, b) => {
      const t = decodeEntities(inner(b))
      return t ? `\`${t}\`` : ''
    })

  for (let level = 6; level >= 1; level--) {
    s = s.replace(
      new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)<\\/h${level}>`, 'gi'),
      (_, b) => { const t = inner(b); return t ? `\n\n${'#'.repeat(level)} ${t}\n\n` : '' },
    )
  }

  s = s
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, b) => { const t = inner(b); return t ? `**${t}**` : '' })
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_, __, b) => { const t = inner(b); return t ? `*${t}*` : '' })
    // Links carry the citation, which is most of why a research document is
    // worth keeping. In-page anchors and mailto are not citations.
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, b) => {
      const t = inner(b)
      if (!t) return ''
      const h = String(href).trim()
      return /^(#|javascript:|mailto:)/i.test(h) ? t : `[${t}](${h})`
    })
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_, b) => {
      const t = inner(b)
      return t ? `\n\n> ${t.replace(/\n+/g, '\n> ')}\n\n` : ''
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, b) => { const t = inner(b); return t ? `\n- ${t}` : '' })
    .replace(/<(br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|tr|table|ul|ol)\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')

  return decodeEntities(s)
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export interface FetchDeps {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  /** Set to route through Jina Reader instead of fetching directly. Anonymous
   *  use is refused from many networks, so this is opt-in via JINA_API_KEY. */
  jinaKey?: string
}

/** Sent so publishers return the article rather than a bot challenge. */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 FlowAgent/1.0'

/**
 * Fetch a URL as readable text. Throws with a stated reason rather than
 * returning something thin — the caller must be able to tell "could not read
 * this" from "read it and it was short".
 */
export async function fetchArticle(url: string, deps: FetchDeps = {}): Promise<Article> {
  const f = deps.fetchImpl ?? fetch
  const timeoutMs = deps.timeoutMs ?? 30_000

  if (deps.jinaKey) {
    const res = await f(`https://r.jina.ai/${url}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'text/plain', authorization: `Bearer ${deps.jinaKey}` },
    }).catch((e: any) => { throw new Error(`could not fetch: ${e?.message ?? e}`) })
    if (!res.ok) throw new Error(`reader returned ${res.status}`)
    // Jina already returns Markdown, so it serves as both forms.
    const { title, text } = parseJina((await res.text()).slice(0, MAX_ARTICLE_CHARS))
    return { url, title, text, markdown: text, wordCount: wordCount(text) }
  }

  let res: Response
  try {
    res = await f(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': UA, 'accept-language': 'en' },
    })
  } catch (e: any) {
    throw new Error(`could not fetch: ${e?.message ?? e}`)
  }
  if (!res.ok) throw new Error(`site returned ${res.status}`)

  // A PDF or image would otherwise be "extracted" into binary noise that
  // passes a word count.
  const type = res.headers?.get?.('content-type') ?? ''
  if (type && !/text\/html|application\/xhtml|text\/plain/i.test(type)) {
    throw new Error(`not a readable page (${type.split(';')[0]})`)
  }

  const html = (await res.text()).slice(0, MAX_ARTICLE_CHARS * 4)
  const text = htmlToText(html).slice(0, MAX_ARTICLE_CHARS)
  const markdown = htmlToMarkdown(html).slice(0, MAX_ARTICLE_CHARS)
  return { url, title: titleFromHtml(html), text, markdown, wordCount: wordCount(text) }
}

/** Words too common to identify a subject. Dropped before relevance scoring so
 *  a match on "and" cannot stand in for a match on "breakout". */
const QUERY_STOPWORDS = new Set([
  'the', 'and', 'of', 'to', 'for', 'in', 'on', 'a', 'an', 'is', 'are', 'with',
  'how', 'what', 'why', 'that', 'this', 'from', 'by', 'at', 'or', 'as', 'it',
  'be', 'can', 'do', 'does', 'improving', 'improve', 'reducing', 'reduce',
  'existing', 'new', 'best', 'good', 'small', 'big', 'more', 'most', 'other',
  'using', 'use', 'make', 'making', 'get', 'getting', 'people', 'year', 'this',
  // Generic gerunds and nouns. Left in, they let an unrelated page match on a
  // single common word: "Jacksonville Building Company" scored a hit against
  // "building a durable moat", and "People (magazine)" against "how people
  // are monetising design tools".
  'building', 'build', 'creating', 'create', 'starting', 'start', 'started',
  'finding', 'find', 'working', 'work', 'running', 'run', 'growing', 'grow',
  'company', 'companies', 'guide', 'list', 'about', 'top', 'ways', 'way',
  'tools', 'tool', 'services', 'service', 'things', 'stuff', 'one', 'two',
])

/** The words that actually identify what was asked for. */
export function queryTerms(query: string): string[] {
  return [...new Set(
    String(query ?? '').toLowerCase().match(/[a-z][a-z'-]{2,}/g) ?? [],
  )].filter((w) => !QUERY_STOPWORDS.has(w))
}

/** Share of the query's distinctive terms that appear in the article. The
 *  title counts double: a page whose title carries the subject is about it,
 *  whereas a passing mention in the body may be an aside. */
export function relevanceScore(query: string, a: Pick<Article, 'title' | 'text'>): number {
  const terms = queryTerms(query)
  if (!terms.length) return 1
  const title = String(a.title ?? '').toLowerCase()
  const body = String(a.text ?? '').toLowerCase().slice(0, 20_000)
  let score = 0
  for (const t of terms) {
    if (title.includes(t)) score += 1
    else if (body.includes(t)) score += 0.5
  }
  return score / terms.length
}

/** Below this the page is about something else. A grammar lesson matched on
 *  the single word "existing", and a chemistry article on "reducing" — both
 *  from queries where those were incidental words. */
export const MIN_RELEVANCE = 0.34

/** The full quality decision for one candidate, in one place so the reasons
 *  can be reported rather than silently applied. `query` is optional so the
 *  length and language checks stay usable on their own. */
export function judgeArticle(a: Article, query?: string): { keep: boolean; reason?: string } {
  if (query) {
    const terms = queryTerms(query)
    const title = String(a.title ?? '').toLowerCase()
    const inTitle = terms.filter((t) => title.includes(t)).length
    const rel = relevanceScore(query, a)
    // Two independent conditions. The score alone let a page through on one
    // common word out of five; requiring the subject to reach the title as
    // well is what separates an article about the thing from an article that
    // merely contains the word.
    if (rel < MIN_RELEVANCE || (terms.length > 1 && inTitle === 0 && rel < 0.6)) {
      return {
        keep: false,
        reason: `only ${Math.round(rel * 100)}% of "${query.slice(0, 40)}…" appears in it — a different subject`,
      }
    }
  }
  return judgeQuality(a)
}

function judgeQuality(a: Article): { keep: boolean; reason?: string } {
  if (a.wordCount < MIN_ARTICLE_WORDS) {
    return { keep: false, reason: `only ${a.wordCount} words — a stub or a link list` }
  }
  if (!isEnglish(a.text)) {
    const script = Math.round(nonLatinRatio(a.text) * 100)
    return {
      keep: false,
      reason: script >= 12
        ? `not written in English (${script}% non-Latin script)`
        : `not written in English (only ${Math.round(englishWordRatio(a.text) * 100)}% English function words)`,
    }
  }
  return { keep: true }
}
