// src/lib/chat/webSearch.js
//
// The chat's way out to the open web.
//
// Asked to "search the web for product design ideas", Ask Flow.AI answered out
// of the document library, found nothing relevant, and closed by recommending
// the user search the web — which was the request. It had no web path at all,
// so every such question was quietly redirected to local notes.
//
// This is that path. It returns a context block the model can answer from, and
// — just as importantly — it distinguishes "the search failed" from "the web
// had nothing", because those call for different responses and the first must
// never be reported as the second.

import { searchSearxng } from '../search/searxng.js'

/** Hosts whose pages are profiles, listings or definitions rather than
 *  substance. Same judgement the research producer applies server-side. */
const LOW_VALUE_HOSTS = [
  'threads.com', 'threads.net', 'x.com', 'twitter.com', 'facebook.com',
  'instagram.com', 'tiktok.com', 'pinterest.com', 'linkedin.com',
  'wiktionary.org', 'wordreference.com', 'dictionary.com', 'thesaurus.com',
  'merriam-webster.com', 'vocabulary.com', 'thefreedictionary.com',
]

export const MAX_WEB_RESULTS = 6
/** A result with no summary text is a bare link — nothing to reason from. */
const MIN_SNIPPET = 40

/** The adapter normalises to the app's content-item shape, where the snippet
 *  is `summary`, not `content`. Reading the wrong field made every result look
 *  empty, and the chat reported "every result was a profile, listing or
 *  definition page" over ten perfectly good articles. */
export const snippetOf = (r) => String(r?.summary ?? r?.content ?? '').trim()

const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' }
}

export function isUsefulResult(r) {
  const url = String(r?.url ?? '')
  const host = hostOf(url)
  if (!host) return false
  if (LOW_VALUE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return false
  if (snippetOf(r).length < MIN_SNIPPET) return false
  return true
}

/**
 * Search the web and build a block the model can answer from.
 *
 * @returns {Promise<{ ok: boolean, reason?: string, results: Array, contextText: string }>}
 *   `ok:false` means the search itself did not work — the caller must say so
 *   rather than answering from documents and implying the web was consulted.
 */
export async function fetchWebContext(query, signal) {
  const q = String(query ?? '').trim()
  if (!q) return { ok: false, reason: 'no query', results: [], contextText: '' }

  let raw
  try {
    raw = await searchSearxng(q, 15, signal)
  } catch (err) {
    return { ok: false, reason: `search failed: ${err?.message ?? err}`, results: [], contextText: '' }
  }

  // The adapter never throws — it returns [] for a dead instance, a 429 and a
  // genuinely empty result set alike. Treating all three as "nothing found"
  // is how a broken search gets reported as a quiet web, so an empty list is
  // reported as unusable rather than as an answer.
  if (!raw?.length) {
    return {
      ok: false,
      reason: 'the search returned nothing — the instance may be unreachable or its engines rate-limited',
      results: [], contextText: '',
    }
  }

  const results = raw.filter(isUsefulResult).slice(0, MAX_WEB_RESULTS)
  if (!results.length) {
    return { ok: false, reason: 'every result was a profile, listing or definition page', results: [], contextText: '' }
  }

  const contextText = [
    `[WEB SEARCH RESULTS for "${q}"]`,
    'Answer from these. Cite the source number you used, like [1]. If they do not',
    'answer the question, say so plainly rather than filling the gap from memory.',
    '',
    ...results.map((r, i) =>
      `[${i + 1}] ${String(r.title ?? '').trim()}\n${String(r.url ?? '')}\n${String(r.content ?? '').replace(/\s+/g, ' ').slice(0, 500)}`),
  ].join('\n')

  return { ok: true, results, contextText }
}

/** What to tell the user when the web could not be reached. Honest and
 *  actionable — never a silent fall back to local documents. */
export function webFailureMessage(reason) {
  return `I could not search the web just now — ${reason}. `
    + 'I have not answered from your documents instead, because you asked for the web '
    + 'and those are different things. The local SearXNG instance is at 127.0.0.1:8888; '
    + 'if it is down, starting it will fix this.'
}
