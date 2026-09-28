// SearXNG broad-web adapter. Calls a local Vite proxy (`/api/searxng`) which
// forwards to a self-hosted (or configured) SearXNG instance. The proxy hop
// sidesteps CORS; without it, every public instance rejects browser callers.
//
// Failures are surfaced via dev-only console warnings (throttled) so you can
// tell when the instance silently stops responding instead of just noticing
// strange result gaps. The adapter NEVER throws — on any failure it returns
// an empty array, leaving the rest of the search pipeline untouched.

import { SEARCH_CONFIG } from './searchConfig.js'
import { reserve, noteResponse, noteRefusal } from './politeness.js'
import { usableEngines } from './searxngHealth.js'
// Imported under other names on purpose: `signal` is already this file's
// AbortSignal parameter in both exported functions, and a shadowed import is
// a call that throws at exactly the moment something has gone wrong.
import {
  signal as report, signalResponse as reportResponse, signalEmpty as reportEmpty,
} from '../telemetry/signals.js'

/**
 * A bench per category, not per instance.
 *
 * The instance is one process but its lanes sit in front of different engines,
 * and measured here they are in opposite health: the general lane returns
 * nothing with brave "Suspended: too many requests" and duckduckgo "CAPTCHA",
 * while the videos lane returns a hundred and ten results from engines that are
 * perfectly happy.
 *
 * Sharing one key made those two fight. The general lane would bench the
 * instance, the videos lane would answer and clear the bench, and the next
 * search would hammer the suspended engines again — the benching cancelled
 * itself out and nothing was protected. Keyed by category, the dead lane stays
 * benched and the working one keeps working.
 */
const sourceFor = (category) => `searxng:${category || 'general'}`
import { extractYouTubeId } from '../manualIngest.js'

let lastErrorAt = 0
const ERROR_LOG_INTERVAL_MS = 30_000

function devWarn(message, detail) {
  if (!import.meta.env?.DEV) return
  const now = Date.now()
  if (now - lastErrorAt < ERROR_LOG_INTERVAL_MS) return
  lastErrorAt = now
  // Single grouped line keeps the console scannable.
  console.warn('[SearXNG]', message, detail ?? '')
}

// `opts.category` overrides the default `general` category — used by the
// `videos` lane in aggregate.js to query video-specific engines.
export async function searchSearxng(query, limit = 15, signal, opts = {}) {
  if (!SEARCH_CONFIG.searxngEnabled) return []
  if (!query || !query.trim()) return []
  // A benched instance is one that has been answering 429 or serving a
  // challenge page. Asking it again is what lengthens the bench on the engines
  // behind it — the upstream suspensions ("Suspended: too many requests",
  // "CAPTCHA") are earned by exactly this loop.
  const category = opts.category || SEARCH_CONFIG.searxngCategories
  const source = sourceFor(category)
  // Held for the whole request, so the topics page — four cover workers, each
  // a fetchAll of several calls — becomes a queue rather than a burst.
  const release = await reserve(source)
  if (!release) return []

  try {
    return await runSearxngQuery(query, limit, signal, category, source)
  } finally {
    release()
  }
}

/** The request itself. Split out so the slot above has exactly one release
 *  regardless of which of this function's several exits is taken. */
