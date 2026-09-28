// Jina AI Search — free general-web search API. Returns title + url + description
// from across the web. A refusal is reported to the signal stream before the
// empty array is returned, so "no results" and "we were turned away" are
// distinguishable from outside this file.
import { reserve, noteResponse, noteRefusal } from './politeness.js'
import { jinaAuthHeaders, hasJinaKey } from './searchConfig.js'
import { signalResponse } from '../telemetry/signals.js'

const JINA_BASE = 'https://s.jina.ai'
const SOURCE = 'jina'

export async function searchWeb(query, limit = 10, signal) {
  if (!query || !query.trim()) return []
  // Jina answers 401 with "blocked from performing anonymous queries due to bad
  // network reputation" once it has decided against a network. Continuing to
  // ask after that is what earned the decision; this is where we stop.
  //
  // The slot is held for the whole request rather than only while waiting, so
  // three of these in flight is genuinely three and not three starts.
  const release = await reserve(SOURCE)
  if (!release) return []
  try {
    const url = `${JINA_BASE}/${encodeURIComponent(query.trim())}`
    const res = await fetch(url, {
      signal,
      headers: {
        'Accept': 'application/json',
        'X-Respond-With': 'no-content',  // skip full-page extraction, faster
        // Present only when a key has been set. Jina's Search endpoint is
        // documented as unavailable anonymously, so without one this call is
        // expected to fail and the bench above will stop it being retried.
        ...jinaAuthHeaders(),
      },
    })
    noteResponse(SOURCE, res)
    // This is where "blocked from performing anonymous queries due to bad
    // network reputation" arrived and was thrown away. The empty array below is
    // all a caller ever saw of it.
    signalResponse(SOURCE, res, hasJinaKey() ? 'Jina' : 'Jina (no API key set)')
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
      source: 'search:jina',
      title: 'Jina answered with something that is not JSON',
      detail: `HTTP 200, ${text.length} bytes, starting "${text.slice(0, 60).replace(/\s+/g, ' ')}" `
        + '— usually a challenge page or a block notice.',
    })
    return []
  }
    const results = json.data || json.results || []
    return results.slice(0, limit).map(toItem).filter(Boolean)
  } catch (e) {
    // An abort is the caller changing its mind, not the source refusing.
    if (e?.name !== 'AbortError') noteRefusal(SOURCE, 'the request could not be completed')
    return []
  } finally {
    release()
  }
}

function toItem(d) {
  if (!d.url) return null
  let host = ''
  try { host = new URL(d.url).hostname.replace(/^www\./, '') } catch { return null }
  // Stable id from url so repeats dedupe
  const idHash = host + ':' + (d.title || '').slice(0, 32).replace(/\s+/g, '_')
  return {
    id: `web_${idHash}`,
    type: 'article',
    title: d.title || d.url,
    url: d.url,
    source: `Web · ${host}`,
    creatorId: null,
    publishedAt: null,
    summary: ((d.description || d.content || '').slice(0, 280)).trim() || null,
    keyPoints: [],
    topicIds: [],
    toolIds: [],
    conceptIds: [],
    tagIds: [],
  }
}
