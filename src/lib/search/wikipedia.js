import { signal } from '../telemetry/signals.js'
// Wikipedia full-text search via the public MediaWiki API.
// CORS is allowed via origin=*. Always reliable, free, no key.
// Use as a stable fallback / supplement to general-web sources.
const WIKI_BASE = 'https://en.wikipedia.org/w/api.php'

export async function searchWikipedia(query, limit = 6, signal) {
  if (!query || !query.trim()) return []
  const params = new URLSearchParams({
    action: 'query',
    list: 'search',
    srsearch: query.trim(),
    srlimit: String(limit),
    format: 'json',
    origin: '*',
  })
  let res
  try {
    res = await fetch(`${WIKI_BASE}?${params}`, { signal })
  } catch { return [] }
  if (!res.ok) return []
  const text = await res.text()
  let json
  try { json = JSON.parse(text) } catch {
    // ── A 200 that is not JSON ────────────────────────────────────────────
    //
    // Almost always a challenge page or a block notice served with a success
    // status: the request went through, the body is HTML, and the caller sees
    // an empty list indistinguishable from a subject nobody has written about.
    // That confusion is what took a whole session to unpick on the SearXNG
    // lane, so this one says which it is.
    signal({
      level: 'refused',
      source: 'search:wikipedia',
      title: 'Wikipedia answered with something that is not JSON',
      detail: `HTTP 200, ${text.length} bytes, starting "${text.slice(0, 60).replace(/\s+/g, ' ')}" `
        + '— usually a challenge page or a block notice.',
    })
    return []
  }
  const results = json?.query?.search || []
  return results.map(toItem)
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]*>/g, '')
}

function toItem(s) {
  const slug = (s.title || '').replace(/\s+/g, '_')
  const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(slug)}`
  return {
    id: `wiki_${s.pageid}`,
    type: 'article',
    title: s.title || '(untitled)',
    url,
    source: 'Wikipedia',
    creatorId: null,
    publishedAt: s.timestamp ? s.timestamp.slice(0, 10) : null,
    summary: stripHtml(s.snippet) || null,
    keyPoints: [],
    topicIds: [],
    toolIds: [],
    conceptIds: [],
    tagIds: [],
  }
}