async function runSearxngQuery(query, limit, signal, category, source) {
  const params = new URLSearchParams({
    q: query.trim(),
    format: 'json',
    categories: category,
    language: SEARCH_CONFIG.searxngLanguage,
    safesearch: String(SEARCH_CONFIG.searxngSafeSearch),
  })
  if (SEARCH_CONFIG.searxngTimeRange) params.set('time_range', SEARCH_CONFIG.searxngTimeRange)

  // ── Do not ask an engine that refuses this client ─────────────────────────
  //
  // Some engines answer "access denied" to every request from a client like
  // this one, as policy rather than as a passing mood. Including them spends an
  // upstream request each time to be told no, and puts a line in the instance's
  // error log that makes a healthy lane read as dead.
  //
  // The panel on the System page names them, and used to tell somebody to go
  // and switch them off by hand. It should not have: this is the client's
  // decision to make and it can make it. `usableEngines` returns null whenever
  // it cannot be sure, and null means ask everybody — the behaviour that was
  // here before, which is the right thing to fall back to.
  //
  // ── `engines` REPLACES `categories`. It does not narrow it ─────────────────
  //
  // Sent together, SearXNG ignores the engine list and queries the whole
  // category. Measured against the live instance, same query, same second:
  //
  //   engines= alone                 → unresponsive: []
  //   engines= with categories=      → unresponsive: brave, duckduckgo,
  //                                    karmasearch, karmasearch videos, startpage
  //   categories= alone              → the same five
  //
  // The middle row is the trap: the parameter is accepted, the request
  // succeeds, and the engines we asked it to leave out are queried anyway. It
  // looks exactly like a filter that works, which is how the first version of
  // this shipped with the System panel claiming FlowAgent had stopped asking
  // them while it was still asking them every time.
  const engines = await usableEngines(category, signal)
  if (engines) {
    params.set('engines', engines.join(','))
    params.delete('categories')
  }

  const url = `${SEARCH_CONFIG.searxngBaseUrl}/search?${params.toString()}`

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), SEARCH_CONFIG.searxngTimeoutMs)
  const onCallerAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onCallerAbort)

  let res
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { 'Accept': 'application/json' } })
  } catch (err) {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onCallerAbort)
    if (signal?.aborted || err?.name === 'AbortError') return []
    noteRefusal(source, 'the instance could not be reached')
    report({
      level: 'error', source: `search:${source}`,
      title: 'The SearXNG instance could not be reached',
      detail: `${err?.message ?? 'network error'} · is the container running?`,
    })
    devWarn(
      'Network error reaching SearXNG. Is the instance running? Check the proxy target in vite.config.js.',
      err?.message,
    )
    return []
  }
  clearTimeout(timer)
  signal?.removeEventListener('abort', onCallerAbort)

  noteResponse(source, res)
  reportResponse(`search:${source}`, res, 'SearXNG')
  if (!res.ok) {
    devWarn(
      `SearXNG returned HTTP ${res.status}. ` +
      (res.status === 429 ? 'Rate-limited — public instances do this aggressively; consider self-hosting.' :
       res.status === 403 ? 'Forbidden — instance is blocking programmatic clients.' :
       res.status >= 500 ? 'Instance is having problems; try again or switch instance.' :
       'Unexpected status.'),
      url,
    )
    return []
  }

  const ct = res.headers.get('content-type') || ''
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    // An HTML challenge page arrives as a 200, so the status said nothing. It
    // is still the instance declining to answer.
    noteRefusal(source, 'it returned a challenge page instead of results')
    report({
      level: 'refused', source: `search:${source}`,
      title: 'SearXNG returned a challenge page instead of results',
      detail: `content-type: ${ct} · the instance may have format=json disabled`,
    })
    devWarn(
      'SearXNG returned non-JSON. The instance probably has format=json disabled or returned an HTML challenge page.',
      `content-type: ${ct}`,
    )
    return []
  }

  const results = Array.isArray(json?.results) ? json.results : []

  // ── A healthy instance in front of suspended engines ──
  //
  // SearXNG answers 200 whether or not anything behind it worked, so the status
  // says nothing about whether we are welcome. What matters is
  // `unresponsive_engines`, which is where the upstream refusals show up:
  // brave "Suspended: too many requests", duckduckgo "CAPTCHA", karmasearch
  // "Suspended: access denied".
  //
  // Those suspensions are the reputation this guard exists to protect, and they
  // are earned by continuing to ask through an instance that is relaying the
  // refusal. Our own instance is fine; the engines behind it are not, and
  // benching it is how we stop leaning on them.
  if (results.length === 0 && isRefusedUpstream(json)) {
    noteRefusal(source, `every ${category} engine behind the instance is rate-limited or serving a CAPTCHA`)
    // The exact shape this file exists to catch: HTTP 200, valid JSON, zero
    // results, and the reason only in a field nobody read.
    reportEmpty(
      `search:${source}`,
      `The ${category} lane`,
      `every engine refused: ${(json?.unresponsive_engines ?? [])
        .map((e) => (Array.isArray(e) ? e.join(' — ') : String(e))).join('; ').slice(0, 300)}`,
      { category },
    )
    devWarn(
      'SearXNG answered but every engine refused. Benching it so the upstream suspensions '
      + 'are allowed to expire rather than being renewed.',
      JSON.stringify(json?.unresponsive_engines ?? []).slice(0, 200),
    )
    return []
  }

  return results.slice(0, limit).map((r) => toItem(r, category)).filter(Boolean)
}

