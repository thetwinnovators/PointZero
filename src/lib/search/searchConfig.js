// SearXNG broad-web adapter configuration.
//
// FlowAgent proxies SearXNG calls through Vite (`/api/searxng` block in
// vite.config.js) to bypass browser CORS. The default points at a locally
// self-hosted SearXNG instance — public instances rate-limit programmatic
// clients aggressively in 2026 and aren't reliable for personal-tool use.
//
// To run SearXNG locally:
//   docker run -d --name searxng -p 8888:8080 searxng/searxng
//   (any port works; update vite.config.js's proxy target to match)
//
// To point at a different self-hosted or public instance:
//   1. Edit the `target:` URL in vite.config.js (`/api/searxng` block)
//   2. Restart `vite dev`
//   The `searxngBaseUrl` field below stays as `/api/searxng` regardless —
//   it's the client-side path the adapter calls; Vite handles the rewrite.
//
// To disable SearXNG entirely (e.g. before you've spun up Docker):
//   toggle it off in the gear-icon menu (top right), or set the default below
//   to `false`. The runtime override in localStorage takes precedence over
//   this default — so the gear-menu choice persists across reloads.

const ENABLED_OVERRIDE_KEY = 'flowagent.searxng.enabled'

function readEnabledOverride() {
  try {
    if (typeof localStorage === 'undefined') return null
    const raw = localStorage.getItem(ENABLED_OVERRIDE_KEY)
    if (raw === null) return null
    return raw === 'true'
  } catch { return null }
}

const _override = readEnabledOverride()

export const SEARCH_CONFIG = {
  // Master switch. Default true; runtime override persisted in localStorage.
  searxngEnabled:    _override !== null ? _override : true,

  // Client-side path. Vite proxy handles the actual instance URL — see comment
  // block above for how to change which instance you're hitting.
  searxngBaseUrl:    '/api/searxng',

  // SearXNG /search query parameters. Most users won't need to change these.
  searxngCategories: 'general',
  searxngLanguage:   'en-US',
  searxngSafeSearch: 1,
  searxngTimeRange:  '', // '', 'day', 'week', 'month', 'year'

  // Per-request timeout. Public-instance latency is variable; localhost is fast.
  searxngTimeoutMs:  8000,
}

// ── Jina, and why there is a key here at all ─────────────────────────────────
//
// Two of Jina's endpoints are already load-bearing: `s.jina.ai` is the "Web"
// source in the search aggregator, and `r.jina.ai` is what turns an article
// into readable text behind the Read button. Both were used anonymously.
//
// Anonymous no longer works from every network. Jina answers 401 with "blocked
// from performing anonymous queries due to bad network reputation", naming the
// ISP, and their own documentation now lists the Search API as unavailable
// without a key regardless. So both features go dark with no way to turn them
// back on — this is that way.
//
// ── It stays empty by default ────────────────────────────────────────────────
//
// Sending queries and the URLs somebody reads to a third party is a real
// choice, and FlowAgent says local-first on every page. Without a key the
// behaviour is exactly what it is today; with one, the same two features work
// and the person who typed it knows what they turned on.
//
// The key lives in localStorage, like every other credential this app holds. It
// is never logged and never sent anywhere except Jina's own endpoints in an
// Authorization header.

const JINA_KEY_KEY = 'flowagent.jina.apiKey'

function readJinaKey() {
  try {
    if (typeof localStorage === 'undefined') return ''
    return localStorage.getItem(JINA_KEY_KEY) || ''
  } catch { return '' }
}

/** The key, or '' when there is none. Callers send a header only when set. */
export function getJinaKey() {
  return readJinaKey()
}

/** True when Jina may be called with credentials. */
export function hasJinaKey() {
  return readJinaKey().trim().length > 0
}

/**
 * The Authorization header for Jina, or nothing.
 *
 * Returned as an object to spread into `headers`, so a caller never has to
 * branch on whether a key exists — and so the value has one place to live
 * rather than being copied into each adapter.
 */
export function jinaAuthHeaders() {
  const key = readJinaKey().trim()
  return key ? { Authorization: `Bearer ${key}` } : {}
}

/** Store or clear the key. Passing nothing clears it. */
export function setJinaKey(key) {
  const value = String(key ?? '').trim()
  try {
    if (typeof localStorage === 'undefined') return
    if (value) localStorage.setItem(JINA_KEY_KEY, value)
    else localStorage.removeItem(JINA_KEY_KEY)
  } catch { /* quota / privacy mode — the key simply is not remembered */ }
}

// Live toggle from the gear-icon Settings menu. Persists across reloads.
export function setSearxngEnabled(enabled) {
  SEARCH_CONFIG.searxngEnabled = !!enabled
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ENABLED_OVERRIDE_KEY, String(!!enabled))
    }
  } catch { /* quota / privacy mode — runtime override still applies for this session */ }
}
