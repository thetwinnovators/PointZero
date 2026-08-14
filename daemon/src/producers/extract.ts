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
  text: string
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

/** English enough to be worth keeping. The threshold is deliberately low:
 *  a genuine English article quoting a Chinese product name stays, a page
 *  written in Chinese does not. */
export function isEnglish(text: string, threshold = 0.12): boolean {
  return nonLatinRatio(text) < threshold
}

export function wordCount(text: string): number {
  return (String(text ?? '').trim().match(/\S+/g) ?? []).length
}

/** Jina prefixes its output with a small header block. Strip it so the stored
 *  document starts at the prose rather than at metadata. */
export function parseJina(raw: string): { title: string; text: string } {
  const s = String(raw ?? '')
  const title = s.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? ''
  const marker = s.indexOf('Markdown Content:')
  const body = marker >= 0 ? s.slice(marker + 'Markdown Content:'.length) : s
  return { title, text: body.trim() }
}

export interface FetchDeps {
  fetchImpl?: typeof fetch
  baseUrl?: string
  timeoutMs?: number
}

/**
 * Fetch a URL as readable text. Throws with a stated reason rather than
 * returning something thin — the caller must be able to tell "could not read
 * this" from "read it and it was short".
 */
export async function fetchArticle(url: string, deps: FetchDeps = {}): Promise<Article> {
  const f = deps.fetchImpl ?? fetch
  const base = (deps.baseUrl ?? 'https://r.jina.ai').replace(/\/+$/, '')
  const timeoutMs = deps.timeoutMs ?? 30_000

  let res: Response
  try {
    res = await f(`${base}/${url}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'text/plain', 'x-no-cache': 'false' },
    })
  } catch (e: any) {
    throw new Error(`could not fetch: ${e?.message ?? e}`)
  }
  if (!res.ok) throw new Error(`reader returned ${res.status}`)

  const raw = (await res.text()).slice(0, MAX_ARTICLE_CHARS)
  const { title, text } = parseJina(raw)
  return { url, title, text, wordCount: wordCount(text) }
}

/** The full quality decision for one candidate, in one place so the reasons
 *  can be reported rather than silently applied. */
export function judgeArticle(a: Article): { keep: boolean; reason?: string } {
  if (a.wordCount < MIN_ARTICLE_WORDS) {
    return { keep: false, reason: `only ${a.wordCount} words — a stub or a link list` }
  }
  if (!isEnglish(a.text)) {
    return { keep: false, reason: `not written in English (${Math.round(nonLatinRatio(a.text) * 100)}% non-Latin)` }
  }
  return { keep: true }
}