/** Words an engine uses when it is refusing rather than merely failing. */
const UPSTREAM_REFUSAL = /suspend|captcha|too many|rate.?limit|denied|forbidden|blocked|quota/i

/**
 * Whether an empty answer is the engines refusing rather than the query being
 * obscure.
 *
 * A query genuinely nobody has written about comes back empty with every engine
 * responsive, and must not bench anything.
 */
function isRefusedUpstream(json) {
  const unresponsive = Array.isArray(json?.unresponsive_engines) ? json.unresponsive_engines : []
  if (unresponsive.length === 0) return false
  // Each entry is [engineName, reason]; older builds use a plain string.
  return unresponsive.some((entry) => {
    const reason = Array.isArray(entry) ? entry.slice(1).join(' ') : String(entry ?? '')
    return UPSTREAM_REFUSAL.test(reason)
  })
}

// Convenience wrapper for the `videos` lane — drops non-YouTube hits since
// FlowAgent's VideoCard + VideoPlayerModal embed flow requires a youtubeId.
export async function searchSearxngVideos(query, limit = 8, signal) {
  return searchSearxng(query, limit, signal, { category: 'videos' })
}

// Dedicated PDF lane — appends `filetype:pdf` so SearXNG's engines filter to
// document results. Returns items with `type: 'pdf'` so they surface in the
// PDF tab and open directly in a new tab rather than the article reader.
export async function searchSearxngPdfs(query, limit = 10, signal) {
  const items = await searchSearxng(`${query.trim()} filetype:pdf`, limit, signal)
  return items.map((it) =>
    it ? { ...it, type: 'pdf', sourceType: 'pdf', id: it.id.replace(/^searxng_/, 'searxng_pdf_') } : it
  ).filter(Boolean)
}

function toItem(r, category) {
  if (!r?.url) return null
  let host = ''
  try { host = new URL(r.url).hostname.replace(/^www\./, '') } catch { return null }

  // Videos category — only keep YouTube hits (we can extract a watch ID and
  // embed via the existing modal). SearXNG also returns Invidious / Vimeo /
  // Bitchute results here; skip those since we can't render them.
  if (category === 'videos') {
    const youtubeId = extractYouTubeId(r.url)
    if (!youtubeId) return null
    return {
      id: `searxng_yt_${youtubeId}`,
      type: 'video',
      title: r.title || r.url,
      url: `https://www.youtube.com/watch?v=${youtubeId}`,
      source: `YouTube · ${r.author || host}`,
      creatorId: null,
      publishedAt: r.publishedDate || r.published_date || null,
      summary: ((r.content || '').slice(0, 280)).trim() || null,
      keyPoints: [],
      topicIds: [],
      toolIds: [],
      conceptIds: [],
      tagIds: [],
      thumbnail: r.img_src || r.thumbnail || `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`,
      youtubeId,
    }
  }

  const idHash = host + ':' + (r.title || '').slice(0, 32).replace(/\s+/g, '_')
  return {
    id: `searxng_${idHash}`,
    type: 'article',
    title: r.title || r.url,
    url: r.url,
    source: `Web · ${host}`,
    creatorId: null,
    publishedAt: r.publishedDate || r.published_date || null,
    summary: ((r.content || '').slice(0, 280)).trim() || null,
    keyPoints: [],
    topicIds: [],
    toolIds: [],
    conceptIds: [],
    tagIds: [],
    thumbnail: r.img_src || r.thumbnail || null,
  }
}
